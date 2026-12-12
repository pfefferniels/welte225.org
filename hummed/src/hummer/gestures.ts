// From the voice's decisions (vocal-map.ts) to gestural tiers: the pitch line, the mouth, the effort;
// and the articulators to move in the tract states, the lips' opening, and the silences to cut at.
import { clip, ease, interp, seededRandom } from '../shared/math.ts';
import { PAD_MS, type Ms } from '../shared/units.ts';
import { TONGUE_A, TONGUE_TIP_CLOSURE, VELUM_SHUT, type ArticulatorMove } from './articulators.ts';
import type { Calibration, HumStyle } from './style.ts';
import { runs, segment, splice, type Tier, type Tiers } from './tiers.ts';
import type { Clock } from './clock.ts';
import type { DynamicsCurve, Note } from './performance.ts';
import { presenceAt } from './presence.ts';
import { eventsOf, HUMS, OPEN_MAX, OPEN_SHAPE, type VocalEvent, type VocalEventOf } from './vocal-map.ts';

/** How fast each kind of gesture reaches its target (VocalTractLab's time constants), ms. */
export const TIME_CONSTANT_MS = {
  posture: 30,
  glottis: 30,
  pitch: 30,
  pressure: 12,
  lip: 12,
  tongueTip: 12,
  velum: 15,
  /**
   * The pitch across a step too wide to slide, in the silence before the note: a tenth to nine tenths
   * of the way in 67 ms, where the voice's own 30 to 40 ms take 170 to 220.
   */
  leap: 12,
} as const;

/**
 * VocalTractLab moves each gesture towards its target as a fifth-order critically damped system: a
 * change is half done 4.67 time constants after the target changes (the median of an Erlang(5)).
 * Where a gesture must land on a moment, its target changes that much earlier.
 */
const MIDPOINT = 4.67;
const lagOf = (timeConstantMs: Ms): Ms => MIDPOINT * timeConstantMs;
/** The voice sounds this much before the piano note it follows. */
const LATENCY_MS: Ms = 15;

/** The voice's effort from the dynamics: pressure (dPa) and the glottis's closing. */
const EFFORT = { vRef: 45, pRef: 7000, exponent: 1.5, breathyAt: 33, modalAt: 48, stepMs: 30 } as const;
/** How the register sets the effort: dB at these pitches (Hz), in between by log pitch. */
const REGISTER = { hz: [175, 260, 400], db: [-0.8, 0, -3.1] } as const;
/** The most lung pressure the voice takes (dPa). */
export const MAX_PRESSURE = 15000;
/**
 * Air written into the line is breathed out as a sigh through the nose: the lungs push at `pressure`
 * (dPa, at depth 1) and let go within `lengthMs`, however long the air is written.
 */
const SIGH = { pressure: 2500, lengthMs: 450 } as const;
/**
 * How loud the voice is by how much of it is heard (presence.ts, 0 to 1): the lung pressure falls
 * evenly in decibels, by `depth` time constants (30 dB), down to nothing. The glottis keeps the
 * dynamics' shape, so that the voice keeps its colour however quiet (not a breathy flute).
 */
const FADE = { depth: 3.5 } as const;
const FADE_FLOOR = Math.exp(-FADE.depth);

/** The share of its lung pressure the voice keeps where `heard` of it is heard (`FADE`). */
const faded = (heard: number): number =>
  (Math.exp(-FADE.depth * (1 - heard)) - FADE_FLOOR) / (1 - FADE_FLOOR);

/**
 * How hard the voice sings a note at a velocity of the dynamics where `heard` of it is heard: its
 * lung pressure against `EFFORT.pRef`, before the register, the phrase and the calibration.
 */
export const effortOf = (velocity: number, heard: number): number =>
  Math.pow(Math.max(1, velocity) / EFFORT.vRef, EFFORT.exponent) * faded(heard);

/**
 * Lung pressure while breathing in, at depth 1 (dPa): `inward` of it before a phrase that stays
 * inward, rising to all of it as the phrase's beginning, within `aheadMs`, is heard.
 */
const BREATH_PRESSURE = 1400;
const BREATH = { inward: 0.4, aheadMs: 600 } as const;

interface PitchEvent {
  /** The sung note's `xml:id` in the reduction. */
  readonly id: string;
  readonly on: Ms;
  /** The pitch in semitones above 1 Hz, as VocalTractLab counts. */
  readonly st: number;
  /** A short slide across an overlap with the note before, from and to. */
  readonly glide: readonly [Ms, Ms] | null;
  /**
   * Out of a chord rolled up to the note: where in the roll the voice goes over to the note, and how
   * far below it sinks on the way (vibrar la voce, on a repeated pitch).
   */
  readonly roll: { readonly from: Ms; readonly dipSt: number } | null;
  /** Where the voice falls silent before a step too wide to slide, or null. */
  readonly silentFrom: Ms | null;
  readonly note: Note;
}

export interface Gestures {
  readonly tiers: Tiers;
  /** The consonants' articulators, to move in the tract states (see articulators.ts). */
  readonly moves: readonly ArticulatorMove[];
  /** How far the lips are open, per ms, 0 to 1: blends the two scores' tubes. */
  readonly weight: Float32Array;
  readonly endMs: Ms;
  /** Where the voice is silent: ms of the rendering where it may be cut without a seam. */
  readonly silences: readonly Ms[];
}

/**
 * Where the lungs have pushed no air for `SILENT_AFTER` and push none for `SILENT_BEFORE` more:
 * places to cut the rendering. Once the lungs stop the voice dies away at some 0.3 dB a millisecond.
 */
const SILENT_AFTER: Ms = 250;
const SILENT_BEFORE: Ms = 30;
export function silences(pressure: Tier<number>): Ms[] {
  const out: Ms[] = [];
  let quietFrom: Ms | null = null;
  for (const g of [...pressure].sort((a, b) => a.start - b.start)) {
    if (g.value === 0) {
      quietFrom ??= g.start;
      if (g.end - quietFrom >= SILENT_AFTER + SILENT_BEFORE) {
        const at = quietFrom + SILENT_AFTER;
        if (out.at(-1) !== at) out.push(at);
      }
    } else quietFrom = null;
  }
  return out;
}

/** Values keyed at times, interpolated linearly, held after the last. */
type Keys<V> = [Ms, V][];
/** Interpolated as (v1 − v0)·(t − t0) / (t1 − t0), in that order: the rounding is part of the pinned voice. */
function factorAt(keys: Keys<number>, t: Ms): number {
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1][0] <= t) i++;
  if (i + 1 < keys.length) {
    const [t0, v0] = keys[i];
    const [t1, v1] = keys[i + 1];
    return v0 + ((v1 - v0) * (t - t0)) / Math.max(1e-9, t1 - t0);
  }
  return keys[i][1];
}
function vectorAt(keys: Keys<readonly number[]>, t: Ms): number[] {
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1][0] <= t) i++;
  if (i + 1 < keys.length) {
    const [t0, v0] = keys[i];
    const [, v1] = keys[i + 1];
    const f = (t - t0) / Math.max(1e-9, keys[i + 1][0] - t0);
    return v0.map((x, j) => x + (v1[j] - x) * f);
  }
  return [...keys[i][1]];
}

/**
 * Air breathed out as a sigh from `s` to `end`: the glottis open, the lungs pushing gently once it
 * is, then letting go; the lips and the velum as the hum has them, so that it goes out through the nose.
 */
function sigh(tiers: Tiers, s: Ms, end: Ms, depth: number): void {
  // open by the time the lungs push (its target early by its lag), else the sigh starts voiced
  tiers.glottal = splice(tiers.glottal, s - lagOf(TIME_CONSTANT_MS.glottis), end, 'h');
  // a short push, gone well before the air's written end: a little breath out, not a stream
  const p0 = SIGH.pressure * depth;
  const a0 = s + 40;
  const a1 = Math.min(a0 + 60, end - 40);
  const z = Math.min(a0 + SIGH.lengthMs, end - 40);
  tiers.pressure = splice(tiers.pressure, a0, a0 + (a1 - a0) / 2, Math.round(0.5 * p0));
  tiers.pressure = splice(tiers.pressure, a0 + (a1 - a0) / 2, a1, Math.round(p0));
  const steps = 8;
  for (let k = 0; k < steps; k++) {
    const x0 = a1 + ((z - a1) * k) / steps;
    const x1 = a1 + ((z - a1) * (k + 1)) / steps;
    if (x1 > x0)
      tiers.pressure = splice(tiers.pressure, x0, x1, Math.round(p0 * Math.pow(0.1, (k + 1) / steps)));
  }
  if (z < end) tiers.pressure = splice(tiers.pressure, z, end, 0);
}

/**
 * How far the lips are open, per ms, 0 to 1 (of OPEN_MAX): each mouth event moves the opening from
 * where it is to its amount, eased over its transition (so that it has no corner to be heard).
 */
function opening(events: readonly [Ms, VocalEventOf<'mouth'>][], endMs: Ms): Float32Array {
  const weight = new Float32Array(Math.ceil(endMs));
  let value = 0;
  let from = 0;
  const sorted = [...events].sort((a, b) => a[0] - b[0]);
  sorted.forEach(([t, e], k) => {
    const next = k + 1 < sorted.length ? sorted[k + 1][0] : endMs;
    const start = value;
    for (let i = Math.max(0, Math.ceil(from)); i < Math.min(weight.length, t); i++)
      weight[i] = start / OPEN_MAX;
    for (let i = Math.max(0, Math.ceil(t)); i < Math.min(weight.length, next); i++) {
      value = start + (e.amount - start) * ease((i - t) / Math.max(1, e.transitionMs));
      weight[i] = clip(value / OPEN_MAX, 0, 1);
    }
    from = next;
  });
  return weight;
}

/**
 * The mouth: mixes of the three hums (in steps of a tenth, every `POSTURE_STEP`) as the lips-closed
 * vowel tier; the lips-open one holds the open shape throughout.
 */
const POSTURE_STEP: Ms = 60;
function postures(
  events: readonly [Ms, VocalEventOf<'posture'>][],
  endMs: Ms,
): Pick<Tiers, 'vowelClosed' | 'vowelOpen'> {
  let mix: Keys<readonly number[]> = [[0, [1, 0, 0]]];
  for (const [t, e] of [...events].sort((a, b) => a[0] - b[0])) {
    const target = HUMS.map((h) => (h === e.hum ? 1 : 0));
    const w0 = vectorAt(mix, t);
    mix = mix
      .filter((p) => p[0] < t)
      .concat([
        [t, w0],
        [t + e.transitionMs, target],
      ]);
  }

  const closed: string[] = [];
  const times: Ms[] = [];
  for (let t = 0; t < endMs; t += POSTURE_STEP) {
    const q = vectorAt(mix, t).map((x) => Math.round(x * 10));
    const sum = q[0] + q[1] + q[2];
    q[q.indexOf(Math.max(...q))] += 10 - sum;
    closed.push(`c${q[0]}_${q[1]}`);
    times.push(t);
  }
  return { vowelClosed: runs(times, closed, endMs), vowelOpen: [segment(0, endMs, OPEN_SHAPE)] };
}

/**
 * Before the lips part, the tongue goes to its "a" behind them, and stays until they have closed:
 * it sets out `leadMs` before an opening, is there a fifth of the way into it, and leaves four fifths
 * of the way through the closing, over `backMs`.
 */
const TONGUE = { leadMs: 1200, there: 0.2, backMs: 1500 } as const;
function tongueMoves(mouth: readonly [Ms, VocalEventOf<'mouth'>][]): ArticulatorMove[] {
  const moves: ArticulatorMove[] = [];
  const sorted = [...mouth].sort((a, b) => a[0] - b[0]);
  sorted.forEach(([t, e], k) => {
    if (e.amount <= 0) return;
    const close = sorted.slice(k + 1).find(([, c]) => c.amount <= 0);
    const there = t + TONGUE.there * e.transitionMs;
    moves.push({
      to: TONGUE_A,
      from: there,
      until: close ? close[0] + (1 - TONGUE.there) * close[1].transitionMs : Infinity,
      inMs: there - t + TONGUE.leadMs,
      outMs: TONGUE.backMs,
    });
  });
  return moves;
}

/**
 * The effort: lung pressure from the dynamics (each note offset by how its velocity stands to the
 * curve), shaped by the phrase factors, dipped at pulses and stops, and faded where the voice is not
 * wholly heard (`FADE`); and the glottis, breathy when soft, closing toward modal voice when loud.
 * Sampled every `EFFORT.stepMs` and around articulations.
 */
function effort(
  pressureEvents: readonly [Ms, VocalEventOf<'pressure'>][],
  articulations: readonly [Ms, VocalEventOf<'articulation'>][],
  presence: Float32Array | null,
  pitches: readonly PitchEvent[],
  endMs: Ms,
  dynamics: DynamicsCurve,
  calibration: Calibration,
): Pick<Tiers, 'pressure' | 'glottal'> {
  const n = Math.ceil(endMs);
  const offset = new Float64Array(n);
  const hz = new Float64Array(n).fill(130);
  const cal = new Float64Array(n);
  pitches.forEach((p, k) => {
    const i0 = k === 0 ? 0 : Math.max(0, Math.floor(p.on));
    const i1 = k + 1 < pitches.length ? Math.floor(pitches[k + 1].on) : n;
    const o = p.note.velocity - interp(p.note.onMs / 1000, dynamics.times, dynamics.values);
    const h = Math.pow(2, p.st / 12);
    const c = calibration.notes[p.id] ?? 0;
    for (let i = i0; i < Math.min(i1, n); i++) {
      offset[i] = o;
      hz[i] = h;
      cal[i] = c;
    }
  });
  // a 60 ms centred mean, the edges held
  const smooth = (x: Float64Array): Float64Array => {
    const out = new Float64Array(n);
    const pre = new Float64Array(n + 61);
    for (let i = 0; i < n + 60; i++) pre[i + 1] = pre[i] + x[clip(i - 30, 0, n - 1)];
    for (let i = 0; i < n; i++) out[i] = (pre[i + 60] - pre[i]) / 60;
    return out;
  };
  const offsetS = smooth(offset);
  const calS = smooth(cal);

  const factor: [Ms, number][] = [[0, 0]];
  for (const [t, e] of [...pressureEvents].sort((a, b) => a[0] - b[0])) {
    const before = factorAt(factor, t - 0.5);
    const start = e.from ?? factorAt(factor, t);
    const keep = factor.filter((p) => p[0] < t - 0.5);
    factor.length = 0;
    factor.push(...keep, [t - 0.5, before], [t, start], [t + Math.max(1, e.transitionMs), e.factor]);
  }
  const fx = factor.map((p) => p[0]);
  const fy = factor.map((p) => p[1]);

  const dip = new Float64Array(n).fill(1);
  const fine: Ms[] = [];
  // each dip of breath where it is meant to be heard: its target that much earlier (see MIDPOINT)
  for (const [t, a] of articulations) {
    const s0 = t - lagOf(TIME_CONSTANT_MS.pressure);
    const d = a.durationMs;
    const depth = a.type === 'stop' ? 0 : a.depth;
    const down = Math.min(25, d / 3);
    const up = Math.min(depth > 0 ? 35 : 25, d / 3);
    const xs = [s0, s0 + down, s0 + d - up, s0 + d];
    const ys = [1, depth, depth, 1];
    for (let i = Math.max(0, Math.floor(s0)); i < Math.min(n, Math.ceil(s0 + d) + 1); i++)
      dip[i] = Math.min(dip[i], interp(i, xs, ys));
    for (let t = s0 - 10; t < s0 + d + 10; t += 10) fine.push(t);
  }

  // how much of the voice is heard at a ms of the rendering, each gesture's target early by its lag
  const heard = (t: Ms, lag: Ms): number =>
    presence ? presenceAt(presence, t + lag - PAD_MS + LATENCY_MS) : 1;

  const gridSet = new Set<Ms>();
  for (let t = 0; t < endMs; t += EFFORT.stepMs) gridSet.add(t);
  for (const t of fine) gridSet.add(clip(Math.round(t), 0, Math.floor(endMs) - 1));
  const grid = [...gridSet].sort((a, b) => a - b);

  // the pressure and the glottis at each grid time only: every ms would be thirty times the work
  const logHz = REGISTER.hz.map((hz) => Math.log2(hz));
  // pressure in steps of 0.5 %, so that runs of equal values make few gestures
  const quantum = Math.log(1.005);
  const pq: number[] = [];
  const gq: string[] = [];
  for (const t of grid) {
    const i = Math.min(n - 1, Math.floor(t));
    const v = Math.max(
      1,
      interp((i - PAD_MS + LATENCY_MS) / 1000, dynamics.times, dynamics.values) + offsetS[i],
    );
    const register = interp(Math.log2(hz[i]), logHz, REGISTER.db);
    const p = Math.min(
      MAX_PRESSURE,
      EFFORT.pRef *
        Math.pow(v / EFFORT.vRef, EFFORT.exponent) *
        Math.pow(10, (calS[i] - register) / 20) *
        interp(i, fx, fy) *
        dip[i] *
        faded(heard(t, lagOf(TIME_CONSTANT_MS.pressure))),
    );
    const adduction = clip((v - EFFORT.breathyAt) / (EFFORT.modalAt - EFFORT.breathyAt), 0, 1);
    pq.push(p < 1 ? 0 : Math.round(Math.exp(Math.round(Math.log(p) / quantum) * quantum) * 10) / 10);
    gq.push('g' + String(Math.round(adduction * 20)).padStart(2, '0'));
  }
  return { pressure: runs(grid, pq, endMs), glottal: runs(grid, gq, endMs) };
}

/**
 * The pitch line: for each sung note a target that holds still (a moving one would carry the pitch
 * past the next), taking over so that the pitch is half way there when the note is heard, or in the
 * middle of a slide. Out of a rolled chord the target moves instead, from where the pitch is to the
 * note's, as the voice goes over late in the roll, and stops on the note; to the same pitch it sinks a
 * little and comes back up (vibrar la voce). A breath-led note scoops up from below; a note lands a
 * little off its pitch, settles nearer it and, held, comes back to it, as a voice does that hears
 * itself against the piano; the pitch wobbles about it; a phrase's last note falls as the voice lets go
 * of it. `approximateness`, from 0 to 1, makes all of it later, further off, slower to settle and
 * wider.
 */
function pitchLine(
  pitches: readonly PitchEvent[],
  inflections: readonly [Ms, VocalEventOf<'inflection'>][],
  endMs: Ms,
  style: HumStyle,
  approximateness: number,
): { readonly f0: Tier<number>; readonly timeConstantMs: Ms } {
  const a = clip(approximateness, 0, 1);
  const random = seededRandom(1);
  const timeConstantMs = TIME_CONSTANT_MS.pitch + 10 * a;
  const lead = lagOf(timeConstantMs);
  // the voice follows the piano: half way to a new pitch this long after the note (and LATENCY_MS)
  const follow = 10 + 40 * a;
  const lateness = 25 * a;
  const landSd = 0.1 + 0.3 * a;
  const settleMs = 160 + 120 * a;
  const keep = 0.35;
  // what a held note keeps of how it landed halves this often once it has settled
  const returnMs = 250 + 350 * a;
  // the fall is half done this far into the release, where the voice has mostly let go
  const fallHeard = 0.75;
  const wobble = (style.wobbleCents / 100) * Math.SQRT1_2 * (0.85 + 0.5 * a);
  const step = 125 * (1 + 0.6 * a);
  const scoopScale = 0.8 * (0.8 + 0.4 * a);
  const fallScale = 0.75 + 0.5 * a;

  // when each note's target takes over, in order; across a step too wide to slide, fast and half way
  // 35 ms before the note (or in the middle of a shorter silence), unheard; a scoop is still let go
  // where the note would have taken over, so that it is heard
  const takeover: Ms[] = [];
  const letGo: Ms[] = [];
  for (const p of pitches) {
    const heard = p.roll ? p.roll.from : p.glide ? (p.glide[0] + p.glide[1]) / 2 : p.on;
    const at = heard + LATENCY_MS + follow + random.normal(0, 1) * lateness - lead;
    const silent =
      p.silentFrom === null
        ? at
        : Math.max((p.silentFrom + p.on) / 2, p.on - 35) - lagOf(TIME_CONSTANT_MS.leap);
    takeover.push(Math.max(silent, (takeover.at(-1) ?? -Infinity) + 40));
    letGo.push(Math.max(at, takeover[takeover.length - 1]));
  }

  const f0: Tier<number> = [];
  // across a step too wide to slide, the note's first target is reached fast
  let fast = false;
  const hold = (t0: Ms, t1: Ms, st: number): void => {
    if (t1 <= t0) return;
    f0.push(fast ? { ...segment(t0, t1, st), timeConstantMs: TIME_CONSTANT_MS.leap } : segment(t0, t1, st));
    fast = false;
  };
  // a target moving straight from one pitch to another
  const slide = (t0: Ms, t1: Ms, st0: number, st1: number): void => {
    if (t1 > t0) f0.push(segment(t0, t1, st0, ((st1 - st0) * 1000) / (t1 - t0)));
  };
  pitches.forEach((p, i) => {
    fast = p.silentFrom !== null;
    const start = Math.max(0, takeover[i]);
    const next = i + 1 < pitches.length ? takeover[i + 1] : endMs;
    const nextOn = i + 1 < pitches.length ? pitches[i + 1].on : endMs;
    const off = random.normal(0, 1) * landSd;
    let t = start;
    if (p.roll) {
      // from where the pitch is, as long as the voice goes over, so that the pitch is there with the
      // note; to the same pitch a little down by two fifths of the way, as the breath comes back
      // after its pulse, and back up, slowing as it comes to the pitch
      const last = f0.at(-1);
      const from = last ? last.value + (last.slope * (last.end - last.start)) / 1000 : p.st;
      const there = Math.min(next, t + p.on - p.roll.from);
      const dip = p.roll.dipSt;
      if (dip > 0) {
        const low = t + 0.4 * (there - t);
        const near = t + 0.7 * (there - t);
        slide(t, low, from, p.st - dip);
        slide(low, near, p.st - dip, p.st - dip / 4);
        slide(near, there, p.st - dip / 4, p.st);
      } else slide(t, there, from, p.st);
      t = there;
    }
    const scoop = inflections.find(([at, e]) => e.type === 'scoop' && p.on - 300 <= at && at <= p.on + 50);
    if (scoop) {
      const low = Math.min(next, letGo[i] + 0.45 * scoop[1].durationMs);
      hold(t, low, p.st + scoop[1].depthSt * scoopScale);
      t = low;
    }
    const fall = inflections.find(([at, e]) => e.type === 'fall' && p.on < at && at < nextOn);
    const stop = fall ? clip(fall[0] + fallHeard * fall[1].durationMs - lead, t + 40, next) : next;
    const settled = Math.min(stop, t + settleMs);
    hold(t, settled, p.st + off);
    t = settled;
    const kept = (at: Ms): number => keep * off * Math.pow(0.5, (at - settled) / returnMs);
    while (t < stop - 1) {
      const t1 = Math.min(stop, t + step * random.uniform(0.7, 1.3));
      hold(t, t1, p.st + kept(t) + random.normal(0, 1) * wobble);
      t = t1;
    }
    if (fall) hold(stop, next, p.st + kept(stop) + fall[1].depthSt * fallScale);
  });
  return { f0, timeConstantMs };
}

export interface GesturesInput {
  readonly notes: readonly Note[];
  readonly events: readonly VocalEvent[];
  readonly clock: Clock;
  readonly dynamics: DynamicsCurve;
  readonly style: HumStyle;
  readonly calibration: Calibration;
  /** How loosely the voice keeps to the written pitch, 0 to 1 (see `pitchLine`). */
  readonly approximateness: number;
  /** How much of the voice is heard, per 10 ms of the performance (presence.ts); null: all of it. */
  readonly presence: Float32Array | null;
}

export function gestures(input: GesturesInput): Gestures {
  const { notes, events, clock, dynamics, style, calibration, approximateness, presence } = input;
  const T = (date: number): Ms => clock.toMs(date) + PAD_MS - LATENCY_MS;
  const timed = <K extends VocalEvent['tag']>(tag: K): [Ms, VocalEventOf<K>][] =>
    eventsOf(events, tag).map((e) => [T(e.date), e]);

  let endMs = 0;
  for (const n of notes) endMs = Math.max(endMs, n.endMs, n.onMs);
  endMs += PAD_MS + 1500;

  const pitches: PitchEvent[] = eventsOf(events, 'pitch').map((e) => {
    const st = 12 * Math.log2(440 * Math.pow(2, (e.pitch - 69) / 12));
    const on = e.note.onMs + PAD_MS - LATENCY_MS;
    const glide: [Ms, Ms] | null = e.glideMs ? [on - e.glideMs / 2, on + e.glideMs / 2] : null;
    const roll = e.roll ? { from: on - e.roll.ms, dipSt: e.roll.dipSt } : null;
    const silentFrom = e.breakMs === undefined ? null : on - e.breakMs;
    return { id: e.id, on, st, glide, roll, silentFrom, note: e.note };
  });

  const mouth = postures(timed('posture'), endMs);
  const velum = timed('velum');
  const force = effort(
    timed('pressure'),
    timed('articulation'),
    presence,
    pitches,
    endMs,
    dynamics,
    calibration,
  );
  const pitch = pitchLine(pitches, timed('inflection'), endMs, style, approximateness);
  const tiers: Tiers = {
    f0: pitch.f0,
    f0TimeConstantMs: pitch.timeConstantMs,

    vowelClosed: mouth.vowelClosed,
    vowelOpen: mouth.vowelOpen,
    velic: velum.map(([t, e], i) => segment(t, i + 1 < velum.length ? velum[i + 1][0] : endMs, e.value)),
    pressure: force.pressure,
    glottal: force.glottal,
  };
  const weight = opening(timed('mouth'), endMs);

  // breathing in: the glottis open, a little pressure toward the end, more before a phrase that is heard
  for (const e of eventsOf(events, 'breath')) {
    const s = T(e.date);
    const end = T(e.date + e.duration);
    let heard = presence ? 0 : 1;
    if (presence)
      for (let t = 0; t <= BREATH.aheadMs; t += 50)
        heard = Math.max(heard, presenceAt(presence, end - PAD_MS + LATENCY_MS + t));
    tiers.glottal = splice(tiers.glottal, s, end, 'h');
    tiers.pressure = splice(
      tiers.pressure,
      s + 0.3 * (end - s),
      end - 40,
      Math.round(BREATH_PRESSURE * e.depth * (BREATH.inward + (1 - BREATH.inward) * heard)),
    );
  }

  for (const e of eventsOf(events, 'air')) sigh(tiers, T(e.date), T(e.date + e.durationTicks), e.depth);

  // consonants: the tongue tip closes at the ridge behind the teeth and lets go as the note begins,
  // moved in the tract states (articulators.ts). For an 'n' the velum stays low, or lowers where the
  // lips are parted (their tube has it shut), and the voice goes on through the nose, as in "na": else
  // the tongue would shut the voice off behind the open lips; for a 'd' the velum closes (its target
  // early by its lag), so that the air pressed behind the tongue bursts out as it lets go. The
  // tongue's way to the "a" comes first, so that a consonant's tongue tip still closes on top of it.
  const moves: ArticulatorMove[] = tongueMoves(timed('mouth'));
  const nose = (t: Ms): number => velum.findLast(([at]) => at <= t)?.[1].value ?? 0;
  for (const e of eventsOf(events, 'consonant')) {
    const on = T(e.date);
    const close = on - e.durationMs;
    moves.push({
      to: e.sound === 'n' ? { ...TONGUE_TIP_CLOSURE, VO: nose(close) } : TONGUE_TIP_CLOSURE,
      from: close,
      until: on,
    });
    if (e.sound !== 'd') continue;
    const velum = lagOf(TIME_CONSTANT_MS.velum);
    tiers.velic = splice(tiers.velic, close - 20 - velum, on + 15 - velum, 0);
  }

  // a break before a step too wide to slide: the velum shut behind the closed lips until the note
  // begins, so that the pitch goes over in silence; where the mouth is open, the open tube is given up
  // for the closed one as fast (the lips' own gestures took some 80 ms to close)
  for (const e of eventsOf(events, 'articulation')) {
    if (e.type !== 'stop' || !e.breaks) continue;
    const s = T(e.date);
    const until = s + e.durationMs;
    moves.push({ to: VELUM_SHUT, from: s, until });
    for (let t = Math.max(0, Math.floor(s - 25)); t < Math.min(weight.length, Math.ceil(until + 25)); t++)
      weight[t] *= 1 - Math.min(ease((t - (s - 25)) / 25), ease((until + 25 - t) / 30));
  }
  return { tiers, moves, weight, endMs, silences: silences(tiers.pressure) };
}

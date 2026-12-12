// The voice's decisions about a performance, as events in score time: breaths, scoops and falls, the
// mouth's posture and its rare opening, pulses, stops and consonants between notes, slides and
// breaks, the effort over each phrase, and where the voice is heard.
import type { Air } from '../reduction/types.ts';
import { clip, fixed, groupBy, interp, seededRandom } from '../shared/math.ts';
import { PEDAL_DOWN } from '../shared/piano.ts';
import type { Ms, Seconds, Ticks } from '../shared/units.ts';
import type { Clock } from './clock.ts';
import type { MelodyNote, VoiceNote } from './melody.ts';
import type { DynamicsCurve, DynamicsRange, Note, PedalPoint } from './performance.ts';
import { presenceAt, surfacings } from './presence.ts';
import type { HumStyle } from './style.ts';

/** The three humming shapes of the mouth, mixed in turn. */
export const HUMS = ['hum1', 'hum2', 'hum3'] as const;
export type Hum = (typeof HUMS)[number];
/** What the mouth opens to: the speaker's "a" with the lips barely parted (not a nasal vowel, which bleats). */
export const OPEN_SHAPE = 'ah';

/** How far the lips part at the most. */
export const OPEN_MAX = 0.3;
/**
 * The mouth opens with the dynamics (smoothed, read against the roll's range) at the piece's loudest
 * moments alone: where they pass `from`, as far (to OPEN_MAX) as their peak lies above it, fully
 * `span` above. It opens over `inMs` to `inMost`, so as to be open at the peak, and closes over
 * `outMs` once they have fallen back. Openings less than `least` are left out, and one too soon
 * after the last to close and open again joins it.
 */
export const MOUTH = {
  from: 46,
  span: 3,
  least: 0.08,
  inMs: 3000,
  inMost: 4500,
  outMs: 3500,
} as const;
/** Between notes: legato within this gap, a stop from this gap on, a slide past this overlap (ms). */
const LEGATO_WITHIN: Ms = 15;
const STOP_FROM: Ms = 110;
const SLUR_FROM: Ms = 30;
/**
 * The furthest the voice slides from one note to the next, in semitones: a fourth. A wider step it
 * breaks rather than sweep the pitch: silent before the note (at most `BREAK.most`, and `BREAK.share`
 * of the note before), it reaches the new pitch fast in the silence (gestures.ts: `leap`).
 */
const SLIDE_MOST = 5;
const BREAK = { most: 90, share: 0.5 } as const;
/**
 * Consonants that articulate a note as the piano's touch does: a detached note begins with a 'd',
 * the tongue closed up to `D_CLOSURE` before it and the lungs pushing behind it for `D_PRESS`; a
 * portato or a repeated note with an 'n', the tongue closed `N_CLOSURE`, the voice going on through
 * the nose, but not out of a rolled chord (`ROLL`). Only the tongue tip moves (articulators.ts).
 */
const D_CLOSURE: Ms = 80;
const D_PRESS: Ms = 50;
const N_CLOSURE: Ms = 80;
/** The shortest stop before a detached note. */
const STOP_LEAST: Ms = 30;
/**
 * A note struck at the top of a chord rolled up to it, the voice going on into it: as the pianist's
 * arpeggio stands for the singer's gliding pitch (Sprau 2023, p. 32 f.), the voice goes over to the new
 * note as the roll goes up, arriving with it, within the interval. But it hums to itself, not to be
 * heard: it keeps to the note before through the first `share` of the roll and through at least `hold`
 * of that note, and only then goes over. Where it strikes the note again, it does so there with a
 * pulse of breath alone, no 'n': the tongue keeps still and the mouth as it is, closed or open on its
 * "a", and the voice seeks the pitch over the rest of the roll: cercar la nota, or to the same pitch
 * vibrar la voce (p. 28), sinking a little and coming back up, the larynx's re-attack from below:
 * `dipPerS` semitones for each second of the roll, at most `dipMost`, the slight undershoot that is
 * the rule (p. 137; the whole tone Sprau hears only with strong rubato is for an audience). A roll
 * shorter than `least` is struck all but at once.
 */
const ROLL = { least: 25, share: 0.5, hold: 0.75, dipPerS: 1, dipMost: 0.5 } as const;

export type VocalEvent =
  | { readonly tag: 'breath'; readonly date: Ticks; readonly duration: Ticks; readonly depth: number }
  | {
      readonly tag: 'inflection';
      readonly date: Ticks;
      readonly type: 'scoop' | 'fall';
      readonly depthSt: number;
      readonly durationMs: Ms;
    }
  | {
      readonly tag: 'posture';
      readonly date: Ticks;
      readonly hum: Hum;
      readonly transitionMs: Ms;
    }
  | {
      /** The lips part, or close again (`amount` 0), slowly: eased over `transitionMs`. */
      readonly tag: 'mouth';
      readonly date: Ticks;
      readonly amount: number;
      readonly transitionMs: Ms;
    }
  | { readonly tag: 'velum'; readonly date: Ticks; readonly value: number }
  | {
      readonly tag: 'pitch';
      readonly date: Ticks;
      /** The sung note's `xml:id` in the reduction. */
      readonly id: string;
      readonly note: Note;
      readonly pitch: number;
      /**
       * The note came out of a chord rolled up to it (`ROLL`): the voice goes over to it in the `ms`
       * before it, dipping `dipSt` below it on the way where the pitch is the same.
       */
      readonly roll?: { readonly ms: Ms; readonly dipSt: number };
      /** A short slide across an overlap with the note before. */
      readonly glideMs?: Ms;
      /** A step wider than a fourth: the voice is silent this long before the note, and reaches its pitch there. */
      readonly breakMs?: Ms;
    }
  | {
      readonly tag: 'articulation';
      readonly date: Ticks;
      readonly type: 'stop';
      readonly durationMs: Ms;
      /** A break before a step too wide to slide, where the line would go on. */
      readonly breaks?: true;
    }
  | {
      readonly tag: 'articulation';
      readonly date: Ticks;
      readonly type: 'pulse';
      readonly depth: number;
      readonly durationMs: Ms;
    }
  | {
      readonly tag: 'consonant';
      /** The note it begins, at whose onset the tongue lets go. */
      readonly date: Ticks;
      readonly sound: 'd' | 'n';
      /** How long the tongue is closed before the onset. */
      readonly durationMs: Ms;
    }
  | {
      readonly tag: 'pressure';
      readonly date: Ticks;
      readonly factor: number;
      readonly from?: number;
      readonly transitionMs: Ms;
    }
  | {
      /** The inner voice is heard here (presence.ts): it has come up over the threshold. */
      readonly tag: 'surface';
      readonly date: Ticks;
      readonly durationMs: Ms;
      /** How much of it is heard at the most, up to 1. */
      readonly peak: number;
    }
  | { readonly tag: 'air'; readonly date: Ticks; readonly durationTicks: Ticks; readonly depth: number };

export type VocalEventOf<T extends VocalEvent['tag']> = Extract<VocalEvent, { tag: T }>;

/**
 * The roll's own middle range of dynamics (10th to 90th percentile), which the thresholds here were
 * set for: the voice reads the MPM's dynamics mapped from the MPM's own range onto this one.
 */
const ROLL_RANGE: DynamicsRange = { low: 34, high: 44 };

/** The dynamics smoothed over ±1.5 s, on a 50 ms grid: what sets the size of breaths and air. */
function macroDynamics(dyn: DynamicsCurve): { times: Seconds[]; values: number[] } {
  const times: Seconds[] = [];
  const end = dyn.times[dyn.times.length - 1] + 0.05;
  for (let t = 0; t < end; t += 0.05) times.push(t);
  const raw = times.map((t) => interp(t, dyn.times, dyn.values));
  const half = 30;
  const values = times.map((_, i) => {
    let sum = 0;
    for (let j = i - half; j <= i + half; j++) sum += raw[clip(j, 0, raw.length - 1)];
    return sum / (2 * half + 1);
  });
  return { times, values };
}

export interface VocalMapInput {
  readonly notes: readonly Note[];
  readonly sustain: readonly PedalPoint[];
  readonly melody: readonly MelodyNote[];
  readonly voice: readonly VoiceNote[];
  readonly air: readonly Air[];
  readonly dynamics: DynamicsCurve;
  readonly clock: Clock;
  readonly style: HumStyle;
  /** The MPM's own range of dynamics, against which loudness is read here. */
  readonly range: DynamicsRange;
  /** How much of the voice is heard, per 10 ms of the performance (presence.ts); null: all of it. */
  readonly presence: Float32Array | null;
}

/** One opening of the mouth: when the lips begin to part, how far, and when they begin to close. */
interface Opening {
  readonly from: Ms;
  readonly inMs: Ms;
  readonly amount: number;
  readonly close: Ms;
}

/**
 * Where the mouth opens: the stretches where the smoothed dynamics lie above `MOUTH.from` while the
 * voice is heard, each opened towards its peak and closed after it.
 */
function openings(level: (t: Seconds) => number, end: Seconds, presence: Float32Array | null): Opening[] {
  const out: Opening[] = [];
  const step = 0.05;
  let start = -1;
  let peak = 0;
  let top = -Infinity;
  for (let i = 0; i * step <= end + step; i++) {
    const t = i * step;
    const L = t <= end ? level(t) : -Infinity;
    if (L > MOUTH.from) {
      if (start < 0) start = t;
      if (L > top) {
        top = L;
        peak = t;
      }
      continue;
    }
    if (start < 0) continue;
    const x = clip((top - MOUTH.from) / MOUTH.span, 0, 1);
    const amount = fixed(OPEN_MAX * x * x * (3 - 2 * x), 2);
    let heard = !presence;
    if (presence)
      for (let s = start; s <= t && !heard; s += 0.1) heard = presenceAt(presence, s * 1000) > 0.5;
    const last = out.at(-1);
    const inMs = Math.round(clip((peak - start) * 1000 + 1500, MOUTH.inMs, MOUTH.inMost));
    const from = peak * 1000 - inMs;
    const close = Math.max(peak * 1000 + 300, t * 1000 - 500);
    if (amount >= MOUTH.least && heard) {
      if (last && from < last.close + MOUTH.outMs)
        // no time to close and open again: the mouth stays as it is and closes after this one
        out[out.length - 1] = { ...last, close };
      else out.push({ from: Math.max(0, from), inMs, amount, close });
    }
    start = -1;
    top = -Infinity;
  }
  return out;
}

/** The voice's decisions over the line, in date order. */
export function vocalMap(input: VocalMapInput): VocalEvent[] {
  const { notes, sustain, melody, voice, air, dynamics, clock, style, range, presence } = input;
  const byDate = groupBy(notes, (n) => n.date);
  const presses: Ticks[] = [];
  for (let i = 1; i < sustain.length; i++)
    if (sustain[i].value >= PEDAL_DOWN && sustain[i - 1].value < PEDAL_DOWN) presses.push(sustain[i].date);
  const events: VocalEvent[] = [];
  const add = (e: VocalEvent): void => {
    events.push(e);
  };
  const random = seededRandom(7);
  const macro = macroDynamics(dynamics);
  const relative = (v: number): number =>
    ROLL_RANGE.low + ((v - range.low) / (range.high - range.low)) * (ROLL_RANGE.high - ROLL_RANGE.low);
  const level = (t: Seconds): number => relative(interp(t, macro.times, macro.values));

  // the mouth: a few slow openings
  for (const o of openings(level, Math.max(...voice.map((v) => v.off)), presence)) {
    add({ tag: 'mouth', date: clock.toTicks(o.from), amount: o.amount, transitionMs: o.inMs });
    add({ tag: 'mouth', date: clock.toTicks(o.close), amount: 0, transitionMs: MOUTH.outMs });
  }

  let humIndex = 0;
  let hum: Hum = HUMS[0];
  const nextHum = (): Hum => {
    humIndex = (humIndex + 1) % HUMS.length;
    return HUMS[humIndex];
  };

  voice.forEach((v, k) => {
    const n = melody[k];
    const onMs = v.on * 1000;
    const offMs = v.off * 1000;
    const date = n.date;
    const prev = k > 0 ? voice[k - 1] : undefined;
    const leap = k > 0 && Math.abs(n.pitch - melody[k - 1].pitch) > SLIDE_MOST;
    let breakMs: Ms | undefined;
    // a break where the line would go on, and where the voice breathes: its sound dies away after
    // the note before, and would still be heard going over
    const breakBefore = (): Ms => {
      const silent = Math.round(Math.min(BREAK.most, BREAK.share * (onMs - melody[k - 1].onsetMs)));
      add({
        tag: 'articulation',
        date: clock.toTicks(onMs - silent),
        type: 'stop',
        durationMs: silent,
        breaks: true,
      });
      return silent;
    };
    if (leap && prev && v.breathBefore) breakMs = Math.max(breakBefore(), Math.round(onMs - prev.off * 1000));

    if (v.breathBefore) {
      const gapStart = prev ? prev.off * 1000 : Math.max(0, onMs - 900);
      if (onMs - gapStart > 100) {
        const start = clock.toTicks(gapStart + 0.35 * (onMs - gapStart));
        // a deeper, longer-sounding breath before a louder stretch
        add({
          tag: 'breath',
          date: start,
          duration: Math.round((clock.toTicks(onMs - 25) - start) * 100) / 100,
          depth: fixed(clip((level(v.on) - 30) / 15, 0.5, 1.3), 2),
        });
      }
      const scoop = style.scoops[k % style.scoops.length];
      add({
        tag: 'inflection',
        date,
        type: 'scoop',
        depthSt: Math.round(scoop * 0.8 * 100) / 100,
        durationMs: 220,
      });
    }

    // the humming shape: another with each phrase, at a pedal press and in a long note
    const lastDate = k > 0 ? melody[k - 1].date : -1;
    const press = presses.some((p) => p > lastDate && p <= date);
    if (v.breathBefore || k === 0) {
      hum = nextHum();
      add({ tag: 'posture', date, hum, transitionMs: 200 });
    } else if (press) {
      hum = nextHum();
      add({ tag: 'posture', date, hum, transitionMs: 400 });
    }
    if (k === 0) add({ tag: 'velum', date, value: 0.3 });
    if (v.off - v.on >= 1.0) {
      hum = nextHum();
      add({
        tag: 'posture',
        date: clock.toTicks(onMs + 0.55 * (offMs - onMs)),
        hum,
        transitionMs: 600,
      });
    }

    let roll: { ms: Ms; dipSt: number } | undefined;
    let glideMs: Ms | undefined;
    if (k > 0 && !v.breathBefore) {
      const before = melody[k - 1];
      const gap = n.onsetMs - before.keyOffMs;
      const same = n.pitch === before.pitch;
      const chord = byDate.get(date) ?? [];
      if (n.ornamented && chord.length > 1 && !leap && gap < STOP_FROM) {
        const begins = Math.min(...chord.map((c) => c.onMs));
        const from = Math.max(
          n.onsetMs - (1 - ROLL.share) * (n.onsetMs - begins),
          before.onsetMs + ROLL.hold * (n.onsetMs - before.onsetMs),
        );
        const ms = n.onsetMs - from;
        if (ms > ROLL.least)
          roll = {
            ms: Math.round(ms),
            dipSt: same ? fixed(Math.min(ROLL.dipMost, (ROLL.dipPerS * (n.onsetMs - begins)) / 1000), 2) : 0,
          };
      }
      // where the voice strikes the note: where it goes over in the roll, else as the note does (a
      // rolled chord's date falls elsewhere on the clock)
      const at = onMs - (roll?.ms ?? 0);
      const struck = clock.toTicks(at);
      if (gap >= STOP_FROM) {
        // detached: the lungs stop, then push again behind the tongue, which lets go with a 'd'
        add({
          tag: 'articulation',
          date: clock.toTicks(before.keyOffMs),
          type: 'stop',
          durationMs: Math.round(Math.max(STOP_LEAST, gap - D_PRESS)),
        });
        add({
          tag: 'consonant',
          date: struck,
          sound: 'd',
          durationMs: Math.round(Math.min(gap, D_CLOSURE)),
        });
        if (leap) breakMs = Math.round(gap);
      } else if (leap) {
        // too wide to slide: the voice breaks before the note
        breakMs = breakBefore();
      } else if (gap > LEGATO_WITHIN || same) {
        const dur = Math.max(70, gap);
        const x = Math.max(0, gap - LEGATO_WITHIN) / (STOP_FROM - LEGATO_WITHIN);
        let depth = 0.55 - 0.4 * x;
        if (same) depth = Math.min(depth, 0.35);
        add({
          tag: 'articulation',
          date: clock.toTicks(at - dur),
          type: 'pulse',
          depth: fixed(depth, 2),
          durationMs: Math.round(dur),
        });
        if (!roll) add({ tag: 'consonant', date: struck, sound: 'n', durationMs: N_CLOSURE });
      } else if (gap < -SLUR_FROM && !roll) glideMs = Math.round(clip(-gap * 0.5, 30, 120));
    }
    add({
      tag: 'pitch',
      date,
      id: n.id,
      note: n.note,
      pitch: n.pitch,
      ...(roll === undefined ? {} : { roll }),
      ...(glideMs === undefined ? {} : { glideMs }),
      ...(breakMs === undefined ? {} : { breakMs }),
    });

    if (v.breathBefore || k === 0)
      add({
        tag: 'pressure',
        date: clock.toTicks(onMs),
        factor: 1,
        from: 0.5,
        transitionMs: Math.round(Math.min(400, 0.6 * (offMs - onMs))),
      });
    const next = k + 1 < voice.length ? voice[k + 1] : undefined;
    if (!next || next.breathBefore) {
      // the phrase lets go: the effort falls, the pitch drops a little
      const release = Math.max(onMs + 0.5 * (offMs - onMs), offMs - style.releaseS * 1000);
      add({
        tag: 'pressure',
        date: clock.toTicks(release),
        factor: 0.45,
        transitionMs: Math.round(offMs - release),
      });
      add({
        tag: 'inflection',
        date: clock.toTicks(release),
        type: 'fall',
        depthSt: -Math.round(random.uniform(0.3, 0.8) * 100) / 100,
        durationMs: Math.round(offMs - release),
      });
      add({ tag: 'pressure', date: clock.toTicks(offMs), factor: 0, transitionMs: 40 });
    }
  });

  // where the inner voice is heard
  if (presence)
    for (const s of surfacings(presence))
      add({
        tag: 'surface',
        date: clock.toTicks(s.from),
        durationMs: Math.round(s.to - s.from),
        peak: fixed(s.peak, 2),
      });

  // voiceless air, as strong as the dynamics there
  for (const a of air) {
    const depth = clip((level(clock.toMs(a.start) / 1000) - 30) / 15, 0.4, 1.2);
    add({ tag: 'air', date: a.start, durationTicks: a.end - a.start, depth: fixed(depth, 2) });
  }
  // by date; Array.prototype.sort is stable, so events at one date keep the order they were made in
  return events.sort((a, b) => a.date - b.date);
}

/** The events of one kind. */
export function eventsOf<T extends VocalEvent['tag']>(
  events: readonly VocalEvent[],
  tag: T,
): VocalEventOf<T>[] {
  return events.filter((e): e is VocalEventOf<T> => e.tag === tag);
}

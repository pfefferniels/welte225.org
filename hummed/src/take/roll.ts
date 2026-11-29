// The roll as MPM Desk's alignment has it: the recorded notes (../mpm/transcription.mei) with the
// score positions of the notes they play (../mpm/score.msm), its pedalling, chords and bars.
import { groupBy } from '../shared/math.ts';
import type { Midi, Seconds, Ticks } from '../shared/units.ts';

export interface RollNote {
  /** The written note's `xml:id` (the repeat's notes end in `-rend2`). */
  readonly id: string;
  readonly pitch: Midi;
  /** The written note's position and length. */
  readonly date: Ticks;
  readonly duration: Ticks;
  /** When the roll plays it, in seconds from its first note. */
  readonly onset: Seconds;
  readonly end: Seconds;
  readonly velocity: Midi;
}

/** A pedal held from `onset` to `end`. */
export interface Press {
  readonly kind: 'sustain' | 'soft';
  readonly onset: Seconds;
  readonly end: Seconds;
}

/** The notes written at one date, in the order they sound. */
export interface Chord {
  readonly date: Ticks;
  readonly notes: readonly RollNote[];
  /** When its first and its last note sound. */
  readonly first: Seconds;
  readonly last: Seconds;
  /**
   * The velocity the dynamics are fitted to: the mean of its notes, or for a spread chord the
   * loudest, as MPM Desk leaves the way up to it to the spread's dynamics gradient.
   */
  readonly velocity: number;
}

export interface Bar {
  /** Counted from 1 through the piece as played, the repeat written out; an upbeat is bar 0. */
  readonly number: number;
  readonly date: Ticks;
  readonly length: Ticks;
}

export interface Roll {
  readonly notes: readonly RollNote[];
  readonly chords: readonly Chord[];
  readonly presses: readonly Press[];
  readonly bars: readonly Bar[];
  readonly end: Ticks;
}

export class RollError extends Error {
  override name = 'RollError';
}

export const TICKS_PER_QUARTER = 720;
/** A chord whose first and last notes sound at least this far apart is spread. */
export const SPREAD: Seconds = 0.03;

const attribute = (tag: string, name: string): string | null =>
  new RegExp(`(?:^|\\s)${name.replace('.', '\\.')}="([^"]*)"`).exec(tag)?.[1] ?? null;
const numberOf = (tag: string, name: string): number => Number(attribute(tag, name) ?? NaN);

/** The recording `source` of the roll (the first if it is not found), against the score. */
export function readRoll(mei: string, msm: string, source?: string): Roll {
  const written = new Map<string, { pitch: Midi; date: Ticks; duration: Ticks }>();
  for (const [tag] of msm.matchAll(/<note\b[^>]*>/g)) {
    const id = attribute(tag, 'xml:id');
    if (id)
      written.set(id, {
        pitch: numberOf(tag, 'midi.pitch'),
        date: numberOf(tag, 'date'),
        duration: numberOf(tag, 'duration'),
      });
  }
  if (written.size === 0) throw new RollError('the score has no notes');

  const recordings = [...mei.matchAll(/<recording\b([^>]*)>([\s\S]*?)<\/recording>/g)];
  const recording = recordings.find((r) => attribute(r[1], 'source') === source) ?? recordings.at(0);
  if (!recording) throw new RollError('the transcription has no recording');
  const sounded: { id: string | null; kind: string | null; at: number; ms: number; velocity: number }[] = [];
  for (const [, tag, body] of recording[2].matchAll(/<when\b([^>]*)>([\s\S]*?)<\/when>/g)) {
    const ext = (type: string): number =>
      parseFloat(new RegExp(`<extData type="${type}">([^<]*)<`).exec(body)?.[1] ?? 'NaN');
    sounded.push({
      id: attribute(tag, 'data')?.replace(/^#/, '') ?? null,
      kind: attribute(tag, 'type'),
      at: parseFloat(attribute(tag, 'absolute') ?? 'NaN'),
      ms: ext('duration'),
      velocity: ext('velocity'),
    });
  }
  const first = Math.min(...sounded.filter((s) => s.id !== null).map((s) => s.at));
  const notes: RollNote[] = [];
  const presses: Press[] = [];
  for (const s of sounded) {
    const onset = (s.at - first) / 1000;
    const end = onset + s.ms / 1000;
    if (s.id === null) {
      if (s.kind === 'sustain' || s.kind === 'soft') presses.push({ kind: s.kind, onset, end });
      continue;
    }
    const note = written.get(s.id);
    if (!note || !Number.isFinite(onset) || !Number.isFinite(end)) continue;
    notes.push({ id: s.id, ...note, onset, end, velocity: s.velocity });
  }
  if (notes.length === 0) throw new RollError('no recorded note is aligned with the score');
  notes.sort((a, b) => a.onset - b.onset);

  const chords = chordsOf(notes);

  // bars by the time signatures; a first bar shorter than the next is an upbeat, bar 0
  const signatures = [...msm.matchAll(/<timeSignature\b[^>]*\/>/g)]
    .map(([tag]) => ({
      date: numberOf(tag, 'date'),
      length: (numberOf(tag, 'numerator') * 4 * TICKS_PER_QUARTER) / numberOf(tag, 'denominator'),
    }))
    .filter((t) => t.length > 0)
    .sort((x, y) => x.date - y.date);
  if (signatures.length === 0) signatures.push({ date: 0, length: 4 * TICKS_PER_QUARTER });
  const end = Math.max(...[...written.values()].map((n) => n.date + n.duration));
  const bars: Bar[] = [];
  const upbeat = signatures.length > 1 && signatures[1].date - signatures[0].date < signatures[1].length;
  for (let date = signatures[0].date; date < end;) {
    const signature = signatures.findLast((t) => t.date <= date) ?? signatures[0];
    const next = signatures.find((t) => t.date > date);
    const length = Math.min(signature.length, (next?.date ?? Infinity) - date);
    bars.push({ number: bars.length + (upbeat ? 0 : 1), date, length });
    date += length;
  }
  return { notes, chords, presses, bars, end };
}

/** The notes grouped by date into chords, in score order. */
function chordsOf(notes: readonly RollNote[]): Chord[] {
  return [...groupBy(notes, (n) => n.date)]
    .map(([date, members]): Chord => ({
      date,
      notes: members,
      first: members[0].onset,
      last: members[members.length - 1].onset,
      velocity:
        members[members.length - 1].onset - members[0].onset >= SPREAD
          ? Math.max(...members.map((n) => n.velocity))
          : members.reduce((sum, n) => sum + n.velocity, 0) / members.length,
    }))
    .sort((a, b) => a.date - b.date);
}

/** A call of the reconstruction (MPM Desk's work.json); `Modify` calls correct the recording. */
export interface Correction {
  readonly name: string;
  readonly options: {
    readonly aspect?: string;
    readonly scope?: unknown;
    readonly from?: number;
    readonly to?: number;
    readonly noteIDs?: readonly string[];
    readonly pedalIDs?: readonly string[];
    readonly points?: readonly (readonly [number, number])[];
    readonly change?: number;
  };
}

/**
 * The roll with the reconstruction's velocity corrections applied, as MPM Desk applies them before
 * fitting, so that a take is read on the scale the dynamics are fitted on. A `Modify` with `points`
 * maps velocities piecewise linearly (extrapolated beyond the outer points); one with a `change`
 * shifts them. All mappings run before all shifts. Each applies to the notes it names, else to a
 * date range, else to every note. Only global note corrections are applied: pedal corrections
 * name `pedalIDs`, and the take keeps the roll's pedalling.
 */
export function withCorrections(roll: Roll, calls: readonly Correction[]): Roll {
  const velocities = calls.filter(
    (c) =>
      c.name === 'Modify' &&
      c.options.aspect === 'velocity' &&
      c.options.scope === 'global' &&
      !c.options.pedalIDs,
  );
  const selects = ({ noteIDs, from, to }: Correction['options'], note: RollNote): boolean =>
    noteIDs
      ? noteIDs.includes(note.id)
      : from !== undefined && to !== undefined
        ? note.date >= from && note.date <= to
        : true;
  let notes = roll.notes;
  const correct = (options: Correction['options'], velocity: (recorded: number) => number): void => {
    notes = notes.map((n) =>
      selects(options, n) ? { ...n, velocity: Math.max(0, velocity(n.velocity)) } : n,
    );
  };
  for (const { options } of velocities) {
    const { points } = options;
    if (points && points.length >= 2) correct(options, (v) => piecewiseLinear(points, v));
  }
  for (const { options } of velocities)
    if (!options.points) correct(options, (v) => v + (options.change ?? 0));
  return { ...roll, notes, chords: chordsOf(notes) };
}

/** The line through `points` (sorted by x) at `x`, extended beyond the outer points. */
function piecewiseLinear(points: readonly (readonly [number, number])[], x: number): number {
  let k = 1;
  while (k < points.length - 1 && x > points[k][0]) k++;
  const [x0, y0] = points[k - 1];
  const [x1, y1] = points[k];
  return y0 + ((x - x0) * (y1 - y0)) / (x1 - x0);
}

/**
 * When the roll is at a score position: linear between the chords' first notes, extrapolated from
 * the nearest two beyond the ends.
 */
export function timeAt(roll: Roll, date: Ticks): Seconds {
  const c = roll.chords;
  let i = 0;
  while (i + 2 < c.length && c[i + 1].date <= date) i++;
  const a = c[i];
  const b = c[i + 1];
  return a.first + ((date - a.date) / (b.date - a.date)) * (b.first - a.first);
}

/** The score position the roll is at at a time: the inverse of `timeAt`. */
export function dateAt(roll: Roll, time: Seconds): Ticks {
  const c = roll.chords;
  let i = 0;
  while (i + 2 < c.length && c[i + 1].first <= time) i++;
  const a = c[i];
  const b = c[i + 1];
  if (b.first === a.first) return a.date;
  return a.date + ((time - a.first) / (b.first - a.first)) * (b.date - a.date);
}

/** A stretch of whole bars, `firstBar` to `lastBar` (counted from 1), and its score range. */
export interface Section {
  readonly firstBar: number;
  readonly lastBar: number;
  readonly from: Ticks;
  readonly to: Ticks;
}

export function sectionOf(roll: Roll, firstBar: number, lastBar: number): Section {
  const first = roll.bars.find((b) => b.number === firstBar);
  const last = roll.bars.find((b) => b.number === lastBar);
  if (!first || !last || lastBar < firstBar) throw new RollError(`no bars ${firstBar} to ${lastBar}`);
  // an upbeat belongs to bar 1
  const upbeat = roll.bars.find((b) => b.number === 0);
  return {
    firstBar,
    lastBar,
    from: firstBar === 1 && upbeat ? upbeat.date : first.date,
    to: last.date + last.length,
  };
}

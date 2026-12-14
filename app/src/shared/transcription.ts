// The transcription read as a roll, as MPM Desk's alignment has it: the recorded notes
// (../mpm/transcription.mei) with the score positions of the notes they play (../mpm/score.msm),
// its pedalling, chords and bars, and the reconstruction's choices between its takes and its
// corrections of it.
import { groupBy } from './math.ts';
import { attribute, extData } from './parse.ts';
import { QUARTER, type Midi, type Seconds, type Ticks } from './units.ts';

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

/** A chord whose first and last notes sound at least this far apart is spread. */
export const SPREAD: Seconds = 0.03;

/** An attribute as a number; NaN where it has none. */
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
    sounded.push({
      id: attribute(tag, 'data')?.replace(/^#/, '') ?? null,
      kind: attribute(tag, 'type'),
      at: parseFloat(attribute(tag, 'absolute') ?? 'NaN'),
      ms: extData(body, 'duration'),
      velocity: extData(body, 'velocity'),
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
      length: (numberOf(tag, 'numerator') * 4 * QUARTER) / numberOf(tag, 'denominator'),
    }))
    .filter((t) => t.length > 0)
    .sort((x, y) => x.date - y.date);
  if (signatures.length === 0) signatures.push({ date: 0, length: 4 * QUARTER });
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

/**
 * A call of the reconstruction (MPM Desk's work.json); `MakeChoice` calls choose between the takes,
 * `Modify` calls correct the recording.
 */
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
    /** The take a choice prefers; or, naming none, the take of each aspect (`velocity`, `timing`). */
    readonly prefer?: string;
    readonly velocity?: unknown;
    readonly timing?: unknown;
  };
}

/** What of a take's reading of a note a choice takes: how loud, or when and how long. */
type Aspect = 'velocity' | 'timing';

/** The takes a note's velocity and its timing are taken from, by id; null where no choice says. */
export interface Taken {
  readonly velocity: string | null;
  readonly timing: string | null;
}

/** A take as a choice or a recording names it, without the `#`. */
const bare = (take: unknown): string | undefined =>
  typeof take === 'string' ? take.replace(/^#/, '') : undefined;

/** Whether a choice is about a stretch of the score or some of its notes, not the whole piece. */
const isScoped = ({ from, noteIDs }: Correction['options']): boolean =>
  from !== undefined || noteIDs !== undefined;

/** The take a choice takes each aspect from, where it takes it at all; the pedalling is not read here. */
function takesOf(options: Correction['options']): Readonly<Partial<Record<Aspect, string | undefined>>> {
  const prefer = bare(options.prefer);
  if (prefer === undefined) return { velocity: bare(options.velocity), timing: bare(options.timing) };
  if (options.aspect === undefined) return { velocity: prefer, timing: prefer };
  if (options.aspect === 'velocity') return { velocity: prefer };
  return options.aspect === 'timing' ? { timing: prefer } : {};
}

/**
 * The order MPM Desk's `MakeChoice` calls run in: those about a stretch or some notes before those
 * of the whole piece, and of each, a choice of one aspect before one of all of them; of the whole
 * piece, a choice of the velocity or the pedalling before one of the timing.
 */
function precedence(options: Correction['options']): number {
  const { aspect } = options;
  if (isScoped(options)) return aspect === undefined ? 1 : 0;
  if (aspect === 'velocity' || aspect === 'pedalling') return 2;
  return aspect === 'timing' ? 3 : 4;
}

/** The reconstruction's choices of take, in the order they run. */
const choicesIn = (calls: readonly Correction[]) =>
  calls
    .filter(({ name }) => name === 'MakeChoice')
    .map(({ options }) => ({ options, takes: takesOf(options) }))
    .sort((a, b) => precedence(a.options) - precedence(b.options));

/**
 * The reconstruction's choice of the timing of the whole piece, which says the take the whole piece
 * is read from; undefined where it makes none.
 */
export const wholeChoice = <Call extends Correction>(calls: readonly Call[]): Call | undefined =>
  calls
    .filter(({ name, options }) => name === 'MakeChoice' && !isScoped(options))
    .sort((a, b) => precedence(a.options) - precedence(b.options))
    .find(({ options }) => takesOf(options).timing !== undefined);

/** The take the reconstruction reads the whole piece from; undefined where no choice names one. */
export const wholeTake = (calls: readonly Correction[]): string | undefined => {
  const choice = wholeChoice(calls);
  return choice && takesOf(choice.options).timing;
};

/**
 * Which take a note's velocity and its timing are taken from, as MPM Desk's `MakeChoice` calls take
 * them: a choice reaches the notes it names, else those dated within its stretch (both ends
 * inclusive), else every note; it takes the velocity, the timing, or with no `aspect` both, from the
 * take it prefers. Of the choices that reach a note, the first to run whose take plays it decides
 * each aspect; `reads` says whether a take plays the note. A grace note, which the score gives no
 * date, is reached by the choices of the whole piece alone (MPM Desk reaches it by its principal
 * too). Where no choice of the velocity decides, the note is as loud as the take of its timing has it.
 */
export function chooserOf(
  calls: readonly Correction[],
): (note: { readonly id: string; readonly date: Ticks | null }, reads: (take: string) => boolean) => Taken {
  const choices = choicesIn(calls);
  const reaches = ({ noteIDs, from, to }: Correction['options'], id: string, date: Ticks | null): boolean =>
    noteIDs
      ? noteIDs.includes(id)
      : from !== undefined && to !== undefined
        ? date !== null && date >= from && date <= to
        : true;
  return ({ id, date }, reads) => {
    const first = (aspect: Aspect): string | null =>
      choices
        .filter(({ options }) => reaches(options, id, date))
        .map(({ takes }) => takes[aspect])
        .find((take) => take !== undefined && reads(take)) ?? null;
    const timing = first('timing');
    return { velocity: first('velocity') ?? timing, timing };
  };
}

/**
 * The roll as the reconstruction's choices of take read it: as the take of the whole piece plays it,
 * but where a choice over a stretch or of some notes takes a note's velocity or its timing from
 * another take, as that one does. Each take's times run from its own first note.
 */
export function readChosen(mei: string, msm: string, calls: readonly Correction[]): Roll {
  const sources = [...mei.matchAll(/<recording\b([^>]*)>/g)].map(([, tag]) => attribute(tag, 'source') ?? '');
  const whole = wholeTake(calls);
  const own = sources.find((source) => bare(source) === whole) ?? sources.at(0);
  const roll = readRoll(mei, msm, own);
  const others = new Map(
    sources
      .filter((source) => source !== own)
      .map((source) => [bare(source), new Map(readRoll(mei, msm, source).notes.map((n) => [n.id, n]))]),
  );
  const choose = chooserOf(calls);
  const notes = roll.notes.map((note): RollNote => {
    const theirs = (take: string | null): RollNote | undefined =>
      take === null || take === bare(own) ? note : others.get(take)?.get(note.id);
    const { velocity, timing } = choose(note, (take) => theirs(take) !== undefined);
    const timed = theirs(timing) ?? note;
    return { ...timed, velocity: (theirs(velocity) ?? timed).velocity };
  });
  notes.sort((a, b) => a.onset - b.onset);
  return { ...roll, notes, chords: chordsOf(notes) };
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

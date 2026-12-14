// What the reconstruction changed in what the roll was read as, before anything was fitted: the
// work file's choices between the takes, its corrections of the presses, and its `Modify` calls on
// the velocities, each of which either maps them onto another scale (it states `points`) or shifts
// some by a `change`. They are read as the site's reader applies them (shared/transcription.ts,
// `withCorrections`): every mapping before every shift, and only to the notes of the score, not to
// the grace notes, which have no date.
import { isObject, number, string, strings, type Json } from '../../shared/parse.ts';
import { chooserOf, wholeChoice, wholeTake } from '../../shared/transcription.ts';
import type { Ticks } from '../../shared/units.ts';
import type {
  Corrections,
  Mapping,
  PedalCorrection,
  PedallingChoice,
  Reach,
  Shift,
  TravelPoint,
} from './types.ts';

/** A note of the score that the base text has a reading of. */
export interface Read {
  readonly id: string;
  readonly date: Ticks;
}

/** The calls of a work file, each with its id, its name and its options. */
function callsOf(work: unknown): { id: string; name: string; options: Json }[] {
  const calls = isObject(work) && Array.isArray(work['provenance']) ? work['provenance'] : [];
  return (calls as readonly unknown[]).flatMap((call) => {
    if (!isObject(call)) return [];
    const id = string(call['id']);
    const name = string(call['name']);
    return id !== null && name !== null
      ? [{ id, name, options: isObject(call['options']) ? call['options'] : {} }]
      : [];
  });
}

/** Where a correction holds: for the notes it names, over a stretch, or, naming neither, everywhere. */
function reachOf(options: Json): Reach {
  const ids = strings(options['noteIDs']);
  if (ids) return { kind: 'named', ids };
  const from = number(options['from']);
  const to = number(options['to']);
  return from !== null && to !== null ? { kind: 'stretch', from, to } : { kind: 'piece' };
}

/** Whether a `Modify` is a global correction of the velocities, which the page reads. */
const ofVelocities = (options: Json): boolean =>
  options['aspect'] === 'velocity' && options['scope'] === 'global' && !('pedalIDs' in options);

/**
 * The ids of a work file's corrections of the source: its choices between the takes, its
 * corrections of the pedals' lines, and its `Modify` calls on the velocities.
 */
export const correctionsIn = (work: unknown): Set<string> =>
  new Set(
    callsOf(work).flatMap(({ id, name, options }) =>
      name === 'MakeChoice' || name === 'CorrectPedal' || (name === 'Modify' && ofVelocities(options))
        ? [id]
        : [],
    ),
  );

/**
 * A work file's corrections of the velocities, by their ids: whether each maps them onto another
 * scale (it states `points`) or shifts some.
 */
export const velocitiesIn = (work: unknown): Map<string, 'mapping' | 'shift'> =>
  new Map(
    callsOf(work).flatMap(({ id, name, options }): [string, 'mapping' | 'shift'][] =>
      name === 'Modify' && ofVelocities(options)
        ? [[id, Array.isArray(options['points']) ? 'mapping' : 'shift']]
        : [],
    ),
  );

const reaches = (reach: Reach, note: Read): boolean =>
  reach.kind === 'named'
    ? reach.ids.includes(note.id)
    : reach.kind === 'stretch'
      ? note.date >= reach.from && note.date <= reach.to
      : true;

/** The line through a mapping's points: straight between them, and on beyond the outermost. */
export function mapped(points: readonly (readonly [number, number])[], value: number): number {
  if (points.length < 2) return value;
  let k = 1;
  while (k < points.length - 1 && value > points[k][0]) k++;
  const [x0, y0] = points[k - 1];
  const [x1, y1] = points[k];
  return y0 + ((value - x0) * (y1 - y0)) / (x1 - x0);
}

/**
 * The work file's `MakeChoice` of the whole piece: the take preferred where the takes differ, but
 * where a choice over a stretch or of some notes takes another's (shared/transcription.ts).
 */
function choiceOf(work: unknown): Corrections['choice'] {
  const choice = wholeChoice(callsOf(work));
  const prefer = choice && wholeTake([choice]);
  return choice && prefer !== undefined ? { call: choice.id, prefer } : null;
}

/**
 * The take a `MakeChoice` takes the pedalling from: the one it names for the pedalling, or the one
 * it prefers where it takes the pedalling alone.
 */
const pedallingTake = (options: Json): string | null =>
  options['aspect'] === 'pedalling' ? string(options['prefer']) : string(options['pedalling']);

/** The work file's choices of the pedalling over a stretch: a `MakeChoice` with a range and a take for it. */
function pedallingOf(work: unknown): PedallingChoice[] {
  return callsOf(work).flatMap(({ id, name, options }) => {
    const [from, to, take] = [number(options['from']), number(options['to']), pedallingTake(options)];
    if (name !== 'MakeChoice' || from === null || to === null || take === null) return [];
    const named = (strings(options['pedals']) ?? ['sustain', 'soft']).filter(
      (kind): kind is 'sustain' | 'soft' => kind === 'sustain' || kind === 'soft',
    );
    return [{ call: id, from, to, take: take.replace(/^#/, ''), pedals: named }];
  });
}

/** A line as the work file has it: the pedal's positions from where the press goes down; null if none is. */
function travelOf(value: unknown): TravelPoint[] | null {
  if (!Array.isArray(value)) return null;
  const points = (value as readonly unknown[]).flatMap((point) => {
    if (!isObject(point)) return [];
    const [ms, position] = [number(point['ms']), number(point['position'])];
    return ms !== null && position !== null ? [{ ms, position }] : [];
  });
  return points.length === value.length && points.length > 0 ? points : null;
}

/** The work file's corrections of the presses (`CorrectPedal`), in its order. */
function pedalCorrectionsOf(work: unknown): PedalCorrection[] {
  return callsOf(work).flatMap(({ id: call, name, options }): PedalCorrection[] => {
    const pedal = string(options['pedal']);
    if (name !== 'CorrectPedal' || pedal === null) return [];
    if (options['remove'] === true) return [{ call, pedal, kind: 'removed' }];
    const travel = travelOf(options['travel']);
    if (travel === null) return [];
    const [type, onset] = [string(options['type']), number(options['onsetMs'])];
    if (onset === null) return [{ call, pedal, kind: 'redrawn', travel }];
    if (type !== 'sustain' && type !== 'soft') return [];
    const take = string(options['source'])?.replace(/^#/, '') ?? null;
    return [{ call, pedal, kind: 'added', type, onset, take, travel }];
  });
}

/** Which takes the base text takes a note's reading and its velocity from, by their places. */
export interface Taking {
  readonly timing: number;
  readonly velocity: number;
}

/**
 * Which takes the base text takes a note from, by their places in `takes`: as the work file's
 * choices of take take its timing and its velocity (shared/transcription.ts), else the reading of
 * the take preferred, else of the first that plays it; and its velocity where no choice takes it,
 * from the take its timing is from. Null where no take plays the note.
 */
export function takingOf(
  work: unknown,
  takes: readonly { readonly id: string }[],
  preferred: number,
): (
  note: { readonly id: string; readonly date: Ticks | null },
  readings: readonly unknown[],
) => Taking | null {
  const choose = chooserOf(callsOf(work));
  const placeOf = (take: string): number => takes.findIndex(({ id }) => id === take);
  return (note, readings) => {
    const plays = (take: number): boolean =>
      take >= 0 && readings[take] !== null && readings[take] !== undefined;
    const fallback = plays(preferred) ? preferred : readings.findIndex((_, take) => plays(take));
    if (fallback < 0) return null;
    const taken = choose(note, (take) => plays(placeOf(take)));
    const timing = taken.timing === null ? fallback : placeOf(taken.timing);
    return { timing, velocity: taken.velocity === null ? timing : placeOf(taken.velocity) };
  };
}

/** The index of the take the reconstruction prefers: the one its choice names, else the first. */
export const preferredAmong = (takes: readonly { readonly id: string }[], work: unknown): number =>
  Math.max(
    0,
    takes.findIndex((take) => take.id === choiceOf(work)?.prefer),
  );

/**
 * The corrections of a work file over the notes the base text reads (in the score's order). Only
 * global corrections of the velocities are read.
 */
export function readCorrections(work: unknown, notes: readonly Read[]): Corrections {
  const mappings: Mapping[] = [];
  const shifts: Shift[] = [];
  for (const { id, name, options } of callsOf(work)) {
    if (name !== 'Modify' || !ofVelocities(options)) continue;
    const reach = reachOf(options);
    const reached = notes.filter((note) => reaches(reach, note)).map((note) => note.id);
    const points = Array.isArray(options['points'])
      ? (options['points'] as readonly unknown[]).flatMap((point): [number, number][] => {
          const [x, y] = Array.isArray(point) ? (point as readonly unknown[]).map(number) : [];
          return typeof x === 'number' && typeof y === 'number' ? [[x, y]] : [];
        })
      : null;
    if (points) mappings.push({ call: id, points, reach, notes: reached });
    else shifts.push({ call: id, change: number(options['change']) ?? 0, reach, notes: reached });
  }
  return {
    choice: choiceOf(work),
    pedalling: pedallingOf(work),
    pedals: pedalCorrectionsOf(work),
    mappings,
    shifts,
  };
}

/** A velocity on its way through the corrections. */
export interface Corrected {
  readonly mapped: number;
  readonly corrected: number;
  /** The calls that reached the note, in the order they apply. */
  readonly calls: readonly string[];
}

/** What the corrections make of a note's velocity as the roll was read; never less than nothing. */
export function correctorOf(corrections: Corrections): (id: string, read: number) => Corrected {
  const mappings = corrections.mappings.map((mapping) => ({ ...mapping, reached: new Set(mapping.notes) }));
  const shifts = corrections.shifts.map((shift) => ({ ...shift, reached: new Set(shift.notes) }));
  return (id, read) => {
    const calls: string[] = [];
    let velocity = read;
    for (const mapping of mappings) {
      if (!mapping.reached.has(id) || mapping.points.length < 2) continue;
      velocity = Math.max(0, mapped(mapping.points, velocity));
      calls.push(mapping.call);
    }
    const afterMapping = velocity;
    for (const shift of shifts) {
      if (!shift.reached.has(id)) continue;
      velocity = Math.max(0, velocity + shift.change);
      calls.push(shift.call);
    }
    return { mapped: afterMapping, corrected: velocity, calls };
  };
}

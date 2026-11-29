// What the reconstruction changed in what the roll was read as, before anything was fitted: the
// calls of the work file (../mpm/work.json) that choose between the takes and correct the base
// text. A `Modify` of the velocities either maps them onto another scale (it states `points`) or
// shifts some by so many steps (it states a `change`); a `CorrectPedal` redraws, adds or removes a
// press. They are read as the site's reader applies them (take/roll.ts, `withCorrections`): every
// mapping before every shift, and to the notes of the score, not to the grace notes, to which the
// score gives no date.
import type { Ticks } from '../../shared/units.ts';
import type { Corrections, Mapping, PedalCorrection, Reach, Shift } from './types.ts';

/** A note of the score that the base text has a reading of. */
export interface Read {
  readonly id: string;
  readonly date: Ticks;
}

type Json = Readonly<Record<string, unknown>>;
const isObject = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
const number = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const string = (x: unknown): string | null => (typeof x === 'string' ? x : null);
const strings = (x: unknown): string[] | null =>
  Array.isArray(x) ? (x as readonly unknown[]).filter((id): id is string => typeof id === 'string') : null;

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

/** The work file's `MakeChoice`: the take preferred where the takes differ. */
export function choiceOf(work: unknown): Corrections['choice'] {
  for (const { id, name, options } of callsOf(work)) {
    const prefer = string(options['prefer']);
    if (name === 'MakeChoice' && prefer !== null) return { call: id, prefer: prefer.replace(/^#/, '') };
  }
  return null;
}

/** The place among the takes of the one the reconstruction prefers: the one its choice names, the first if it names none. */
export const preferredAmong = (takes: readonly { readonly id: string }[], work: unknown): number =>
  Math.max(
    0,
    takes.findIndex((take) => take.id === choiceOf(work)?.prefer),
  );

/** The work file's `AlignSource` calls, by the take each aligned. */
export function alignmentsOf(
  work: unknown,
): Map<string, { call: string; resp: string | null; certainty: string | null }> {
  const aligned = new Map<string, { call: string; resp: string | null; certainty: string | null }>();
  for (const { id, name, options } of callsOf(work)) {
    const source = string(options['source']);
    if (name === 'AlignSource' && source !== null)
      aligned.set(source.replace(/^#/, ''), {
        call: id,
        resp: string(options['resp']),
        certainty: string(options['certainty']),
      });
  }
  return aligned;
}

/**
 * The corrections of a work file, over the notes the base text reads (in the score's order). A
 * correction of something else than the velocities of the whole piece's notes (another aspect,
 * another scope) is listed as unread, and nothing here applies it.
 */
export function readCorrections(work: unknown, notes: readonly Read[]): Corrections {
  const mappings: Mapping[] = [];
  const shifts: Shift[] = [];
  const pedals: PedalCorrection[] = [];
  const unread: string[] = [];
  for (const { id, name, options } of callsOf(work)) {
    if (name === 'CorrectPedal') {
      pedals.push({
        call: id,
        pedal: string(options['pedal']) ?? '',
        what: 'remove' in options ? 'removed' : 'onsetMs' in options ? 'added' : 'redrawn',
      });
      continue;
    }
    // until November 2026 a mapping was a call of its own name
    if (name !== 'Modify' && name !== 'Expand') continue;
    if (options['aspect'] !== 'velocity' || options['scope'] !== 'global' || 'pedalIDs' in options) {
      unread.push(id);
      continue;
    }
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
  return { choice: choiceOf(work), mappings, shifts, pedals, unread };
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

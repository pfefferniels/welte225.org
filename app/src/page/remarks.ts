// The ideas as remarks: what was said of the playing, each about a place in the score, with the
// calls of the reconstruction it is about. In the work file a remark is a step of its own, MPM
// Desk's `Describe`, which changes nothing and names its calls: those its steps resolved to, which
// it owns, and those made by hand it points to. A remark that names corrections alone is no idea
// but what is said of them: the corrections' texts.
import { attribute, isObject, strings } from '../shared/parse.ts';
import type { Ticks } from '../shared/units.ts';

/** What a remark is about: the whole piece, a passage, some notes, or a direction from a note to another. */
export type AboutKind = 'piece' | 'span' | 'notes' | 'box' | 'arrow';

export interface About {
  readonly kind: AboutKind;
  /** The stretch of the score, `to` exclusive. */
  readonly from: Ticks;
  readonly to: Ticks;
  /** The notes it names: those of a set, the two ends of an arrow; none for a passage. */
  readonly notes: readonly string[];
}

export interface Remark {
  readonly id: string;
  readonly text: string;
  readonly about: About;
  /** The ids of the calls it is about: those its steps resolved to, then those made by hand it points to. */
  readonly calls: readonly string[];
}

/** A remark as a work file holds it. */
export interface DescribeStep {
  readonly id: string;
  readonly name: 'Describe';
  readonly options: {
    readonly text: string;
    /** Where it is; none for one made of late, a passage as far as its calls reach (its `range`). */
    readonly about?: About;
    /** Who turned the words into calls; null where the calls were made by hand. */
    readonly model: string | null;
    /** When the remark was made (ISO 8601); null where the file does not say. */
    readonly date: string | null;
    readonly steps: readonly { readonly name: string; readonly options: unknown }[];
    /** The calls its steps resolved to, which it owns. */
    readonly calls: readonly string[];
    /** The calls made by hand it is about, which it does not own. */
    readonly pointsTo?: readonly string[];
  };
}

const KINDS: readonly string[] = ['piece', 'span', 'notes', 'box', 'arrow'] satisfies readonly AboutKind[];

/**
 * The remarks of a work file: its `Describe` steps in order, leaving out those that say nothing or
 * are of no place. One that says no place is about a passage, as far as its calls reach.
 */
export function readRemarks(work: unknown): Remark[] {
  const steps = isObject(work) && Array.isArray(work['provenance']) ? (work['provenance'] as unknown[]) : [];
  return steps.flatMap((step): Remark[] => {
    if (!isObject(step) || step['name'] !== 'Describe' || typeof step['id'] !== 'string') return [];
    const options = step['options'];
    if (!isObject(options) || typeof options['text'] !== 'string' || !options['text'].trim()) return [];
    // an idea made in MPM Desk of late says no place: a passage, as far as its calls reach
    const range = step['range'];
    const about =
      options['about'] ?? (isObject(range) ? { kind: 'span', from: range['from'], to: range['to'] } : null);
    if (!isObject(about)) return [];
    const { kind, from } = about;
    const to = about['to'] === null && typeof from === 'number' ? from + 1 : about['to'];
    if (typeof kind !== 'string' || !KINDS.includes(kind)) return [];
    if (typeof from !== 'number' || typeof to !== 'number' || !Number.isFinite(from) || !Number.isFinite(to))
      return [];
    return [
      {
        id: step['id'],
        text: options['text'],
        about: { kind: kind as AboutKind, from, to, notes: strings(about['notes']) ?? [] },
        calls: [...new Set([...(strings(options['calls']) ?? []), ...(strings(options['pointsTo']) ?? [])])],
      },
    ];
  });
}

/** The remarks the page shows: the ideas, and the corrections' texts. */
export interface Remarked {
  readonly ideas: readonly Remark[];
  readonly corrections: readonly Remark[];
}

/**
 * The work file's remarks: the ideas, and apart from them the corrections' texts, those every call
 * of which is one of `corrections`.
 */
export function remarksOf(work: unknown, corrections: ReadonlySet<string>): Remarked {
  const correcting = ({ calls }: Remark): boolean =>
    calls.length > 0 && calls.every((call) => corrections.has(call));
  const remarks = readRemarks(work);
  return {
    ideas: remarks.filter((remark) => !correcting(remark)),
    corrections: remarks.filter(correcting),
  };
}

/** Remarks by the calls they name: each call with the first that names it. */
export function byCall(remarks: readonly Remark[]): Map<string, Remark> {
  const named = new Map<string, Remark>();
  for (const remark of remarks)
    for (const call of remark.calls) if (!named.has(call)) named.set(call, remark);
  return named;
}

/**
 * Where an instruction stands in the score: at a moment (an arpeggio, the articulation of notes, from
 * the first to the last it shapes), held from its date until its end, where the next begins (a tempo,
 * a dynamics curve, a rubato, an accentuation), or a press of a pedal, its press and its release timed
 * as played.
 */
export interface Stand {
  readonly kind: 'moment' | 'held' | 'pedal';
  readonly from: Ticks;
  readonly to: Ticks;
}

/** A call of a work file, as far as a remark needs it. */
export interface CallRead {
  /** The xml:ids of what it wrote into the MPM. */
  readonly elements: readonly string[];
  /** Where it stands, for an instruction that says so. */
  readonly stand?: Stand;
}

const MOMENTS: ReadonlySet<string> = new Set(['InsertTemporalSpread', 'InsertArticulation']);

/** Where a call stands, from its name and its range; none for a call that is no instruction or says no place. */
function standOf(name: unknown, range: unknown): Stand | undefined {
  if (typeof name !== 'string' || !name.startsWith('Insert') || !isObject(range)) return undefined;
  const { from, to } = range;
  if (typeof from !== 'number' || !Number.isFinite(from)) return undefined;
  const end = typeof to === 'number' && Number.isFinite(to) ? to : null;
  if (name === 'InsertPedal') return end === null ? undefined : { kind: 'pedal', from, to: end };
  if (MOMENTS.has(name) || end === null || end <= from) return { kind: 'moment', from, to: end ?? from };
  return { kind: 'held', from, to: end };
}

/** The calls of a work file, by their ids. */
export function callsOf(work: unknown): Map<string, CallRead> {
  const steps = isObject(work) && Array.isArray(work['provenance']) ? (work['provenance'] as unknown[]) : [];
  const calls = new Map<string, CallRead>();
  for (const step of steps) {
    if (!isObject(step) || typeof step['id'] !== 'string') continue;
    const stand = standOf(step['name'], step['range']);
    calls.set(step['id'], { elements: strings(step['elements']) ?? [], ...(stand && { stand }) });
  }
  return calls;
}

/**
 * How long a pedal is held at most for it to say where a remark is: two bars. One held longer, the
 * una corda of the first half, is the ground of what is played, not a place in it.
 */
const BACKGROUND: Ticks = 5760;

/**
 * A remark about a passage, or about a direction from a note to another, where its instructions put
 * it: from the first of them to where the last ends, `to` exclusive, in the score's onsets (`dates`,
 * sorted; `end` the piece's). One at a moment takes in the chord there, up to the next onset; a press
 * of a pedal, timed as played, the chords from the onset nearest its press to the one nearest its
 * release: a pedal goes down a little after the chord it catches, or just before, and changes just
 * after the next. A remark about notes or the whole piece, or one none
 * of whose calls says where it stands (but for a pedal held long), stays where the work file has it.
 */
export function placed(
  remark: Remark,
  calls: ReadonlyMap<string, CallRead>,
  dates: readonly Ticks[],
  end: Ticks,
): Remark {
  if (remark.about.kind !== 'span' && remark.about.kind !== 'arrow') return remark;
  const stands = remark.calls
    .flatMap((id) => calls.get(id)?.stand ?? [])
    .filter(({ kind, from, to }) => kind !== 'pedal' || to - from <= BACKGROUND);
  if (stands.length === 0) return remark;
  const next = (date: Ticks): Ticks => dates.find((onset) => onset > date) ?? end;
  const at = (date: Ticks): Ticks => dates.findLast((onset) => onset <= date) ?? date;
  const nearest = (date: Ticks): Ticks =>
    dates.reduce((best, onset) => (Math.abs(onset - date) < Math.abs(best - date) ? onset : best), at(date));
  const stretches = stands.map(({ kind, from, to }): [Ticks, Ticks] => {
    if (kind === 'moment') return [from, next(to)];
    if (kind === 'pedal') return [nearest(from), Math.max(nearest(to), next(nearest(from)))];
    return [from, to];
  });
  const from = Math.min(...stretches.map(([first]) => first));
  const to = Math.max(...stretches.map(([, last]) => last));
  return to > from ? { ...remark, about: { ...remark.about, from, to } } : remark;
}

/** The date of every element of an MPM that has an xml:id and a date, by that id. */
export function elementDates(mpm: string): Map<string, number> {
  const dates = new Map<string, number>();
  for (const [, attributes] of mpm.matchAll(/<[A-Za-z][\w.-]*\b([^>]*)>/g)) {
    const [id, date] = [attribute(attributes, 'xml:id'), Number(attribute(attributes, 'date'))];
    if (id !== null && Number.isFinite(date)) dates.set(id, date);
  }
  return dates;
}

/** The name of every element of an MPM that has an xml:id, by that id. */
export function elementNames(mpm: string): Map<string, string> {
  const names = new Map<string, string>();
  for (const [, name, attributes] of mpm.matchAll(/<([A-Za-z][\w.-]*)\b([^>]*)>/g)) {
    const id = attribute(attributes, 'xml:id');
    if (id !== null) names.set(id, name);
  }
  return names;
}

/** The elements of the MPM that are instructions espressivo can bring out, each governing a dimension of the performance. */
const INSTRUCTIONS: ReadonlySet<string> = new Set([
  'tempo',
  'rubato',
  'dynamics',
  'ornament',
  'articulation',
  'accentuationPattern',
  'movement',
]);

/** What a remark wrote into the MPM. */
export interface Written {
  /** The xml:ids of the instructions it wrote that the MPM has, each once. */
  readonly ids: readonly string[];
}

/**
 * What a remark wrote: the elements of its calls that the MPM has and that are instructions (a
 * definition in the header governs nothing by itself). Of an instruction held until its end, where
 * the next begins (a dynamics curve), not what it wrote at its end, which begins the next: its date,
 * in `dates`, at the end or later.
 */
export function writtenBy(
  remark: Remark,
  calls: ReadonlyMap<string, CallRead>,
  names: ReadonlyMap<string, string>,
  dates: ReadonlyMap<string, number> = new Map(),
): Written {
  const own = remark.calls.flatMap((id) => calls.get(id) ?? []);
  const its = ({ elements, stand }: CallRead): string[] =>
    stand?.kind === 'held'
      ? elements.filter((id) => !((dates.get(id) ?? -Infinity) >= stand.to))
      : [...elements];
  return {
    ids: [...new Set(own.flatMap(its))].filter((id) => INSTRUCTIONS.has(names.get(id) ?? '')),
  };
}

/** Whether a remark is about a stretch of the score rather than a set of notes it names. */
const passes = (about: About): boolean => about.kind === 'span' || about.kind === 'arrow';

/** The notes a remark is about: those it names, or those that begin in its stretch; none for the piece. */
export function notesOf<N extends { readonly id: string; readonly date: Ticks }>(
  about: About,
  notes: readonly N[],
): N[] {
  if (about.kind === 'piece') return [];
  if (passes(about)) return notes.filter((note) => note.date >= about.from && note.date < about.to);
  const named = new Set(about.notes);
  return notes.filter((note) => named.has(note.id));
}

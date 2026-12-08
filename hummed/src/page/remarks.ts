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
  /** Whether its text is a draft that is not yet reviewed. */
  readonly draft: boolean;
}

/** A remark as a work file holds it. */
export interface DescribeStep {
  readonly id: string;
  readonly name: 'Describe';
  readonly options: {
    readonly text: string;
    readonly about: About;
    /** Who turned the words into calls; null where the calls were made by hand. */
    readonly model: string | null;
    /** When the remark was made (ISO 8601); null where the file does not say. */
    readonly date: string | null;
    readonly steps: readonly { readonly name: string; readonly options: unknown }[];
    /** The calls its steps resolved to, which it owns. */
    readonly calls: readonly string[];
    /** The calls made by hand it is about, which it does not own. */
    readonly pointsTo?: readonly string[];
    /** Set where the text was written for the calls and is not yet reviewed. */
    readonly draft?: boolean;
  };
}

const KINDS: readonly string[] = ['piece', 'span', 'notes', 'box', 'arrow'] satisfies readonly AboutKind[];

/**
 * The remarks of a work file: its `Describe` steps in order, leaving out those that say nothing or
 * are of no place.
 */
export function readRemarks(work: unknown): Remark[] {
  const steps = isObject(work) && Array.isArray(work['provenance']) ? (work['provenance'] as unknown[]) : [];
  return steps.flatMap((step): Remark[] => {
    if (!isObject(step) || step['name'] !== 'Describe' || typeof step['id'] !== 'string') return [];
    const options = step['options'];
    if (!isObject(options) || typeof options['text'] !== 'string' || !options['text'].trim()) return [];
    const about = options['about'];
    if (!isObject(about)) return [];
    const { kind, from, to } = about;
    if (typeof kind !== 'string' || !KINDS.includes(kind)) return [];
    if (typeof from !== 'number' || typeof to !== 'number' || !Number.isFinite(from) || !Number.isFinite(to))
      return [];
    return [
      {
        id: step['id'],
        text: options['text'],
        about: { kind: kind as AboutKind, from, to, notes: strings(about['notes']) ?? [] },
        calls: [...new Set([...(strings(options['calls']) ?? []), ...(strings(options['pointsTo']) ?? [])])],
        draft: options['draft'] === true,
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

/** A call of a work file, as far as a remark needs it. */
export interface CallRead {
  /** The xml:ids of what it wrote into the MPM. */
  readonly elements: readonly string[];
}

/** The calls of a work file, by their ids. */
export function callsOf(work: unknown): Map<string, CallRead> {
  const steps = isObject(work) && Array.isArray(work['provenance']) ? (work['provenance'] as unknown[]) : [];
  const calls = new Map<string, CallRead>();
  for (const step of steps) {
    if (!isObject(step) || typeof step['id'] !== 'string') continue;
    calls.set(step['id'], { elements: strings(step['elements']) ?? [] });
  }
  return calls;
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
 * definition in the header governs nothing by itself).
 */
export function writtenBy(
  remark: Remark,
  calls: ReadonlyMap<string, CallRead>,
  names: ReadonlyMap<string, string>,
): Written {
  const own = remark.calls.flatMap((id) => calls.get(id) ?? []);
  return {
    ids: [...new Set(own.flatMap((call) => call.elements))].filter((id) =>
      INSTRUCTIONS.has(names.get(id) ?? ''),
    ),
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

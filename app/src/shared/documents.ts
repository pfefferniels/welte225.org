// The score (MSM) and the reconstruction (MPM) as espressivo's records: read where their texts come
// in, immutable values from there on.
import {
  insertDef,
  readMpm,
  readMsm,
  renderedPerformancesOf,
  type EnvironmentRecord,
  type InstructionRecord,
  type MpmRecord,
  type MsmRecord,
  type NamedDefRecord,
  type PerformanceView,
  type Place,
  type Result,
} from 'espressivo';

/** A score and the MPM it is performed with. */
export interface Score {
  readonly msm: MsmRecord;
  readonly mpm: MpmRecord;
}

export class DocumentError extends Error {
  override name = 'DocumentError';
}

/** The value of a success; a DocumentError that says the fault of a failure. */
export function must<T>(result: Result<T, unknown>): T {
  if (result.ok) return result.value;
  throw new DocumentError(JSON.stringify(result.error));
}

/** A record that belongs to no text: every node's `ref` null. O(nodes). */
function unplaced<T>(value: T): T {
  if (Array.isArray(value)) return value.map(unplaced) as T;
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, held]) => [key, key === 'ref' ? null : unplaced(held)]),
  ) as T;
}

/** The document an MPM text is, to be written anew; a DocumentError where it is none. */
// [knowledge] `writeMpm` refuses a record read from a text without that text's layout. espressivo reads
// one without refs itself (`readMpmRecord`) but does not export that; `unplaced` can go once it does.
// No upstream issue yet.
export const mpmFrom = (text: string): MpmRecord => unplaced(must(readMpm(text)).record);

/** The document an MSM text is; a DocumentError where it is none. */
export const msmFrom = (text: string): MsmRecord => must(readMsm(text)).record;

/** The performance an MPM is performed by: its first. A DocumentError where it has none. */
export function performanceOf(mpm: MpmRecord): PerformanceView {
  const first = renderedPerformancesOf(mpm).at(0);
  if (!first) throw new DocumentError('the MPM has no performance');
  return first;
}

/** The MPM's title: the first of its metadata's comments that says something; null for none. */
export const titleOf = ({ metadata }: MpmRecord): string | null =>
  metadata?.children
    .flatMap((child) => (child.kind === 'comment' ? [child.text.replace(/\s+/g, ' ').trim()] : []))
    .find((text) => text !== '') ?? null;

/** An instruction that governs a dimension of the performance, which espressivo can bring out. */
export type GoverningInstruction = Extract<
  InstructionRecord,
  { kind: 'tempo' | 'rubato' | 'dynamics' | 'ornament' | 'articulation' | 'accentuationPattern' | 'movement' }
>;

const GOVERNING: ReadonlySet<string> = new Set<GoverningInstruction['kind']>([
  'tempo',
  'rubato',
  'dynamics',
  'ornament',
  'articulation',
  'accentuationPattern',
  'movement',
]);

const governs = (entry: InstructionRecord): entry is GoverningInstruction => GOVERNING.has(entry.kind);

/** Every `xml:id` in a record, its own and those of what it holds. O(nodes). */
const idsWithin = (value: unknown): string[] =>
  typeof value !== 'object' || value === null
    ? []
    : Object.entries(value).flatMap(([key, held]) =>
        key === 'id' && typeof held === 'string' ? [held] : idsWithin(held),
      );

/** Every `xml:id` in the global instructions and definitions of an MPM's performance. */
export function idsOf(mpm: MpmRecord): ReadonlySet<string> {
  const { maps, styleCollections } = performanceOf(mpm).global;
  return new Set(idsWithin([...maps.values(), ...styleCollections.values()]));
}

/** The global instructions of an MPM's performance that govern a dimension, by their `xml:id`. */
export function instructionsOf(mpm: MpmRecord): ReadonlyMap<string, GoverningInstruction> {
  const entries = [...performanceOf(mpm).global.maps.values()].flatMap((map) => map.entries);
  return new Map(
    entries.filter(governs).flatMap((entry) => (entry.id === null ? [] : [[entry.id, entry] as const])),
  );
}

/** The global environment of the performance an MPM is performed by. */
export const GLOBAL: Place = { performance: 0, environment: 'global' };

/** The MPM with the definitions added to the first global style of this collection, which must be there. */
export function withDefs(mpm: MpmRecord, collection: string, defs: readonly NamedDefRecord[]): MpmRecord {
  if (defs.length === 0) return mpm;
  const style = performanceOf(mpm).global.styleCollections.get(collection)?.styleDefs.at(0)?.name;
  if (typeof style !== 'string') throw new DocumentError(`the MPM has no style in its ${collection}`);
  return defs.reduce((made, def) => must(insertDef(made, GLOBAL, collection, style, def)), mpm);
}

/**
 * The MPM with the entries of every map of this name as `change` makes them, all in one pass.
 *
 * Precondition: `change` keeps the entries in order of their dates.
 */
export function withEntries(
  mpm: MpmRecord,
  mapName: string,
  change: (entries: readonly InstructionRecord[]) => readonly InstructionRecord[],
): MpmRecord {
  const changed = <E extends EnvironmentRecord>(environment: E): E =>
    environment.dated === null
      ? environment
      : {
          ...environment,
          dated: {
            ...environment.dated,
            maps: environment.dated.maps.map((map) =>
              map.localName === mapName ? { ...map, entries: change(map.entries) } : map,
            ),
          },
        };
  return {
    ...mpm,
    performances: mpm.performances.map((performance) => ({
      ...performance,
      global: performance.global && changed(performance.global),
      parts: performance.parts.map(changed),
    })),
  };
}

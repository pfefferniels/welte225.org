// MPMs small enough to write out in a test, and what a test looks up in an MPM.
import type { InstructionRecord, MpmRecord, OrnamentDefRecord } from 'espressivo';
import { mpmFrom, performanceOf } from '../src/shared/documents.ts';

/** An MPM of one performance, at 720 ticks a quarter, with these global maps and style collections. */
export const mpmOf = (maps: string, styles = ''): MpmRecord =>
  mpmFrom(
    `<mpm xmlns="http://www.cemfi.de/mpm/ns/1.0"><performance name="p" pulsesPerQuarter="720"><global>
       <header>${styles}</header><dated>${maps}</dated>
     </global></performance></mpm>`,
  );

type Kind = InstructionRecord['kind'];

/** The global instructions of a kind, in the MPM's order. */
export const ofKind = <K extends Kind>(mpm: MpmRecord, kind: K): Extract<InstructionRecord, { kind: K }>[] =>
  [...performanceOf(mpm).global.maps.values()]
    .flatMap((map) => map.entries)
    .filter((entry): entry is Extract<InstructionRecord, { kind: K }> => entry.kind === kind);

/** The names of the MPM's global maps. */
export const mapNames = (mpm: MpmRecord): string[] => [...performanceOf(mpm).global.maps.keys()];

/** The global ornament definition of this name. */
export const ornamentDef = (mpm: MpmRecord, name: string | null): OrnamentDefRecord | undefined =>
  [...performanceOf(mpm).global.styleCollections.values()]
    .flatMap(({ styleDefs }) => styleDefs.flatMap(({ defs }) => defs))
    .find((def): def is OrnamentDefRecord => def.kind === 'ornamentDef' && def.name === name);

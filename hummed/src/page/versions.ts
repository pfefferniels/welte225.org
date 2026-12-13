// The versions of the roll on the fader's line after the emulation (the rolls are read in layers/):
// the holes of each on the page's clock, and what changed from each to the next, the earliest first.
// The line is one of time, not a stemma: from one version to the next on it, what the later has and
// the earlier has not was added, what the earlier has and the later has not was taken away, each by
// an edit of the edition. Mostly that is an edit of the later version or of one it descends from;
// where the earlier is no forebear of the later (R1.1 of R2), its own edits are what the later lacks,
// undone. Copies and their scans are left to Roll Desk.
//
// Holes lie at their millimetres along the roll, as the copy that places them has them; the
// preferred take's transport law (layers/maps.ts) maps them onto the page's clock, so they line up
// with the notes they sound.
import type { Midi, Ms, Ticks } from '../shared/units.ts';
import { mmAtMs, msAtMm } from './layers/maps.ts';
import { isIn, lineTo, standsAs } from './layers/read.ts';
import type { AxisMm, Edit, Layers, RollSymbol, Rolls, Track, Version } from './layers/types.ts';

/** The tracker bar's pitch where no scanned copy of the line measures it, in mm. */
const PITCH: AxisMm = 3.2;

/** A hole of one or more of the versions on the line. */
export interface Hole {
  readonly symbol: RollSymbol;
  /** Whether it sounds a key; otherwise it works the expression or a pedal. */
  readonly key: boolean;
  readonly track: Track;
  /** Where it lies on the page's clock. */
  readonly ms: Ms;
  readonly msEnd: Ms;
  /** The score date it lies at. */
  readonly date: Ticks;
  readonly pitch: Midi;
  /** Whether each version on the line has it, by its place there. */
  readonly in: readonly boolean[];
}

/** An edit of the edition, with its version's siglum. */
export type SiglumEdit = Edit & { readonly siglum: string };

/**
 * What one edit changed from a version to the next on the line: the holes it added and those it took
 * away. `undone`, the edit is the earlier version's own, which the later one has not: what it
 * inserted is taken away, what it deleted comes back.
 */
export interface Change {
  readonly edit: SiglumEdit;
  readonly undone: boolean;
  readonly added: readonly Hole[];
  readonly removed: readonly Hole[];
}

/** A version on the line. */
export interface LineVersion {
  readonly version: Version;
  readonly place: number;
  /** The take that emulates it, by its place in `Layers.takes`, whose copy's colour its notes have; null for none. */
  readonly take: number | null;
  /** How many holes it has. */
  readonly size: number;
  /** The earlier version it is held against, the one before it on the line; null for the first, the earliest. */
  readonly since: Version | null;
  /** What changed since then, in order along the roll; none for the earliest. */
  readonly changes: readonly Change[];
  /** The holes of its changes that moved along their tracks, each from where it was to where it is (`movesOf`). */
  readonly moved: readonly (readonly [Hole, Hole])[];
}

export interface Timeline {
  /** The versions on the line, the earliest first. */
  readonly versions: readonly LineVersion[];
  /** Every hole of a version on the line, in order along the roll. */
  readonly holes: readonly Hole[];
  /**
   * The take whose readings turn into the earliest version's holes, by its place in `Layers.takes`:
   * the one that emulates it, else the preferred; and the hole of it it reads each score note from, by
   * note id.
   */
  readonly take: number;
  readonly readFrom: ReadonlyMap<string, Hole>;
  /** The page's clock from the roll's axis, and back. */
  readonly msAt: (mm: AxisMm) => Ms;
  readonly mmAt: (ms: Ms) => AxisMm;
  /** Millimetres of roll per millisecond at the roll's start, and from one track to the next. */
  readonly speed: number;
  readonly pitch: AxisMm;
  /** The edits by id, and the edition's own wording of the motivations. */
  readonly edits: ReadonlyMap<string, SiglumEdit>;
  readonly motivations: Readonly<Record<string, string>>;
  readonly siglumOf: (version: string) => string;
}

/**
 * The line of versions the fader names by their sigla, the earliest first; null where the rolls lack
 * one of them or the take that maps the roll onto the page's clock, the preferred.
 */
export function timelineOf(
  rolls: Rolls,
  layers: Layers,
  sigla: readonly string[],
  dateAt: (ms: Ms) => Ticks,
): Timeline | null {
  const clock = Math.max(
    0,
    layers.takes.findIndex((one) => one.preferred),
  );
  const preferred = layers.takes.at(clock);
  const law = rolls.takes.find(({ take: id }) => id === preferred?.id);
  if (!preferred || !law) return null;
  const msAt = (mm: AxisMm): Ms => msAtMm(law, mm) - preferred.zero;
  const found = sigla.map((siglum) =>
    rolls.versions.find((version) => version.siglum === siglum && version.given),
  );
  if (found.some((version) => version === undefined)) return null;
  const versions = found as Version[];
  const lines = versions.map((version) => lineTo(rolls, version.id));
  const siglumOf = (version: string): string =>
    rolls.versions.find(({ id }) => id === version)?.siglum ?? '?';
  const edits = new Map(rolls.edits.map((edit) => [edit.id, { ...edit, siglum: siglumOf(edit.version) }]));

  // the score note the preferred take reads from each symbol, which dates it
  const noteOf = new Map<string, string>();
  for (const note of layers.notes) {
    const reading = note.readings[clock];
    const id = reading ? standsAs(law, reading.symbol) : null;
    if (id !== null && !noteOf.has(id)) noteOf.set(id, note.id);
  }
  // the symbol the earliest version's take reads each note from
  const emulating = layers.takes.findIndex((one) => one.version === versions[0].id);
  const take = emulating < 0 ? clock : emulating;
  const itsLaw = rolls.takes.find(({ take: id }) => id === layers.takes.at(take)?.id) ?? law;
  const read = new Map<string, string>();
  for (const note of layers.notes) {
    const reading = note.readings[take];
    const id = reading ? standsAs(itsLaw, reading.symbol) : null;
    if (id !== null) read.set(note.id, id);
  }
  const dated = new Map(layers.notes.flatMap(({ id, date }) => (date === null ? [] : [[id, date] as const])));

  const holes = rolls.symbols.flatMap((symbol): Hole[] => {
    const inn = lines.map((line) => isIn(symbol, line));
    if (!inn.some(Boolean)) return [];
    const note = noteOf.get(symbol.id);
    return [
      {
        symbol,
        key: symbol.kind === 'note',
        track: symbol.track,
        ms: msAt(symbol.from),
        msEnd: msAt(symbol.to),
        date: (note === undefined ? undefined : dated.get(note)) ?? dateAt(msAt(symbol.from)),
        pitch: symbol.pitch ?? 0,
        in: inn,
      },
    ];
  });
  const byId = new Map(holes.map((hole) => [hole.symbol.id, hole]));

  const lined = versions.map((version, place): LineVersion => {
    const size = holes.filter((hole) => hole.in[place]).length;
    const emulated = layers.takes.findIndex((one) => one.version === version.id);
    const take = emulated < 0 ? null : emulated;
    if (place === 0) return { version, place, take, size, since: null, changes: [], moved: [] };
    const [later, earlier] = [lines[place], lines[place - 1]];
    const has = (id: string, at: number): boolean => byId.get(id)?.in[at] === true;
    const of = (ids: readonly string[], present: number, absent: number): Hole[] =>
      ids.flatMap((id) => {
        const hole = byId.get(id);
        return hole && has(id, present) && !has(id, absent) ? [hole] : [];
      });
    const changes = rolls.edits.flatMap((edit): Change[] => {
      const made = later.includes(edit.version) && !earlier.includes(edit.version);
      const undone = earlier.includes(edit.version) && !later.includes(edit.version);
      if (!made && !undone) return [];
      const [adds, takes] = made ? [edit.inserts, edit.deletes] : [edit.deletes, edit.inserts];
      const added = of(adds, place, place - 1);
      const removed = of(takes, place - 1, place);
      if (added.length === 0 && removed.length === 0) return [];
      return [{ edit: edits.get(edit.id) ?? { ...edit, siglum: '?' }, undone, added, removed }];
    });
    const first = (change: Change): Ms =>
      Math.min(...[...change.added, ...change.removed].map((hole) => hole.ms));
    changes.sort((a, b) => first(a) - first(b));
    const moved = changes.flatMap((change) => movesOf(change).moved);
    return { version, place, take, size, since: versions[place - 1], changes, moved };
  });

  const readFrom = new Map(
    [...read].flatMap(([note, id]) => {
      const hole = byId.get(id);
      return hole?.in[0] ? [[note, hole] as const] : [];
    }),
  );
  const scanned = rolls.copies.find(({ shows, scan }) => shows?.version === preferred.version && scan)?.scan;
  return {
    versions: lined,
    holes,
    take,
    readFrom,
    msAt,
    mmAt: (ms) => mmAtMs(law, ms + preferred.zero),
    speed: law.v / 1000,
    pitch: scanned ? scanned.separation / scanned.pxPerMm : PITCH,
    edits,
    motivations: rolls.motivations,
    siglumOf,
  };
}

/** Where a change lies on the page's clock: from its first hole's start to its last one's end. */
export const spanOf = ({ added, removed }: Pick<Change, 'added' | 'removed'>): { from: Ms; to: Ms } => {
  const all = [...added, ...removed];
  return { from: Math.min(...all.map(({ ms }) => ms)), to: Math.max(...all.map(({ msEnd }) => msEnd)) };
};

/**
 * The holes of a change that moved: each it took away paired with one it added on the same track, in
 * order along the roll; and the rest of either, added or taken away outright.
 */
export function movesOf({ added, removed }: Pick<Change, 'added' | 'removed'>): {
  readonly moved: readonly (readonly [Hole, Hole])[];
  readonly added: readonly Hole[];
  readonly removed: readonly Hole[];
} {
  const left = [...added];
  const moved: [Hole, Hole][] = [];
  const gone: Hole[] = [];
  for (const was of removed) {
    const k = left.findIndex((now) => now.track === was.track);
    if (k < 0) gone.push(was);
    else moved.push([was, ...left.splice(k, 1)] as [Hole, Hole]);
  }
  return { moved, added: left, removed: gone };
}

/**
 * The takes whose colours the notes' holes have at a place on the line, and how far from the first to
 * the second: a take's version in its copy's colour, between two of them mixed as far as the line has
 * gone from one to the other, so that the versions between, which no take emulates, are on the way
 * from one colour to the other; null where no take emulates a version on the line.
 */
export function takesAlong(
  versions: readonly Pick<LineVersion, 'place' | 'take'>[],
  line: number,
): { readonly from: number; readonly to: number; readonly t: number } | null {
  const emulated = versions.flatMap(({ place, take }) => (take === null ? [] : [{ place, take }]));
  const first = emulated.at(0);
  if (!first) return null;
  const before = emulated.findLast(({ place }) => place <= line) ?? first;
  const after = emulated.find(({ place }) => place >= line) ?? before;
  const t = after.place === before.place ? 0 : (line - before.place) / (after.place - before.place);
  return { from: before.take, to: after.take, t };
}

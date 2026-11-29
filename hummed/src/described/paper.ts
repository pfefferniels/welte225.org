// The paper at the ends of the fader's two branches (the rolls themselves are read in layers/):
// each copy with the text its paper shows, every hole where that copy has it, on the page's
// clock; and what is marked on it. A copy stands for the version a take emulates. St2 shows R4
// itself. No copy shows r1: Wi1 shows R1.1, which is nine edits from it, so what on Wi1 is not
// r1's is marked as what came, and what of r1 Wi1 lacks is kept as a trace of where it would lie.
// And each copy is held against the other's version: on St2, what R4 has that r1 had not; on
// Wi1, what of r1 is gone by R4.
//
// A hole lies at its own millimetres of the roll's axis. The page's clock is the preferred take's,
// and the law that take moves the roll by (layers/maps.ts) says when a millimetre is under the
// tracker bar: so the holes stand over the bars where the notes they sound do.
import type { Midi, Ms, Ticks } from '../shared/units.ts';
import type { CopyNamed } from './fader.ts';
import { mmAtMs, msAtMm } from './layers/maps.ts';
import { isIn, lineTo, standsAs } from './layers/read.ts';
import type { AxisMm, Copy, Edit, Layers, RollSymbol, Rolls, Scan, Track, Version } from './layers/types.ts';

export type ScannedCopy = Copy & { readonly scan: Scan };

/**
 * How a hole stands to the versions: `came`, the version the copy stands for, or the paper beside
 * it, has it and the earlier text had not; `went`, it is of the version the copy stands for and
 * gone by the later one.
 */
export type Mark = 'came' | 'went';

/** A hole of a copy's paper; or, `lacking`, the place of one its version has and the paper has not. */
export interface Hole {
  readonly symbol: RollSymbol;
  /** Whether it sounds a key; else it works the expression or a pedal. */
  readonly key: boolean;
  readonly track: Track;
  /** Where it lies: as the copy has its hole, on the page's clock and on the axis. */
  readonly ms: Ms;
  readonly msEnd: Ms;
  readonly mm: readonly [AxisMm, AxisMm];
  /** The place in the score it lies at, and the note of the score the take followed reads from it. */
  readonly date: Ticks;
  readonly note: string | null;
  readonly pitch: Midi;
  readonly mark: Mark | null;
  readonly lacking: boolean;
}

/** A copy at the end of a branch. */
export interface PaperCopy {
  readonly copy: ScannedCopy;
  /** The version its paper shows, and the one it stands for there. */
  readonly shows: Version;
  readonly for: Version;
  /** The version it is held against: the one the other copy stands for. */
  readonly against: Version | null;
  /** The versions its story is told of: those the three descend from, themselves with them. */
  readonly lines: ReadonlySet<string>;
  /** The take that emulates the version it stands for, in the layers' order; −1 where none does. */
  readonly take: number;
  /** Its holes in the order they lie along the roll, and after them the places of those it lacks. */
  readonly holes: readonly Hole[];
  /** For the take followed, the hole each note of the score is read from, by the note's id. */
  readonly readFrom: ReadonlyMap<string, Hole>;
  readonly counts: {
    /** How many holes the paper has; how many of the version it stands for it has, of how many. */
    readonly holes: number;
    readonly carried: number;
    readonly of: number;
    /** How many are marked as come and as gone, and how many places of holes it lacks. */
    readonly came: number;
    readonly went: number;
    readonly lacking: number;
    /** How many edits lie between the version it stands for and the one it shows. */
    readonly edits: number;
  };
}

export interface Paper {
  /** The copies, in the order of the branches. */
  readonly copies: readonly PaperCopy[];
  /** A place of the axis on the page's clock, and back. */
  readonly msAt: (mm: AxisMm) => Ms;
  readonly mmAt: (ms: Ms) => AxisMm;
  /** How many millimetres of the roll go by in a millisecond, where the roll begins. */
  readonly speed: number;
  /** The edits by their ids, each with the siglum of the version it makes; and the reasons the edition gives in its own words. */
  readonly edits: ReadonlyMap<string, Edit & { readonly siglum: string }>;
  readonly motivations: Readonly<Record<string, string>>;
  readonly siglumOf: (version: string) => string;
}

/**
 * The paper of the copies the fader names. Null where the rolls do not have a version, a scanned
 * copy or a take the page needs: the stops then have nothing to show.
 */
export function paperOf(
  rolls: Rolls,
  layers: Layers,
  named: readonly CopyNamed[],
  dateAt: (ms: Ms) => Ticks,
): Paper | null {
  const preferred = layers.takes.find((take) => take.preferred) ?? layers.takes.at(0);
  const law = rolls.takes.find(({ take }) => take === preferred?.id);
  if (!preferred || !law) return null;
  const msAt = (mm: AxisMm): Ms => msAtMm(law, mm) - preferred.zero;
  const versionOf = (siglum: string): Version | undefined =>
    rolls.versions.find((version) => version.siglum === siglum && version.given);
  const dated = new Map(layers.notes.flatMap(({ id, date }) => (date === null ? [] : [[id, date] as const])));
  const byId = new Map(rolls.symbols.map((symbol) => [symbol.id, symbol]));

  const copies = named.map((one, branch): PaperCopy | null => {
    const found = rolls.copies.find(({ siglum }) => siglum === one.copy);
    const [shows, stands] = [versionOf(one.shows), versionOf(one.for)];
    const other = named.find((_, k) => k !== branch);
    const against = (other && versionOf(other.for)) ?? null;
    if (!found?.scan || !shows || !stands) return null;
    const copy = { ...found, scan: found.scan };
    const [shown, stood, held] = [shows, stands, against].map((v) => (v ? lineTo(rolls, v.id) : []));
    // against a later version, what this one has and that one has not is gone by then; against
    // an earlier one, it has come since
    const later = against !== null && held.includes(stands.id);

    // the note of the score the take followed reads from each hole
    const take = layers.takes.findIndex(({ version }) => version === stands.id);
    const on = rolls.takes.find(({ take: id }) => id === layers.takes.at(take)?.id);
    const noteOf = new Map<string, string>();
    const read = new Map<string, string>();
    for (const note of take < 0 ? [] : layers.notes) {
      const reading = note.readings[take];
      const id = reading && on ? standsAs(on, reading.symbol) : (reading?.symbol ?? null);
      if (id === null || !byId.has(id)) continue;
      read.set(note.id, id);
      if (!noteOf.has(id)) noteOf.set(id, note.id);
    }

    const holeOf = (symbol: RollSymbol, lacking: boolean): Hole => {
      const own = lacking ? undefined : symbol.holes[copy.siglum];
      const mm = own ?? ([symbol.from, symbol.to] as const);
      const note = noteOf.get(symbol.id) ?? null;
      const [mine, theirs] = [isIn(symbol, stood), against === null || isIn(symbol, held)];
      return {
        symbol,
        key: symbol.kind === 'note',
        track: symbol.track,
        ms: msAt(mm[0]),
        msEnd: msAt(mm[1]),
        mm,
        date: (note === null ? undefined : dated.get(note)) ?? dateAt(msAt(symbol.from)),
        note,
        pitch: symbol.pitch ?? 0,
        mark: lacking ? null : !mine ? 'came' : theirs ? null : later ? 'went' : 'came',
        lacking,
      };
    };
    const there = rolls.symbols
      .filter((symbol) => isIn(symbol, shown))
      .map((symbol) => holeOf(symbol, false));
    const lacking = rolls.symbols
      .filter((symbol) => isIn(symbol, stood) && !isIn(symbol, shown))
      .map((symbol) => holeOf(symbol, true));
    const holes = [...there, ...lacking];
    const byHole = new Map(holes.map((hole) => [hole.symbol.id, hole]));
    return {
      copy,
      shows,
      for: stands,
      against,
      lines: new Set([...shown, ...stood, ...held]),
      take,
      holes,
      readFrom: new Map(
        [...read].flatMap(([note, id]) => {
          const hole = byHole.get(id);
          return hole ? [[note, hole] as const] : [];
        }),
      ),
      counts: {
        holes: there.length,
        carried: there.filter((hole) => isIn(hole.symbol, stood)).length,
        of: rolls.symbols.filter((symbol) => isIn(symbol, stood)).length,
        came: there.filter((hole) => hole.mark === 'came').length,
        went: there.filter((hole) => hole.mark === 'went').length,
        lacking: lacking.length,
        edits: shown
          .slice(stood.length)
          .reduce((sum, id) => sum + rolls.edits.filter((edit) => edit.version === id).length, 0),
      },
    };
  });
  if (copies.some((copy) => copy === null)) return null;
  const siglumOf = (version: string): string =>
    rolls.versions.find(({ id }) => id === version)?.siglum ?? '?';
  return {
    copies: copies as PaperCopy[],
    msAt,
    mmAt: (ms) => mmAtMs(law, ms + preferred.zero),
    speed: law.v / 1000,
    edits: new Map(rolls.edits.map((edit) => [edit.id, { ...edit, siglum: siglumOf(edit.version) }])),
    motivations: rolls.motivations,
    siglumOf,
  };
}

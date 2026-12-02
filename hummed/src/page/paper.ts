// The copies of the roll at the ends of the fader's branches (the rolls are read in layers/): each
// copy's holes on the page's clock, marked against the versions. A copy stands for the version a
// take emulates, which it shows: St2 R4, Wi1 R1.1. (A copy that showed another version would have
// what is not that version's marked as came, and what of it the paper lacks kept as places.) Each
// copy is held against the other's version, from the last version the two share, r1: on St2, what
// came since r1 that R1.1 has not, and what of r1 R1.1 has not; on Wi1, the same against R4.
//
// Holes lie at their millimetres along the roll; the preferred take's transport law
// (layers/maps.ts) maps them onto the page's clock, so they line up with the notes they sound.
import type { Midi, Ms, Ticks } from '../shared/units.ts';
import type { CopyNamed } from './fader.ts';
import { median } from '../shared/math.ts';
import { mmAtMs, msAtMm } from './layers/maps.ts';
import { isIn, lineTo, standsAs } from './layers/read.ts';
import type { AxisMm, Copy, Edit, Layers, RollSymbol, Rolls, Scan, Track, Version } from './layers/types.ts';

export type ScannedCopy = Copy & { readonly scan: Scan };

/**
 * How a hole stands to the versions: `came`, the version the copy stands for (or the paper itself)
 * has it and the version it is held against has not, the hole having come since the two parted;
 * `went`, it is of the version they share, and the one held against no longer has it.
 */
export type Mark = 'came' | 'went';

/** A hole of a copy's paper; or, `lacking`, the place of one its version has and the paper has not. */
export interface Hole {
  readonly symbol: RollSymbol;
  /** Whether it sounds a key; otherwise it works the expression or a pedal. */
  readonly key: boolean;
  readonly track: Track;
  /** Where the copy has it: on the page's clock, and on the roll's axis. */
  readonly ms: Ms;
  readonly msEnd: Ms;
  readonly mm: readonly [AxisMm, AxisMm];
  /** The score date it lies at. */
  readonly date: Ticks;
  readonly pitch: Midi;
  readonly mark: Mark | null;
  readonly lacking: boolean;
}

/** A copy at the end of a branch. */
export interface PaperCopy {
  readonly copy: ScannedCopy;
  /** The version its paper shows, and the one it stands for. */
  readonly shows: Version;
  readonly for: Version;
  /** The version it is held against: the one the other copy stands for. */
  readonly against: Version | null;
  /**
   * The last version the one it stands for and the one it is held against share: what came since
   * it is marked came, what of it the other no longer has went. The other itself where it is the
   * earlier of the two.
   */
  readonly since: Version | null;
  /** The versions whose edits concern it: those the three descend from, and themselves. */
  readonly lines: ReadonlySet<string>;
  /** The index of the take that emulates the version it stands for; −1 where none does. */
  readonly take: number;
  /** Its holes in order along the roll, then the places of those it lacks. */
  readonly holes: readonly Hole[];
  /** For that take, the hole each score note is read from, by note id. */
  readonly readFrom: ReadonlyMap<string, Hole>;
  /**
   * How much longer the take sounds a key than its hole is, as the middle of its notes has it: in
   * time, and in paper passing the tracker bar meanwhile. Null where the take reads no hole here.
   */
  readonly longer: { readonly ms: Ms; readonly mm: number } | null;
  readonly counts: {
    /** Holes on the paper; how many of them belong to the version it stands for, of how many that has. */
    readonly holes: number;
    readonly carried: number;
    readonly of: number;
    /** Holes marked came and went, and places of lacking holes. */
    readonly came: number;
    readonly went: number;
    readonly lacking: number;
    /** Edits between the version it stands for and the one it shows. */
    readonly edits: number;
  };
}

export interface Paper {
  /** The copies, in branch order. */
  readonly copies: readonly PaperCopy[];
  /** The page's clock from the roll's axis, and back. */
  readonly msAt: (mm: AxisMm) => Ms;
  readonly mmAt: (ms: Ms) => AxisMm;
  /** Millimetres of roll per millisecond at the roll's start. */
  readonly speed: number;
  /** The edits by id, each with its version's siglum; and the edition's own wording of the motivations. */
  readonly edits: ReadonlyMap<string, Edit & { readonly siglum: string }>;
  readonly motivations: Readonly<Record<string, string>>;
  readonly siglumOf: (version: string) => string;
}

/**
 * The paper of the copies the fader names; null where the rolls lack a version, a scanned copy or
 * a take the page needs.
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
    // what the two lines share: a hole of it the other has not went, one since then came
    const since = against === null ? null : (stood.findLast((id) => held.includes(id)) ?? null);

    // the score note the take reads from each hole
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
      const note = noteOf.get(symbol.id);
      const [mine, theirs] = [isIn(symbol, stood), against === null || isIn(symbol, held)];
      return {
        symbol,
        key: symbol.kind === 'note',
        track: symbol.track,
        ms: msAt(mm[0]),
        msEnd: msAt(mm[1]),
        mm,
        date: (note === undefined ? undefined : dated.get(note)) ?? dateAt(msAt(symbol.from)),
        pitch: symbol.pitch ?? 0,
        mark: lacking
          ? null
          : !mine
            ? 'came'
            : theirs
              ? null
              : held.includes(symbol.inserted.version)
                ? 'went'
                : 'came',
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
    const readFrom = new Map(
      [...read].flatMap(([note, id]) => {
        const hole = byHole.get(id);
        return hole ? [[note, hole] as const] : [];
      }),
    );
    // a key sounds while its hole passes the tracker bar's: for longer than the hole is
    const longer = layers.notes.flatMap(({ id, readings }) => {
      const [reading, hole] = [readings.at(take), readFrom.get(id)];
      if (!reading || !hole || hole.lacking || hole.msEnd <= hole.ms) return [];
      const ms = reading.duration - (hole.msEnd - hole.ms);
      return [{ ms, mm: (ms * (hole.mm[1] - hole.mm[0])) / (hole.msEnd - hole.ms) }];
    });
    return {
      copy,
      shows,
      for: stands,
      against,
      since: since === null ? null : (rolls.versions.find(({ id }) => id === since) ?? null),
      lines: new Set([...shown, ...stood, ...held]),
      take,
      holes,
      readFrom,
      longer:
        longer.length > 0
          ? { ms: median(longer.map(({ ms }) => ms)), mm: median(longer.map(({ mm }) => mm)) }
          : null,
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

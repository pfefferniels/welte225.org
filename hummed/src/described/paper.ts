// The paper under the base text, as the fader's last stops show it (the rolls themselves are read
// in layers/): the text of the roll at each stop, a version with the copy that shows it, every hole
// on the page's clock; and what changes on the way from one stop to the next, the edits of the
// versions between them, each with the moment of the way it comes in at.
//
// A hole lies at its own millimetres of the roll's axis. The page's clock is the preferred take's,
// and the law that take moves the roll by (layers/maps.ts) says when a millimetre is under the
// tracker bar: so the holes stand over the bars where the notes they sound do.
import type { Midi, Ms, Ticks } from '../shared/units.ts';
import { mmAtMs, msAtMm } from './layers/maps.ts';
import { editsOf, isIn, lineTo, standsAs } from './layers/read.ts';
import type { AxisMm, Copy, Edit, Layers, RollSymbol, Rolls, Track, Version } from './layers/types.ts';

/** A stop on the paper as the fader's table names it: a version by its siglum, and the copy that shows it. */
export interface PaperStopNamed {
  readonly version: string;
  readonly copy: string | null;
}

/** A stop on the paper: a version of the roll, and the copy whose scan lies under it, where one shows it. */
export interface PaperStop {
  readonly version: Version;
  readonly copy: (Copy & { readonly scan: NonNullable<Copy['scan']> }) | null;
  /** How many holes its text has: of notes, and of the expression and the pedals. */
  readonly notes: number;
  readonly expression: number;
}

/** When, along a way, an edit comes in: from 0 to 1. */
export interface Step {
  readonly edit: Edit;
  readonly version: Version;
  readonly way: number;
  readonly when: number;
}

/** A stretch of the page's clock. */
export interface Stretch {
  readonly ms: Ms;
  readonly msEnd: Ms;
}

/** A hole of the roll's text, at one stop or another. */
export interface Hole {
  readonly symbol: RollSymbol;
  /** Whether it sounds a key; else it works the expression or a pedal. */
  readonly key: boolean;
  readonly track: Track;
  /** Whether each stop's text has it. */
  readonly in: readonly boolean[];
  /** Where it lies at each stop: as the stop's copy has its hole, else as the edition places it. */
  readonly at: readonly Stretch[];
  /** The same in millimetres of the axis. */
  readonly mm: readonly (readonly [AxisMm, AxisMm])[];
  /** The place in the score it lies at, and the note of the score a take reads from it. */
  readonly date: Ticks;
  readonly note: string | null;
  readonly pitch: Midi;
  /** The edit that brings it into the text on a way, and the one that takes it out; null where none does between the stops. */
  readonly comes: Step | null;
  readonly goes: Step | null;
}

/** A way between two stops on the paper: the edits that lead from the one's text to the other's. */
export interface PaperWay {
  /** The versions whose edits come in, in their order, each with how many. */
  readonly versions: readonly { readonly version: Version; readonly edits: number }[];
  readonly steps: readonly Step[];
  /** What the second stop's text has that the first's lacks, and the other way round. */
  readonly come: number;
  readonly gone: number;
}

export interface Paper {
  readonly stops: readonly PaperStop[];
  /** `ways[k]` leads from stop k to stop k + 1. */
  readonly ways: readonly PaperWay[];
  /** Every hole that is in the text at any stop or on any way, in the order they lie along the roll. */
  readonly holes: readonly Hole[];
  /** A place of the axis on the page's clock, and back. */
  readonly msAt: (mm: AxisMm) => Ms;
  readonly mmAt: (ms: Ms) => AxisMm;
  /** For each take of the layers, the hole each note is read from, by the note's id. */
  readonly readFrom: readonly ReadonlyMap<string, Hole>[];
  /** The reasons the edition gives for edits in its own words, by their ids. */
  readonly motivations: Readonly<Record<string, string>>;
  /** The versions and the copies by their ids, for saying whose an edit is. */
  readonly versions: readonly Version[];
  readonly copies: readonly Copy[];
}

/** The edits come in over this part of a way; before it the stop is left, after it the next is come to. */
export const EDITS_OVER = [0.08, 0.92] as const;

/**
 * The order the edits of a way come in: not as they lie along the roll, which would have a stretch
 * that is looked at change all at once, but spread, so that wherever the roll is scrolled to they
 * come one after another all the way (the golden section's turn puts each next one far from the
 * last).
 */
function spread(count: number): number[] {
  const turn = (Math.sqrt(5) - 1) / 2;
  const order = Array.from({ length: count }, (_, i) => i).sort(
    (a, b) => ((a * turn) % 1) - ((b * turn) % 1),
  );
  const rank = new Array<number>(count);
  order.forEach((index, place) => {
    rank[index] = place;
  });
  return rank;
}

/**
 * The paper at the stops the fader names. Null where the rolls do not have a version or a take the
 * page needs: the stops then have nothing to show.
 */
export function paperOf(
  rolls: Rolls,
  layers: Layers,
  named: readonly PaperStopNamed[],
  dateAt: (ms: Ms) => Ticks,
): Paper | null {
  const preferred = layers.takes.find((take) => take.preferred) ?? layers.takes.at(0);
  const law = rolls.takes.find(({ take }) => take === preferred?.id);
  if (!preferred || !law) return null;
  const msAt = (mm: AxisMm): Ms => msAtMm(law, mm) - preferred.zero;

  const versions = named.map(({ version }) => rolls.versions.find(({ siglum }) => siglum === version));
  if (versions.some((version) => !version?.given)) return null;
  const given = versions as Version[];
  const lines = given.map(({ id }) => lineTo(rolls, id));
  const copies = named.map(({ copy }) => {
    const found = rolls.copies.find(({ siglum }) => siglum === copy);
    return found?.scan ? { ...found, scan: found.scan } : null;
  });

  // the edits between two stops: of every version on the line from the one to the other
  const steps = new Map<string, Step>();
  const ways = given.slice(1).map((_, way): PaperWay => {
    const between = lines[way + 1].slice(lines[way].length);
    const of = between.flatMap((id) => {
      const whose = rolls.versions.find((v) => v.id === id);
      return whose ? [{ version: whose, edits: editsOf(rolls, id) }] : [];
    });
    const count = of.reduce((sum, { edits }) => sum + edits.length, 0);
    const [from, to] = EDITS_OVER;
    let before = 0;
    const all = of.flatMap(({ version: whose, edits }) => {
      // a version's edits come in after those of the version it is based on, among themselves spread
      const rank = spread(edits.length);
      const these = edits.map((edit, i): Step => {
        const when = from + ((to - from) * (before + rank[i] + 0.5)) / Math.max(1, count);
        return { edit, version: whose, way, when };
      });
      before += edits.length;
      return these;
    });
    for (const step of all) steps.set(step.edit.id, step);
    const has = (symbol: RollSymbol, stop: number): boolean => isIn(symbol, lines[stop]);
    return {
      versions: of.map(({ version: whose, edits }) => ({ version: whose, edits: edits.length })),
      steps: all,
      come: rolls.symbols.filter((symbol) => !has(symbol, way) && has(symbol, way + 1)).length,
      gone: rolls.symbols.filter((symbol) => has(symbol, way) && !has(symbol, way + 1)).length,
    };
  });

  // the note of the score each hole is read as, by any take
  const byId = new Map(rolls.symbols.map((symbol) => [symbol.id, symbol]));
  const noteOf = new Map<string, string>();
  const symbolOf = layers.takes.map((take, k) => {
    const on = rolls.takes.find((one) => one.take === take.id);
    const read = new Map<string, string>();
    for (const note of layers.notes) {
      const reading = note.readings[k];
      const id = reading && on ? standsAs(on, reading.symbol) : (reading?.symbol ?? null);
      if (id === null || !byId.has(id)) continue;
      read.set(note.id, id);
      if (!noteOf.has(id)) noteOf.set(id, note.id);
    }
    return read;
  });
  const dated = new Map(layers.notes.flatMap(({ id, date }) => (date === null ? [] : [[id, date] as const])));

  const holes = rolls.symbols.flatMap((symbol): Hole[] => {
    const comes = symbol.inserted.edit === null ? undefined : steps.get(symbol.inserted.edit);
    const goes = symbol.deleted.flatMap(({ edit }) => steps.get(edit) ?? []).at(0);
    const within = lines.map((line) => isIn(symbol, line));
    if (!within.some(Boolean) && !(comes && goes)) return [];
    const mm = copies.map(
      (copy) => (copy && symbol.holes[copy.siglum]) ?? ([symbol.from, symbol.to] as const),
    );
    const note = noteOf.get(symbol.id) ?? null;
    return [
      {
        symbol,
        key: symbol.kind === 'note',
        track: symbol.track,
        in: within,
        at: mm.map(([from, to]) => ({ ms: msAt(from), msEnd: msAt(to) })),
        mm,
        date: (note === null ? undefined : dated.get(note)) ?? dateAt(msAt(symbol.from)),
        note,
        pitch: symbol.pitch ?? 0,
        comes: comes ?? null,
        goes: goes ?? null,
      },
    ];
  });
  const holeOf = new Map(holes.map((hole) => [hole.symbol.id, hole]));

  return {
    stops: given.map((version, stop) => {
      const text = holes.filter((hole) => hole.in[stop]);
      const notes = text.filter((hole) => hole.key).length;
      return { version, copy: copies[stop], notes, expression: text.length - notes };
    }),
    ways,
    holes,
    msAt,
    mmAt: (ms) => mmAtMs(law, ms + preferred.zero),
    readFrom: symbolOf.map(
      (read) =>
        new Map(
          [...read].flatMap(([note, id]) => {
            const hole = holeOf.get(id);
            return hole ? [[note, hole] as const] : [];
          }),
        ),
    ),
    motivations: rolls.motivations,
    versions: rolls.versions,
    copies: rolls.copies,
  };
}

/** How much a step of a way has come in at a place of the way: it takes a little of the way to. */
export function comeIn(step: Step, way: number, gone: number, steps: number): number {
  if (way !== step.way) return way > step.way ? 1 : 0;
  // an edit takes as long as three would if they came one at a time, and never less than a fiftieth of the way
  const takes = Math.max(0.02, (3 * (EDITS_OVER[1] - EDITS_OVER[0])) / Math.max(1, steps));
  const t = (gone - (step.when - takes / 2)) / takes;
  return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
}

/** How a hole is in the text at a place between the stops, and how it is marked there. */
export interface Presence {
  /** How much of a hole there is of it. */
  readonly there: number;
  /** How much it is marked as having come since the stop before, and how much of a trace is left of it where it went. */
  readonly come: number;
  readonly trace: number;
}

const NOWHERE: Presence = { there: 0, come: 0, trace: 0 };

/**
 * A hole on the way `way` (from stop `way` to the next), `gone` of the way done. What came or went
 * on the way before is still marked where this way begins, and the marks go as the way's own edits
 * come in: at a stop what is marked is what changed since the stop before.
 */
export function presenceOf(hole: Hole, way: number, gone: number, paper: Pick<Paper, 'ways'>): Presence {
  const { comes, goes } = hole;
  const count = way < 0 ? 0 : (paper.ways.at(way)?.steps.length ?? 0);
  const came = comes ? comeIn(comes, way, gone, count) : hole.in[0] ? 1 : 0;
  const went = goes ? comeIn(goes, way, gone, count) : 0;
  if (came <= 0 && went <= 0 && !hole.in.some(Boolean)) return NOWHERE;
  // the marks of the way before give way over the first quarter of this one
  const t = Math.min(1, Math.max(0, gone / 0.25));
  const old = 1 - t * t * (3 - 2 * t);
  const fresh = (step: Step | null): number =>
    !step ? 0 : step.way === way ? 1 : step.way === way - 1 ? old : 0;
  const there = came * (1 - went);
  // what came and went again between two stops leaves no trace at the second
  const passing = comes !== null && comes.way === goes?.way;
  const lasting = passing ? Math.min(1, Math.max(0, (1 - gone) / 0.1)) : 1;
  return {
    there,
    come: there * fresh(comes),
    trace: came * went * fresh(goes) * lasting,
  };
}

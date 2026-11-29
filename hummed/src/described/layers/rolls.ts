// The roll under the takes: the versions of the edition in the order they came from one another,
// the text of each along the line the reconstruction's takes stand on as symbols on the axis, the
// copies with what each shows, and where each take's clock is on the roll. A symbol lies where a
// hole of one copy has it; which copy is said, and its holes in the scanned copies are given
// beside, since no two copies agree to the tenth of a millimetre.
import { fixed } from '../../shared/math.ts';
import {
  EditionError,
  lineOf,
  onAxis,
  readEdition,
  shownBy,
  siglaOf,
  textOf,
  type Edition,
  type EditionCopy,
  type EditionSymbol,
} from './edition.ts';
import { preferredAmong } from './corrections.ts';
import { fitLaw } from './maps.ts';
import { LayersError } from './read.ts';
import { scanOf } from './scan.ts';
import { readTakes, type TakeRead } from './takes.ts';
import {
  FORMAT,
  type AxisMm,
  type Copy,
  type Edit,
  type EditCount,
  type RollSymbol,
  type Rolls,
  type TakeOnRoll,
  type Version,
} from './types.ts';

/** Two holes of one kind that begin no further apart than this stand at the same place of the text. */
const SAME_PLACE: AxisMm = 5;

/** What stands for a symbol's kind among the tracks: its key, or what its hole does and for which half. */
const kindOf = (symbol: Pick<EditionSymbol, 'kind' | 'type' | 'scope'>): string =>
  symbol.kind === 'note' ? 'note' : `${symbol.type ?? ''}/${symbol.scope ?? ''}`;

const mostOften = (values: readonly number[]): number | undefined => {
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).at(0)?.[0];
};

/**
 * The rolls: every version and copy of the edition, and, for the versions of the system the
 * takes' line of descent is in, their symbols on the axis and their edits. `preferred` is the
 * version of the take the reconstruction prefers: the line runs from the first version to it.
 */
export function rollsOf(edition: Edition, takes: readonly TakeRead[], preferred: string): Rolls {
  const shown = shownBy(edition);
  const sigla = siglaOf(edition, new Set([...shown.values()].map((s) => s.version)));
  const line = lineOf(edition, preferred);
  const system = edition.versions.find((version) => version.id === preferred)?.system ?? '';
  const systemOf = new Map(edition.versions.map((version) => [version.id, version.system]));
  /** The versions whose text is given: those that came about within the line's system. */
  const given = edition.versions.filter((version) =>
    lineOf(edition, version.id).every((id) => systemOf.get(id) === system),
  );
  const isGiven = new Set(given.map((version) => version.id));

  // The copies in the order their holes are trusted to place a symbol: first those that show a
  // version of the line at first hand, the latest version first, so that the text the takes end
  // in lies as one copy has it; then the others of the system; last those of another system.
  const rank = (copy: EditionCopy): number => {
    if (copy.system !== system) return 2 * line.length;
    const at = line.indexOf(shown.get(copy.id)?.version ?? '');
    return at < 0 ? line.length : line.length - 1 - at;
  };
  const placing = edition.copies.filter((copy) => copy.holes.length > 0).sort((a, b) => rank(a) - rank(b));
  const copyOf = new Map(edition.copies.map((copy) => [copy.id, copy]));
  const scans = new Map(edition.copies.map((copy) => [copy.id, tidy(scanOf(copy))]));
  /** The copies under whose scans the symbols can be laid: those of the system that have one. */
  const scanned = new Set(
    edition.copies.filter((copy) => copy.system === system && scans.get(copy.id)).map((copy) => copy.id),
  );

  // the first version's edits are its symbols, one each, and name nothing a reader would look up
  const symbols = given.flatMap((version) =>
    version.edits.flatMap((edit) =>
      edit.inserts.map((symbol) => ({
        symbol,
        version: version.id,
        edit: version.basedOn === null ? null : edit.id,
      })),
    ),
  );
  const holesOf = (symbol: EditionSymbol) =>
    symbol.carriers.flatMap((id) => {
      const hole = edition.holes.get(id);
      const copy = hole && copyOf.get(hole.copy);
      return hole && copy ? [{ hole, copy }] : [];
    });

  // Where each kind of symbol lies on the system's tracker bar, as its own copies have it: a key
  // by its pitch, an expression hole by what it does. A symbol that only a copy of another system
  // carries (a state known through a transfer alone) takes its track from here.
  const keys: number[] = [];
  const tracks = new Map<string, number[]>();
  for (const { symbol } of symbols)
    for (const { hole, copy } of holesOf(symbol)) {
      if (copy.system !== system) continue;
      if (symbol.kind === 'note') keys.push(hole.track - (symbol.pitch ?? 0));
      else tracks.set(kindOf(symbol), [...(tracks.get(kindOf(symbol)) ?? []), hole.track]);
    }
  const key = mostOften(keys);
  const trackOf = (symbol: EditionSymbol): number | undefined =>
    symbol.kind === 'note'
      ? key === undefined
        ? undefined
        : (symbol.pitch ?? 0) + key
      : mostOften(tracks.get(kindOf(symbol)) ?? []);

  const deleted = new Map<string, { version: string; edit: string }[]>();
  for (const version of given)
    for (const edit of version.edits)
      for (const id of edit.deletes)
        deleted.set(id, [...(deleted.get(id) ?? []), { version: version.id, edit: edit.id }]);

  const placed = symbols
    .map(({ symbol, version, edit }): RollSymbol => {
      const holes = holesOf(symbol);
      const via = placing.flatMap((copy) => holes.filter((h) => h.copy === copy)).at(0);
      if (!via) throw new EditionError(`no copy has a hole for the symbol ${symbol.id}`);
      const track = via.copy.system === system ? via.hole.track : trackOf(symbol);
      if (track === undefined) throw new EditionError(`the symbol ${symbol.id} has no track on ${system}`);
      const span = ({ hole, copy }: (typeof holes)[number]): [AxisMm, AxisMm] => [
        fixed(onAxis(copy, hole.from), 2),
        fixed(onAxis(copy, hole.to), 2),
      ];
      const [from, to] = span(via);
      return {
        id: symbol.id,
        kind: symbol.kind,
        ...(symbol.kind === 'note'
          ? { pitch: symbol.pitch ?? 0 }
          : { type: symbol.type ?? '', scope: symbol.scope ?? '' }),
        track,
        from,
        to,
        via: via.copy.siglum,
        inserted: { version, edit },
        deleted: deleted.get(symbol.id) ?? [],
        holes: Object.fromEntries(
          holes.filter((h) => scanned.has(h.copy.id)).map((h) => [h.copy.siglum, span(h)]),
        ),
      };
    })
    .sort((a, b) => a.from - b.from || a.track - b.track || (a.id < b.id ? -1 : 1));
  const byId = new Map(placed.map((symbol) => [symbol.id, symbol]));

  const count = (ids: readonly string[]): { notes: number; expression: number } => {
    const notes = ids.filter((id) => edition.symbols.get(id)?.kind === 'note').length;
    return { notes, expression: ids.length - notes };
  };
  const versions = edition.versions.map((version): Version => {
    const changes: EditCount = {
      edits: version.edits.length,
      inserted: count(version.edits.flatMap((edit) => edit.inserts.map((symbol) => symbol.id))),
      deleted: count(version.edits.flatMap((edit) => edit.deletes)),
    };
    return {
      id: version.id,
      siglum: sigla.get(version.id) ?? '',
      system: version.system,
      basedOn: version.basedOn,
      procedure: version.procedure,
      changes,
      size: textOf(edition, version.id).size,
      given: isGiven.has(version.id),
    };
  });

  const copies = edition.copies.map((copy): Copy => ({
    id: copy.id,
    siglum: copy.siglum,
    keeper: copy.keeper,
    system: copy.system,
    date: copy.date,
    known: copy.known,
    shows: shown.get(copy.id) ?? null,
    said: copy.said,
    alignment: copy.alignment && {
      shift: copy.alignment.shift,
      scale: copy.alignment.scale,
      matched: copy.alignment.matched,
      residual: fixed(copy.alignment.residual, 3),
    },
    scan: scans.get(copy.id) ?? null,
  }));

  const edits = given
    .filter((version) => version.basedOn !== null)
    .flatMap((version) =>
      version.edits.map((edit): Edit => ({
        id: edit.id,
        version: version.id,
        motivation: edit.motivation,
        inserts: edit.inserts.map((symbol) => symbol.id),
        deletes: edit.deletes,
      })),
    );
  const reasons = new Set(edits.map((edit) => edit.motivation));

  return {
    format: FORMAT,
    reference: edition.reference,
    versions,
    line,
    copies,
    motivations: Object.fromEntries([...edition.motivations].filter(([id]) => reasons.has(id))),
    edits,
    symbols: placed,
    takes: takes
      .filter((take) => isGiven.has(take.version))
      .map((take) => onRoll(take, byId, textOf(edition, take.version))),
  };
}

/** A scan's numbers as the file holds them: to the hundredth of a pixel, the rate to the row. */
function tidy(scan: Copy['scan']): Copy['scan'] {
  if (scan === null) return null;
  return {
    ...scan,
    pxPerMm: fixed(scan.pxPerMm, 6),
    separation: fixed(scan.separation, 4),
    offset: fixed(scan.offset, 2),
    drift: scan.drift.map(([own, columns]) => [fixed(own, 1), fixed(columns, 2)] as const),
    rests: scan.rests && {
      holes: scan.rests.holes,
      along: fixed(scan.rests.along, 2),
      across: fixed(scan.rests.across, 2),
      worst: fixed(scan.rests.worst, 2),
    },
  };
}

/** Where a take's clock is on the roll, and what the take names that its version's text lacks. */
function onRoll(
  take: TakeRead,
  symbols: ReadonlyMap<string, RollSymbol>,
  text: ReadonlySet<string>,
): TakeOnRoll {
  const struck = take.whens.flatMap((when): [number, number][] => {
    const symbol = when.note === null ? undefined : symbols.get(when.symbols[0]);
    return symbol ? [[when.ms / 1000, symbol.from]] : [];
  });
  const { x0, v, a, rms, worst } = fitLaw(struck);
  const inText = [...text].flatMap((id) => symbols.get(id) ?? []);
  const standsFor = (id: string): string | null => {
    const symbol = symbols.get(id);
    if (!symbol) return null;
    const alike = inText.filter(
      (other) => other.kind === symbol.kind && other.track === symbol.track && other.type === symbol.type,
    );
    // a note is the hole of its key that lies over it; a short hole the nearest of its kind
    const near =
      symbol.kind === 'note'
        ? alike
            .map((other) => ({
              other,
              by: Math.min(other.to, symbol.to) - Math.max(other.from, symbol.from),
            }))
            .filter(({ by }) => by > 0)
            .sort((p, q) => q.by - p.by)
        : alike
            .map((other) => ({ other, by: Math.abs(other.from - symbol.from) }))
            .filter(({ by }) => by <= SAME_PLACE)
            .sort((p, q) => p.by - q.by);
    return near.at(0)?.other.id ?? null;
  };
  const named = [...new Set(take.whens.flatMap((when) => when.symbols))];
  return {
    take: take.id,
    x0: fixed(x0, 3),
    v: fixed(v, 5),
    a: fixed(a, 7),
    rests: { notes: struck.length, rms: fixed(rms, 3), worst: fixed(worst, 2) },
    replaced: named.filter((id) => !text.has(id)).map((symbol) => ({ symbol, by: standsFor(symbol) })),
  };
}

/**
 * The rolls under the reconstruction's takes, from its transcription and work file (for the takes
 * and which of them is preferred) and the edition (../edition.jsonld, parsed).
 */
export function rollsUnder(texts: { readonly mei: string; readonly work: unknown }, edition: unknown): Rolls {
  const takes = readTakes(texts.mei);
  if (takes.length === 0) throw new LayersError('the transcription has no take');
  return rollsOf(readEdition(edition), takes, takes[preferredAmong(takes, texts.work)].version);
}

const isRecord = (value: unknown): value is object => typeof value === 'object' && value !== null;

/** A value over several lines: a list of records one to a line, a record's entries likewise, two levels deep. */
function lines(value: unknown, indent: string, depth: number): string {
  if (Array.isArray(value) && value.length > 0 && value.every(isRecord))
    return `[\n${value.map((entry) => `${indent} ${JSON.stringify(entry)}`).join(',\n')}\n${indent}]`;
  if (isRecord(value) && !Array.isArray(value) && depth < 2) {
    const entries = Object.entries(value).map(
      ([key, entry]) => `${indent} ${JSON.stringify(key)}:${lines(entry, `${indent} `, depth + 1)}`,
    );
    return `{\n${entries.join(',\n')}\n${indent}}`;
  }
  return JSON.stringify(value);
}

/**
 * The text of ../described/rolls.json: one line for each version, copy, edit and symbol, so that a
 * change to the edition shows in the file as the lines it changes.
 */
export const serialize = (rolls: Rolls): string => `${lines(rolls, '', 0)}\n`;

// What the page reads the rolls with: the file as it is fetched, and a version's text, its edits
// along the roll, the way from one version to another. The maps between the score, the takes and
// the roll are in maps.ts, a scan and the requests for its pieces in scan.ts.
import { FORMAT, type AxisMm, type Edit, type RollSymbol, type Rolls } from './types.ts';

export class LayersError extends Error {
  override name = 'LayersError';
}

/** ../described/rolls.json as it was fetched and parsed, if it is of the format this code knows. */
export function rollsFrom(json: unknown): Rolls {
  if (typeof json !== 'object' || json === null || (json as { format?: unknown }).format !== FORMAT)
    throw new LayersError(`rolls.json is not of format ${FORMAT}`);
  return json as Rolls;
}

type Stemma = Pick<Rolls, 'versions'>;
type Texts = Pick<Rolls, 'versions' | 'symbols'>;

/** The versions a version descends from and itself, the first version first. */
export function lineTo(rolls: Stemma, version: string): string[] {
  const line: string[] = [];
  for (let id: string | null = version; id !== null;) {
    line.unshift(id);
    id = rolls.versions.find((v) => v.id === line[0])?.basedOn ?? null;
  }
  return line;
}

/** Whether a symbol is in the text of the version a line of descent ends in. */
export const isIn = (symbol: RollSymbol, line: readonly string[]): boolean =>
  line.includes(symbol.inserted.version) && !symbol.deleted.some((by) => line.includes(by.version));

/**
 * A version's text: its symbols in the order they lie on the axis. Only a version that is `given`
 * has its text here.
 */
export function textAt(rolls: Texts, version: string): RollSymbol[] {
  const line = lineTo(rolls, version);
  return rolls.symbols.filter((symbol) => isIn(symbol, line));
}

/**
 * The way from one version's text to another's: what the first has that the second lacks (`gone`),
 * and what the second has that the first lacks (`come`). Between a version and the one based on it
 * these are what its edits delete and insert; between any two, what marks them apart.
 */
export function changesBetween(
  rolls: Texts,
  from: string,
  to: string,
): { gone: RollSymbol[]; come: RollSymbol[] } {
  const [before, after] = [lineTo(rolls, from), lineTo(rolls, to)];
  return {
    gone: rolls.symbols.filter((symbol) => isIn(symbol, before) && !isIn(symbol, after)),
    come: rolls.symbols.filter((symbol) => !isIn(symbol, before) && isIn(symbol, after)),
  };
}

/** An edit with the stretch of the axis it lies in: from the first to the last of the symbols it inserts and deletes. */
export interface PlacedEdit extends Edit {
  readonly from: AxisMm;
  readonly to: AxisMm;
}

/**
 * A version's edits in the order they lie along the roll, each with its place: the steps from the
 * text it is based on to its own. The first version has none, its text being where the others
 * begin.
 */
export function editsOf(rolls: Pick<Rolls, 'edits' | 'symbols'>, version: string): PlacedEdit[] {
  const symbols = new Map(rolls.symbols.map((symbol) => [symbol.id, symbol]));
  return rolls.edits
    .filter((edit) => edit.version === version)
    .map((edit) => {
      const changed = [...edit.inserts, ...edit.deletes].flatMap((id) => symbols.get(id) ?? []);
      return {
        ...edit,
        from: Math.min(...changed.map((symbol) => symbol.from)),
        to: Math.max(...changed.map((symbol) => symbol.to)),
      };
    })
    .sort((a, b) => a.from - b.from);
}

/**
 * The symbol of a take's version that a symbol the take names stands as: itself, but for the few
 * the edition has replaced since the take was made (`TakeOnRoll.replaced`), and null for one that
 * has nothing in its place.
 */
export function standsAs(take: Rolls['takes'][number], symbol: string): string | null {
  const replaced = take.replaced.find((r) => r.symbol === symbol);
  return replaced ? replaced.by : symbol;
}

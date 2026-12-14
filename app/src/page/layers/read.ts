// Reading the rolls (data/rolls.json): the file as fetched, a version's line of descent, and which
// symbols are in a version's text.
import { FORMAT, type RollSymbol, type Rolls } from './types.ts';

export class LayersError extends Error {
  override name = 'LayersError';
}

/** data/rolls.json as fetched and parsed, if it is of the format this code knows. */
export function rollsFrom(json: unknown): Rolls {
  if (typeof json !== 'object' || json === null || (json as { format?: unknown }).format !== FORMAT)
    throw new LayersError(`rolls.json is not of format ${FORMAT}`);
  return json as Rolls;
}

/** The versions a version descends from and itself, the first version first. */
export function lineTo(rolls: Pick<Rolls, 'versions'>, version: string): string[] {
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
 * The symbol of a take's version that a symbol the take names stands as: itself, but for those the
 * edition has replaced since the take was made (`TakeOnRoll.replaced`); null where nothing stands
 * in its place.
 */
export function standsAs(take: Rolls['takes'][number], symbol: string): string | null {
  const replaced = take.replaced.find((r) => r.symbol === symbol);
  return replaced ? replaced.by : symbol;
}

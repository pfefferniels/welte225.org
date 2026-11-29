// Reading the site's texts without a DOM: an attribute of an XML tag, and values of parsed JSON.

/** An attribute of an XML start tag, as written; null where it has none. */
export const attribute = (tag: string, name: string): string | null =>
  new RegExp(`(?:^|\\s)${name.replace('.', '\\.')}="([^"]*)"`).exec(tag)?.[1] ?? null;

export type Json = Readonly<Record<string, unknown>>;
export const isObject = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
export const string = (x: unknown): string | null => (typeof x === 'string' ? x : null);
export const number = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
/** The strings of an array; null where it is none. */
export const strings = (x: unknown): string[] | null =>
  Array.isArray(x)
    ? (x as readonly unknown[]).filter((item): item is string => typeof item === 'string')
    : null;

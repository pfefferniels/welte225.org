// Reading the site's texts without a DOM: attributes of an XML tag, values of parsed JSON, and the
// fields of the manifests the tools write, checked as they are read.

/** An attribute of an XML start tag, as written; null where it has none. */
export const attribute = (tag: string, name: string): string | null =>
  new RegExp(`(?:^|\\s)${name.replace('.', '\\.')}="([^"]*)"`).exec(tag)?.[1] ?? null;

/** An attribute of an XML start tag as a number; undefined where it has none or it is no number. */
export function numberAttribute(tag: string, name: string): number | undefined {
  const value = attribute(tag, name);
  return value === null || value === '' || !Number.isFinite(Number(value)) ? undefined : Number(value);
}

/** The number in an MEI element's `<extData type="…">`; NaN where it has none. */
export const extData = (body: string, type: string): number =>
  parseFloat(new RegExp(`<extData type="${type}">([^<]*)<`).exec(body)?.[1] ?? 'NaN');

export type Json = Readonly<Record<string, unknown>>;

export const isObject = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
export const isString = (x: unknown): x is string => typeof x === 'string';
export const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** A value as a string, or a finite number; null where it is none. */
export const string = (x: unknown): string | null => (isString(x) ? x : null);
export const number = (x: unknown): number | null => (isNumber(x) ? x : null);
/** The strings of an array; null where it is none. */
export const strings = (x: unknown): string[] | null =>
  Array.isArray(x) ? (x as readonly unknown[]).filter(isString) : null;

export class ManifestError extends Error {
  override name = 'ManifestError';
}

/** A manifest's field, which must pass `is` (else a ManifestError saying it is not `what`). */
export function field<T>(o: Json, key: string, is: (x: unknown) => x is T, what: string): T {
  const value = o[key];
  if (!is(value)) throw new ManifestError(`${key} is not ${what}`);
  return value;
}

/** A field that may be missing, as an object to spread: empty where it is. */
export function optional<K extends string, T>(
  o: Json,
  key: K,
  is: (x: unknown) => x is T,
  what: string,
): Partial<Record<K, T>> {
  if (o[key] === undefined) return {};
  return { [key]: field(o, key, is, what) } as Partial<Record<K, T>>;
}

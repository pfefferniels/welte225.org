// Checks for JSON read from files, and the fields of the manifests the tools write.

export type Json = Readonly<Record<string, unknown>>;

export const isObject = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
export const isString = (x: unknown): x is string => typeof x === 'string';
export const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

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

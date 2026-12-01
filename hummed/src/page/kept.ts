// A cache of what is made on request, by key: what is made always is kept for good; of the rest,
// those asked for last.

/** Made promises by key; `always`: never let go of. */
export type Kept<T> = Map<string, { readonly made: Promise<T>; readonly always: boolean }>;

/**
 * What is kept under `key`, or what `make` makes, kept from now on: of those not kept `always`, the
 * `most` asked for last. One that fails is dropped, to be made anew when asked for again.
 */
export function keptOr<T>(
  kept: Kept<T>,
  key: string,
  always: boolean,
  most: number,
  make: () => Promise<T>,
): Promise<T> {
  let entry = kept.get(key);
  // asked for again, it is the last to be let go of
  kept.delete(key);
  if (!entry) {
    const fresh = { made: make(), always };
    fresh.made.catch(() => {
      if (kept.get(key) === fresh) kept.delete(key);
    });
    entry = fresh;
  }
  kept.set(key, entry);
  let passing = [...kept.values()].filter((other) => !other.always).length;
  for (const [other, { always: stays }] of [...kept]) {
    if (passing <= most) break;
    if (stays || other === key) continue;
    kept.delete(other);
    passing--;
  }
  return entry.made;
}

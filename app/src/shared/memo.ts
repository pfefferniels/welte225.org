// Values made once.

/** `make`, each key's value made when first asked for and kept from then on. */
export function memo<K, V>(make: (key: K) => V): (key: K) => V {
  const made = new Map<K, { readonly value: V }>();
  return (key) => {
    const kept = made.get(key) ?? { value: make(key) };
    made.set(key, kept);
    return kept.value;
  };
}

/** A value made when first asked for and kept from then on. */
export function lazy<V>(make: () => V): () => V {
  const once = memo(make);
  return () => once(undefined);
}

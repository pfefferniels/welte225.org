// Order statistics, as the take's analysis reads frame values and timings.

/** The value at rank `q` (0 to 1) of `values` sorted, rounded to the nearest rank; 0 for none. */
export function percentile(values: ArrayLike<number>, q: number): number {
  if (values.length === 0) return 0;
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.round(q * (sorted.length - 1))];
}

/** The median (the upper one of an even count); 0 for none. */
export const median = (values: ArrayLike<number>): number => percentile(values, 0.5);

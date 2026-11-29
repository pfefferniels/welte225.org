// An emphasis: instructions of the MPM brought out, what they govern exaggerated and the rest held
// back. Its bounds and its key; worker/emphasis.ts makes the MPM that plays it.
import { clip } from './math.ts';

export interface Emphasis {
  /** The instructions brought out, by their xml:ids in the MPM. */
  readonly ids: readonly string[];
  /** How far what they govern is exaggerated beyond everything else: ×1 as it is. */
  readonly factor: number;
  /** How much is left of everything else: 1 as it is. */
  readonly attenuation: number;
  /** How far everything is exaggerated first, the named and the rest alike: ×1 (or none) as it is. */
  readonly base?: number;
}

/** The bounds of each value (espressivo refuses an attenuation of 0). */
export const EMPHASIS = { factor: [1, 1.9], attenuation: [0.05, 1], base: [1, 1.9] } as const;

const within = (x: number, [lo, hi]: readonly [number, number]): number =>
  Number.isFinite(x) ? clip(x, lo, hi) : 1;

/**
 * An emphasis as it is applied: within the bounds, each id once, nothing named where naming changes
 * nothing; undefined where none of it changes anything.
 */
export function emphasisOf(emphasis: Emphasis | undefined): Emphasis | undefined {
  if (!emphasis) return undefined;
  const ids = [...new Set(emphasis.ids)];
  const factor = within(emphasis.factor, EMPHASIS.factor);
  const attenuation = within(emphasis.attenuation, EMPHASIS.attenuation);
  const base = within(emphasis.base ?? 1, EMPHASIS.base);
  const named = ids.length > 0 && (factor !== 1 || attenuation !== 1);
  if (!named && base === 1) return undefined;
  const all = base === 1 ? {} : { base };
  return named ? { ids, factor, attenuation, ...all } : { ids: [], factor: 1, attenuation: 1, ...all };
}

/** What tells emphases apart: the same key, the same MPM, whatever the order of the ids. */
export function emphasisKey(emphasis: Emphasis): string {
  const { ids, factor, attenuation, base } = emphasisOf(emphasis) ?? { ids: [], factor: 1, attenuation: 1 };
  return `${[...ids].sort().join(' ')}×${factor}÷${attenuation}${base === undefined ? '' : `^${base}`}`;
}

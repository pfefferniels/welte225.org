// Instructions of the MPM brought out: what they govern is played more than it is, and everything
// else is held back, so that what a remark says of a passage is heard in it. The worker makes the
// MPM that plays so (worker/emphasis.ts, with espressivo); this is what the page and the worker both
// need of an emphasis: its bounds, and what tells one from another.
import { clip } from './math.ts';

export interface Emphasis {
  /** The instructions brought out, by their xml:ids in the MPM. */
  readonly ids: readonly string[];
  /** How far what they govern is exaggerated, beyond what everything is: ×1 as it is. */
  readonly factor: number;
  /** How much is left of everything else: 1 as it is. */
  readonly attenuation: number;
  /**
   * How far everything is exaggerated first, what is brought out and the rest alike, so that what
   * is brought out stands out of that: ×1 (or none) as it is.
   */
  readonly base?: number;
}

/**
 * The bounds: what is brought out is never played less than everything is, nor twice as much again;
 * the rest is held back to a twentieth at the most (espressivo takes no attenuation of nothing);
 * and everything is never played less than it is, nor twice as much.
 */
export const EMPHASIS = { factor: [1, 1.9], attenuation: [0.05, 1], base: [1, 1.9] } as const;

const within = (x: number, [lo, hi]: readonly [number, number]): number =>
  Number.isFinite(x) ? clip(x, lo, hi) : 1;

/**
 * An emphasis as it is applied: within the bounds, each id once; nothing named where no instruction
 * is or it would change nothing. None where all of it would change nothing.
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

/** What tells emphases apart: the same key, the same MPM (the order of the ids makes no difference). */
export function emphasisKey(emphasis: Emphasis): string {
  const { ids, factor, attenuation, base } = emphasisOf(emphasis) ?? { ids: [], factor: 1, attenuation: 1 };
  return `${[...ids].sort().join(' ')}×${factor}÷${attenuation}${base === undefined ? '' : `^${base}`}`;
}

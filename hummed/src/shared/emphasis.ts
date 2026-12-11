// An emphasis: instructions of the MPM brought out by contrast, what they govern exaggerated as far as
// everything is and the rest held back, to nothing. Its bounds and its key; worker/emphasis.ts makes
// the MPM that plays it.
import { clip } from './math.ts';

export interface Emphasis {
  /** The instructions brought out, by their xml:ids in the MPM. */
  readonly ids: readonly string[];
  /**
   * How much is left of everything they do not govern: 1 as it is, 0 nothing (a tempo held back to
   * nothing is a constant tempo, a loudness a constant loudness).
   */
  readonly attenuation: number;
  /**
   * How far what is played is exaggerated: what the instructions govern, or everything where none is
   * named. ×1 (or none) as it is.
   */
  readonly base?: number;
}

/** The bounds of each value. */
export const EMPHASIS = { attenuation: [0, 1], base: [1, 1.9] } as const;

const within = (x: number, [lo, hi]: readonly [number, number]): number =>
  Number.isFinite(x) ? clip(x, lo, hi) : 1;

/**
 * An emphasis as it is applied: within the bounds, each id once, nothing named where naming changes
 * nothing; undefined where none of it changes anything.
 */
export function emphasisOf(emphasis: Emphasis | undefined): Emphasis | undefined {
  if (!emphasis) return undefined;
  const ids = [...new Set(emphasis.ids)];
  const attenuation = within(emphasis.attenuation, EMPHASIS.attenuation);
  const base = within(emphasis.base ?? 1, EMPHASIS.base);
  const all = base === 1 ? {} : { base };
  if (ids.length > 0 && (attenuation !== 1 || base !== 1)) return { ids, attenuation, ...all };
  return base === 1 ? undefined : { ids: [], attenuation: 1, ...all };
}

/** What tells emphases apart: the same key, the same MPM, whatever the order of the ids. */
export function emphasisKey(emphasis: Emphasis): string {
  const { ids, attenuation, base } = emphasisOf(emphasis) ?? { ids: [], attenuation: 1 };
  return `${[...ids].sort().join(' ')}÷${attenuation}${base === undefined ? '' : `^${base}`}`;
}

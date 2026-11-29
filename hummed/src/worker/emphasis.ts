// The MPM with an emphasis brought out (shared/emphasis.ts): `spotlightMpm` damps every dimension but
// those the named instructions govern, and `exaggerateMpm` takes those further, on top of a base for
// all. The shapes of transitions and the imprecision are left alone.
import { EXPRESSION_DIMENSIONS, exaggerateMpm, spotlightMpm, type ExpressionDimension } from 'espressivo';
import { emphasisOf, type Emphasis } from '../shared/emphasis.ts';

/** What a base exaggerates: every dimension but the shapes of transitions and the imprecision. */
const EVERY: readonly ExpressionDimension[] = EXPRESSION_DIMENSIONS.filter(
  (dimension) => !dimension.endsWith('Shape') && !dimension.startsWith('imprecision'),
);

export interface BroughtOut {
  readonly mpm: string;
  /** The instructions named that the MPM has; none where it is left as it is. */
  readonly present: readonly string[];
  /** The dimensions they govern: left undamped, and exaggerated but for their shapes. */
  readonly spared: readonly ExpressionDimension[];
}

const asItIs = (mpm: string): BroughtOut => ({ mpm, present: [], spared: [] });

/**
 * Bring an emphasis out. The ids are left out where the MPM has none of them, and all of them where
 * espressivo refuses the selection (as it does an id of what governs no dimension, a style).
 */
export function bringOut(mpm: string, asked: Emphasis | undefined): BroughtOut {
  const emphasis = emphasisOf(asked);
  if (!emphasis) return asItIs(mpm);
  const base = emphasis.base ?? 1;
  let present = emphasis.ids.filter((id) => mpm.includes(`xml:id="${id}"`));
  let damped: ReturnType<typeof spotlightMpm> | null = null;
  if (present.length > 0)
    try {
      damped = spotlightMpm(mpm, { ids: present, attenuation: emphasis.attenuation });
    } catch {
      present = [];
    }
  if (!damped && base === 1) return asItIs(mpm);
  const spared = damped?.spared ?? [];
  const named = spared.filter((dimension) => !dimension.endsWith('Shape'));
  const factors = Object.fromEntries(
    [...new Set([...EVERY, ...named])].flatMap((dimension) => {
      const factor = base * (named.includes(dimension) ? emphasis.factor : 1);
      return factor === 1 ? [] : [[dimension, factor]];
    }),
  );
  return { mpm: exaggerateMpm(damped?.mpm ?? mpm, { factors }).mpm, present: damped ? present : [], spared };
}

/** The MPM with an emphasis brought out; as it is without one. */
export const emphasised = (mpm: string, emphasis: Emphasis | undefined): string =>
  bringOut(mpm, emphasis).mpm;

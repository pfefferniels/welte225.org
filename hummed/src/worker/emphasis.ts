// The MPM with some of its instructions brought out (shared/emphasis.ts), as espressivo makes it:
// `spotlightMpm` leaves the dimensions the named instructions govern as they are and damps every
// other; `exaggerateMpm` then takes those dimensions further. With a base, every dimension is
// taken that far first, and those of the instructions named as far again on top of it: what is
// brought out stands out of what everything is, however exaggerated that is. What a dimension's
// transitions are shaped like is left alone: exaggerated, a late ritardando is squeezed into its
// last chord. The imprecision the MPM may have is not exaggerated. A setting's own exaggeration
// (shared/shape.ts) comes on top of all this, as it does of the MPM as it is: the MPM brought out
// takes its place before anything is made of it (materials.ts).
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
 * Bring instructions out, on everything exaggerated by the base. What is named is left out where
 * the MPM has none of the instructions, and where espressivo refuses the selection: it brings out
 * all of it or nothing, and an id on what governs no dimension (a definition, a style) is refused.
 * The MPM stays as it is where there is nothing left to do.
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

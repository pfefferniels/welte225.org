// The MPM with an emphasis brought out (shared/emphasis.ts), by contrast: the dimensions the named
// instructions govern are exaggerated as far as everything is (the `base`), but for their shapes, and
// every other dimension is held back toward its neutral, the tempo toward one tempo and the loudness
// toward one loudness, around the performance's own (espressivo's `global` scope). With nothing
// named, everything is exaggerated by the base but the shapes of transitions and the imprecision.
// The voice follows an MPM of its own, timed as the piano's but far less exaggerated otherwise.
import {
  EXPRESSION_DIMENSIONS,
  exaggerateMpm,
  spotlightMpm,
  type ExaggerationFactors,
  type ExpressionDimension,
} from 'espressivo';
import { emphasisOf, type Emphasis } from '../shared/emphasis.ts';
import { TIMING } from './levels.ts';

/** What a base exaggerates: every dimension but the shapes of transitions and the imprecision. */
const EVERY: readonly ExpressionDimension[] = EXPRESSION_DIMENSIONS.filter(
  (dimension) => !dimension.endsWith('Shape') && !dimension.startsWith('imprecision'),
);

/**
 * What is left of a dimension held back to nothing. espressivo leaves a transition as it is rather
 * than make it constant, so not quite nothing: a thousandth, which is not heard (the tempi of 28 to 89
 * bpm all come within 0.2 % of 56).
 */
const NOTHING = 1e-3;

/**
 * How much of an emphasis's exaggeration the voice takes in its own gestures, the dimensions that do
 * not move notes in time (the dynamics, the articulation, the accents): the base to this power, ×1.9
 * becoming ×1.17. The voice hums along with the piano, so it keeps the piano's timing, but its
 * loudness swells and falls far less than the piano's.
 */
export const VOICE_SHARE = 0.25;

export interface BroughtOut {
  readonly mpm: string;
  /** The instructions named that the MPM has; none where it is left as it is. */
  readonly present: readonly string[];
  /** The dimensions they govern: exaggerated but for their shapes, and not held back. */
  readonly spared: readonly ExpressionDimension[];
}

const asItIs = (mpm: string): BroughtOut => ({ mpm, present: [], spared: [] });

/** The factors that leave out what is as it is. */
const factorsOf = (factor: (dimension: ExpressionDimension) => number): ExaggerationFactors =>
  Object.fromEntries(
    EXPRESSION_DIMENSIONS.flatMap((dimension) => {
      const f = factor(dimension);
      return f === 1 ? [] : [[dimension, f]];
    }),
  );

/**
 * Bring an emphasis out. The ids are left out where the MPM has none of them, and all of them where
 * espressivo refuses the selection (as it does an id of what governs no dimension, a style). The
 * dimensions that do not move notes in time are exaggerated by the base to the power `own` (the
 * voice's `VOICE_SHARE`; 1, as far as the rest, for the piano).
 */
export function bringOut(mpm: string, asked: Emphasis | undefined, own = 1): BroughtOut {
  const emphasis = emphasisOf(asked);
  if (!emphasis) return asItIs(mpm);
  const exaggerated = emphasis.base ?? 1;
  const baseOf = (dimension: ExpressionDimension): number =>
    TIMING.has(dimension) ? exaggerated : exaggerated ** own;
  let present = emphasis.ids.filter((id) => mpm.includes(`xml:id="${id}"`));
  let selected: ReturnType<typeof spotlightMpm> | null = null;
  if (present.length > 0)
    try {
      // what the ids govern, and nothing held back yet
      selected = spotlightMpm(mpm, { ids: present, attenuation: 1 });
    } catch {
      present = [];
    }
  if (!selected) {
    if (exaggerated === 1) return asItIs(mpm);
    const factors = factorsOf((dimension) => (EVERY.includes(dimension) ? baseOf(dimension) : 1));
    return { mpm: exaggerateMpm(mpm, { factors }).mpm, present: [], spared: [] };
  }
  const { spared } = selected;
  const held = Math.max(emphasis.attenuation, NOTHING);
  const factors = factorsOf((dimension) =>
    !spared.includes(dimension) ? held : EVERY.includes(dimension) ? baseOf(dimension) : 1,
  );
  return { mpm: exaggerateMpm(selected.mpm, { factors, scope: 'global' }).mpm, present, spared };
}

/** The MPM with an emphasis brought out; as it is without one. */
export const emphasised = (mpm: string, emphasis: Emphasis | undefined): string =>
  bringOut(mpm, emphasis).mpm;

/**
 * Whether the voice follows an MPM of its own with an emphasis brought out: where it exaggerates
 * anything; where it only holds back, the voice holds back as much as the piano.
 */
export const voiceOwn = (emphasis: Emphasis | undefined): boolean => (emphasisOf(emphasis)?.base ?? 1) > 1;

/** The MPM the voice follows with an emphasis brought out: timed as the piano's, exaggerated only `VOICE_SHARE` as far otherwise. */
export const voiceEmphasised = (mpm: string, emphasis: Emphasis | undefined): string =>
  voiceOwn(emphasis) ? bringOut(mpm, emphasis, VOICE_SHARE).mpm : emphasised(mpm, emphasis);

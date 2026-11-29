// What espressivo is told at a shape (shared/shape.ts): the factors the MPM is exaggerated by for the
// piano and for the voice, and the MPM at another tempo.
import {
  EXPRESSION_DIMENSIONS,
  type ExaggerationFactors,
  type ExpressionDimension,
  weightedFactors,
} from 'espressivo';

// for the tools, which import the table from here
export * from '../shared/shape.ts';

/** The dimensions that move notes in time, which the voice takes as far as the piano. */
const TIMING: ReadonlySet<ExpressionDimension> = new Set<ExpressionDimension>([
  'tempo',
  'tempoShape',
  'rubato',
  'asynchrony',
  'ornamentSpread',
  'ornamentSpacing',
  'imprecisionTiming',
]);

/** The piano at level `s`: espressivo's weighting of the dimensions; null at 1, the MPM as it is. */
export function pianoFactors(s: number): ExaggerationFactors | null {
  return Math.abs(s - 1) < 1e-9 ? null : weightedFactors(s, {});
}

/** The voice: the dimensions that move notes in time at `timing` (the piano's), the others at `level`. */
export function voiceFactors(timing: number, level: number): ExaggerationFactors {
  return Object.fromEntries(EXPRESSION_DIMENSIONS.map((d) => [d, TIMING.has(d) ? timing : level]));
}

/**
 * The MPM with every tempo ×`factor` (`bpm` and `transition.to`). What is counted in ticks goes by
 * as much sooner; what the MPM gives in milliseconds (its grace notes) stays as long.
 */
export const atTempo = (mpm: string, factor: number): string =>
  factor === 1
    ? mpm
    : mpm.replace(/<tempo\b[^>]*>/g, (tempo) =>
        tempo.replace(
          /\b(bpm|transition\.to)="(\d+(?:\.\d+)?)"/g,
          (_, name: string, value: string) => `${name}="${String(Number(value) * factor)}"`,
        ),
      );

/** The MPM with every dynamics map rendered within notes too, for the voice's effort curve. */
export const withSubNoteDynamics = (mpm: string): string =>
  mpm.replace(/<dynamics /g, '<dynamics subNoteDynamics="true" ');

// What the MPM is made at a shape (shared/shape.ts): exaggerated for the piano and for the voice, at
// another tempo, and with its dynamics rendered within notes.
import {
  DYNAMICS_MAP,
  EXPRESSION_DIMENSIONS,
  exaggerateMpm,
  SelectionNotFoundError,
  spotlightMpm,
  TEMPO_MAP,
  weightedFactors,
  writeMpm,
  type ExaggerationFactors,
  type ExpressionDimension,
  type MpmRecord,
  type TempoRecord,
} from 'espressivo';
import { mpmFrom, withEntries } from '../shared/documents.ts';

/** The dimensions that move notes in time, which the voice takes as far as the piano. */
export const TIMING: ReadonlySet<ExpressionDimension> = new Set<ExpressionDimension>([
  'tempo',
  'tempoShape',
  'rubato',
  'asynchrony',
  'ornamentSpread',
  'ornamentSpacing',
  'imprecisionTiming',
]);

/** A factor for each dimension, those left as they are left out. */
export const factorsOf = (factor: (dimension: ExpressionDimension) => number): ExaggerationFactors =>
  Object.fromEntries(
    EXPRESSION_DIMENSIONS.map((dimension) => [dimension, factor(dimension)] as const).filter(
      ([, by]) => by !== 1,
    ),
  );

/** The piano at level `s`: espressivo's weighting of the dimensions; none at 1. */
export const pianoFactors = (s: number): ExaggerationFactors =>
  Math.abs(s - 1) < 1e-9 ? {} : weightedFactors(s, {});

/** The voice: the dimensions that move notes in time at `timing` (the piano's), the others at `level`. */
export const voiceFactors = (timing: number, level: number): ExaggerationFactors =>
  factorsOf((dimension) => (TIMING.has(dimension) ? timing : level));

/**
 * The MPM exaggerated by the factors, each gesture around its own middle, or with the scope `global`
 * the performance's; itself without a factor.
 */
// [knowledge] Written and read again although espressivo exaggerates and spotlights records too: at
// 0d98267 that throws on a record with nodes added to it, such as the definitions of `bringOut`.
// Reported to espressivo#28; the record forms can take over once it is fixed.
export const exaggerated = (mpm: MpmRecord, factors: ExaggerationFactors, scope?: 'global'): MpmRecord =>
  Object.keys(factors).length === 0
    ? mpm
    : mpmFrom(exaggerateMpm(writeMpm(mpm), { factors, ...(scope && { scope }) }).mpm);

/**
 * The dimensions the instructions of these ids govern; null where espressivo can bring out none of
 * them because one governs nothing, as a definition does.
 */
export function governedBy(mpm: MpmRecord, ids: readonly string[]): readonly ExpressionDimension[] | null {
  try {
    return spotlightMpm(writeMpm(mpm), { ids, attenuation: 1 }).spared;
  } catch (error) {
    if (error instanceof SelectionNotFoundError) return null;
    throw error;
  }
}

const scaled = (level: TempoRecord['bpm'], factor: number): TempoRecord['bpm'] =>
  typeof level === 'number' ? level * factor : level;

/**
 * The MPM with every tempo ×`factor`. What is counted in ticks goes by as much sooner; what the MPM
 * gives in milliseconds stays as long.
 */
export const atTempo = (mpm: MpmRecord, factor: number): MpmRecord =>
  factor === 1
    ? mpm
    : withEntries(mpm, TEMPO_MAP, (entries) =>
        entries.map((entry) =>
          entry.kind === 'tempo'
            ? {
                ...entry,
                bpm: scaled(entry.bpm, factor),
                transitionTo: scaled(entry.transitionTo, factor),
              }
            : entry,
        ),
      );

/** The MPM with its dynamics rendered within notes too, for the voice's effort curve. */
export const withSubNoteDynamics = (mpm: MpmRecord): MpmRecord =>
  withEntries(mpm, DYNAMICS_MAP, (entries) =>
    entries.map((entry) => (entry.kind === 'dynamics' ? { ...entry, subNoteDynamics: true } : entry)),
  );

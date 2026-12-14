// The piano's two parts in a shape: the piece and its harmonies performed with the MPM exaggerated
// and as fast as the shape has it, struck as inexactly (imprecision.ts). Each plan carries them, and
// `npm run pianoteq` renders them.
import { exaggerateMpm, performMsmToData } from 'espressivo';
import {
  readDynamics,
  readPerformance,
  repair,
  type DynamicsCurve,
  type Note,
  type PedalPoint,
  type Performance,
} from '../hummer/performance.ts';
import type { PedalStep, PianoPart } from '../shared/piano.ts';
import type { Shape } from '../shared/shape.ts';
import { PAD_MS } from '../shared/units.ts';
import { imprecise } from './imprecision.ts';
import { atTempo, pianoFactors, withSubNoteDynamics } from './levels.ts';
import { firstStrikes, strikesInOrder } from './repeats.ts';

/**
 * What the piano plays from: the piece's score (MSM) and MPM, as it is or struck again (repeats.ts),
 * and a reduction's (reductions.ts).
 */
export interface PianoScore {
  readonly msm: string;
  readonly mpm: string;
  readonly harmonies: string;
  readonly harmoniesMpm: string;
}

const PAD = PAD_MS / 1000;
const steps = (points: readonly PedalPoint[]): PedalStep[] =>
  points.map((p) => ({ at: p.ms / 1000 + PAD, value: p.value }));

/** A performed part in a rendering's time, its keys in the order they are pressed. */
function pianoPart({ notes, sustain, soft }: Performance): PianoPart {
  return {
    keys: notes
      .map((n) => ({
        on: n.onMs / 1000 + PAD,
        off: n.endMs / 1000 + PAD,
        pitch: n.pitch,
        // an exaggerated roll's gradient can take a quiet note below nothing
        velocity: Math.max(1, n.velocity),
      }))
      .sort((a, b) => a.on - b.on),
    sustain: steps(sustain),
    soft: steps(soft),
  };
}

/** The MPM as the piano performs it in a shape: exaggerated, then faster. */
export function pianoMpm(mpm: string, shape: Shape): string {
  const factors = pianoFactors(shape.pianoExaggeration);
  return atTempo(factors ? exaggerateMpm(mpm, { factors }).mpm : mpm, shape.tempo);
}

/**
 * Where the first strikes of the notes struck again (repeats.ts) come without the MPM's
 * ornaments, by id; none where no note is.
 */
function unornamented(msm: string, mpm: string): Map<string, Note> {
  const firsts = firstStrikes(msm, mpm);
  if (!firsts) return new Map();
  const { notes } = readPerformance(performMsmToData(firsts, { expandOrnaments: false }));
  return new Map(notes.map((n) => [n.id, n]));
}

/**
 * A score performed with an MPM in a shape, struck as inexactly, its strays put right (`repair`),
 * the strikes of a note struck again (repeats.ts) one after the other: where the ornaments are
 * expanded, following a first strike that one moves.
 */
function performedPart(msm: string, mpm: string, shape: Shape, expandOrnaments: boolean): Performance {
  const performance = readPerformance(imprecise(performMsmToData({ msm, mpm }, { expandOrnaments }), shape));
  repair(performance.notes);
  const plain = expandOrnaments ? unornamented(msm, mpm) : undefined;
  return { ...performance, notes: strikesInOrder(performance.notes, plain) };
}

/**
 * The piano's two parts performed in a shape, each on demand. The piece's grace notes are ornaments
 * its MPM expands; a reduction's MPM has none, and its arpeggios are left as they are.
 */
export const performedParts = (
  score: PianoScore,
  shape: Shape,
): { readonly piece: () => Performance; readonly harmonies: () => Performance } => ({
  piece: () => performedPart(score.msm, pianoMpm(score.mpm, shape), shape, true),
  harmonies: () => performedPart(score.harmonies, pianoMpm(score.harmoniesMpm, shape), shape, false),
});

/** The dynamics the piano plays the piece at in a shape, over the time of its performance. */
export const pianoDynamics = (score: PianoScore, shape: Shape): DynamicsCurve =>
  readDynamics(
    performMsmToData(
      { msm: score.msm, mpm: withSubNoteDynamics(pianoMpm(score.mpm, shape)) },
      { expandOrnaments: false },
    ),
  );

/** The piano's two parts in a shape. */
export function performPiano(
  score: PianoScore,
  shape: Shape,
): { readonly piece: PianoPart; readonly harmonies: PianoPart } {
  const performed = performedParts(score, shape);
  return { piece: pianoPart(performed.piece()), harmonies: pianoPart(performed.harmonies()) };
}

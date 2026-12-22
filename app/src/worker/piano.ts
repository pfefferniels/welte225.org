// The piano's two parts in a shape: the piece and its harmonies performed with the MPM exaggerated
// and as fast as the shape has it, struck as inexactly. Each plan carries them, and `npm run
// pianoteq` renders them.
import type { MpmRecord } from 'espressivo';
import { readDynamics, type DynamicsCurve } from '../hummer/performance.ts';
import type { Score } from '../shared/documents.ts';
import {
  performScore,
  readPerformance,
  type ControlPoint,
  type Note,
  type Performance,
} from '../shared/performance.ts';
import type { PedalStep, PianoPart } from '../shared/piano.ts';
import type { Shape } from '../shared/shape.ts';
import { PAD_MS } from '../shared/units.ts';
import { imprecise } from './imprecision.ts';
import { atTempo, exaggerated, pianoFactors, withSubNoteDynamics } from './levels.ts';
import { firstStrikes, strikesInOrder } from './repeats.ts';

/** What the piano plays from. */
export interface PianoScore {
  /** The piece, as it is or struck again (repeats.ts). */
  readonly piece: Score;
  /** A reduction (reductions.ts). */
  readonly harmonies: Score;
}

const PAD = PAD_MS / 1000;
const steps = (points: readonly ControlPoint[]): PedalStep[] =>
  points.map((p) => ({ at: p.ms / 1000 + PAD, value: p.value }));

/** A performed part in a rendering's time, its keys in the order they are pressed. */
const pianoPart = ({ notes, sustain, soft }: Performance): PianoPart => ({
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
});

/** The MPM as the piano performs it in a shape: exaggerated, then faster. */
export const pianoMpm = (mpm: MpmRecord, shape: Shape): MpmRecord =>
  atTempo(exaggerated(mpm, pianoFactors(shape.pianoExaggeration)), shape.tempo);

/** The first strikes of the notes struck again, performed without ornaments, by id. */
function unornamented(score: Score): Map<string, Note> {
  const firsts = firstStrikes(score);
  const notes = firsts ? readPerformance(performScore(firsts, { expandOrnaments: false })).notes : [];
  return new Map(notes.map((note) => [note.id, note]));
}

/** A score performed in a shape, the strikes of a note struck again one after the other. */
function performedPart({ msm, mpm }: Score, shape: Shape, expandOrnaments: boolean): Performance {
  const score = { msm, mpm: pianoMpm(mpm, shape) };
  const performance = readPerformance(performScore(score, { expandOrnaments }));
  return {
    ...performance,
    notes: strikesInOrder(
      imprecise(performance.notes, shape),
      expandOrnaments ? unornamented(score) : undefined,
    ),
  };
}

/**
 * The piano's two parts performed in a shape, each on demand. The piece's grace notes are ornaments
 * its MPM expands; a reduction's MPM has none, and its arpeggios are left as they are.
 */
export const performedParts = (
  { piece, harmonies }: PianoScore,
  shape: Shape,
): { readonly piece: () => Performance; readonly harmonies: () => Performance } => ({
  piece: () => performedPart(piece, shape, true),
  harmonies: () => performedPart(harmonies, shape, false),
});

/** The dynamics the piano plays the piece at in a shape, over the time of its performance. */
export const pianoDynamics = ({ piece }: PianoScore, shape: Shape): DynamicsCurve =>
  readDynamics(
    performScore(
      { msm: piece.msm, mpm: withSubNoteDynamics(pianoMpm(piece.mpm, shape)) },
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

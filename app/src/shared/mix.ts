// What is heard at an elaboration (shared/shape.ts): the gains of the humming and of the piano's part
// that sounds there, and the settings the voice is rendered for.
import { clip } from './math.ts';
import { ELABORATION, isPiece, pianoDb, pianoPlays, stepAt, voiceDb, voiceFollows } from './shape.ts';

/** The table's level for silence (dB). */
const OFF_DB = -60;
const gain = (db: number): number => (db <= OFF_DB ? 0 : Math.pow(10, db / 20));

/** The gains of the humming and of the piano's two parts, of which one sounds at a time. */
export interface Mix {
  readonly hum: number;
  readonly harmonies: number;
  readonly piece: number;
}

export function mix(elaboration: number): Mix {
  const e = clip(elaboration, 0, 1);
  const plays = pianoPlays(e);
  const piano = gain(pianoDb(e));
  return {
    hum: gain(voiceDb(e)),
    harmonies: plays !== 'none' && !isPiece(plays) ? piano : 0,
    piece: isPiece(plays) ? piano : 0,
  };
}

/** A stretch of the table: where what the piano plays and what the voice follows (and the step) are the same. */
const stretchOf = (e: number): string => `${pianoPlays(e)} ${voiceFollows(e)} ${stepAt(e) ?? ''}`;

/** Outside a step, the voice is rendered in steps of 1/20. */
const ELABORATION_STEPS = 20;

/**
 * The elaboration the voice is rendered for: within a step, the step's point; elsewhere the nearest
 * 1/20 in the same stretch of the table (else the nearest 1/100), so that what is rendered is what
 * the table has there.
 */
export const voiceElaboration = (elaboration: number): number => {
  const e = clip(elaboration, 0, 1);
  const step = stepAt(e);
  if (step !== null) return step;
  const near = Math.round(e * ELABORATION_STEPS) / ELABORATION_STEPS;
  if (stretchOf(near) === stretchOf(e)) return near;
  const side =
    (near > e ? Math.floor(e * ELABORATION_STEPS) : Math.ceil(e * ELABORATION_STEPS)) / ELABORATION_STEPS;
  return stretchOf(side) === stretchOf(e) ? side : Math.round(e * 100) / 100;
};

/**
 * The settings rendered ahead (voice/, piano/pianoteq/): those the roll plays with nothing brought
 * out, the table's points where the piano plays the accompaniment, the piece on sixteenths, and the
 * piece.
 */
export const RENDERED: readonly number[] = (['accompaniment', 'piece on sixteenths', 'piece'] as const)
  .map((plays) => voiceElaboration(ELABORATION.points[ELABORATION.piano.plays.indexOf(plays)]))
  .sort((a, b) => a - b);

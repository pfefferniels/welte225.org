// What is heard at a setting of the elaboration table (shared/shape.ts): the humming, and the
// piano's part it plays there, the harmonic reductions or the piece, each as loud as the table has
// it, the humming quieter and quieter as a pianist hums along.
import { ELABORATION, isPiece, pianoDb, pianoPlays, stepAt, voiceDb, voiceFollows } from '../shared/shape.ts';

const gain = (db: number): number => (db <= -60 ? 0 : Math.pow(10, db / 20));

/** The gains of the humming and of the piano's two parts, of which one sounds at a time. */
export interface Mix {
  readonly hum: number;
  readonly harmonies: number;
  readonly piece: number;
}

const unit = (x: number): number => Math.min(1, Math.max(0, x));

/** The gains at an elaboration: the humming, and the piano's part there, as loud as the table has them. */
export function mix(elaboration: number): Mix {
  const e = unit(elaboration);
  const plays = pianoPlays(e);
  const piano = gain(pianoDb(e));
  return {
    hum: gain(voiceDb(e)),
    harmonies: plays !== 'none' && !isPiece(plays) ? piano : 0,
    piece: isPiece(plays) ? piano : 0,
  };
}

/**
 * Which stretch of the table an elaboration is in: where what the piano plays and what the voice
 * follows are the same, and within a step, the step's.
 */
const stretchOf = (e: number): string => `${pianoPlays(e)} ${voiceFollows(e)} ${stepAt(e) ?? ''}`;

/**
 * The elaboration the voice is rendered for: within a step, the step's point (the stretch is one
 * setting); elsewhere in steps of 0.05, and the step on the near side of a border, so that what is
 * rendered is what is heard.
 */
const ELABORATION_STEPS = 20;
export const voiceElaboration = (elaboration: number): number => {
  const e = unit(elaboration);
  const step = stepAt(e);
  if (step !== null) return step;
  const near = Math.round(e * ELABORATION_STEPS) / ELABORATION_STEPS;
  if (stretchOf(near) === stretchOf(e)) return near;
  const side =
    (near > e ? Math.floor(e * ELABORATION_STEPS) : Math.ceil(e * ELABORATION_STEPS)) / ELABORATION_STEPS;
  return stretchOf(side) === stretchOf(e) ? side : Math.round(e * 100) / 100;
};

/**
 * The settings rendered ahead, the voice (voice/) and the piano (piano/pianoteq/), at the
 * elaborations the voice is rendered for: those the roll plays with nothing brought out, which a
 * passage is then played from (described/passage.ts). They are the table's points where the piano
 * plays the accompaniment (the inner voice, described/fader.ts: `INNER`), the piece struck again in
 * sixteenths (an idea's passage, described/local.ts: `SIXTEENTHS`) and the piece (as Grünfeld plays
 * it, `PIECE`). Any other setting the workers render as it is asked for.
 */
export const RENDERED: readonly number[] = (['accompaniment', 'piece on sixteenths', 'piece'] as const)
  .map((plays) => voiceElaboration(ELABORATION.points[ELABORATION.piano.plays.indexOf(plays)]))
  .sort((a, b) => a - b);

// The elaboration table: at points from 0 to 1, what the piano plays and how loud, exaggerated, fast
// and inexact; what the voice follows and how loud, exaggerated, loose and readily heard. Between
// points a number follows a monotone cubic and a choice holds; a step holds every value to the next.
import { clip, monotoneCubic } from './math.ts';
import type { Setting } from './protocol.ts';

/**
 * The harmonic reductions (worker/reductions.ts): in half notes, and the same struck again on every
 * quarter; in quarter notes, and the same on every eighth; the accompaniment (reduction/harmonies.mei).
 */
export type Reduced = 'halves' | 'halves on quarters' | 'quarters' | 'quarters on eighths' | 'accompaniment';
/** The piece, and the same struck again (worker/repeats.ts): every note on every eighth, the melody on every sixteenth. */
export type PieceVersion = 'piece' | 'piece on eighths' | 'piece on sixteenths';
/** What the piano plays. */
export type Plays = 'none' | Reduced | PieceVersion;
/**
 * What the voice follows: a reduction, humming one held note per chord; the piece, humming the
 * melodic reduction over it; or the melody, the piece's top voice, which it sings.
 */
export type Follows = Reduced | 'piece' | 'melody';

/**
 * The octaves the voice sings the melody by, against the piano; the melodic reduction it hums
 * otherwise (reduction/reduction.mei) is written as far under the melody.
 */
export const MELODY_OCTAVES = -2;

export const isPiece = (plays: Plays): plays is PieceVersion => plays.startsWith('piece');

/** The table's points, set by ear in the tuner. */
export const ELABORATION = {
  points: [0, 0.14, 0.29, 0.43, 0.57, 0.71, 0.86],
  steps: [false, false, false, false, false, false, false],
  piano: {
    plays: [
      'halves',
      'accompaniment',
      'quarters',
      'quarters',
      'piece on eighths',
      'piece on sixteenths',
      'piece',
    ] as readonly Plays[],
    /** dB; −60 is off. */
    db: [-3, 0, -1, 0, -1, 0, 0],
    /** How far the MPM is exaggerated for the piano, and for the voice in timing: ×1 as Grünfeld. */
    exaggeration: [1.4, 1.5, 1.7, 1.4, 1.3, 1.1, 1.098],
    /** How much faster than Grünfeld, the piano and the voice alike. */
    tempo: [2.4, 1.5, 1.1, 1, 0.8, 0.7, 1],
    /** How inexactly struck: ms off, one standard deviation (`IMPRECISION`). */
    ms: [50, 10, 4, 0, 0, 0, 0],
  },
  voice: {
    follows: ['halves', 'melody', 'piece', 'quarters', 'piece', 'piece', 'piece'] as readonly Follows[],
    /** dB; −60 is off. */
    db: [-6, 0, -8, -20, -24, -52, -52.153],
    /**
     * How far its own gestures are exaggerated: the dynamics, the articulation and the rest. Less than
     * Grünfeld's, the piano's however far: an inner voice swells and falls far less than the playing.
     */
    exaggeration: [0.8, 0.6, 0.7, 0.625, 0.65, 0.6, 0.6],
    /** How loosely it keeps to the written pitch, 0 to 1. */
    looseness: [0.7, 0.71, 0.71, 0.72, 0.74, 0.85, 1],
    /**
     * How much the maps must move for it to be heard wholly, at Grünfeld's tempo (`threshold`): four
     * fifths of what it was while the voice swelled as far as Grünfeld's, so that, its dynamics moving
     * less, it sinks inward no more often.
     */
    presence: [0.16, 0.24, 0.32, 0.24, 0.16, 0.08, 0.04],
  },
} as const;

const { points, steps } = ELABORATION;
/** A point counts from this far below it, so that an elaboration written as the point is at it. */
const AT_POINT = 1e-9;

/** The point whose stretch an elaboration is in (up to the next point), or −1 before the first. */
function segmentAt(e: number): number {
  let k = -1;
  points.forEach((p, i) => {
    if (p <= e + AT_POINT && i < points.length - 1) k = i;
  });
  return k;
}

/** The step's point where a step holds the elaboration, else null. */
export function stepAt(elaboration: number): number | null {
  const k = segmentAt(clip(elaboration, 0, 1));
  return k >= 0 && steps[k] ? points[k] : null;
}

/** A number of the table at an elaboration: held within a step, else on the curve through the points. */
function numberAt(values: readonly number[], elaboration: number): number {
  const e = clip(elaboration, 0, 1);
  const k = segmentAt(e);
  if (k >= 0 && steps[k]) return values[k];
  return monotoneCubic(points, values, e);
}

/** A choice of the table at an elaboration: the last point's at or before it. */
function choiceAt<T>(values: readonly T[], elaboration: number): T {
  const e = clip(elaboration, 0, 1);
  let v = values[0];
  points.forEach((p, i) => {
    if (p <= e + AT_POINT) v = values[i];
  });
  return v;
}

export const pianoPlays = (elaboration: number): Plays => choiceAt(ELABORATION.piano.plays, elaboration);
export const voiceFollows = (elaboration: number): Follows =>
  choiceAt(ELABORATION.voice.follows, elaboration);
/** The piano's level and the humming's, in dB. */
export const pianoDb = (elaboration: number): number => numberAt(ELABORATION.piano.db, elaboration);
export const voiceDb = (elaboration: number): number => numberAt(ELABORATION.voice.db, elaboration);

const reduced = (plays: Plays): plays is Reduced => plays !== 'none' && !isPiece(plays);

/**
 * The reduction the piano's harmonies part is at an elaboration: the one it plays, else the last it
 * plays before (under the piece, the quarters), else the first.
 */
export function harmoniesStage(elaboration: number): Reduced {
  const plays = pianoPlays(elaboration);
  if (reduced(plays)) return plays;
  const all = ELABORATION.piano.plays;
  const k = ELABORATION.points.findLastIndex((p) => p <= clip(elaboration, 0, 1) + AT_POINT);
  return (
    all
      .slice(0, k + 1)
      .filter(reduced)
      .at(-1) ??
    all.find(reduced) ??
    'halves'
  );
}

/**
 * Whether the piano strikes the piece again where the table has it struck again (worker/repeats.ts):
 * off for now, the piece played as written there too, an idea's passage among it.
 */
export const STRUCK_AGAIN = false as boolean;

/**
 * The version of the piece the piano's piece part is at an elaboration: the one it plays, else the
 * piece; the piece also where it plays one struck again, while it strikes none (`STRUCK_AGAIN`).
 */
export function pieceVersion(elaboration: number): PieceVersion {
  const plays = pianoPlays(elaboration);
  return isPiece(plays) && STRUCK_AGAIN ? plays : 'piece';
}

/** The table's numbers at an elaboration. */
export interface Shape {
  /** How much faster than Grünfeld, the piano and the voice alike. */
  readonly tempo: number;
  /** How inexactly struck, the piano and the voice alike: ms off, one standard deviation. */
  readonly inexactMs: number;
  /** How far the MPM is exaggerated for the piano, and for the voice in timing. */
  readonly pianoExaggeration: number;
  /** How far the voice's own gestures are exaggerated: the dynamics, the articulation and the rest. */
  readonly voiceExaggeration: number;
  /** How loosely the voice keeps to the written pitch, 0 to 1. */
  readonly approximateness: number;
  /** How much the maps must move for the voice to be heard wholly, at Grünfeld's tempo (`threshold`). */
  readonly presence: number;
}

export const shapeAt = (elaboration: number): Shape => ({
  tempo: numberAt(ELABORATION.piano.tempo, elaboration),
  inexactMs: numberAt(ELABORATION.piano.ms, elaboration),
  pianoExaggeration: numberAt(ELABORATION.piano.exaggeration, elaboration),
  voiceExaggeration: numberAt(ELABORATION.voice.exaggeration, elaboration),
  approximateness: numberAt(ELABORATION.voice.looseness, elaboration),
  presence: numberAt(ELABORATION.voice.presence, elaboration),
});

/** A setting's shape: its elaboration's (what is brought out changes the MPM, not the shape). */
export const shapeOf = (setting: Setting): Shape => shapeAt(setting.elaboration);

/**
 * How inexactly the notes are struck at `inexactMs` 100, one standard deviation each: how far each
 * score date comes early or late (ms), and how much each note's velocity changes (a fraction).
 */
export const IMPRECISION = { timingMs: 100, dynamics: 0.083 } as const;

/**
 * How much the voice's maps must move for it to be heard wholly (hummer/presence.ts). Movement is
 * read per second, and music gone through faster moves as much sooner, so it rises with the tempo.
 */
export const threshold = (shape: Pick<Shape, 'presence' | 'tempo'>): number => shape.presence * shape.tempo;

/** The elaboration the tools and tests take by default, and the voice is calibrated at (tools/calibrate.ts). */
export const DEFAULT_ELABORATION = 0.65;

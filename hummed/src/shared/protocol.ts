// The messages between the page and the workers, and between the workers that prepare a setting.
import type { ArticulatorMove } from '../hummer/articulators.ts';
import type { DynamicsCurve } from '../hummer/performance.ts';
import type { Reduction } from '../reduction/types.ts';
import { emphasisKey, type Emphasis } from './emphasis.ts';
import type { PianoPart } from './piano.ts';
import type { Picture } from './played.ts';
import type { SpectrogramScale, SpectrogramStyleName } from './spectrogram.ts';
import type { Ms, Seconds, Ticks } from './units.ts';

/** Where a rendering starts: a place in the score, or a time in the rendering. */
export type StartAt = { readonly tick: Ticks } | { readonly seconds: Seconds };

/**
 * What a rendering is of: the elaboration, which sets its `Shape` (shared/shape.ts), and the
 * instructions brought out, if any (as `emphasisOf` gives them), which change the MPM it is made from.
 */
export interface Setting {
  readonly elaboration: number;
  readonly emphasis?: Emphasis;
}

/** What tells settings apart: the same key, the same rendering. */
export const settingKey = (s: Setting): string =>
  `${s.elaboration}${s.emphasis ? `|${emphasisKey(s.emphasis)}` : ''}`;

export const sameSetting = (a: Setting, b: Setting): boolean => settingKey(a) === settingKey(b);

/** Whether nothing is brought out: only such settings are recorded ahead. */
export const plain = (s: Setting): boolean => s.emphasis === undefined;

/** The name of the workers that render the voice: one so named loads VocalTractLab and the data at once. */
export const VOICE_WORKER = 'voice';

/**
 * The page's messages to a voice worker. One request is worked on at a time: a message with a newer
 * id stops the work for an older one.
 *
 * The first worker plans: asked for a `plan`, it prepares the setting (unless it kept it), answers
 * with the plan, and renders the first chunk of `chunkOrder(plan)` without being handed it.
 *
 * Helpers prepare with it over channels of their own (`link`), since the page's thread is often busy:
 * the last `perform`s the piano's parts; the planner hums the voice and sends the lips-open score to
 * the first (`score`), whose states it returns, while making the lips-closed one's itself. With two
 * helpers, the first performs the voice's sub-note dynamics before that. Should a helper fail, the
 * page tells the planner it is `alone`, and it does the rest itself.
 *
 * Every worker renders the chunks it is handed, in order, from its `level` of the setting: the planner
 * posts a copy for each of `share` workers without one once its first sound is out, which the page
 * hands on with that worker's first chunk. A worker without the level prepares it itself (the same:
 * the chain is deterministic).
 *
 * A plan with `until` is of a passage alone: prepared as ever (the line and the breaths are the whole
 * piece's), but only its stretch is rendered, as one chunk.
 */
export type ToWorker =
  | {
      readonly type: 'setup';
      readonly reduction: Reduction;
      readonly spectrogram: SpectrogramStyleName;
      /** How many prepared settings the planner keeps (some 27 MB each). */
      readonly keep: number;
    }
  /**
   * Channels to the workers this one prepares settings with: a helper's to the planner; the planner's
   * to its helpers, of which the first makes the open score's states (and of two, the dynamics) and
   * the last performs the piano.
   */
  | { readonly type: 'link'; readonly ports: readonly MessagePort[] }
  | {
      readonly type: 'plan';
      readonly id: number;
      readonly setting: Setting;
      readonly start: StartAt;
      /** Where a passage alone ends; else the rendering goes on to the end, and round to the start. */
      readonly until?: StartAt;
      /** Whether there is a worker to help with the preparation. */
      readonly helped: boolean;
      /** How many copies of the level to send after the plan, for the workers without it. */
      readonly share: number;
    }
  | { readonly type: 'stop'; readonly id: number }
  | {
      readonly type: 'chunk';
      readonly id: number;
      readonly setting: Setting;
      readonly from: number;
      readonly to: number;
    }
  | { readonly type: 'alone'; readonly id: number }
  | LevelMessage;

/** What the planner and a helper say to each other, over their own channel. */
export type BetweenWorkers = PerformRequest | ScoreMessage | PianoMessage | DynamicsMessage | OpenMessage;

/** The planner to a helper: perform the piano's two parts, or the voice's dynamics. */
export interface PerformRequest {
  readonly type: 'perform';
  readonly id: number;
  readonly setting: Setting;
  readonly what: 'piano' | 'dynamics';
}

/** The helper to the planner: the voice's dynamics curve, and how long it took (ms). */
export interface DynamicsMessage {
  readonly type: 'dynamics';
  readonly id: number;
  readonly curve: DynamicsCurve;
  readonly ms: number;
}

/** The planner to a helper: a gestural score to turn into tract states, the articulators moved. */
export interface ScoreMessage {
  readonly type: 'score';
  readonly id: number;
  readonly score: string;
  readonly maxStates: number;
  readonly moves: readonly ArticulatorMove[];
}

/** A chord the harmonic reductions roll: where, and as which of the piece's ornaments (its xml:id). */
export interface Roll {
  readonly date: Ticks;
  readonly ornament: string;
}

/** The helper to the planner: the piano's two parts, where the harmonies roll, and how long it took (ms). */
export interface PianoMessage {
  readonly type: 'piano';
  readonly id: number;
  readonly piece: PianoPart;
  readonly harmonies: PianoPart;
  readonly rolls: readonly Roll[];
  readonly ms: number;
}

/** The helper to the planner: the tract states of the score it was sent, and how long they took (ms). */
export interface OpenMessage {
  readonly type: 'open';
  readonly id: number;
  readonly count: number;
  readonly tract: Float64Array;
  readonly ms: number;
}

/**
 * A prepared setting, which chunks are rendered from: both scores' tract states (19 values a state),
 * the glottis (11 a state), the lips' opening per ms, and the plan.
 */
export interface LevelData {
  readonly plan: PlanBody;
  readonly closed: Float64Array;
  readonly glottis: Float64Array;
  readonly open: Float64Array;
  readonly weight: Float32Array;
}

/** The planner's copy of its level, for a worker without one. */
export interface LevelMessage {
  readonly type: 'level';
  readonly id: number;
  readonly level: LevelData;
}

/** How long the preparation took (ms), the helpers' parts included. */
export interface Timings {
  readonly espressivo: number;
  readonly hummer: number;
  readonly gestures: number;
}

/** The page counts the sound that has come in slots of 1/100 s; a plan starts and ends on their edges. */
export const SLOTS_PER_SECOND = 100;

export interface Plan {
  readonly type: 'plan';
  readonly id: number;
  readonly setting: Setting;
  /** The piano's exaggeration, and the voice's except in timing. */
  readonly pianoLevel: number;
  readonly voiceLevel: number;
  /** The rendering's length. */
  readonly duration: Seconds;
  readonly bars: readonly (readonly [Seconds, string])[];
  /** Score time against performed ms (without the padding). */
  readonly clock: { readonly ticks: readonly Ticks[]; readonly ms: readonly number[] };
  /** The piano's two parts, in the same performance. */
  readonly piece: PianoPart;
  readonly harmonies: PianoPart;
  /** Where the harmonies roll a chord. */
  readonly rolls: readonly Roll[];
  readonly timings: Timings;
  /** Where the sound starts, and its tract state (at the start of a 10 ms slot). */
  readonly startSeconds: Seconds;
  readonly startState: number;
  /** Of a passage alone: the tract state its sound ends before (at the end of a 10 ms slot). */
  readonly endState?: number;
  /** Tract states in all (`STATE_STEP` samples each), and those where the voice is silent, to cut at. */
  readonly stateCount: number;
  readonly seams: readonly number[];
}

/** A plan without what depends on the request: the same for every request of a setting. */
export type PlanBody = Omit<Plan, 'id' | 'startSeconds' | 'startState' | 'endState'>;

export interface AudioMessage {
  readonly type: 'audio';
  readonly id: number;
  /** The first sample of `samples` in the rendering. */
  readonly start: number;
  readonly samples: Float32Array;
  /** Spectrogram columns (`SPECTROGRAM.rows` greys each) from `column` on, if any are ready. */
  readonly spectrogram: {
    readonly column: number;
    readonly count: number;
    readonly pixels: Uint8Array;
  } | null;
}

export type FromWorker =
  | Plan
  | AudioMessage
  | { readonly type: 'chunkDone'; readonly id: number; readonly from: number; readonly to: number }
  | { readonly type: 'error'; readonly id: number; readonly message: string }
  | LevelMessage;

/**
 * A spectrogram of a sound the page has (a voice rendered ahead): the page hands the sound over in
 * pieces (`PictureSamples`), from `first` to the end and then from the beginning, and gets columns
 * back in the same order, from `from`, each once its sound has come. A newer request stops an older.
 */
export interface PictureRequest {
  readonly type: 'picture';
  readonly id: number;
  /** How many samples the sound has, and the first handed over. */
  readonly length: number;
  readonly first: number;
  readonly sampleRate: number;
  readonly spectrogram: SpectrogramStyleName;
  readonly scale: SpectrogramScale;
  /** The column to begin with. */
  readonly from: number;
}

/** A piece of a picture's sound, from its sample `start` on. */
export interface PictureSamples {
  readonly type: 'picture-samples';
  readonly id: number;
  readonly start: number;
  readonly samples: Float32Array;
}

export interface PictureColumns {
  readonly type: 'columns';
  readonly id: number;
  readonly column: number;
  readonly count: number;
  readonly pixels: Uint8Array;
}

/** A note as espressivo performs it: key down and up (ms of the performance), and its velocity. */
export interface PerformedNote {
  readonly on: Ms;
  readonly off: Ms;
  readonly velocity: number;
}

/**
 * The score's notes as espressivo performs the MPM, with an emphasis or none, at no setting. Asked
 * beside the voice's requests, it stops none of them; a worker asked only this loads the score and
 * the MPM alone.
 */
export interface NotesRequest {
  readonly type: 'notes';
  readonly id: number;
  readonly emphasis?: Emphasis;
}

/** The notes of the score, each by its xml:id; or why they could not be performed. */
export type NotesAnswer =
  | {
      readonly type: 'notes';
      readonly id: number;
      readonly notes: readonly (readonly [id: string, note: PerformedNote])[];
    }
  | { readonly type: 'notes-failed'; readonly id: number; readonly message: string };

/**
 * The picture of what is played at a setting (worker/played.ts: `pictureOf`), with the reduction
 * handed along since a worker reads no MEI. Asked as the notes are; a worker asked only this loads
 * the texts and no VocalTractLab.
 */
export interface PlayedRequest {
  readonly type: 'played';
  readonly id: number;
  /** Any elaboration: the worker takes it to `voiceElaboration`'s. */
  readonly elaboration: number;
  readonly emphasis?: Emphasis;
  readonly reduction: Reduction;
}

/** The picture; or why it could not be made. */
export type PlayedAnswer =
  | { readonly type: 'played'; readonly id: number; readonly picture: Picture }
  | { readonly type: 'played-failed'; readonly id: number; readonly message: string };

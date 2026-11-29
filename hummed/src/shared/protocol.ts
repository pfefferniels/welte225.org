// What the page and the worker say to each other.
import type { ArticulatorMove } from '../hummer/articulators.ts';
import type { DynamicsCurve } from '../hummer/performance.ts';
import type { Reduction } from '../reduction/types.ts';
import { emphasisKey, type Emphasis } from './emphasis.ts';
import type { PianoPart } from './piano.ts';
import type { Picture } from './played.ts';
import type { SpectrogramScale, SpectrogramStyleName } from './spectrogram.ts';
import type { Ms, Seconds, Ticks } from './units.ts';

/** Where a rendering starts: a place in the score (kept across levels) or a time in this level. */
export type StartAt = { readonly tick: Ticks } | { readonly seconds: Seconds };

/**
 * What a rendering is of: the elaboration, which sets how flighty the performance is (how fast, how
 * exactly struck), how exaggerated the piano's and the voice's, and how loosely the voice keeps to
 * the pitch (shared/shape.ts, `Shape`); and where the visitor set the flightiness and the
 * exaggeration apart from it, each as a place on the fader's own scale. A passage played alone
 * (described/passage.ts) may have instructions of the MPM brought out in it: the MPM all of this is
 * then made from is another (shared/emphasis.ts, as `emphasisOf` gives it).
 */
export interface Setting {
  readonly elaboration: number;
  readonly flighty?: number;
  readonly exaggerated?: number;
  readonly emphasis?: Emphasis;
}

/** What tells settings apart: the same key, the same rendering. */
export const settingKey = (s: Setting): string =>
  `${s.elaboration}|${s.flighty ?? ''}|${s.exaggerated ?? ''}${s.emphasis ? `|${emphasisKey(s.emphasis)}` : ''}`;

export const sameSetting = (a: Setting, b: Setting): boolean => settingKey(a) === settingKey(b);

/**
 * A setting as the elaboration alone has it, nothing set apart and nothing brought out: one the
 * recordings are of.
 */
export const plain = (s: Setting): boolean =>
  s.flighty === undefined && s.exaggerated === undefined && s.emphasis === undefined;

/**
 * The name the page gives the workers that render the voice: one so named loads VocalTractLab and
 * the data as soon as it is there, before the page has said anything to it.
 */
export const VOICE_WORKER = 'voice';

/**
 * The page runs several workers, and one request at a time: a message with a newer request id stops
 * the work for an older one.
 *
 * The first worker plans. Asked for a `plan`, it prepares the setting (unless it has kept it: it
 * keeps the last few it prepared), answers with the plan, and goes straight on to render the first
 * chunk of `chunkOrder(plan)`, the one that will be heard first, without being handed it.
 *
 * With other workers to help, they prepare the setting side by side, talking over channels of their
 * own (`link`: the page's thread is often busy drawing, and would hold their messages up). The
 * planner asks a helper to `perform` the piano's two parts (`piano`), which the plan needs and the
 * voice does not. It performs the voice itself and hums it, sends the lips-open gestural score to a
 * helper (`score`) and turns the lips-closed one into tract states itself; the helper sends back
 * the open score's (`open`). With two helpers, one plays the piano and the other, before it is sent
 * the score, performs the voice with sub-note dynamics and sends the curve the hummer reads of it
 * (`dynamics`), which the planner otherwise does after the voice's own performance. Should a helper
 * fail, the page tells the planner that it is `alone`, and it does the rest itself.
 *
 * Every worker then renders the chunks it is handed, ranges of tract states between places where the
 * voice is silent, one after another in the order they come. A worker renders from the prepared
 * setting, its `level`: the planner makes a copy for each worker that has not got this one (`share`
 * of them) once its own first sound is out, and the page hands each copy on, followed by that
 * worker's first chunk. A worker handed a chunk of a setting it has no level of prepares it itself:
 * later, but the same, the chain being deterministic.
 *
 * A plan asked for with `until` is of a passage alone: the setting is prepared as ever (the voice's
 * line and breath are those of the whole piece), but of its sound only the stretch from `start` to
 * `until` is rendered, in one chunk, which the planner goes on to; `chunkOrder` has no other.
 */
export type ToWorker =
  | {
      readonly type: 'setup';
      readonly reduction: Reduction;
      readonly spectrogram: SpectrogramStyleName;
      /** How many prepared settings the planning worker keeps (some 27 MB each). */
      readonly keep: number;
    }
  /**
   * Channels to the workers this one prepares settings with. The planner's lead to its helpers: the
   * first turns the open score into states, the last performs the piano, and of two the first
   * performs the dynamics. A helper's leads to the planner.
   */
  | { readonly type: 'link'; readonly ports: readonly MessagePort[] }
  | {
      readonly type: 'plan';
      readonly id: number;
      readonly setting: Setting;
      readonly start: StartAt;
      /** Where the sound ends, for a passage alone; else it goes on to the end, and round to the start. */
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

/** The planner to a helper: perform the piano's two parts, or the voice's dynamics, at this setting. */
export interface PerformRequest {
  readonly type: 'perform';
  readonly id: number;
  readonly setting: Setting;
  readonly what: 'piano' | 'dynamics';
}

/** The helper to the planner: the dynamics of the voice's performance as a curve, and how long it took (ms). */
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

/**
 * A chord the harmonic reductions roll: where they strike it, and the piece's ornament it is rolled
 * as, its xml:id in the MPM (an arpeggio; a few only shape the chord's loudness, a dynamics gradient).
 */
export interface Roll {
  readonly date: Ticks;
  readonly ornament: string;
}

/** The helper to the planner: the piano's two parts, where the harmonies are rolled, and how long they took (ms). */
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
 * A prepared setting, what its chunks are rendered from: the tract states of both scores (19 values
 * a state), the glottis (11 a state), the lips' opening per ms, and the plan as far as it does not
 * depend on where a rendering starts.
 */
export interface LevelData {
  readonly plan: PlanBody;
  readonly closed: Float64Array;
  readonly glottis: Float64Array;
  readonly open: Float64Array;
  readonly weight: Float32Array;
}

/** The planner to a worker that has no level of the request's setting. */
export interface LevelMessage {
  readonly type: 'level';
  readonly id: number;
  readonly level: LevelData;
}

/** How long the preparation took (ms), the helper's part included. */
export interface Timings {
  readonly espressivo: number;
  readonly hummer: number;
  readonly gestures: number;
}

export interface Plan {
  readonly type: 'plan';
  readonly id: number;
  readonly setting: Setting;
  /** The piano's exaggeration, and the voice's (further, except in timing). */
  readonly pianoLevel: number;
  readonly voiceLevel: number;
  /** The rendering's length. */
  readonly duration: Seconds;
  readonly bars: readonly (readonly [Seconds, string])[];
  /** Score time against performed ms (without the padding), for keeping a place across levels. */
  readonly clock: { readonly ticks: readonly Ticks[]; readonly ms: readonly number[] };
  /** The piano's two parts: the piece, and its harmonies (reduction/harmonies.mei) in the same performance. */
  readonly piece: PianoPart;
  readonly harmonies: PianoPart;
  /** Where the harmonies roll a chord, at every strike, and as which of the piece's ornaments. */
  readonly rolls: readonly Roll[];
  readonly timings: Timings;
  /** Where the sound starts coming, and its tract state (at the start of a 10 ms slot). */
  readonly startSeconds: Seconds;
  readonly startState: number;
  /** Of a passage alone: the tract state its sound ends before (at the end of a 10 ms slot). */
  readonly endState?: number;
  /** Tract states in all (110 samples each), and those where the voice is silent, to cut at. */
  readonly stateCount: number;
  readonly seams: readonly number[];
}

/**
 * A plan without what depends on where the rendering starts and ends: the same for every request
 * of a setting.
 */
export type PlanBody = Omit<Plan, 'id' | 'startSeconds' | 'startState' | 'endState'>;

export interface AudioMessage {
  readonly type: 'audio';
  readonly id: number;
  /** The first sample of `samples` in the rendering. */
  readonly start: number;
  readonly samples: Float32Array;
  /** Spectrogram columns (rows each, black on white), from column `column` on, if any are ready. */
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
 * A worker of its own draws pictures from sound: the piano under the voice (a part's sound as it is
 * heard, a recording or the sampled grand played ahead), and the voice rendered ahead. The page
 * asks for a picture, then hands the sound over in pieces (`PictureSamples`), from `first` to the
 * end and then from the beginning (copied whole, a sound held its thread up for tens of ms), and
 * gets the spectrogram back in columns, from the one asked for to the end and then from the
 * beginning, each drawn once its sound has come. A newer request stops an older.
 */
export interface PictureRequest {
  readonly type: 'picture';
  readonly id: number;
  /** How many samples the sound has, and the first that is handed over. */
  readonly length: number;
  readonly first: number;
  readonly sampleRate: number;
  readonly spectrogram: SpectrogramStyleName;
  readonly scale: SpectrogramScale;
  /** The column to begin with: where the playhead is. */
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

/** A note as espressivo performs it: when its key goes down and up (the performance's own time), and how hard. */
export interface PerformedNote {
  readonly on: Ms;
  readonly off: Ms;
  readonly velocity: number;
}

/**
 * Any worker performs the piece for whoever draws it (described/passage.ts): the score's notes as
 * espressivo performs the MPM as it is, or with instructions brought out, at the piece's own tempo
 * (no setting's flight or exaggeration). It is asked beside the requests for the voice, with ids of
 * its own, and stops none of them; a worker asked only this loads the score and the MPM alone.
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
 * Any worker makes the picture of what is played at a setting for whoever shows it
 * (described/passage.ts): the piano's keys and the voice's line over the whole piece
 * (worker/played.ts, `pictureOf`, with what is hummed handed along: a worker reads no MEI). Asked
 * as the notes are: beside the requests for the voice, with ids of the same kind, stopping none of
 * them; a worker asked only this loads the texts and no VocalTractLab.
 */
export interface PlayedRequest {
  readonly type: 'played';
  readonly id: number;
  /** As the page was asked: the worker takes it to the setting there is, as `play()` does. */
  readonly elaboration: number;
  readonly emphasis?: Emphasis;
  readonly reduction: Reduction;
}

/** The picture; or why it could not be made. */
export type PlayedAnswer =
  | { readonly type: 'played'; readonly id: number; readonly picture: Picture }
  | { readonly type: 'played-failed'; readonly id: number; readonly message: string };

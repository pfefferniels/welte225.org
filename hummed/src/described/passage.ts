// A passage of the piece played alone: a stretch of the score between two ticks, at a level of
// elaboration, with the site's piano and inner voice, and, where asked, with instructions of the MPM
// brought out in it (shared/emphasis.ts). A remark on the page plays the passage it is about.
//
// A passage sounds as a setting of the front page does (page/lane.ts): its voice and the piano's
// parts at the levels the table has there, into the same room. With nothing brought out, at a
// setting rendered ahead, it is a stretch of that recording (voice/), found through the plan's clock
// and there at once. Anything else the workers render, the passage and no more (a plan that ends,
// shared/protocol.ts), and it plays as soon as its first sound has come. An MPM brought out goes at
// other tempi, so such a rendering has a clock of its own, through which its passage is placed.
// The piano is the front page's own (page/outputs.ts): a setting's Pianoteq recording where there is
// one of the performance as it is and nothing is brought out, else the sampled grand.
//
// One passage is kept at a time: the recording decoded last, the passage rendered last, and in the
// worker that prepares them one setting (some 27 MB). Asking for another lets go of them.
//
// For a page that shows what it plays, a worker of its own, which loads no VocalTractLab, performs
// the piece note by note (`notes`) and makes the picture of what is played at a setting (`picture`,
// shared/played.ts): asked for without a gesture, and without stopping anything that plays.
//
// And whoever listens is given the voice of the passage as it sounds (`onVoice`): the columns of the
// spectrogram the front page shows of the humming, of the very samples that are played. The workers
// that render a passage draw them as they render it; of a recording, the worker that performs the
// piece draws the stretch that is played.
import { createAudioGraph, type AudioGraph } from '../page/audio-graph.ts';
import { Weight } from '../page/blend.ts';
import { Lane } from '../page/lane.ts';
import { mix as mixAt, voiceElaboration, type Mix } from '../page/mix.ts';
import { BuiltInPiano, type PianoOutput } from '../page/outputs.ts';
import { PianoSampler } from '../page/piano.ts';
import { VoicePool, workerCount, type VoiceEvent } from '../page/pool.ts';
import { Recordings } from '../page/recordings.ts';
import { Rendering, renderingId, type PianoPartName } from '../page/rendering.ts';
import { marginOf } from '../page/timeline.ts';
import { readReduction } from '../reduction/mei.ts';
import type { Reduction } from '../reduction/types.ts';
import { chunkColumns, chunkOrder } from '../shared/chunks.ts';
import { emphasisKey, emphasisOf } from '../shared/emphasis.ts';
import { clip } from '../shared/math.ts';
import type { Picture } from '../shared/played.ts';
import { ELABORATION } from '../shared/shape.ts';
import {
  plain,
  settingKey,
  VOICE_WORKER,
  type NotesAnswer,
  type NotesRequest,
  type PictureColumns,
  type PictureRequest,
  type PictureSamples,
  type PlayedAnswer,
  type PlayedRequest,
  type Setting,
} from '../shared/protocol.ts';
import { SPECTROGRAM, SPECTROGRAM_STYLES, type SpectrogramStyleName } from '../shared/spectrogram.ts';
import type { Seconds, Ticks } from '../shared/units.ts';
import {
  findLead,
  ofThisTable,
  parsePlan,
  parseVoiceManifest,
  VOICE_DIRECTORY,
  type VoiceManifest,
} from '../shared/voice-recordings.ts';

/**
 * Instructions to bring out: their xml:ids in performance.mpm, how far (1 to 1.9), and how much is
 * left of everything else ((0, 1]).
 */
export interface Emphasis {
  ids: readonly string[];
  factor: number;
  attenuation: number;
  base?: number;
}

/**
 * A passage in ticks of the score, `to` exclusive, at an elaboration from 0 to 1; with the voice
 * humming as loud as a gain, where it is to be heard otherwise than the setting has it.
 */
export interface PassageRequest {
  from: number;
  to: number;
  elaboration: number;
  emphasis?: Emphasis | undefined;
  hum?: number | undefined;
}

export interface PassageListeners {
  /** Where the playhead is in the score, in every frame while the passage plays. */
  onTick?(tick: number): void;
  onState?(state: 'preparing' | 'playing' | 'stopped'): void;
  /**
   * The voice of the passage as it sounds, drawn: told once there is any of it, and again whenever
   * more of it has come (a passage the workers render is drawn as its sound comes, before it plays
   * and while it does; one played from a recording a moment after it has begun). It is the same one
   * each time, further on; and the same again when the same passage is played once more.
   */
  onVoice?(voice: PassageVoice): void;
}

/**
 * The voice of a passage as it sounds, drawn as the front page draws the humming: the columns of
 * its spectrogram in the melodic range (shared/spectrogram.ts), of the very samples `play()` plays,
 * made off the page's thread by the front page's own analysis (worker/spectrogram.ts). The columns
 * come in order, from the passage's first on.
 */
export interface PassageVoice {
  /** The passage and the setting it is the voice of, as `passageKey` names what `play()` is asked. */
  readonly key: string;
  /** Rows to a column, log-spaced from `fmax` (a column's first) down to `fmin` (its last), in Hz. */
  readonly rows: number;
  readonly fmin: number;
  readonly fmax: number;
  /** How many columns the passage has, a hundredth of a second of its sound apart; and how many have come. */
  readonly columns: number;
  readonly come: number;
  /**
   * Where in the score the middle of each column sounds, by the clock `onTick` says the playhead
   * by: a column stands where the playhead is while it is heard.
   */
  readonly ticks: Float64Array;
  /**
   * The columns one after another, a byte to a row: 0 where the voice is as loud as the style
   * draws at full ink, 255 where there is nothing of it (the front page's greys, black on white).
   */
  readonly greys: Uint8Array;
}

/** A note as espressivo performs it, in ms on the rendering's own clock. */
export interface PerformedNote {
  on: number;
  off: number;
  velocity: number;
}

export type { Picture, PictureClock, PictureNote, PictureVoice } from '../shared/played.ts';

export interface PassagePlayer {
  /**
   * Play a passage; a new one stops the one before. Resolves when its sound starts, or when it was
   * stopped before it could; rejects where it cannot be played.
   */
  play(request: PassageRequest, listeners?: PassageListeners): Promise<void>;
  stop(): void;
  /** The whole piece as espressivo performs the MPM, as it is or brought out, by note id. */
  notes(emphasis?: Emphasis): Promise<ReadonlyMap<string, PerformedNote>>;
  /**
   * What `play()` plays at an elaboration, over the whole piece: the piano's keys and the line the
   * voice hums, as the MPM is or with an emphasis brought out (shared/played.ts says what each is).
   */
  picture(elaboration: number, emphasis?: Emphasis): Promise<Picture>;
  /**
   * The voice of a stretch at a setting rendered ahead, drawn as `play()` draws it, without playing
   * it: told to `onVoice` as its columns come. Its recording is decoded for it alone. One at a time:
   * another lets go of the one before; the same again goes on where it was left, if it was.
   */
  voice(
    request: Pick<PassageRequest, 'from' | 'to' | 'elaboration'>,
    onVoice: (voice: PassageVoice) => void,
  ): void;
  /** To be called from a user gesture: opens the audio, and loads what a passage will need. */
  unlock(): void;
}

type State = 'preparing' | 'playing' | 'stopped';

/**
 * How far ahead sound is handed to the audio graph, and how far ahead of the clock a passage
 * starts: as the front page's transport has them (page/player.ts).
 */
const LOOKAHEAD: Seconds = 2;
const START_MARGIN: Seconds = 0.06;
/** How often what falls due is handed over. */
const HAND_EVERY_MS = 50;
/**
 * A passage's sound begins this much of the score before its first tick (a twenty-fourth of a
 * quarter: some 40 ms at Grünfeld's tempo) and fades in up to it: what is struck on that tick is
 * struck whole, over what rang on from before.
 */
export const LEAD: Ticks = 30;
/**
 * It fades out over this long up to its end, so that nothing struck at the tick after it is heard,
 * whichever piano plays; the room rings on.
 */
const FADE_OUT: Seconds = 0.12;
/** How long after its end a passage counts as playing: the room's tail, while it is heard well. */
const TAIL: Seconds = 0.4;
/** How fast a passage that is stopped goes out, and the room after it. */
const STOP_FADE: Seconds = 0.03;
const ROOM_FADE: Seconds = 0.08;
/** A passage that goes on after waiting for its sound fades in over this long. */
const RESUME_FADE: Seconds = 0.02;
/** How much of a passage rendered as you listen has to be there before it plays. */
const FIRST_SOUND: Seconds = 0.4;
/** How much faster than it plays a passage has to be rendered to play while the rest of it comes. */
const PACE = 1.15;
/**
 * The workers that render: the first prepares a setting with the help of the next two
 * (page/pool.ts), and renders the passage by itself.
 */
const WORKERS = 3;
/** How many performances of the piece are kept for drawing, beside the piece as it is: a slider's worth. */
const NOTES_KEPT = 12;
/**
 * How many pictures with something brought out are kept, beside those of the MPM as it is, which
 * all stay (one for each setting asked for: seven where a page has the table's points). A picture
 * is some 0.1 to 0.25 MB.
 */
const PICTURES_KEPT = 8;
/** The setting of the table's last point: the piece as Grünfeld plays it, which a page plays first. */
const PIECE = voiceElaboration(ELABORATION.points[ELABORATION.points.length - 1]);
/** How the voice is drawn: as the front page draws it, and as the workers that render are set up to. */
const VOICE_STYLE: SpectrogramStyleName = 'melodic';
/** A recording's sound is handed to the worker that draws it in pieces of two seconds, four to a task (page/piano-picture.ts). */
const PIECE_HANDED: Seconds = 2;
const PIECES_AT_ONCE = 4;

/** What tells one passage as it is played from another: its setting, and its stretch of the score. */
const keyOf = (setting: Setting, from: Ticks, to: Ticks): string => `${settingKey(setting)} ${from} ${to}`;

/**
 * The key of what `play()` plays when asked this: the setting as it takes it (the elaboration the
 * voice is rendered for, the emphasis within its bounds) and the stretch. A voice (`PassageVoice`)
 * is of the request whose key it has.
 */
export function passageKey({ from, to, elaboration, emphasis }: PassageRequest): string {
  const at = voiceElaboration(elaboration);
  const brought = emphasisOf(emphasis);
  return keyOf(brought ? { elaboration: at, emphasis: brought } : { elaboration: at }, from, to);
}

/**
 * A passage's voice as its columns come: those of a rendering from its column `first` up to `end`
 * (columns are counted from the rendering's beginning, a hundredth of a second apart).
 */
class Voiced implements PassageVoice {
  readonly key: string;
  readonly rows = SPECTROGRAM.rows;
  readonly fmin = SPECTROGRAM_STYLES[VOICE_STYLE].fmin;
  readonly fmax = SPECTROGRAM_STYLES[VOICE_STYLE].fmax;
  readonly first: number;
  readonly columns: number;
  readonly ticks: Float64Array;
  readonly greys: Uint8Array;
  #come = 0;

  constructor(key: string, rendering: Pick<Rendering, 'toTick'>, first: number, end: number) {
    this.key = key;
    this.first = first;
    this.columns = Math.max(0, end - first);
    this.ticks = Float64Array.from({ length: this.columns }, (_, k) =>
      rendering.toTick((first + k) / SPECTROGRAM.columnsPerSecond),
    );
    // nothing of the voice where no column has come
    this.greys = new Uint8Array(this.columns * this.rows).fill(255);
  }

  get come(): number {
    return this.#come;
  }

  /**
   * Columns of the rendering from its `column` on, as a worker sends them. Whether any were taken:
   * those of the passage, where they go on from what has come (they come in order).
   */
  take(column: number, count: number, pixels: Uint8Array): boolean {
    const at = column - this.first;
    const a = Math.max(0, at);
    const b = Math.min(this.columns, at + count);
    if (b <= a || a > this.#come) return false;
    this.greys.set(pixels.subarray((a - at) * this.rows, (b - at) * this.rows), a * this.rows);
    this.#come = Math.max(this.#come, b);
    return true;
  }
}

/** The samples [start, end) of a rendering that is whole, as it sounds; silence where it has none. */
function excerpt(rendering: Rendering, start: number, end: number): Float32Array {
  const samples = new Float32Array(Math.max(0, end - start));
  const { whole, lead } = rendering;
  if (!whole) return samples;
  // the rendering's first sample lies `lead` into the decoded sound (before it, where that is negative)
  const from = lead + start;
  if (from >= 0) {
    if (from < whole.length) whole.copyFromChannel(samples, 0, from);
  } else if (end + lead > 0) whole.copyFromChannel(samples.subarray(-from), 0, 0);
  return samples;
}

/** The columns of a stretch of a rendering: the first, and the one after its last. */
function columnsOf(
  rendering: Rendering,
  { from, to }: { readonly from: Ticks; readonly to: Ticks },
): [number, number] {
  const stretch = stretchOf(rendering, from, to);
  const first = Math.max(0, Math.floor(stretch.begin * SPECTROGRAM.columnsPerSecond));
  return [first, Math.max(first, Math.ceil(stretch.to * SPECTROGRAM.columnsPerSecond) + 1)];
}

/** A passage in a rendering's time: where its sound begins, its first tick, and its end. */
export interface Stretch {
  readonly begin: Seconds;
  readonly from: Seconds;
  readonly to: Seconds;
}

/** A passage placed through a rendering's clock. */
export function stretchOf(rendering: Pick<Rendering, 'toSeconds'>, from: Ticks, to: Ticks): Stretch {
  const first = rendering.toSeconds(from);
  return {
    begin: Math.min(first, rendering.toSeconds(from - LEAD)),
    from: first,
    to: Math.max(first, rendering.toSeconds(to)),
  };
}

const heardIn = (mix: Mix): PianoPartName[] =>
  (['piece', 'harmonies'] as const).filter((part) => mix[part] > 0);

/**
 * A passage as it sounds: the rendering on a lane of its own that begins at context time `at`, at
 * the rendering's time `from` (the passage's beginning, or where it goes on after waiting for
 * sound), fades in up to the passage's first tick, and is gone at its end. What is handed to the
 * audio graph is the lane's to say (`schedule`): no further than it is heard.
 */
export function laneOf(
  graph: AudioGraph,
  rendering: Rendering,
  stretch: Stretch,
  mix: Mix,
  piano: PianoOutput,
  at: number,
  from: Seconds = stretch.begin,
): Lane {
  const fadeIn = from < stretch.from ? stretch.from - from : from > stretch.begin ? RESUME_FADE : 0;
  // A lane reckons where it begins from its origin, `at - origin`, and rounding can leave that a
  // hair before `from`. A passage from the piece's first tick begins on the edge of a 10 ms slot,
  // the first its rendering has sound of: a hair before it is the slot before, which never comes,
  // so none of the voice was handed over and the passage waited for it (at some times of the audio
  // clock never, between 8 and 16 s and past a minute nearly always). The origin is set so that
  // the lane begins at `from` or a hair after.
  let origin = at - from;
  while (at - origin < from) origin -= Math.abs(origin) * Number.EPSILON + Number.MIN_VALUE;
  const lane = new Lane(
    graph,
    rendering,
    { origin, begin: at, fresh: true },
    fadeIn > 0 ? Weight.fadingIn(at, fadeIn) : new Weight(at, 1),
    mix,
    piano,
  );
  const fadeOut = clip((stretch.to - from) / 2, 0.005, FADE_OUT);
  lane.fadeOut(lane.at(stretch.to) - fadeOut, fadeOut);
  return lane;
}

/**
 * Whether a rendering can play from `t` to `to` now: all of it has come (or all that ever will), or
 * its first sound has and the rest comes fast enough; rendered more slowly than it plays, it has to
 * be as far ahead as it will fall behind.
 */
export function canPlay(rendering: Rendering, t: Seconds, to: Seconds): boolean {
  if (rendering.done || rendering.rendered(t, to)) return true;
  // (what has come is counted in tenths of a second, which add up to a hair less than they are)
  const there = Math.min(to - t, rendering.aheadOf(t) + 1e-6);
  return there >= FIRST_SOUND && there >= (to - t) * (1 - Math.min(1, rendering.speed() / PACE));
}

/**
 * The context time of what is heard now: the clock as the sound card has come to it, carried on by
 * the page's own clock, so that a playhead moves evenly and with the sound; the context's time
 * where the browser does not say.
 */
function heardTime(context: AudioContext): number {
  const { contextTime, performanceTime } = context.getOutputTimestamp();
  if (!contextTime || !performanceTime) return context.currentTime;
  return Math.min(context.currentTime, contextTime + (performance.now() - performanceTime) / 1000);
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

async function get(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
}

/** What was made for whoever asked, kept by what it is of; `always`: never let go of. */
type Kept<T> = Map<string, { readonly made: Promise<T>; readonly always: boolean }>;

/**
 * What is kept under a key, or what `make` makes, kept from now on: of those not kept always, the
 * `most` asked for last. One that fails is not kept: it is made anew when asked for again.
 */
function keptOr<T>(
  kept: Kept<T>,
  key: string,
  always: boolean,
  most: number,
  make: () => Promise<T>,
): Promise<T> {
  let entry = kept.get(key);
  // asked for again, it is the last to be let go of
  kept.delete(key);
  if (!entry) {
    const fresh = { made: make(), always };
    fresh.made.catch(() => {
      if (kept.get(key) === fresh) kept.delete(key);
    });
    entry = fresh;
  }
  kept.set(key, entry);
  let passing = [...kept.values()].filter((other) => !other.always).length;
  for (const [other, { always: stays }] of [...kept]) {
    if (passing <= most) break;
    if (stays || other === key) continue;
    kept.delete(other);
    passing--;
  }
  return entry.made;
}

/** What sounds: the audio graph and the piano, once a gesture has opened them. */
interface Stage {
  readonly graph: AudioGraph;
  readonly piano: BuiltInPiano;
  /** The Pianoteq recordings, once it is known whether there are any. */
  recordings: Recordings | null;
  known: boolean;
  /** Why the sampled grand cannot play, where its samples did not load. */
  failed: unknown;
}

/** The workers that render what was not rendered ahead. */
interface Voices {
  readonly pool: VoicePool;
  /** Why they cannot render, once they cannot. */
  failed: string | null;
}

/** A setting rendered ahead, decoded: the last one asked for. */
interface Recorded {
  readonly elaboration: number;
  readonly loading: Promise<Rendering | null>;
  /** The rendering once it is decoded; null while it is not, and where there is none. */
  rendering: Rendering | null;
}

/** A passage the workers render, or have rendered: the last one asked for. */
interface Live {
  /** The setting and the stretch. */
  readonly key: string;
  readonly id: number;
  readonly voices: Voices;
  /** The rendering, once the plan has come: its sound streams in, and its voice's columns with it. */
  rendering: Rendering | null;
  voice: Voiced | null;
}

/** The voice of a passage played from a recording, as the worker that performs the piece draws it: the last one asked for. */
interface Drawn {
  /** The worker's request for it. */
  readonly id: number;
  /** How many columns before the passage's first the sound handed over begins: room for the first one's window. */
  readonly margin: number;
  readonly voice: Voiced;
  /** How many of the voice's columns it goes on after: those that had come when it was cut short before. */
  readonly offset: number;
}

/** A voice drawn apart from what plays (`voice()`): as far as it has come, its drawing once its recording is decoded, and who is told. */
interface Apart {
  readonly key: string;
  readonly request: Pick<PassageRequest, 'from' | 'to' | 'elaboration'>;
  voice: Voiced | null;
  drawn: Drawn | null;
  told: (voice: PassageVoice) => void;
}

/** A passage that was asked for, until it is over. */
interface Playing {
  readonly from: Ticks;
  readonly to: Ticks;
  readonly setting: Setting;
  /** How loud the humming and the piano's parts are heard. */
  readonly mix: Mix;
  /** The setting and the stretch. */
  readonly key: string;
  readonly listeners: PassageListeners;
  state: State | null;
  /** Stopped, or over: nothing more is done for it. */
  over: boolean;
  lane: Lane | null;
  /** What runs for it: timers, frames. */
  readonly running: (() => void)[];
}

class Passages implements PassagePlayer {
  /** Where the front page's files lie (hummed/). */
  readonly #base: string;
  #stage: Stage | null = null;
  #voices: Voices | null = null;
  #manifest: Promise<VoiceManifest | null> | null = null;
  #recorded: Recorded | null = null;
  #live: Live | null = null;
  #drawn: Drawn | null = null;
  /**
   * The voices drawn apart, by what they are of, the one asked for last last; the one being
   * drawn; and the worker's newest drawing, which is the only one it goes on with.
   */
  readonly #aparts = new Map<string, Apart>();
  #drawingApart: Apart | null = null;
  #newest = 0;
  #playing: Playing | null = null;
  /** Whether a stop has taken the room down with the passage: the next brings it back. */
  #hushed = false;
  /** Whoever waits for something to come: a plan, sound, a stop. */
  readonly #waiting = new Set<() => void>();
  /** What is hummed, once it is read: the workers are set up with it, and a picture is made of it. */
  #reduction: Promise<Reduction> | null = null;
  /**
   * The worker that performs the piece and makes the pictures for whoever shows them; what is asked
   * of it, of which it is sent one thing at a time, the last asked first (a slider asks faster than
   * it performs, and wants the latest); and what it made, kept.
   */
  #performer: Worker | null = null;
  readonly #asked = new Map<
    number,
    { answer: (answer: NotesAnswer | PlayedAnswer) => void; reject: (error: Error) => void }
  >();
  readonly #toPerform: (NotesRequest | PlayedRequest)[] = [];
  #performing = false;
  readonly #notes: Kept<ReadonlyMap<string, PerformedNote>> = new Map();
  readonly #pictures: Kept<Picture> = new Map();
  #lastAsked = 0;

  constructor(base: string) {
    this.#base = base;
  }

  unlock(): void {
    void this.#open().graph.context.resume();
    // what a passage will need, meanwhile: the workers load VocalTractLab, and the recording of the
    // piece is decoded
    this.#workers();
    if (!this.#recorded) this.#decoded(PIECE);
  }

  async play(request: PassageRequest, listeners: PassageListeners = {}): Promise<void> {
    const { from, to } = request;
    if (!(to > from) || !Number.isFinite(to - from) || !Number.isFinite(request.elaboration))
      throw new RangeError('a passage runs from a tick to a later one, at an elaboration from 0 to 1');
    this.#end();
    const stage = this.#open();
    // within the gesture that asked for it
    void stage.graph.context.resume();
    const elaboration = voiceElaboration(request.elaboration);
    const emphasis = emphasisOf(request.emphasis);
    const setting: Setting = emphasis ? { elaboration, emphasis } : { elaboration };
    const mix = mixAt(elaboration);
    const playing: Playing = {
      from,
      to,
      setting,
      mix: request.hum === undefined ? mix : { ...mix, hum: request.hum },
      key: keyOf(setting, from, to),
      listeners,
      state: null,
      over: false,
      lane: null,
      running: [],
    };
    this.#playing = playing;
    try {
      const rendering = await this.#prepared(playing, stage);
      if (!rendering) return;
      // a recording's voice is drawn for whoever wants it shown; one the workers render they draw
      if (rendering.whole && listeners.onVoice) this.#draw(playing, rendering);
      this.#start(playing, stage, rendering, stretchOf(rendering, from, to).begin);
    } catch (error) {
      this.#over(playing);
      throw error;
    }
  }

  stop(): void {
    this.#end();
    // nothing more is rendered of a passage nobody hears; one that is whole stays, to be heard again
    if (!this.#live?.rendering?.done) this.#abandon();
    const graph = this.#stage?.graph;
    if (!graph) return;
    // the room with it: its tail would ring on for a second
    const { gain } = graph.master;
    const at = graph.context.currentTime + marginOf(graph.context);
    gain.cancelScheduledValues(at);
    gain.setValueAtTime(gain.value, at);
    gain.linearRampToValueAtTime(0, at + ROOM_FADE);
    this.#hushed = true;
  }

  notes(emphasis?: Emphasis): Promise<ReadonlyMap<string, PerformedNote>> {
    const brought = emphasisOf(emphasis);
    // the piece as it is stays; of those brought out, the ones asked for last
    return keptOr(this.#notes, brought ? emphasisKey(brought) : '', !brought, NOTES_KEPT, () =>
      this.#ask({ type: 'notes', id: ++this.#lastAsked, ...(brought && { emphasis: brought }) }, (answer) =>
        answer.type === 'notes' ? new Map(answer.notes) : null,
      ),
    );
  }

  async picture(elaboration: number, emphasis?: Emphasis): Promise<Picture> {
    if (!Number.isFinite(elaboration)) throw new RangeError('a picture is of an elaboration from 0 to 1');
    // of the setting `play()` plays there: the same picture for every elaboration that comes to it
    const at = voiceElaboration(elaboration);
    const brought = emphasisOf(emphasis);
    const setting: Setting = brought ? { elaboration: at, emphasis: brought } : { elaboration: at };
    return keptOr(this.#pictures, settingKey(setting), !brought, PICTURES_KEPT, async () => {
      const reduction = await this.#hummed();
      const request: PlayedRequest = {
        type: 'played',
        id: ++this.#lastAsked,
        elaboration: at,
        ...(brought && { emphasis: brought }),
        reduction,
      };
      return this.#ask(request, (answer) => (answer.type === 'played' ? answer.picture : null));
    });
  }

  /** The audio graph and the piano; the first ask makes them (the context sounds once a gesture resumes it). */
  #open(): Stage {
    if (this.#stage) return this.#stage;
    const graph = createAudioGraph();
    const sampler = new PianoSampler(
      graph.context,
      (error) => {
        stage.failed = error;
      },
      this.#base,
    );
    const stage: Stage = {
      graph,
      piano: new BuiltInPiano(sampler),
      recordings: null,
      known: false,
      failed: null,
    };
    this.#stage = stage;
    Recordings.load(graph.context, this.#base)
      .then(
        (recordings) => {
          stage.recordings = recordings;
          stage.piano.recordings = recordings;
        },
        (error: unknown) => {
          console.warn('The Pianoteq recordings could not be read; the sampled grand plays.', error);
        },
      )
      .finally(() => {
        stage.known = true;
        this.#woken();
      });
    // the sampled grand plays wherever no recording does: its samples load now
    sampler.ready();
    return stage;
  }

  /** The workers; the first ask starts them, and they load what they need at once. */
  #workers(): Voices {
    if (this.#voices) return this.#voices;
    const failed = (reason: string): void => {
      voices.failed = reason;
      if (this.#voices === voices) this.#voices = null;
      this.#woken();
    };
    const voices: Voices = {
      pool: new VoicePool(
        Math.min(WORKERS, workerCount()),
        (event) => {
          if (event.type === 'error') failed(event.message);
          else this.#came(event);
        },
        () => {
          const worker = new Worker(`${this.#base}worker.js`, { name: VOICE_WORKER });
          worker.addEventListener('error', (event) => {
            failed(event.message || 'a voice worker could not start');
          });
          return worker;
        },
      ),
      failed: null,
    };
    this.#voices = voices;
    // the first worker keeps one prepared setting
    this.#hummed().then(
      (reduction) => {
        voices.pool.setup(reduction, 'melodic', 1);
      },
      (error: unknown) => {
        failed(messageOf(error));
      },
    );
    return voices;
  }

  /** What is hummed, as the front page reads it; asked for again where it did not load. */
  #hummed(): Promise<Reduction> {
    if (this.#reduction) return this.#reduction;
    const reading = get(`${this.#base}reduction/reduction.mei`)
      .then((response) => response.text())
      .then((mei) => readReduction(new DOMParser().parseFromString(mei, 'application/xml').documentElement));
    reading.catch(() => {
      if (this.#reduction === reading) this.#reduction = null;
    });
    this.#reduction = reading;
    return reading;
  }

  /** What the workers send of the passage they render. */
  #came(event: Exclude<VoiceEvent, { readonly type: 'error' }>): void {
    const live = this.#live;
    if (live?.id !== event.id) return;
    if (event.type === 'plan') {
      live.rendering = new Rendering(event);
      // the columns its one chunk will be sent with
      const [chunk] = chunkOrder(event);
      live.voice = new Voiced(live.key, live.rendering, ...chunkColumns(chunk, event.stateCount));
    } else if (event.type === 'audio') {
      // the rendering keeps no strip of its own here: the columns are kept as they come, for
      // whoever lays them out (a page draws them among its notes, not in a strip)
      live.rendering?.receive({ ...event, spectrogram: null });
      const { spectrogram } = event;
      if (spectrogram && live.voice?.take(spectrogram.column, spectrogram.count, spectrogram.pixels))
        this.#voiced(live.voice);
    } else if (live.rendering) live.rendering.done = true;
    this.#woken();
  }

  /** More of a passage's voice has come: whoever listens to that passage is told. */
  #voiced(voice: Voiced): void {
    const playing = this.#playing;
    if (playing?.key === voice.key && !playing.over) playing.listeners.onVoice?.(voice);
  }

  /**
   * Have the voice of a passage that is played from a recording drawn: the stretch of the decoded
   * sound that is played, with what a column's window reaches of it on either side, handed to the
   * worker that performs the piece (it draws pictures from sound as the front page's does,
   * worker/picture.ts), which sends the columns back. Asked for once; the same passage played
   * again has what has come.
   */
  #draw(playing: Playing, rendering: Rendering): void {
    if (!rendering.whole) return;
    if (this.#drawn?.voice.key === playing.key) {
      if (this.#drawn.voice.come > 0) this.#voiced(this.#drawn.voice);
      return;
    }
    const drawn = this.#drawing(
      new Voiced(playing.key, rendering, ...columnsOf(rendering, playing)),
      rendering,
    );
    this.#drawn = drawn;
    this.#hand(drawn, rendering, () => this.#drawn === drawn).catch((error: unknown) => {
      // without its picture a passage is heard all the same
      console.warn('The voice of the passage could not be drawn.', error);
      if (this.#drawn === drawn) this.#drawn = null;
    });
  }

  voice(
    request: Pick<PassageRequest, 'from' | 'to' | 'elaboration'>,
    onVoice: (voice: PassageVoice) => void,
  ): void {
    const { from, to } = request;
    const elaboration = voiceElaboration(request.elaboration);
    const key = keyOf({ elaboration }, from, to);
    const apart = this.#aparts.get(key) ?? {
      key,
      request: { from, to, elaboration },
      voice: null,
      drawn: null,
      told: onVoice,
    };
    apart.told = onVoice;
    // the one asked for last is drawn first of those still to draw: another being drawn is cut
    // short, and goes on from where it was once this one is whole
    this.#aparts.delete(key);
    this.#aparts.set(key, apart);
    if (apart.voice && apart.voice.come > 0) onVoice(apart.voice);
    if (!Passages.#whole(apart) && this.#drawingApart !== apart) this.#drawingApart = null;
    this.#drawApart();
  }

  /** Whether a voice drawn apart has all of its columns. */
  static #whole(apart: Apart): boolean {
    return apart.voice !== null && apart.voice.come >= apart.voice.columns;
  }

  /**
   * Draw the next voice apart that is not whole, the one asked for last first: one at a time, as
   * the worker draws only its newest. One that was cut short, by another or by a passage's voice,
   * goes on from the columns it had once that one is drawn.
   */
  #drawApart(): void {
    const going = this.#drawingApart;
    if (going && !Passages.#whole(going) && (!going.drawn || going.drawn.id === this.#newest)) return;
    // a passage's voice is being drawn: that first
    if (this.#drawn && this.#drawn.id === this.#newest && this.#drawn.voice.come < this.#drawn.voice.columns)
      return;
    const next = [...this.#aparts.values()].reverse().find((apart) => !Passages.#whole(apart)) ?? null;
    this.#drawingApart = next;
    if (!next) return;
    void (async () => {
      const { elaboration } = next.request;
      // the recording the player keeps, where it is that one; else decoded for it alone
      const kept = this.#recorded?.elaboration === elaboration ? await this.#recorded.loading : null;
      const rendering = kept ?? (await this.#decode(elaboration));
      if (this.#drawingApart !== next || !rendering?.whole) return;
      // what was drawn of it before is kept, and it goes on from there
      next.voice ??= new Voiced(next.key, rendering, ...columnsOf(rendering, next.request));
      const drawn = this.#drawing(next.voice, rendering, next.voice.come);
      next.drawn = drawn;
      await this.#hand(drawn, rendering, () => this.#drawingApart === next && this.#newest === drawn.id);
    })().catch((error: unknown) => {
      console.warn('The voice could not be drawn.', error);
      if (this.#drawingApart === next) this.#drawingApart = null;
    });
  }

  /** A drawing of a voice's columns from a recording, asked for anew: with room before its first for that one's window. */
  #drawing(voice: Voiced, rendering: Rendering, offset = 0): Drawn {
    const hop = (rendering.whole?.sampleRate ?? 1) / SPECTROGRAM.columnsPerSecond;
    return {
      id: ++this.#lastAsked,
      margin: Math.ceil(SPECTROGRAM_STYLES[VOICE_STYLE].window / 2 / hop) + 1,
      voice,
      offset,
    };
  }

  /**
   * Hand the sound of a drawing to the worker that draws it, for as long as it is `still` wanted:
   * from `margin` columns before its first to as many after its last, so that the worker's columns
   * are then the rendering's own, counted from there.
   */
  async #hand(drawn: Drawn, rendering: Rendering, still: () => boolean): Promise<void> {
    const { voice, margin } = drawn;
    const style = SPECTROGRAM_STYLES[VOICE_STYLE];
    const rate = rendering.whole?.sampleRate ?? 1;
    const hop = rate / SPECTROGRAM.columnsPerSecond;
    const first = voice.first + drawn.offset;
    const end = voice.first + voice.columns;
    const start = Math.round((first - margin) * hop);
    const length = Math.round((end - first + 2 * margin) * hop);
    const request: PictureRequest = {
      type: 'picture',
      id: drawn.id,
      length,
      first: 0,
      sampleRate: rate,
      spectrogram: VOICE_STYLE,
      scale: style.scale,
      // the passage's columns first; those of the margins are not kept
      from: margin,
    };
    const worker = this.#performerOf();
    worker.postMessage(request);
    this.#newest = drawn.id;
    const piece = Math.round(PIECE_HANDED * rate);
    for (let at = 0, n = 1; at < length && still(); at += piece, n++) {
      const samples = excerpt(rendering, start + at, start + Math.min(length, at + piece));
      const message: PictureSamples = { type: 'picture-samples', id: drawn.id, start: at, samples };
      worker.postMessage(message, [samples.buffer]);
      if (n % PIECES_AT_ONCE === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  /** Columns of the recording's stretch, from the worker that draws it. */
  #columns({ id, column, count, pixels }: PictureColumns): void {
    const drawn = this.#drawn;
    if (drawn?.id === id) {
      if (drawn.voice.take(drawn.voice.first + drawn.offset - drawn.margin + column, count, pixels))
        this.#voiced(drawn.voice);
      // a passage's voice drawn whole: the voices apart go on
      if (drawn.voice.come >= drawn.voice.columns) this.#drawApart();
      return;
    }
    const apart = this.#drawingApart;
    const at = apart?.drawn?.id === id ? apart.drawn : null;
    if (!apart || !at) return;
    if (at.voice.take(at.voice.first + at.offset - at.margin + column, count, pixels)) apart.told(at.voice);
    if (Passages.#whole(apart)) this.#drawApart();
  }

  #woken(): void {
    for (const wake of [...this.#waiting]) wake();
  }

  /** Wait until something comes, or a moment at the most (what loads without a word: the piano's samples). */
  #pause(): Promise<void> {
    return new Promise((resolve) => {
      const wake = (): void => {
        clearTimeout(timer);
        this.#waiting.delete(wake);
        resolve();
      };
      const timer = setTimeout(wake, 30);
      this.#waiting.add(wake);
    });
  }

  /** The voices rendered ahead, if there are any of the table the page has. */
  #voiceManifest(): Promise<VoiceManifest | null> {
    this.#manifest ??= get(`${this.#base}${VOICE_DIRECTORY}manifest.json`)
      .then(async (response) => {
        const manifest = parseVoiceManifest(await response.json());
        return manifest && ofThisTable(manifest) ? manifest : null;
      })
      .catch((error: unknown) => {
        console.warn('The voice rendered ahead could not be read; it is rendered as you listen.', error);
        return null;
      });
    return this.#manifest;
  }

  /**
   * A setting rendered ahead, decoded as the front page decodes it (page/library.ts): at the rate it
   * was rendered at, the rendering's first sample found in the decoded sound. Null where there is
   * none, or it does not load: the workers render the passage then.
   */
  async #decode(elaboration: number): Promise<Rendering | null> {
    const manifest = await this.#voiceManifest();
    const voice = manifest?.settings.find(
      (s) => Math.round(s.elaboration * 100) === Math.round(elaboration * 100),
    );
    if (!manifest || !voice) return null;
    try {
      const directory = this.#base + VOICE_DIRECTORY;
      const [sound, plan] = await Promise.all([
        get(directory + voice.file).then((response) => response.arrayBuffer()),
        get(directory + voice.plan).then((response) => response.json() as Promise<unknown>),
      ]);
      const whole = await new OfflineAudioContext(1, 1, manifest.sampleRate).decodeAudioData(sound);
      const measured = voice.align['lead'];
      const lead =
        findLead(whole.getChannelData(0), voice)?.lead ??
        (typeof measured === 'number' ? Math.round(measured) : 0);
      return new Rendering(
        { ...parsePlan(plan), id: renderingId(), startSeconds: 0, startState: 0 },
        whole,
        `recorded:${voice.file}`,
        lead,
      );
    } catch (error) {
      console.warn(`The voice rendered ahead at ${elaboration} did not load; it is rendered.`, error);
      return null;
    }
  }

  /** The recording of a setting, decoded; another setting's is let go of. */
  #decoded(elaboration: number): Recorded {
    if (this.#recorded?.elaboration === elaboration) return this.#recorded;
    const recorded: Recorded = { elaboration, loading: this.#decode(elaboration), rendering: null };
    void recorded.loading.then((rendering) => {
      recorded.rendering = rendering;
    });
    this.#recorded = recorded;
    return recorded;
  }

  /** Let go of the passage the workers rendered, and have them stop if they are still at it. */
  #abandon(): void {
    const live = this.#live;
    if (!live) return;
    this.#live = null;
    if (!live.rendering?.done) this.#voices?.pool.stop(renderingId());
  }

  /**
   * The rendering a passage plays from, once it can: the recording of its setting, or what the
   * workers render of it, with enough of its sound there and its piano ready. Null where the
   * passage was stopped meanwhile.
   */
  async #prepared(playing: Playing, stage: Stage): Promise<Rendering | null> {
    const { setting, from, to } = playing;
    const heard = heardIn(playing.mix);
    const { key } = playing;
    const ready = (rendering: Rendering): boolean => {
      const stretch = stretchOf(rendering, from, to);
      if (!stage.known || !canPlay(rendering, stretch.begin, stretch.to)) return false;
      if (!stage.piano.ready(rendering, heard)) {
        const { failed } = stage;
        stage.failed = null;
        if (failed) throw new Error(`the piano's samples did not load: ${messageOf(failed)}`);
        return false;
      }
      // a context no gesture has resumed yet does not sound
      return stage.graph.context.state === 'running';
    };
    // the same passage as the workers rendered last: what has come of it is there
    let live = this.#live?.key === key ? this.#live : null;
    if (!live) this.#abandon();
    // and what has come of its voice's columns
    else if (live.voice && live.voice.come > 0) this.#voiced(live.voice);
    const recorded = !live && plain(setting) ? this.#decoded(setting.elaboration) : null;
    let rendering = live?.rendering ?? recorded?.rendering ?? null;
    if (rendering && ready(rendering)) return rendering;
    this.#state(playing, 'preparing');
    rendering ??= (await recorded?.loading) ?? null;
    while (!playing.over) {
      // neither rendered ahead nor on its way: the workers render it, from a little before it
      if (!rendering && !live) {
        live = { key, id: renderingId(), voices: this.#workers(), rendering: null, voice: null };
        this.#live = live;
        live.voices.pool.request(live.id, setting, { tick: from - LEAD }, { tick: to });
      }
      rendering ??= live?.rendering ?? null;
      if (rendering && ready(rendering)) return rendering;
      if (live) this.#stillRendered(live);
      await this.#pause();
    }
    return null;
  }

  /** That the workers are still there for a passage they render; else it is let go of, and why is said. */
  #stillRendered(live: Live): void {
    const { failed } = live.voices;
    if (failed === null || live.rendering?.done) return;
    if (this.#live === live) this.#live = null;
    throw new Error(`the voice could not be rendered: ${failed}`);
  }

  /** Start a passage's sound a little ahead, from the rendering's time `t`, and say where it is while it plays. */
  #start(playing: Playing, stage: Stage, rendering: Rendering, t: Seconds): void {
    const { graph } = stage;
    const { context } = graph;
    const { from, to, listeners } = playing;
    const stretch = stretchOf(rendering, from, to);
    const begin = context.currentTime + START_MARGIN;
    if (this.#hushed) {
      // the room, back from where a stop left it
      const { gain } = graph.master;
      gain.cancelScheduledValues(context.currentTime);
      gain.setValueAtTime(gain.value, context.currentTime);
      gain.linearRampToValueAtTime(1, begin);
      this.#hushed = false;
    }
    // one setting's recordings of the piano are kept decoded
    stage.recordings?.keep([playing.setting.elaboration]);
    const lane = laneOf(graph, rendering, stretch, playing.mix, stage.piano, begin, t);
    const end = lane.at(stretch.to);
    playing.lane = lane;
    const hand = (): void => {
      const time = context.currentTime;
      lane.schedule(time, LOOKAHEAD, 0);
      if (time >= end) this.#finish(playing, lane, end);
      // out of sound with more to come: one that is done has nothing to wait for
      else if (time < end - FADE_OUT && !rendering.done && lane.starved(time))
        this.#wait(playing, stage, rendering, lane);
    };
    const timer = setInterval(hand, HAND_EVERY_MS);
    let frame = 0;
    const follow = (): void => {
      frame = requestAnimationFrame(follow);
      // where it is; until it begins (a little ahead), where it begins: the playhead never goes back
      const at = lane.position(Math.max(lane.begin, heardTime(context)));
      if (at < stretch.to) listeners.onTick?.(clip(rendering.toTick(at), from, to));
    };
    playing.running.push(() => {
      clearInterval(timer);
      cancelAnimationFrame(frame);
    });
    this.#state(playing, 'playing');
    // unless whoever listens has stopped it at the word
    if (playing.lane !== lane) return;
    hand();
    // nor where it has run out of sound at once, and waits
    if (playing.lane === lane && listeners.onTick) follow();
  }

  /** The passage has come to its end: its sound is gone, the room rings on a little, then it is over. */
  #finish(playing: Playing, lane: Lane, end: number): void {
    this.#rest(playing);
    lane.stop(end + STOP_FADE);
    playing.lane = null;
    playing.listeners.onTick?.(playing.to);
    const timer = setTimeout(() => {
      this.#over(playing);
    }, TAIL * 1000);
    playing.running.push(() => {
      clearTimeout(timer);
    });
  }

  /**
   * The sound has not come as far as the passage has played (the workers are slower than it plays):
   * it stops there, and goes on from there once enough has come.
   */
  #wait(playing: Playing, stage: Stage, rendering: Rendering, lane: Lane): void {
    // from where it is; from where it began, if it ran out before it had (it starts a little ahead)
    const t = lane.position(Math.max(lane.begin, stage.graph.context.currentTime));
    this.#rest(playing);
    this.#quiet(lane, stage.graph.context);
    playing.lane = null;
    this.#state(playing, 'preparing');
    const resume = async (): Promise<void> => {
      const { to } = stretchOf(rendering, playing.from, playing.to);
      while (!playing.over && !canPlay(rendering, t, to)) {
        const live = this.#live;
        if (live?.rendering === rendering) this.#stillRendered(live);
        await this.#pause();
      }
      if (!playing.over) this.#start(playing, stage, rendering, t);
    };
    resume().catch((error: unknown) => {
      console.warn('The passage could not go on.', error);
      this.#over(playing);
    });
  }

  /** Stop what runs for a passage: its timers and frames. */
  #rest(playing: Playing): void {
    for (const stop of playing.running.splice(0)) stop();
  }

  #state(playing: Playing, state: State): void {
    if (playing.state === state) return;
    playing.state = state;
    playing.listeners.onState?.(state);
  }

  /** A passage is over: by itself, stopped, or failed. */
  #over(playing: Playing): void {
    if (playing.over) return;
    playing.over = true;
    this.#rest(playing);
    if (this.#playing === playing) this.#playing = null;
    this.#state(playing, 'stopped');
    // whoever prepares it gives up
    this.#woken();
  }

  /** Take a lane's sound out at once, without a click. */
  #quiet(lane: Lane, context: AudioContext): void {
    const at = context.currentTime + marginOf(context);
    lane.fadeOut(at, STOP_FADE);
    lane.stop(at + STOP_FADE + 0.01);
  }

  /** Stop the passage that plays or is prepared. */
  #end(): void {
    const playing = this.#playing;
    if (!playing) return;
    const context = this.#stage?.graph.context;
    if (playing.lane && context) this.#quiet(playing.lane, context);
    playing.lane = null;
    this.#over(playing);
  }

  /**
   * Ask the worker that performs for something; `read` takes what was asked for out of its answer
   * (null where the answer says it could not be had).
   */
  #ask<T>(
    request: NotesRequest | PlayedRequest,
    read: (answer: NotesAnswer | PlayedAnswer) => T | null,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      this.#asked.set(request.id, {
        answer: (answer) => {
          const made = read(answer);
          if (made !== null) resolve(made);
          else reject(new Error('message' in answer ? answer.message : 'the worker answered something else'));
        },
        reject,
      });
      this.#toPerform.push(request);
      this.#perform();
    });
  }

  /** Send the worker what was asked for last, once it is free. */
  #perform(): void {
    if (this.#performing) return;
    const request = this.#toPerform.pop();
    if (!request) return;
    this.#performing = true;
    try {
      this.#performerOf().postMessage(request);
    } catch (error) {
      this.#unperformed(messageOf(error));
    }
  }

  /** Nothing asked for is made: the worker is gone, or cannot be started. */
  #unperformed(reason: string): void {
    this.#performer?.terminate();
    this.#performer = null;
    this.#performing = false;
    this.#toPerform.length = 0;
    for (const [id, asked] of [...this.#asked]) {
      this.#asked.delete(id);
      asked.reject(new Error(reason));
    }
  }

  /**
   * The worker that performs the piece and makes the pictures: one that loads the texts alone (for
   * the notes, the score and the MPM) and no VocalTractLab. It also draws the voice of a recording
   * from its sound, which takes none of that.
   */
  #performerOf(): Worker {
    if (this.#performer) return this.#performer;
    const worker = new Worker(`${this.#base}worker.js`);
    worker.onmessage = ({ data }: MessageEvent<NotesAnswer | PlayedAnswer | PictureColumns>) => {
      // a picture's columns come beside what it is asked one at a time
      if (data.type === 'columns') {
        this.#columns(data);
        return;
      }
      const asked = this.#asked.get(data.id);
      this.#asked.delete(data.id);
      asked?.answer(data);
      this.#performing = false;
      this.#perform();
    };
    worker.onerror = (event) => {
      if (this.#performer === worker)
        this.#unperformed(event.message || 'the worker that performs the piece could not start');
    };
    this.#performer = worker;
    return worker;
  }
}

/**
 * The player of passages. The front page's files are where the site has them, in /hummed/ (as its
 * own page names them, `<base href="/hummed/">`), whichever page this is on.
 */
export function createPassagePlayer(): PassagePlayer {
  return new Passages(new URL('/hummed/', location.href).href);
}

// The passage player: a stretch of the score played alone at a setting of the elaboration table,
// the voice and the piano's parts at the levels the table has there (shared/mix.ts), and, where
// asked, with instructions of the MPM brought out (shared/emphasis.ts). With nothing brought out it
// plays from the recording of its setting (passage-recorded.ts), at once; anything else the voice
// workers render, the passage and no more, and it plays once enough of its sound has come. The
// piano is a Pianoteq recording where there is one of the performance as it is, else the sampled
// grand (playback/outputs.ts). The last passage rendered is kept, to be heard again.
//
// Beside that it performs the piece and pictures what is played (performer.ts), without a gesture
// and without stopping what plays; it draws the voice as it sounds (passage-voice.ts); and it lends
// the sampled grand to the page's own short sounds (audition.ts).
import { createAudioGraph, type AudioGraph } from '../playback/audio-graph.ts';
import type { Lane } from '../playback/lane.ts';
import { BuiltInPiano } from '../playback/outputs.ts';
import { PianoSampler } from '../playback/piano.ts';
import { VoicePool, workerCount, type VoiceEvent } from '../playback/pool.ts';
import { Recordings } from '../playback/recordings.ts';
import { Rendering, renderingId, type PianoPartName } from '../playback/rendering.ts';
import { marginOf, stopAll } from '../playback/timeline.ts';
import { readReduction } from '../reduction/mei.ts';
import type { Reduction } from '../reduction/types.ts';
import { chunkColumns, chunkOrder } from '../shared/chunks.ts';
import { emphasisOf, type Emphasis } from '../shared/emphasis.ts';
import { fetchedText, messageOf } from '../shared/files.ts';
import { clip } from '../shared/math.ts';
import { mix as mixAt, voiceElaboration, type Mix } from '../shared/mix.ts';
import type { HeldNote } from '../shared/piano.ts';
import type { Picture } from '../shared/played.ts';
import { plain, settingKey, VOICE_WORKER, type PerformedNote, type Setting } from '../shared/protocol.ts';
import { ELABORATION } from '../shared/shape.ts';
import type { Seconds, Ticks } from '../shared/units.ts';
import { canPlay, FADE_OUT, heardTime, laneOf, LEAD, stretchOf } from './passage-lane.ts';
import { RecordedVoices } from './passage-recorded.ts';
import { VOICE_STYLE, VoiceDrawings, Voiced, type PassageVoice } from './passage-voice.ts';
import { Performer } from './performer.ts';

export type { Emphasis } from '../shared/emphasis.ts';
export type { Picture } from '../shared/played.ts';
export type { PerformedNote } from '../shared/protocol.ts';
export type { PassageVoice } from './passage-voice.ts';

/**
 * A passage in ticks of the score, `to` exclusive, at an elaboration from 0 to 1; with `hum`, the
 * voice as loud as that gain rather than as the setting has it.
 */
export interface PassageRequest {
  from: number;
  to: number;
  elaboration: number;
  emphasis?: Emphasis | undefined;
  hum?: number | undefined;
}

export type PassageState = 'preparing' | 'playing' | 'stopped';

export interface PassageListeners {
  /** Where the playhead is in the score, in every frame while the passage plays. */
  onTick?(tick: number): void;
  onState?(state: PassageState): void;
  /**
   * The passage's voice as it sounds, whenever more of it has come: the same object each time,
   * further on, and again when the same passage is played once more.
   */
  onVoice?(voice: PassageVoice): void;
}

/** The sampled grand, heard as a passage's piano is. */
export interface Sampled {
  readonly context: BaseAudioContext;
  /** Resolves once its samples are there; rejects where they did not load. */
  loaded(): Promise<void>;
  /** Play notes from context time `when` (each at its own `on` after it). Returns what stops them. */
  play(notes: readonly HeldNote[], when: number): () => void;
}

export interface PassagePlayer {
  /**
   * Play a passage, stopping the one before. Resolves when its sound starts, or when it was stopped
   * before; rejects where it cannot be played.
   */
  play(request: PassageRequest, listeners?: PassageListeners): Promise<void>;
  stop(): void;
  /** The whole piece as espressivo performs the MPM, as it is or brought out, by note id. */
  notes(emphasis?: Emphasis): Promise<ReadonlyMap<string, PerformedNote>>;
  /** What `play()` plays at an elaboration over the whole piece: the piano's keys and the voice's line. */
  picture(elaboration: number, emphasis?: Emphasis): Promise<Picture>;
  /**
   * The voice of a stretch at a setting rendered ahead, drawn as `play()` draws it, without playing
   * it. Another asked for cuts this one short; asked for again, it goes on where it was left.
   */
  voice(
    request: Pick<PassageRequest, 'from' | 'to' | 'elaboration'>,
    onVoice: (voice: PassageVoice) => void,
  ): void;
  /** To be called from a user gesture: opens the audio, and loads what a passage will need. */
  unlock(): void;
  /**
   * The sampled grand for sounds of the page's own, which stop no passage: null until a gesture has
   * opened the audio, and where nothing sounds.
   */
  sampled(): Sampled | null;
}

/** How far ahead sound is handed to the audio graph, and how far ahead of the clock a passage starts. */
const LOOKAHEAD: Seconds = 2;
const START_MARGIN: Seconds = 0.06;
/** How often what falls due is handed over. */
const HAND_EVERY_MS = 50;
/** How long after its end a passage counts as playing: while the room's tail is heard. */
const TAIL: Seconds = 0.4;
/** How fast a passage that is stopped goes out, and the room after it. */
const STOP_FADE: Seconds = 0.03;
const ROOM_FADE: Seconds = 0.08;
/** How long to wait at most for something to come that says nothing when it has (the piano's samples). */
const PAUSE_MS = 30;
/** The voice workers: the first prepares a setting with the others' help (playback/pool.ts), and renders. */
const WORKERS = 3;
/** The setting of the table's last point, the piece as Grünfeld plays it: decoded first. */
const PIECE = voiceElaboration(ELABORATION.points[ELABORATION.points.length - 1]);

const keyOf = (setting: Setting, from: Ticks, to: Ticks): string => `${settingKey(setting)} ${from} ${to}`;

/** The setting `play()` takes a request at: the voice's elaboration, the emphasis within bounds. */
function settingOf({ elaboration, emphasis }: Pick<PassageRequest, 'elaboration' | 'emphasis'>): Setting {
  const at = voiceElaboration(elaboration);
  const brought = emphasisOf(emphasis);
  return brought ? { elaboration: at, emphasis: brought } : { elaboration: at };
}

/** The key of what `play()` plays when asked this; a `PassageVoice` has the key of its request. */
export const passageKey = (request: PassageRequest): string =>
  keyOf(settingOf(request), request.from, request.to);

const heardIn = (mix: Mix): PianoPartName[] =>
  (['piece', 'harmonies'] as const).filter((part) => mix[part] > 0);

/** What sounds: the audio graph and the piano, once a gesture has opened them. */
interface Stage {
  readonly graph: AudioGraph;
  readonly sampler: PianoSampler;
  readonly piano: BuiltInPiano;
  recordings: Recordings | null;
  /** Whether it is known yet if there are Pianoteq recordings. */
  known: boolean;
  /** Why the sampled grand cannot play, where its samples did not load. */
  failed: unknown;
}

/** The voice workers. */
interface Voices {
  readonly pool: VoicePool;
  /** Why they cannot render, once they cannot. */
  failed: string | null;
}

/** The passage the voice workers render, or have rendered: the last one asked for. */
interface Live {
  /** The setting and the stretch (`keyOf`). */
  readonly key: string;
  readonly id: number;
  readonly voices: Voices;
  /** Once the plan has come: its sound streams in, and its voice's columns with it. */
  rendering: Rendering | null;
  voice: Voiced | null;
}

/** A passage that was asked for, until it is over. */
interface Playing {
  readonly from: Ticks;
  readonly to: Ticks;
  readonly setting: Setting;
  readonly mix: Mix;
  readonly key: string;
  readonly listeners: PassageListeners;
  state: PassageState | null;
  /** Stopped, or over: nothing more is done for it. */
  over: boolean;
  lane: Lane | null;
  /** What stops its timers and frames. */
  readonly running: (() => void)[];
}

class Passages implements PassagePlayer {
  /** Where the site's files lie (hummed/). */
  readonly #base: string;
  readonly #performer: Performer;
  readonly #drawings: VoiceDrawings;
  readonly #recorded: RecordedVoices;
  #stage: Stage | null = null;
  #voices: Voices | null = null;
  #live: Live | null = null;
  #playing: Playing | null = null;
  /** Whether a stop has taken the room down with the passage: the next brings it back. */
  #hushed = false;
  /** Who waits for something to come: a plan, sound, a stop. */
  readonly #waiting = new Set<() => void>();
  /** What is hummed: the workers are set up with it, and the pictures made of it. */
  #reduction: Promise<Reduction> | null = null;

  constructor(base: string) {
    this.#base = base;
    this.#recorded = new RecordedVoices(base);
    this.#performer = new Performer(
      `${base}worker.js`,
      () => this.#hummed(),
      (columns) => {
        this.#drawings.columns(columns);
      },
    );
    this.#drawings = new VoiceDrawings(
      this.#performer,
      (elaboration) => this.#recorded.of(elaboration),
      (voice) => {
        this.#voiced(voice);
      },
    );
  }

  unlock(): void {
    void this.#open().graph.context.resume();
    // meanwhile the workers load VocalTractLab, and the recording of the piece is decoded
    this.#workers();
    if (!this.#recorded.keeping) this.#recorded.keep(PIECE);
  }

  async play(request: PassageRequest, listeners: PassageListeners = {}): Promise<void> {
    const { from, to } = request;
    if (!(to > from) || !Number.isFinite(to - from) || !Number.isFinite(request.elaboration))
      throw new RangeError('a passage runs from a tick to a later one, at an elaboration from 0 to 1');
    this.#end();
    const stage = this.#open();
    // within the gesture that asked for it
    void stage.graph.context.resume();
    const setting = settingOf(request);
    const mix = mixAt(setting.elaboration);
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
      // a recording's voice is drawn by the performer; the voice workers send their own
      if (rendering.whole && listeners.onVoice) this.#drawings.passage(playing.key, playing, rendering);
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
    return this.#performer.notes(emphasis);
  }

  picture(elaboration: number, emphasis?: Emphasis): Promise<Picture> {
    return this.#performer.picture(elaboration, emphasis);
  }

  voice(
    request: Pick<PassageRequest, 'from' | 'to' | 'elaboration'>,
    onVoice: (voice: PassageVoice) => void,
  ): void {
    const { from, to } = request;
    const elaboration = voiceElaboration(request.elaboration);
    this.#drawings.apart(keyOf({ elaboration }, from, to), { from, to, elaboration }, onVoice);
  }

  sampled(): Sampled | null {
    const stage = this.#stage;
    if (!stage) return null;
    const { graph, sampler } = stage;
    const { context } = graph;
    return {
      context,
      loaded: () => sampler.loaded(),
      play: (notes, when) => {
        void context.resume();
        this.#unhush(graph, when);
        // as loud as the piece's part plays at the table's last point, faded out when stopped
        const out = context.createGain();
        out.gain.value = mixAt(PIECE).piece;
        out.connect(graph.piano);
        const sources = notes.flatMap((note) => sampler.play(note, out, when + note.on, 0) ?? []);
        let sounding = sources.length;
        const ended = (): void => {
          if (--sounding <= 0) out.disconnect();
        };
        for (const source of sources) source.addEventListener('ended', ended);
        if (sounding === 0) out.disconnect();
        return () => {
          const at = context.currentTime + marginOf(context);
          out.gain.cancelScheduledValues(at);
          out.gain.setValueAtTime(out.gain.value, at);
          out.gain.linearRampToValueAtTime(0, at + STOP_FADE);
          stopAll(sources, at + STOP_FADE + 0.01);
        };
      },
    };
  }

  /** The audio graph and the piano, made when first asked for. */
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
      sampler,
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
    sampler.ready();
    return stage;
  }

  /** The voice workers, started when first asked for. */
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
        voices.pool.setup(reduction, VOICE_STYLE, 1);
      },
      (error: unknown) => {
        failed(messageOf(error));
      },
    );
    return voices;
  }

  /** What is hummed (reduction/reduction.mei); read again where it did not load. */
  #hummed(): Promise<Reduction> {
    if (this.#reduction) return this.#reduction;
    const reading = fetchedText(`${this.#base}reduction/reduction.mei`).then((mei) =>
      readReduction(new DOMParser().parseFromString(mei, 'application/xml').documentElement),
    );
    reading.catch(() => {
      if (this.#reduction === reading) this.#reduction = null;
    });
    this.#reduction = reading;
    return reading;
  }

  /** What the voice workers send of the passage they render. */
  #came(event: Exclude<VoiceEvent, { readonly type: 'error' }>): void {
    const live = this.#live;
    if (live?.id !== event.id) return;
    if (event.type === 'plan') {
      live.rendering = new Rendering(event);
      // the columns its one chunk will be sent with
      const [chunk] = chunkOrder(event);
      live.voice = new Voiced(live.key, live.rendering, ...chunkColumns(chunk, event.stateCount));
    } else if (event.type === 'audio') {
      live.rendering?.receive(event);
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

  #woken(): void {
    for (const wake of [...this.#waiting]) wake();
  }

  /** Wait until something comes, or `PAUSE_MS` at the most. */
  #pause(): Promise<void> {
    return new Promise((resolve) => {
      const wake = (): void => {
        clearTimeout(timer);
        this.#waiting.delete(wake);
        resolve();
      };
      const timer = setTimeout(wake, PAUSE_MS);
      this.#waiting.add(wake);
    });
  }

  /** Let go of the passage the voice workers rendered, and have them stop if they are still at it. */
  #abandon(): void {
    const live = this.#live;
    if (!live) return;
    this.#live = null;
    if (!live.rendering?.done) this.#voices?.pool.stop(renderingId());
  }

  /**
   * The rendering a passage plays from, once it can: its setting's recording, or what the voice
   * workers render of it, with enough of its sound there and its piano ready. Null where the
   * passage was stopped meanwhile.
   */
  async #prepared(playing: Playing, stage: Stage): Promise<Rendering | null> {
    const { setting, from, to, key } = playing;
    const heard = heardIn(playing.mix);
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
    // the same passage as the workers rendered last: what has come of it, and of its voice, is there
    let live = this.#live?.key === key ? this.#live : null;
    if (!live) this.#abandon();
    else if (live.voice && live.voice.come > 0) this.#voiced(live.voice);
    const recorded = !live && plain(setting) ? this.#recorded.keep(setting.elaboration) : null;
    let rendering = live?.rendering ?? recorded?.rendering ?? null;
    if (rendering && ready(rendering)) return rendering;
    this.#state(playing, 'preparing');
    rendering ??= (await recorded?.loading) ?? null;
    while (!playing.over) {
      // neither recorded nor on its way: the workers render it, from a little before it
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

  /** Throws, letting go of it, where the voice workers have failed a passage before it is done. */
  #stillRendered(live: Live): void {
    const { failed } = live.voices;
    if (failed === null || live.rendering?.done) return;
    if (this.#live === live) this.#live = null;
    throw new Error(`the voice could not be rendered: ${failed}`);
  }

  /**
   * Start a passage's sound a little ahead, from the rendering's time `t`, and report where it is
   * while it plays.
   */
  #start(playing: Playing, stage: Stage, rendering: Rendering, t: Seconds): void {
    const { graph } = stage;
    const { context } = graph;
    const { from, to, listeners } = playing;
    const stretch = stretchOf(rendering, from, to);
    const begin = context.currentTime + START_MARGIN;
    this.#unhush(graph, begin);
    // one setting's Pianoteq recordings are kept decoded
    stage.recordings?.keep([playing.setting.elaboration]);
    const lane = laneOf(graph, rendering, stretch, playing.mix, stage.piano, begin, t);
    const end = lane.at(stretch.to);
    playing.lane = lane;
    const hand = (): void => {
      const time = context.currentTime;
      lane.schedule(time, LOOKAHEAD);
      if (time >= end) this.#finish(playing, lane, end);
      // out of sound with more to come: one that is done has nothing to wait for
      else if (time < end - FADE_OUT && !rendering.done && lane.starved(time))
        this.#wait(playing, stage, rendering, lane);
    };
    const timer = setInterval(hand, HAND_EVERY_MS);
    let frame = 0;
    const follow = (): void => {
      frame = requestAnimationFrame(follow);
      // until it begins, where it begins: the playhead never goes back
      const at = lane.position(Math.max(lane.begin, heardTime(context)));
      if (at < stretch.to) listeners.onTick?.(clip(rendering.toTick(at), from, to));
    };
    playing.running.push(() => {
      clearInterval(timer);
      cancelAnimationFrame(frame);
    });
    this.#state(playing, 'playing');
    // the listener may have stopped it at the word
    if (playing.lane !== lane) return;
    hand();
    // or it ran out of sound at once, and waits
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
   * The sound has not come as far as the passage has played (the workers are slower than it): it
   * stops there, and goes on from there once enough has come.
   */
  #wait(playing: Playing, stage: Stage, rendering: Rendering, lane: Lane): void {
    // from where it is; from where it began, if it ran out before that (it starts a little ahead)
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

  /** The room back from where a stop left it, by context time `at`. */
  #unhush({ master: { gain }, context }: AudioGraph, at: number): void {
    if (!this.#hushed) return;
    gain.cancelScheduledValues(context.currentTime);
    gain.setValueAtTime(gain.value, context.currentTime);
    gain.linearRampToValueAtTime(1, Math.max(at, context.currentTime + START_MARGIN));
    this.#hushed = false;
  }

  /** Stop a passage's timers and frames. */
  #rest(playing: Playing): void {
    for (const stop of playing.running.splice(0)) stop();
  }

  #state(playing: Playing, state: PassageState): void {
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
}

/** The passage player, with the site's files where `<base href="/hummed/">` has them. */
export function createPassagePlayer(): PassagePlayer {
  return new Passages(new URL('/hummed/', location.href).href);
}

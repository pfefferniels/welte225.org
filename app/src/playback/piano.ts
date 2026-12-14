// A sampled grand: 16 pitches from A1 to A5, four velocity layers, each sample transposed to the
// note. The piano wherever no Pianoteq recording plays.
import { nearest } from '../shared/math.ts';
import type { HeldNote } from '../shared/piano.ts';
import { marginOf, startPlace } from './timeline.ts';

/** The sampled pitches (MIDI), and velocity layers (of 16). */
const BASES = [33, 36, 42, 45, 48, 51, 54, 57, 60, 63, 66, 69, 72, 75, 78, 81] as const;
const LAYERS = [3, 5, 7, 9] as const;
/** The samples' level against the voice's. */
export const SAMPLER_LEVEL = 1.4632;
/** How long a note takes to die away once let go, and how long its source runs on after that (s). */
const RELEASE = 0.12;
const STOP_AFTER = 0.03;

/** The layer a velocity is played from: the nearest sampled one to its place among 16. */
const layerOf = (velocity: number): number =>
  nearest(LAYERS, Math.max(1, Math.min(16, Math.round((velocity / 127) * 15) + 1)));

export class PianoSampler {
  readonly #context: AudioContext;
  readonly #samples = new Map<string, AudioBuffer>();
  readonly #failed: (error: unknown) => void;
  readonly #directory: string;
  #loading: Promise<void> | null = null;
  #loaded = false;

  /** `directory`: where piano/ lies, for a page that is not beside it; `failed` hears why the samples did not load. */
  constructor(context: AudioContext, failed: (error: unknown) => void, directory = '') {
    this.#context = context;
    this.#failed = failed;
    this.#directory = directory;
  }

  /** Whether the samples are there; the first ask loads them. */
  ready(): boolean {
    // why they did not load, `failed` hears
    this.loaded().catch(() => undefined);
    return this.#loaded;
  }

  /**
   * Resolves once the samples are there, which the first ask loads; rejects where they did not
   * load, and the next ask tries again.
   */
  loaded(): Promise<void> {
    this.#loading ??= this.#load().then(
      () => {
        this.#loaded = true;
      },
      (error: unknown) => {
        this.#loading = null;
        this.#failed(error);
        throw error;
      },
    );
    return this.#loading;
  }

  /** Every sample (piano/p<pitch>v<layer>.mp3). */
  async #load(): Promise<void> {
    await Promise.all(
      BASES.flatMap((base) =>
        LAYERS.map(async (layer) => {
          const response = await fetch(`${this.#directory}piano/p${base}v${layer}.mp3`);
          if (!response.ok) throw new Error(`piano sample ${base}/${layer}: ${response.status}`);
          const buffer = await this.#context.decodeAudioData(await response.arrayBuffer());
          this.#samples.set(`${base}:${layer}`, buffer);
        }),
      ),
    );
  }

  /**
   * Play a note into `output` at context time `when`, from `from` seconds into it; null while its
   * sample is missing, or where the note is over by the time it can start (`startPlace`).
   */
  play(note: HeldNote, output: AudioNode, when: number, from: number): AudioBufferSourceNode | null {
    const base = nearest(BASES, note.pitch);
    const layer = layerOf(note.velocity);
    const buffer = this.#samples.get(`${base}:${layer}`);
    if (!buffer) return null;
    const context = output.context;
    const start = startPlace(when, from, context.currentTime, marginOf(context));
    const left = note.duration - start.offset;
    if (left <= 0) return null;
    const source = context.createBufferSource();
    const envelope = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = Math.pow(2, (note.pitch - base) / 12);
    const amp = (note.velocity / 127) * SAMPLER_LEVEL;
    envelope.gain.setValueAtTime(amp, start.when);
    envelope.gain.setValueAtTime(amp, start.when + left);
    envelope.gain.linearRampToValueAtTime(0, start.when + left + RELEASE);
    source.connect(envelope);
    envelope.connect(output);
    source.start(start.when, start.offset * source.playbackRate.value);
    source.stop(start.when + left + RELEASE + STOP_AFTER);
    return source;
  }
}

// The roll (or its harmonies) on a sampled grand: every third pitch from A1, four velocity layers,
// transposed to the note. Loaded only when the page needs it: where no Pianoteq rendering of a level
// is there to play.
import type { HeldNote } from '../shared/piano.ts';
import { marginOf, startPlace } from './timeline.ts';

const BASES = [33, 36, 42, 45, 48, 51, 54, 57, 60, 63, 66, 69, 72, 75, 78, 81] as const;
const LAYERS = [3, 5, 7, 9] as const;
/** The samples' level against the voice's. */
export const SAMPLER_LEVEL = 1.4632;
const RELEASE = 0.12;

const nearest = <T extends number>(options: readonly T[], target: number): T =>
  options.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));

export class PianoSampler {
  readonly #context: AudioContext;
  readonly #samples = new Map<string, AudioBuffer>();
  readonly #failed: (error: unknown) => void;
  readonly #directory: string;
  #loading: Promise<void> | null = null;
  #loaded = false;

  /** `directory`: where piano/ lies, for a page that is not beside it. */
  constructor(context: AudioContext, failed: (error: unknown) => void, directory = '') {
    this.#context = context;
    this.#failed = failed;
    this.#directory = directory;
  }

  /** Whether the samples are there; the first ask loads them. */
  ready(): boolean {
    if (this.#loading === null)
      this.#loading = this.#load().then(
        () => {
          this.#loaded = true;
        },
        (error: unknown) => {
          this.#loading = null;
          this.#failed(error);
        },
      );
    return this.#loaded;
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
   * Play a note into `output` (in its audio context) at context time `when`, from `from` seconds
   * into it; null while its sample is missing. A note whose place has passed (the page's thread was
   * held up) comes in where it is by now, later and further into it, as one held by the pedal comes
   * in at a seek: its strike is not heard late, it is not heard. One that is over by then is left out.
   */
  play(note: HeldNote, output: AudioNode, when: number, from: number): AudioBufferSourceNode | null {
    const base = nearest(BASES, note.pitch);
    const layer = nearest(LAYERS, Math.max(1, Math.min(16, Math.round((note.velocity / 127) * 15) + 1)));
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
    source.stop(start.when + left + RELEASE + 0.03);
    return source;
  }
}

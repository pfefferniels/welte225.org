// One rendering of the voice and its piano: streaming in from the workers (its sound, and which
// slots of it have come), or whole, rendered ahead (voice/) and decoded; and its clock to the score.
import { interp } from '../shared/math.ts';
import { heldNotes, type HeldNote, type PianoPart } from '../shared/piano.ts';
import { SLOTS_PER_SECOND, type AudioMessage, type Plan, type Setting } from '../shared/protocol.ts';
import { PAD_MS, SAMPLE_RATE, STATE_STEP, type Seconds, type Ticks } from '../shared/units.ts';

/** Samples in a slot. */
const SLOT = SAMPLE_RATE / SLOTS_PER_SECOND;
/** The step `aheadOf` counts in. */
const AHEAD_STEP: Seconds = 0.1;

let lastId = 0;
/**
 * A new rendering's id, for the workers' requests and the renderings rendered ahead alike: always
 * newer than the last, since a worker stops the work for an older one.
 */
export const renderingId = (): number => ++lastId;

export type PianoPartName = 'piece' | 'harmonies';
export class Rendering {
  readonly id: number;
  readonly setting: Setting;
  readonly duration: Seconds;
  readonly parts: { readonly piece: PianoPart; readonly harmonies: PianoPart };
  readonly audio: Float32Array;
  /** The whole sound as one buffer, where it was rendered ahead; null while it streams in. */
  readonly whole: AudioBuffer | null;
  /**
   * Where the rendering's first sample lies in `whole` (samples): the decoder's lead, negative where it
   * cut silence from the beginning. It is played from there rather than copied out.
   */
  readonly lead: number;
  readonly #clock: Plan['clock'];
  readonly #held = new Map<PianoPartName, readonly HeldNote[]>();
  /** Samples that have come, per slot. */
  readonly #have: Uint16Array;
  /** The slots that will come at all: short of the end for a passage alone. */
  readonly #slots: number;
  readonly #began = performance.now();
  #samples = 0;
  done = false;

  /** A rendering that streams in; or one whose sound is all there, in `whole` (then `audio` is its samples). */
  constructor(plan: Plan, whole: AudioBuffer | null = null, lead = 0) {
    this.id = plan.id;
    this.lead = lead;
    this.setting = plan.setting;
    this.duration = plan.duration;
    this.parts = { piece: plan.piece, harmonies: plan.harmonies };
    this.#clock = plan.clock;
    this.whole = whole;
    this.audio = whole
      ? whole.getChannelData(0).subarray(Math.max(0, lead))
      : new Float32Array(Math.ceil(plan.duration * SAMPLE_RATE));
    this.#have = new Uint16Array(Math.ceil(plan.duration * SLOTS_PER_SECOND) + 1);
    this.#slots = plan.endState === undefined ? Infinity : Math.floor((plan.endState * STATE_STEP) / SLOT);
    if (whole) {
      for (let c = 0; c < this.#have.length; c++)
        this.#have[c] = Math.max(0, Math.min(SLOT, this.audio.length - c * SLOT));
      this.#samples = this.audio.length;
      this.done = true;
    }
  }

  receive(message: AudioMessage): void {
    this.audio.set(message.samples, message.start);
    const a = message.start;
    const b = message.start + message.samples.length;
    for (let c = Math.floor(a / SLOT); c <= Math.floor((b - 1) / SLOT); c++)
      this.#have[c] += Math.min(b, (c + 1) * SLOT) - Math.max(a, c * SLOT);
    this.#samples += message.samples.length;
  }

  /** Whether the sound from t0 to t1 has all come (of a passage alone, as far as any will). */
  rendered(t0: Seconds, t1: Seconds): boolean {
    if (this.whole) return true;
    const a = Math.max(0, Math.floor(t0 * SLOTS_PER_SECOND));
    const b = Math.min(this.#have.length - 1, this.#slots, Math.ceil(t1 * SLOTS_PER_SECOND));
    for (let c = a; c < b; c++)
      if (this.#have[c] < Math.min(SLOT, this.audio.length - c * SLOT)) return false;
    return true;
  }

  /** A part's notes as the sampler plays them, held by the sustain pedal. */
  held(part: PianoPartName): readonly HeldNote[] {
    let notes = this.#held.get(part);
    if (!notes) {
      notes = heldNotes(this.parts[part]);
      this.#held.set(part, notes);
    }
    return notes;
  }

  /** How far ahead of `t` the sound has come without a gap, in steps of `AHEAD_STEP`. */
  aheadOf(t: Seconds): Seconds {
    let x = t;
    while (x < this.duration && this.rendered(x, x + AHEAD_STEP)) x += AHEAD_STEP;
    return x - t;
  }

  /** How fast the sound has been coming, against real time. */
  speed(): number {
    return this.#samples / SAMPLE_RATE / ((performance.now() - this.#began) / 1000);
  }

  /** The score position under a time of this rendering, and back. */
  toTick(t: Seconds): Ticks {
    return interp((t - PAD_MS / 1000) * 1000, this.#clock.ms, this.#clock.ticks);
  }

  toSeconds(tick: Ticks): Seconds {
    return interp(tick, this.#clock.ticks, this.#clock.ms) / 1000 + PAD_MS / 1000;
  }
}

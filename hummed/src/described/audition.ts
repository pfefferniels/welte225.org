// A shift of the corrections heard: pointed at a moment, its stretch is played twice on the sampled
// grand as the roll played it (base.ts, `heardOf`), first without the shift, then after a pause with
// it. It stops when the pointer leaves, another shift is pointed at, the fader moves or the piece
// plays, and it sounds only while nothing else does.
import { heldNotes, type HeldNote, type PedalStep } from '../shared/piano.ts';
import type { Ms, Seconds } from '../shared/units.ts';
import type { Struck } from './base.ts';
import type { Sampled } from './passage.ts';
import type { Press } from './piece.ts';

/**
 * How long a shift is pointed at before it is heard, how soon after that its first version begins,
 * and the pause before the second.
 */
const DWELL: Ms = 250;
const LEAD: Seconds = 0.05;
const PAUSE: Seconds = 0.7;

/** The stretch without the shift (as the roll was mapped, any other shift kept), or with it. */
export type Version = 'before' | 'after';

/** What is heard: which version of a shift's stretch, the shift by its call. */
export interface Hearing {
  readonly call: string;
  readonly version: Version;
}

/** A stretch's two versions as the sampled grand plays them, from its first note on; how long each sounds. */
export interface Versions {
  readonly before: readonly HeldNote[];
  readonly after: readonly HeldNote[];
  readonly length: Seconds;
}

/**
 * A shift's stretch (`struck`) as the sampled grand plays it without the shift and with it: each
 * note from the stretch's first onset, held as the roll's sustain pedal (`presses`) holds it up to
 * the last release, where a pedal still down rings on (shared/piano.ts, `heldNotes`). The sampled
 * grand has no una corda: the soft pedal changes nothing it plays.
 */
export function versionsOf(struck: readonly Struck[], presses: readonly Press[]): Versions {
  const from = Math.min(...struck.map(({ ms }) => ms));
  const end = Math.max(...struck.map(({ msEnd }) => msEnd));
  const at = (ms: Ms): Seconds => (ms - from) / 1000;
  const sustain = presses
    .filter(({ kind, ms, msEnd }) => kind === 'sustain' && ms < end && msEnd > from)
    .flatMap(({ ms, msEnd }): PedalStep[] => [
      { at: at(ms), value: 127 },
      ...(msEnd <= end ? [{ at: at(msEnd), value: 0 }] : []),
    ])
    .sort((a, b) => a.at - b.at);
  const played = (velocity: (note: Struck) => number): HeldNote[] =>
    heldNotes({
      keys: struck.map((note) => ({
        on: at(note.ms),
        off: at(note.msEnd),
        pitch: note.pitch,
        velocity: velocity(note),
      })),
      sustain,
      soft: [],
    });
  const before = played((note) => note.before);
  return {
    before,
    after: played((note) => note.after),
    length: Math.max(0, ...before.map(({ on, duration }) => on + duration)),
  };
}

/** What the audition needs of the page. */
export interface Listening {
  /** The sampled grand; null until a gesture has opened the sound, and where nothing sounds. */
  sampled(): Sampled | null;
  /** A shift's two versions, by its call; null where there is nothing to hear yet. */
  versions(call: string): Versions | null;
  /** Whether it may sound now: nothing else plays. */
  free(): boolean;
  /** Told whenever what is heard changes. */
  changed(): void;
}

export class Audition {
  readonly #page: Listening;
  /** The shift pointed at, by its call: it is heard once, until another is pointed at. */
  #wanted: string | null = null;
  #heard: Hearing | null = null;
  /** What stops what is heard and what waits to be: its timers and its sound. */
  #stops: (() => void)[] = [];
  #turn = 0;

  constructor(page: Listening) {
    this.#page = page;
  }

  /** Which version of which shift's stretch sounds now; null between them, and while none does. */
  get heard(): Hearing | null {
    return this.#heard;
  }

  /**
   * The shift pointed at, by its call, or none: one newly pointed at is heard once it has been
   * pointed at a moment, and whatever was heard stops.
   */
  want(call: string | null): void {
    if (call === this.#wanted) return;
    this.stop();
    this.#wanted = call;
    if (call === null) return;
    const turn = this.#turn;
    this.#after(DWELL, () => {
      void this.#hear(call, turn);
    });
  }

  /** Stop what is heard; the shift pointed at is not heard again until pointed at anew. */
  stop(): void {
    this.#turn += 1;
    for (const stop of this.#stops.splice(0)) stop();
    this.#show(null);
  }

  async #hear(call: string, turn: number): Promise<void> {
    const page = this.#page;
    const sampled = page.sampled();
    const versions = page.versions(call);
    if (!sampled || !versions || !page.free()) return;
    try {
      await sampled.loaded();
    } catch {
      // the player has said why
      return;
    }
    if (turn !== this.#turn || !page.free()) return;
    const { context } = sampled;
    const first = context.currentTime + LEAD;
    const second = first + versions.length + PAUSE;
    this.#stops.push(sampled.play(versions.before, first), sampled.play(versions.after, second));
    const at = (time: number, heard: Hearing | null): void => {
      this.#after((time - context.currentTime) * 1000, () => {
        this.#show(heard);
      });
    };
    at(first, { call, version: 'before' });
    at(first + versions.length, null);
    at(second, { call, version: 'after' });
    at(second + versions.length, null);
  }

  #after(ms: Ms, then: () => void): void {
    const timer = setTimeout(then, Math.max(0, ms));
    this.#stops.push(() => {
      clearTimeout(timer);
    });
  }

  #show(heard: Hearing | null): void {
    if (heard?.call === this.#heard?.call && heard?.version === this.#heard?.version) return;
    this.#heard = heard;
    this.#page.changed();
  }
}

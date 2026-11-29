// How the piano sounds: the Pianoteq recordings, or the sampled grand where a setting has none. A
// lane hands it a rendering to play, from where, and what falls due; it plays each setting that
// sounds into that setting's own inputs, which fade with its voice.
import { plain } from '../shared/protocol.ts';
import { recordingOf } from '../shared/recordings.ts';
import type { Seconds } from '../shared/units.ts';
import type { PianoSampler } from './piano.ts';
import type { Recordings } from './recordings.ts';
import type { PianoPartName, Rendering } from './rendering.ts';
import { startOn } from './timeline.ts';

/** Where a setting's piano is heard: an input for each part, which the setting's mix and fade follow. */
export interface PianoInputs {
  readonly piece: AudioNode;
  readonly harmonies: AudioNode;
}

/** A rendering's piano as it plays. */
export interface PianoPlay {
  /** Hand over what begins in [from, until) of the rendering; `at` is the context time of a time in it. */
  schedule(from: Seconds, until: Seconds, at: (t: Seconds) => number): void;
  /** Silence it: at once, or at a context time (where what was handed over reaches no further). */
  stop(at?: number): void;
}

export interface PianoOutput {
  /** Whether the rendering's piano can start now with these parts heard; asking starts loading what it needs. */
  ready(rendering: Rendering, heard: readonly PianoPartName[]): boolean;
  /** Play the rendering from its time `t`, heard at context time `when`, into a setting's inputs. */
  play(rendering: Rendering, t: Seconds, when: number, into: PianoInputs): PianoPlay;
}

const PARTS: readonly PianoPartName[] = ['piece', 'harmonies'];

/**
 * The piano in the page, both parts at once into a setting's two inputs (its mix sets which is
 * heard): the setting's Pianoteq recordings where they are of the performance as it is, else the
 * sampler.
 */
export class BuiltInPiano implements PianoOutput {
  readonly #sampler: PianoSampler;
  #recordings: Recordings | null = null;
  /** Whether a setting was recorded from the performance as it is (by its elaboration): looked at once. */
  readonly #current = new Map<number, boolean>();

  constructor(sampler: PianoSampler) {
    this.#sampler = sampler;
  }

  set recordings(recordings: Recordings | null) {
    this.#recordings = recordings;
    this.#current.clear();
  }

  /**
   * Whether the rendering is played from a recording (else by the sampler): one of the elaboration
   * alone, nothing brought out.
   */
  recorded(rendering: Rendering): boolean {
    const recordings = this.#recordings;
    const entry = plain(rendering.setting) ? recordings?.setting(rendering.setting.elaboration) : null;
    if (!recordings || !entry || recordings.failed(rendering.setting.elaboration)) return false;
    let current = this.#current.get(entry.elaboration);
    if (current === undefined) {
      const { piece, harmonies } = rendering.parts;
      current = recordingOf(entry.piece, piece) && recordingOf(entry.harmonies, harmonies);
      this.#current.set(entry.elaboration, current);
      if (!current)
        console.warn(
          `The Pianoteq recording of ×${rendering.setting.elaboration} is of another performance: run npm run pianoteq.`,
        );
    }
    return current;
  }

  ready(rendering: Rendering, heard: readonly PianoPartName[]): boolean {
    const e = rendering.setting.elaboration;
    if (this.recorded(rendering)) {
      const all = heard.every((part) => this.#recordings?.part(e, part));
      if (all) return true;
      // a recording that failed to load leaves the setting to the sampler
      if (!this.#recordings?.failed(e)) return false;
    }
    return this.#sampler.ready();
  }

  play(rendering: Rendering, t: Seconds, when: number, into: PianoInputs): PianoPlay {
    const sampler = this.#sampler;
    const recordings = this.#recordings;
    const recorded = this.recorded(rendering);
    const e = rendering.setting.elaboration;
    let sources: AudioScheduledSourceNode[] = [];
    const push = (source: AudioScheduledSourceNode | null): void => {
      if (!source) return;
      sources.push(source);
      if (sources.length > 400) sources = sources.slice(-300);
    };
    /** The recorded parts playing; one decoded later comes in then. */
    const started = new Set<PianoPartName>();
    const startPart = (part: PianoPartName, at: number, from: Seconds): void => {
      const buffer = recordings?.part(e, part);
      if (!buffer || started.has(part)) return;
      started.add(part);
      if (from >= buffer.duration) return;
      const source = into[part].context.createBufferSource();
      source.buffer = buffer;
      source.connect(into[part]);
      // at its place, even where that is before its time (a crossfade that begins at the start),
      // and as far into it as its place has passed
      startOn(source, at, from);
      push(source);
    };
    const playNote = (
      note: Parameters<PianoSampler['play']>[0],
      part: PianoPartName,
      at: number,
      from: Seconds,
    ): void => {
      push(sampler.play(note, into[part], at, from));
    };
    const sampling = !recorded || (recordings?.failed(e) ?? true);
    if (!sampling) for (const part of PARTS) startPart(part, when, t);
    // notes already sounding at t (held by the pedal) come in where they are
    else
      for (const part of PARTS)
        for (const note of rendering.held(part))
          if (note.on < t && note.on + note.duration > t + 0.05) playNote(note, part, when, t - note.on);
    const play: PianoPlay = {
      schedule: (from, until, at) => {
        if (!sampling) {
          for (const part of PARTS) startPart(part, at(from), from);
          return;
        }
        for (const part of PARTS)
          for (const note of rendering.held(part))
            if (note.on >= from && note.on < until) playNote(note, part, at(note.on), 0);
      },
      stop: (at) => {
        for (const source of sources) {
          try {
            source.stop(at);
          } catch {
            // not started yet, or already stopped
          }
        }
        if (at === undefined) sources = [];
      },
    };
    return play;
  }
}

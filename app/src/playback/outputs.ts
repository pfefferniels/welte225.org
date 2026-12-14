// The piano of a lane: its Pianoteq recordings where they are of the performance as it is, else the
// sampled grand, played into the lane's own inputs, which its mix and weight follow.
import { plain } from '../shared/protocol.ts';
import { recordingOf } from '../shared/recordings.ts';
import type { HeldNote } from '../shared/piano.ts';
import type { Seconds } from '../shared/units.ts';
import type { PianoSampler } from './piano.ts';
import type { Recordings } from './recordings.ts';
import type { PianoPartName, Rendering } from './rendering.ts';
import { recentOf, startOn, stopAll } from './timeline.ts';

/** Where a lane's piano is heard: an input for each part. */
export interface PianoInputs {
  readonly piece: AudioNode;
  readonly harmonies: AudioNode;
}

/** A rendering's piano as it plays. */
export interface PianoPlay {
  /** Hand over what begins in [from, until) of the rendering; `at` is the context time of a time in it. */
  schedule(from: Seconds, until: Seconds, at: (t: Seconds) => number): void;
  /** Silence it, at once or at a context time. */
  stop(at?: number): void;
}

export interface PianoOutput {
  /** Whether the rendering's piano can start now with these parts heard; asking starts loading what it needs. */
  ready(rendering: Rendering, heard: readonly PianoPartName[]): boolean;
  /** Play the rendering from its time `t`, heard at context time `when`, into a lane's inputs. */
  play(rendering: Rendering, t: Seconds, when: number, into: PianoInputs): PianoPlay;
}

const PARTS: readonly PianoPartName[] = ['piece', 'harmonies'];
/** A note held at a seek comes in only where this much of it is left. */
const LEFT_AT_SEEK: Seconds = 0.05;

/** Both parts at once into a lane's two inputs (its mix sets which is heard). */
export class BuiltInPiano implements PianoOutput {
  readonly #sampler: PianoSampler;
  #recordings: Recordings | null = null;
  /** Whether a setting's recording is of the performance as it is (by elaboration): checked once. */
  readonly #current = new Map<number, boolean>();

  constructor(sampler: PianoSampler) {
    this.#sampler = sampler;
  }

  set recordings(recordings: Recordings | null) {
    this.#recordings = recordings;
    this.#current.clear();
  }

  /** Whether the rendering is played from a recording, which only plain settings have. */
  #recorded(rendering: Rendering): boolean {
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
    if (this.#recorded(rendering)) {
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
    const recorded = this.#recorded(rendering);
    const e = rendering.setting.elaboration;
    let sources: AudioScheduledSourceNode[] = [];
    const push = (source: AudioScheduledSourceNode | null): void => {
      if (!source) return;
      sources.push(source);
      sources = recentOf(sources);
    };
    /** The recorded parts playing: one decoded late comes in when it is there. */
    const started = new Set<PianoPartName>();
    const startPart = (part: PianoPartName, at: number, from: Seconds): void => {
      const buffer = recordings?.part(e, part);
      if (!buffer || started.has(part)) return;
      started.add(part);
      if (from >= buffer.duration) return;
      const source = into[part].context.createBufferSource();
      source.buffer = buffer;
      source.connect(into[part]);
      startOn(source, at, from);
      push(source);
    };
    const playNote = (note: HeldNote, part: PianoPartName, at: number, from: Seconds): void => {
      push(sampler.play(note, into[part], at, from));
    };
    const sampling = !recorded || (recordings?.failed(e) ?? true);
    if (!sampling) for (const part of PARTS) startPart(part, when, t);
    // the sampler: the notes still sounding at t (held by the pedal) come in where they are
    else
      for (const part of PARTS)
        for (const note of rendering.held(part))
          if (note.on < t && note.on + note.duration > t + LEFT_AT_SEEK)
            playNote(note, part, when, t - note.on);
    return {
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
        stopAll(sources, at);
        if (at === undefined) sources = [];
      },
    };
  }
}

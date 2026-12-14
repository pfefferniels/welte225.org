// What is played at a setting, note by note, for a page that draws it: the piano's keys, the line the
// voice hums, the pedals, and the clocks to lay them out by. worker/played.ts (`pictureOf`) makes it.
import type { Ms, Ticks } from './units.ts';

/** A key of the piano as it is struck at a setting. */
export interface PictureNote {
  /**
   * The score note it is, where the piano plays the piece (every strike of a note struck again has
   * the note's id). Absent in a reduction, and for a grace note an ornament of the MPM makes.
   */
  readonly id?: string;
  /** Which strike again of its note this is, from 1; absent for the note's own strike. */
  readonly again?: number;
  readonly pitch: number;
  /**
   * Where it is written, in ticks of the score the piano plays (a strike again: where it strikes; a
   * reduction's chord: where the reduction has it; a grace note: the date espressivo plays it at).
   */
  readonly date: Ticks;
  /** Key down and up, in ms on the performance's own clock. */
  readonly on: Ms;
  readonly off: Ms;
  readonly velocity: number;
  /**
   * How loud the key goes on sounding after it is struck: its velocity moving with the dynamics of
   * the MPM from its onset on (accents only where it is struck), at even steps from key down to key
   * up, both included. The piece's keys only.
   */
  readonly loudness?: readonly number[];
  readonly part: 'piece' | 'harmonies';
  /**
   * How the score it was performed from spells it, where that score does: its letter, and its
   * alteration in semitones. A reduction's notes are spelled; a grace note an ornament plays is not.
   */
  readonly letter?: string;
  readonly alter?: number;
}

/** A note of the line the voice hums at a setting. */
export interface PictureVoice {
  readonly pitch: number;
  /** Where it is written, in ticks of the piece's score: from, and up to. */
  readonly date: Ticks;
  readonly end: Ticks;
  /** Where the voice takes the note up and lets go of it, in ms on the performance's own clock. */
  readonly on: Ms;
  readonly off: Ms;
  /**
   * How hard it is sung (hummer: `effortOf`), by the dynamics and how much of the voice is heard, at
   * even steps from where it is taken up to where it is let go, both included.
   */
  readonly effort: readonly number[];
}

/**
 * A move of a pedal, as espressivo performs the MPM's movements (a transition in steps): its value
 * from `at` until the next move.
 */
export interface PictureMove {
  readonly date: Ticks;
  /** In ms on the performance's own clock. */
  readonly at: Ms;
  /** 0 up, 127 down. */
  readonly value: number;
}

/** A clock: score dates against ms of a performance, both ascending. */
export type PictureClock = readonly (readonly [date: Ticks, ms: Ms])[];

export interface Picture {
  /** The setting it was made at, after `voiceElaboration`. */
  readonly elaboration: number;
  /** The keys of the piano's part that sounds there, in the order they are struck. */
  readonly piano: readonly PictureNote[];
  /** The line the voice hums, where it sounds at all, in the order it is sung. */
  readonly voice: readonly PictureVoice[];
  /**
   * The pedals of the part that sounds, move by move: the MPM's for the piece; for a reduction none,
   * but for the accompaniment where instructions are brought out (worker/materials.ts: `PEDALLED`).
   */
  readonly pedals: { readonly sustain: readonly PictureMove[]; readonly soft: readonly PictureMove[] };
  /**
   * The performance's tempo alone: where the MPM's tempo map, as performed at this setting, has each
   * score date (espressivo's own reckoning, not a line through the notes: a note's `on` departs from
   * it by its rubato, roll, asynchrony, articulation and inexactness).
   *
   * Its points: the first and last dates, every `<tempo>`, every note's `date` (and each voice note's
   * `end`), and a point every 60 ticks, more where a transition bends, so that straight lines between
   * them stay within 2 ms of the tempo nearly everywhere. Where espressivo's steps through a steep
   * transition go backwards, only points ascending in both are kept.
   */
  readonly clock: PictureClock;
  /**
   * The clock the playhead is reckoned by (the voice's `Clock`, through every onset no roll moves and
   * every pedal change): a tick the player reports is its time of the performance taken back through
   * this. To place the playhead on `clock`, take a tick through this to ms, and that back through `clock`.
   */
  readonly playhead: PictureClock;
}

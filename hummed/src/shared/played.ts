// What is played at a setting, note by note, for a page that shows it: the piano's keys and the line
// the voice hums, each note where it is written and when it sounds, the pedals as they are moved, and
// the clocks to lay them out by. The worker makes it (worker/played.ts: `pictureOf`, which a page may also call on its own
// thread); the passage player hands it out (described/passage.ts: `picture`).
import type { Ms, Ticks } from './units.ts';

/** A key of the piano as it is struck at a setting. */
export interface PictureNote {
  /**
   * The score note it is, where the piano plays the piece: as it is, or struck again on a grid
   * (then every strike of a note has the note's id, see `again`). Absent in a reduction, whose
   * notes are none of the score's, and for a grace note the MPM's ornaments make as they are
   * played: that is no note of the score either.
   */
  readonly id?: string;
  /**
   * Which strike of its note this is, where the piece is struck again on a grid: absent for the
   * note's own strike, 1 for the first after it, and so on.
   */
  readonly again?: number;
  readonly pitch: number;
  /**
   * Where it is written, in ticks of the piece's score: in the score the piano plays from there (a
   * strike again: where it strikes; a reduction's chord: where the reduction has it). A grace note
   * the MPM makes is written nowhere: it has the date espressivo plays it under.
   */
  readonly date: Ticks;
  /** As performed at this setting, in ms on that performance's own clock: the key down, and up. */
  readonly on: Ms;
  readonly off: Ms;
  readonly velocity: number;
  /** Which of the piano's two parts plays it: the piece, or the harmonies under the voice. */
  readonly part: 'piece' | 'harmonies';
}

/** A note of the line the voice hums at a setting. */
export interface PictureVoice {
  readonly pitch: number;
  /** Where it is written in what is sung, in ticks of the piece's score: from, and up to. */
  readonly date: Ticks;
  readonly end: Ticks;
  /**
   * As sung at this setting, in ms on that performance's own clock: from where the voice takes the
   * note up to where it lets go of it (the next note's beginning; sooner before a breath).
   */
  readonly on: Ms;
  readonly off: Ms;
}

/**
 * A move of a pedal: where it is from a time on, until its next move. The MPM's movements as
 * espressivo performs them, a transition gone through in steps: what the piano is handed (it holds
 * what sounds while the sustaining pedal is at 64 or further down; an instrument that is sent the
 * moves takes every value), and how deep the pedal is at any time, which a press and its release
 * alone would not say.
 */
export interface PictureMove {
  /** Where in the score espressivo has the move. */
  readonly date: Ticks;
  /** When, in ms on the performance's own clock, as a key's `on`. */
  readonly at: Ms;
  /** How far down: 0 up, 127 down. */
  readonly value: number;
}

/** A clock: score dates against ms of a performance, both ascending. */
export type PictureClock = readonly (readonly [date: Ticks, ms: Ms])[];

export interface Picture {
  /** The setting it was made at, after snapping to the settings there are. */
  readonly elaboration: number;
  /**
   * The keys of the piano's part that sounds at the setting (the table has one of the two silent
   * at each: that one is not here), in the order they are struck.
   */
  readonly piano: readonly PictureNote[];
  /** The line the voice hums, where the table has it sound at all; in the order it is sung. */
  readonly voice: readonly PictureVoice[];
  /**
   * The pedals as the piano's part that sounds is played with them: the sustaining pedal and the
   * soft, each move by move in the order of time, as far as the MPM moves them there. Where the
   * piano plays the piece, the MPM's pedalling whole; under a reduction none, but for the
   * accompaniment where instructions are brought out (worker/materials.ts: `PEDALLED`). The pedals
   * keep to the tempo: a move is at `clock`'s time of its date.
   */
  readonly pedals: { readonly sustain: readonly PictureMove[]; readonly soft: readonly PictureMove[] };
  /**
   * The performance's tempo, and nothing else of it: where the MPM's tempo map alone, as it is
   * performed at this setting (exaggerated, brought out, gone through faster), has each score date.
   * It is espressivo's own reckoning (a score performed with this tempo map and no other map has
   * every note at the clock's time of its date), not a line through the notes as they sound: the
   * rubato, the rolls and spreads, the asynchrony, the articulation and the inexactness a setting
   * strikes with are what a note's `on` departs from it by. Laid through it, a note keeps that
   * distance.
   *
   * Its points: the piece's first date and its last; every date a `<tempo>` begins on; every date a
   * note of `piano` is written on, and every `date` and `end` of `voice`; and between them a point
   * every 60 ticks, more where a transition bends: some 1600 in all. A straight line between two
   * points is within 2 ms of the tempo at 99 dates of 100. espressivo reckons a transition in steps
   * of a sixteenth, and where one is steep its reckoning leaps by some ms from one step to the next
   * (5 to 25 ms at the settings as they are; where much is brought out, in one place by half a
   * second), now and then backwards: the clock keeps only points that go on from the one before,
   * in date and in ms, so a handful of the dates named have none.
   */
  readonly clock: PictureClock;
  /**
   * The clock `play()` reckons the playhead by: what it reports as a tick (`onTick`) is the time of
   * this performance taken back through this clock, which goes through every onset no roll moves
   * and every change of the pedal. To put the playhead where `clock` lays the notes, take a tick
   * forth through this one to its ms, and that back through `clock`.
   */
  readonly playhead: PictureClock;
}

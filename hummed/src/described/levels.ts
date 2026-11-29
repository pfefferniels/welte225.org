// A level of elaboration laid on the roll: what the piano plays at a setting of the front page's
// table and the line the voice hums over it (the player's picture of that setting, passage.ts),
// put where the roll has their places in the score.
//
// The levels do not share a clock: the bare ones go at a tempo of their own, each is exaggerated
// and struck as inexactly as the table has it. So a level is laid by score date: a time of its
// performance is taken back to the place in the score its own clock has there, and that place is
// where the roll's clock has it. The bars so stay where they are whatever is played over them, and
// what a performance does between two points of its clock (a chord rolled, a note held back) is
// kept, in proportion. A picture with an idea brought out goes by another clock again; it is put
// on the clock of the level as it is, where the idea's passage begins, so that what the bringing
// out moves is seen to move against the bars.
import type { Midi, Ms, Ticks } from '../shared/units.ts';
import { along } from './geometry.ts';
import type { Sounded } from './rendering.ts';
import { spell, stepOf, type Signature, type Spelled, type StaffName } from './staff.ts';
import type { Marked, RollNote } from './types.ts';

/** A note the piano plays at a setting, as the player pictures it. */
export interface PictureNote {
  /** The score note it is, where the piano plays the piece's own notes; absent in a reduction. */
  readonly id?: string;
  readonly pitch: number;
  /** Where it is written, in ticks of the piece's score. */
  readonly date: number;
  /** As performed at this setting, in ms on that performance's own clock. */
  readonly on: number;
  readonly off: number;
  readonly velocity: number;
  /** Which of the piano's two parts plays it: the piece, or the harmonies under the voice. */
  readonly part: 'piece' | 'harmonies';
}

/** A note the voice hums at a setting. */
export interface PictureVoice {
  readonly pitch: number;
  /** In ticks of the piece's score. */
  readonly date: number;
  readonly end: number;
  /** As sung at this setting, in ms on that performance's own clock. */
  readonly on: number;
  readonly off: number;
}

/** The whole piece at a setting. */
export interface Picture {
  /** The setting it was made at, after snapping to the settings there are. */
  readonly elaboration: number;
  readonly piano: readonly PictureNote[];
  readonly voice: readonly PictureVoice[];
  /** Score date to ms on this performance's clock, ascending: for laying it against the roll. */
  readonly clock: readonly (readonly [date: number, ms: number])[];
}

/** A note of a level as the roll draws it: spelled, on its staff, where the roll's clock has it. */
export interface LevelNote extends Spelled {
  /** What makes it the same note at another level, or with an idea brought out. */
  readonly key: string;
  /** The note of the score it is, where the piano plays the piece. */
  readonly id: string | null;
  readonly date: Ticks;
  readonly staff: StaffName;
  readonly step: number;
  /** Whose it is: the right hand's (1), the left's (2), or the piano's under the voice (0). */
  readonly hand: 0 | 1 | 2;
  readonly sounded: Sounded;
}

/** A note of the line the voice hums. */
export interface LevelVoice {
  readonly key: string;
  readonly date: Ticks;
  readonly end: Ticks;
  readonly pitch: Midi;
  readonly staff: StaffName;
  readonly step: number;
  readonly ms: Ms;
  readonly msEnd: Ms;
}

export interface Level {
  /** The piano's notes, the loudest first. */
  readonly notes: readonly LevelNote[];
  /** The voice's line, in the order it is sung. */
  readonly voice: readonly LevelVoice[];
  /** Where a place in the score is on the roll, as this level is laid. */
  readonly msAt: (date: Ticks) => Ms;
}

/** What of the roll a level is laid on: its clock, its notes as they are written, its key. */
export interface Ground {
  readonly msAt: (date: Ticks) => Ms;
  readonly notes: readonly RollNote[];
  readonly signature: Signature;
}

/** A clock's two columns, as far as time goes on from one point to the next. */
function columns(clock: Picture['clock']): { readonly dates: Ticks[]; readonly ms: Ms[] } {
  const dates: Ticks[] = [];
  const ms: Ms[] = [];
  for (const [date, at] of clock) {
    if (ms.length > 0 && (at <= ms[ms.length - 1] || date <= dates[dates.length - 1])) continue;
    dates.push(date);
    ms.push(at);
  }
  return { dates, ms };
}

const staffAt = (pitch: Midi): StaffName => (pitch >= 60 ? 'treble' : 'bass');

/**
 * Lay a picture on the roll. `through` is the clock its times are read by (its own, unless it is
 * one with an idea brought out, which goes through the clock of the level as it is), and `from`
 * the place in the score where the two are set together: there a note of the picture stands where
 * the roll has that place.
 */
export function layLevel(
  picture: Picture,
  ground: Ground,
  through: Picture['clock'] = picture.clock,
  from: Ticks = 0,
): Level {
  const own = columns(picture.clock);
  const read = through === picture.clock ? own : columns(through);
  const lead =
    through === picture.clock ? 0 : along(own.dates, own.ms, from) - along(read.dates, read.ms, from);
  const laid = (ms: Ms): Ms => ground.msAt(along(read.ms, read.dates, ms - lead));

  const byId = new Map(ground.notes.map((note) => [note.id, note]));
  const byPitch = new Map<Midi, RollNote[]>();
  for (const note of ground.notes) byPitch.set(note.pitch, [...(byPitch.get(note.pitch) ?? []), note]);
  /** The note of the score a note struck again is of: the one of its pitch that sounds there. */
  const struckAgain = ({ pitch, date }: PictureNote): RollNote | undefined =>
    byPitch.get(pitch)?.findLast((note) => note.date <= date && date < note.date + note.duration);

  const seen = new Map<string, number>();
  /** The same key a second time is another note: a unison, a key struck twice on one date. */
  const keyed = (key: string): string => {
    const before = seen.get(key) ?? 0;
    seen.set(key, before + 1);
    return before === 0 ? key : `${key}#${before}`;
  };

  const notes = picture.piano.map((note): LevelNote => {
    const sounded = { ms: laid(note.on), msEnd: laid(note.off), velocity: note.velocity };
    const written =
      (note.id === undefined ? undefined : byId.get(note.id)) ??
      (note.part === 'piece' ? struckAgain(note) : undefined);
    const common = { id: note.id ?? null, date: note.date, sounded };
    if (written) {
      const { letter, alter, pitch, staff, step } = written;
      const key = keyed(note.id ?? `piece:${note.date}:${pitch}`);
      return { ...common, key, letter, alter, pitch, staff, step, hand: written.part === 1 ? 1 : 2 };
    }
    const spelled = spell(note.pitch, ground.signature);
    const staff = staffAt(note.pitch);
    const hand = note.part === 'harmonies' ? 0 : staff === 'treble' ? 1 : 2;
    const key = keyed(note.id ?? `${note.part}:${note.date}:${note.pitch}`);
    return { ...common, key, ...spelled, staff, step: stepOf(spelled), hand };
  });
  notes.sort((a, b) => b.sounded.velocity - a.sounded.velocity);

  const voice = picture.voice.map((note): LevelVoice => {
    const { date, end, pitch } = note;
    const key = keyed(`voice:${date}:${pitch}`);
    const step = stepOf(spell(pitch, ground.signature));
    return { key, date, end, pitch, staff: staffAt(pitch), step, ms: laid(note.on), msEnd: laid(note.off) };
  });

  return { notes, voice, msAt: (date) => laid(along(own.dates, own.ms, date)) };
}

/**
 * A level with an idea brought out in it: over the stretch that is played for the idea, the notes
 * where the picture with it brought out has them (`brought`, laid through the level's own clock);
 * everywhere else the level as it is.
 */
export function broughtOut(
  plain: Level,
  brought: Level,
  heard: { readonly from: Ticks; readonly to: Ticks },
): Level {
  const within = ({ date }: { readonly date: Ticks }): boolean => date >= heard.from && date < heard.to;
  return {
    notes: [...plain.notes.filter((note) => !within(note)), ...brought.notes.filter(within)].sort(
      (a, b) => b.sounded.velocity - a.sounded.velocity,
    ),
    voice: [...plain.voice.filter((note) => !within(note)), ...brought.voice.filter(within)].sort(
      (a, b) => a.ms - b.ms,
    ),
    msAt: (date) => (within({ date }) ? brought.msAt(date) : plain.msAt(date)),
  };
}

/** What two levels have of each other: what both play, and what only the one or the other does. */
export interface Paired<T> {
  readonly both: readonly (readonly [T, T])[];
  readonly left: readonly T[];
  readonly right: readonly T[];
}

export function pair<T extends { readonly key: string }>(left: readonly T[], right: readonly T[]): Paired<T> {
  const there = new Map(right.map((one) => [one.key, one]));
  const both: [T, T][] = [];
  const only: T[] = [];
  for (const one of left) {
    const other = there.get(one.key);
    if (other) {
      both.push([one, other]);
      there.delete(one.key);
    } else only.push(one);
  }
  return { both, left: only, right: right.filter((one) => there.has(one.key)) };
}

/** How a note of a level stands to an idea: one of its own, one of what is played around it, or neither. */
export type Standing = 'own' | 'around' | 'beside';

/**
 * How the notes of any level stand to an idea. Its own are the notes of the score it is about,
 * and what a level plays in their place within its passage: the chords of a reduction, a note of
 * its own struck again. Around it is whatever else is played with its passage (context.ts).
 */
export function standingTo(
  marked: Marked,
): (note: { readonly id: string | null; readonly date: Ticks; readonly pitch: Midi }) => Standing {
  const { about } = marked.remark;
  const heard = marked.heard ?? about;
  const own = new Set(marked.own.map((note) => note.id));
  const around = new Set(marked.around.map((note) => note.id));
  const pitches = new Set(marked.own.map((note) => note.pitch));
  const named = about.kind === 'notes' || about.kind === 'box';
  return ({ id, date, pitch }) => {
    if (id !== null && own.has(id)) return 'own';
    const inPassage = date >= about.from && date < about.to;
    const ofTheScore = id !== null && around.has(id);
    if (inPassage && !ofTheScore && (!named || id === null || pitches.has(pitch))) return 'own';
    return date >= heard.from && date < heard.to ? 'around' : 'beside';
  };
}

/**
 * The remarks whose passages hold a place of the roll, the most local first: what a click on the
 * roll goes through where their words are not shown.
 */
export function remarksAt(marked: readonly Marked[], date: Ticks): Marked[] {
  const length = ({ remark }: Marked): Ticks => remark.about.to - remark.about.from;
  return marked
    .filter(({ remark, own }) => remark.about.kind !== 'piece' && own.length > 0)
    .filter(({ remark }) => date >= remark.about.from && date < remark.about.to)
    .sort((a, b) => length(a) - length(b) || a.remark.about.from - b.remark.about.from);
}

/** The remark a click there chooses: the most local, or the next larger after the one chosen. */
export function nextAt(marked: readonly Marked[], date: Ticks, chosen: Marked | null): Marked | null {
  const there = remarksAt(marked, date);
  const index = chosen ? there.indexOf(chosen) : -1;
  return there.at(index < 0 ? 0 : (index + 1) % there.length) ?? null;
}

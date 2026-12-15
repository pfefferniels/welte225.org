// A level of elaboration laid on the roll: what the piano plays at a setting of the elaboration
// table and the line the voice hums over it (the player's picture of that setting, passage.ts),
// put where the roll has their places in the score.
//
// The levels do not share a clock (each goes at a tempo of its own, as exaggerated as the table has
// it), so a level is laid by score date: a time of its performance is taken back to the place in
// the score its own clock has there, and drawn where the roll's clock has that place. The bars stay
// where they are, and what a performance does between two points of its clock (a chord rolled, a
// note held back) is kept in proportion. A picture with an idea brought out goes by another clock
// again; it is laid through the clock of the level as it is, from where the idea's passage begins,
// so that what the bringing out moves is seen to move against the bars.
import type { Picture, PictureClock } from '../shared/played.ts';
import { MELODY_OCTAVES } from '../shared/shape.ts';
import type { Midi, Ms, Ticks } from '../shared/units.ts';
import { along, clamp } from './geometry.ts';
import type { PedalKind, Sounded } from './rendering.ts';
import { isLetter, spell, stepOf, writes, type Signature, type Spelled } from './staff.ts';
import type { Marked, RollData, RollNote } from './types.ts';

/**
 * How far over its sound the voice is drawn, in semitones: where the piano plays the melody it
 * sings, or hums the reduction of, under it.
 */
export const VOICE_DRAWN_UP = -12 * MELODY_OCTAVES;

/** How strongly the voice is drawn, 0 to 1, where it hums as loud as a gain. */
export const voicedOf = (hum: number): number => clamp(1.25 * Math.sqrt(hum), 0, 1);

/** A note of a level as the roll draws it: spelled, at its staff position, where the roll's clock has it. */
export interface LevelNote extends Spelled {
  /** What makes it the same note at another level, or with an idea brought out. */
  readonly key: string;
  /** The note of the score it is, where the piano plays the piece. */
  readonly id: string | null;
  readonly date: Ticks;
  readonly step: number;
  /** Whether it is the harmonies', the piano's under the voice, rather than the piece's. */
  readonly harmonies: boolean;
  readonly sounded: Sounded;
  /** How loud it goes on after it is struck, at even steps over it (`PictureNote.loudness`). */
  readonly loudness?: readonly number[];
}

/** A note of the line the voice hums. */
export interface LevelVoice {
  readonly key: string;
  readonly date: Ticks;
  readonly end: Ticks;
  /** The pitch it sings, and the staff position it is drawn at, `VOICE_DRAWN_UP` over it. */
  readonly pitch: Midi;
  readonly step: number;
  readonly ms: Ms;
  readonly msEnd: Ms;
  /** How hard it is sung, at even steps over it (`PictureVoice.effort`). */
  readonly effort: readonly number[];
}

/** How hard a note of the voice is sung `share` of the way through it (0 to 1). */
export function effortAt({ effort }: Pick<LevelVoice, 'effort'>, share: number): number {
  const x = clamp(share, 0, 1) * (effort.length - 1);
  const k = Math.min(Math.floor(x), effort.length - 2);
  return k < 0 ? (effort[0] ?? 0) : effort[k] + (effort[k + 1] - effort[k]) * (x - k);
}

/** A note of the voice falling silent at `end` instead, as hard as it was sung until then. */
function cut(note: LevelVoice, end: Ms): LevelVoice {
  const share = clamp((end - note.ms) / (note.msEnd - note.ms), 0, 1);
  const steps = Math.max(1, Math.round(share * (note.effort.length - 1)));
  const effort = Array.from({ length: steps + 1 }, (_, k) => effortAt(note, (share * k) / steps));
  return { ...note, msEnd: Math.max(note.ms, end), effort };
}

/** Where a pedal is from a moment on, as the piano is played with it at a level: 0 up, 127 down. */
export interface LevelPedal {
  readonly kind: PedalKind;
  readonly date: Ticks;
  readonly ms: Ms;
  readonly value: number;
}

export interface Level {
  /** The piano's notes, the loudest first. */
  readonly notes: readonly LevelNote[];
  /** The voice's line, in the order it is sung. */
  readonly voice: readonly LevelVoice[];
  /** The pedals' moves, in the order of time: none where the piano is played without them. */
  readonly pedals: readonly LevelPedal[];
  /** Where the line is on the roll while this level plays and the player says it is at a tick. */
  readonly headAt: (tick: Ticks) => Ms;
}

/**
 * What of the roll a level is laid on: its clock, its notes as they are written, its key, and how
 * it writes a key the score does not spell.
 */
export interface Ground {
  readonly msAt: (date: Ticks) => Ms;
  readonly notes: readonly RollNote[];
  readonly signature: Signature;
  readonly spelledAt: RollData['spelledAt'];
}

/** A clock's two columns, as far as time goes on from one point to the next. */
function columns(clock: PictureClock): { readonly dates: Ticks[]; readonly ms: Ms[] } {
  const dates: Ticks[] = [];
  const ms: Ms[] = [];
  for (const [date, at] of clock) {
    if (ms.length > 0 && (at <= ms[ms.length - 1] || date <= dates[dates.length - 1])) continue;
    dates.push(date);
    ms.push(at);
  }
  return { dates, ms };
}

/** Notes that are none of the score's are the same from level to level where they are written this close. */
const GRACE: Ticks = 30;

/**
 * Lay a picture on the roll. `through` is the clock its times are read by (its own, or for a
 * picture with an idea brought out the clock of the level as it is), and `from` the place in the
 * score where the two are set together.
 */
export function layLevel(
  picture: Picture,
  ground: Ground,
  through: PictureClock = picture.clock,
  from: Ticks = 0,
): Level {
  const own = columns(picture.clock);
  const read = through === picture.clock ? own : columns(through);
  const lead =
    through === picture.clock ? 0 : along(own.dates, own.ms, from) - along(read.dates, read.ms, from);
  const laid = (ms: Ms): Ms => ground.msAt(along(read.ms, read.dates, ms - lead));
  const written = new Map(ground.notes.map((note) => [note.id, note]));

  const seen = new Map<string, number>();
  /** The same key a second time is another note: a unison, a key struck twice on one date. */
  const keyed = (key: string): string => {
    const before = seen.get(key) ?? 0;
    seen.set(key, before + 1);
    return before === 0 ? key : `${key}#${before}`;
  };

  const notes = picture.piano.map((note): LevelNote => {
    const sounded = { ms: laid(note.on), msEnd: laid(note.off), velocity: note.velocity };
    // a note of the score by its id (a strike again by which one it is); any other by where it is
    // written, since a grace note the MPM makes has a slightly different date at each level
    const key = keyed(
      note.id === undefined
        ? `${note.part}:${Math.round(note.date / GRACE) * GRACE}:${note.pitch}`
        : note.again === undefined
          ? note.id
          : `${note.id}+${note.again}`,
    );
    const common = {
      key,
      id: note.id ?? null,
      date: note.date,
      sounded,
      ...(note.loudness && { loudness: note.loudness }),
    };
    // a note the roll plays is written as the roll has it; another as the score it was performed
    // from spells it (the harmonies), and one that is spelled nowhere (a grace note an ornament
    // plays) as the roll spells that key nearest to it
    const its = note.id === undefined ? undefined : written.get(note.id);
    if (its) {
      const { letter, alter, pitch, step } = its;
      return { ...common, letter, alter, pitch, step, harmonies: false };
    }
    const own =
      note.letter !== undefined && isLetter(note.letter) && note.alter !== undefined
        ? { letter: note.letter, alter: note.alter, pitch: note.pitch }
        : null;
    const spelled = own && writes(own) ? own : ground.spelledAt(note.pitch, sounded.ms);
    return { ...common, ...spelled, step: stepOf(spelled), harmonies: note.part === 'harmonies' };
  });
  notes.sort((a, b) => b.sounded.velocity - a.sounded.velocity);

  const voice = picture.voice.map((note): LevelVoice => {
    const { date, end, pitch, effort } = note;
    const key = keyed(`voice:${date}:${pitch}`);
    const step = stepOf(spell(pitch + VOICE_DRAWN_UP, ground.signature));
    return { key, date, end, pitch, step, ms: laid(note.on), msEnd: laid(note.off), effort };
  });

  const pedals = (['sustain', 'soft'] as const)
    .flatMap((kind) =>
      picture.pedals[kind].map(({ date, at, value }): LevelPedal => ({ kind, date, ms: laid(at), value })),
    )
    .sort((a, b) => a.ms - b.ms);

  // the player reports the playhead by a clock of its own: a tick it reports is a time of the performance
  const head = columns(picture.playhead);
  return { notes, voice, pedals, headAt: (tick) => laid(along(head.dates, head.ms, tick)) };
}

/** How far down a pedal is just before a place in the score. */
const pedalBefore = (moves: readonly LevelPedal[], kind: PedalKind, date: Ticks): number =>
  moves.findLast((move) => move.kind === kind && move.date < date)?.value ?? 0;

/**
 * A level with an idea brought out in it: over the stretch played for the idea, `brought` (laid
 * through the level's own clock); everywhere else the level as it is. The pedals likewise, joined
 * where the stretch begins and ends, as late as either has its end.
 */
export function broughtOut(
  plain: Level,
  brought: Level,
  heard: { readonly from: Ticks; readonly to: Ticks },
): Level {
  const within = ({ date }: { readonly date: Ticks }): boolean => date >= heard.from && date < heard.to;
  // the stretch ends where the later of the two has it: brought out, it may take longer
  const [begins, ends] = [
    brought.headAt(heard.from),
    Math.max(plain.headAt(heard.to), brought.headAt(heard.to)),
  ];
  const joined = (['sustain', 'soft'] as const).flatMap((kind): LevelPedal[] =>
    [...plain.pedals, ...brought.pedals].some((move) => move.kind === kind)
      ? [
          { kind, date: heard.from, ms: begins, value: pedalBefore(brought.pedals, kind, heard.from) },
          { kind, date: heard.to, ms: ends, value: pedalBefore(plain.pedals, kind, heard.to) },
        ]
      : [],
  );
  return {
    notes: [...plain.notes.filter((note) => !within(note)), ...brought.notes.filter(within)].sort(
      (a, b) => b.sounded.velocity - a.sounded.velocity,
    ),
    voice: [...plain.voice.filter((note) => !within(note)), ...brought.voice.filter(within)].sort(
      (a, b) => a.ms - b.ms,
    ),
    // a joining move comes before another of the same time: it says where the pedal is until then
    pedals: [...joined, ...plain.pedals.filter((move) => !within(move)), ...brought.pedals.filter(within)]
      .map((move, index) => ({ move, index }))
      .sort((a, b) => a.move.ms - b.move.ms || a.move.date - b.move.date || a.index - b.index)
      .map(({ move }) => move),
    headAt: (tick) => (within({ date: tick }) ? brought.headAt(tick) : plain.headAt(tick)),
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
 * How the notes of any level stand to an idea. Its own are the notes of the score it is about, and
 * what a level plays in their place within its passage (a reduction's chords, a note struck again);
 * around it is whatever else is played with its passage (context.ts).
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
 * A level as far as a stretch of the score goes (`to` exclusive), its voice falling silent where the
 * stretch ends, as when the stretch is played alone. The pedals are left whole: one may be down from
 * a move before the stretch, and whoever draws them does so over the stretch.
 */
export function within(level: Level, { from, to }: { readonly from: Ticks; readonly to: Ticks }): Level {
  const inside = ({ date }: { readonly date: Ticks }): boolean => date >= from && date < to;
  const end = level.headAt(to);
  return {
    notes: level.notes.filter(inside),
    voice: level.voice.filter(inside).map((note) => (note.msEnd > end ? cut(note, end) : note)),
    pedals: level.pedals,
    headAt: level.headAt,
  };
}

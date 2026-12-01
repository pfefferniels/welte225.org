// What the reconstruction rests on, for the stops after the ideas (the layers themselves are built
// in layers/): the roll's loudness where the corrections shift it, with the notes around each shift,
// on a scale of velocity, and each shift's stretch as it sounds without the shift and with it; and
// every take's reading of each note, on the page's clock. Also the counts the stops' captions give.
import type { Midi, Ms, Ticks } from '../shared/units.ts';
import { velocityScale } from './geometry.ts';
import { mapped, unmapped } from './layers/corrections.ts';
import type { Difference, LayerNote, Layers, Mapping, Reading, Shift } from './layers/types.ts';
import type { LevelNote } from './levels.ts';
import type { Press } from './piece.ts';
import type { Sounded } from './rendering.ts';
import { spell, stepOf, type Spelled } from './staff.ts';
import type { RollData, RollNote } from './types.ts';

/** A note as written, with its staff position. */
export type Written = Spelled & { readonly step: number };

/** A note the dynamics show: one a shift reaches, or one around it. */
export interface Plotted {
  /** The roll's note as the preferred take plays it, at its corrected loudness. */
  readonly note: LevelNote;
  /** Its loudness as every note is mapped, before any shift. */
  readonly mapped: number;
  readonly shifted: boolean;
}

/** A tick of the dynamics' scale: a velocity as mapped, and the velocity read that is mapped to it. */
export interface Tick {
  readonly velocity: number;
  readonly read: number;
}

/** What the Dynamics stop shows: the roll's loudness where the corrections shift it, and around. */
export interface Dynamics {
  /** Each shift with the notes it reaches, which the stop draws a hull round. */
  readonly shifts: readonly Hulled[];
  /**
   * Each shift's own stretch, by its call: its notes with those struck from the chord before it to
   * the chord after, in the order they are struck.
   */
  readonly around: ReadonlyMap<string, readonly Plotted[]>;
  /**
   * The stretches drawn, each shift's notes with those around them, overlapping ones as one: their
   * notes in the order they are struck.
   */
  readonly windows: readonly (readonly Plotted[])[];
  /** The same notes by key. */
  readonly notes: ReadonlyMap<string, Plotted>;
  /** The scale of velocity that holds them: its ends, and its ticks. */
  readonly scale: { readonly lo: number; readonly hi: number; readonly ticks: readonly Tick[] };
}

/** A shift with the level's notes it reaches, in the score's order. */
export interface Hulled {
  readonly shift: Shift;
  readonly notes: readonly LevelNote[];
}

/** Each shift with the level's notes it reaches (`laid`, by key); one that reaches none is left out. */
export const hulledOf = (shifts: readonly Shift[], laid: ReadonlyMap<string, LevelNote>): Hulled[] =>
  shifts.flatMap((shift) => {
    const notes = shift.notes.flatMap((id) => laid.get(id) ?? []);
    return notes.length > 0 ? [{ shift, notes }] : [];
  });

/** Of the hulls round a note, the innermost: the one round the fewest notes. */
export const innermost = (hulls: readonly Hulled[], id: string): Hulled | null =>
  hulls
    .filter(({ notes }) => notes.some((note) => note.key === id))
    .reduce<Hulled | null>(
      (best, hull) => (best && best.notes.length <= hull.notes.length ? best : hull),
      null,
    );

/**
 * A note a shift changes, with its velocity on the way through the corrections (as read, as every
 * note is mapped, as the shifts leave it) and what the other shifts that reach it add.
 */
export interface ShiftedNote {
  readonly note: LevelNote;
  readonly read: number;
  readonly mapped: number;
  readonly corrected: number;
  readonly besides: number;
}

/** A hull's notes with their velocities; `layered` are the layers' notes by id, `shifts` all of them. */
export function shiftedNotes(
  { shift, notes }: Hulled,
  layered: ReadonlyMap<string, LayerNote>,
  shifts: readonly Shift[],
): ShiftedNote[] {
  return notes.flatMap((note) => {
    const layer = layered.get(note.key);
    if (!layer?.velocity) return [];
    const besides = shifts
      .filter(({ call }) => call !== shift.call && layer.calls.includes(call))
      .reduce((sum, { change }) => sum + change, 0);
    return [{ note, ...layer.velocity, besides }];
  });
}

/** The dates notes are struck on, ascending. */
const datesOf = (notes: readonly LevelNote[]): Ticks[] =>
  [...new Set(notes.map(({ date }) => date))].sort((a, b) => a - b);

/** A shift's stretch: from the chord before its first note to the chord after its last, of `dates`. */
function stretchOf(dates: readonly Ticks[], { notes }: Hulled): [Ticks, Ticks] {
  const [first, last] = [
    Math.min(...notes.map(({ date }) => date)),
    Math.max(...notes.map(({ date }) => date)),
  ];
  return [dates.findLast((date) => date < first) ?? first, dates.find((date) => date > last) ?? last];
}

/**
 * The stretches the dynamics draw: from the chord before a shift's first note to the chord after its
 * last, overlapping ones as one; each with the notes struck within it, in the order they are struck.
 */
export function windowsOf(notes: readonly LevelNote[], shifts: readonly Hulled[]): LevelNote[][] {
  const dates = datesOf(notes);
  const spans = shifts.map((hull) => stretchOf(dates, hull)).sort(([a], [b]) => a - b);
  const merged: [Ticks, Ticks][] = [];
  for (const [from, to] of spans) {
    const before = merged.at(-1);
    if (before && from <= before[1]) before[1] = Math.max(before[1], to);
    else merged.push([from, to]);
  }
  return merged.map(([from, to]) =>
    notes.filter(({ date }) => date >= from && date <= to).sort((a, b) => a.sounded.ms - b.sounded.ms),
  );
}

/** A note of a shift's stretch as the roll played it: its key, when, and how loud without the shift and with it. */
export interface Struck {
  readonly pitch: Midi;
  readonly ms: Ms;
  readonly msEnd: Ms;
  readonly before: number;
  readonly after: number;
}

/**
 * A shift's stretch (`around`) to be heard: each note as the roll played it, and as loud as the
 * corrections leave it without this shift (the mapping, then any other shift that reaches it, in
 * their order) and with it. `layered` are the layers' notes by id, `shifts` all of them.
 */
export function heardOf(
  shift: Shift,
  around: readonly Plotted[],
  layered: ReadonlyMap<string, LayerNote>,
  shifts: readonly Shift[],
): Struck[] {
  return around.map(({ note: { key, pitch, sounded } }) => {
    const layer = layered.get(key);
    const before =
      layer?.velocity && layer.calls.includes(shift.call)
        ? shifts
            .filter(({ call }) => call !== shift.call && layer.calls.includes(call))
            .reduce((velocity, { change }) => Math.max(0, velocity + change), layer.velocity.mapped)
        : sounded.velocity;
    return { pitch, ms: sounded.ms, msEnd: sounded.msEnd, before, after: sounded.velocity };
  });
}

/** The ticks of a scale of velocity, each with the velocity read that the mappings take there. */
export const ticksOf = (ticks: readonly number[], mappings: readonly Pick<Mapping, 'points'>[]): Tick[] =>
  ticks.map((velocity) => ({
    velocity,
    read: mappings.reduceRight((value, { points }) => unmapped(points, value), velocity),
  }));

/** A take's reading of a note, on the page's clock. */
export interface Read {
  readonly ms: Ms;
  readonly msEnd: Ms;
  /** As read from the roll, before mapping or correction. */
  readonly velocity: Midi;
}

/** A note with every take's reading of it. */
export interface ReadNote {
  readonly id: string;
  /** The roll's note, where the score has it; null for a grace note. */
  readonly note: RollNote | null;
  readonly written: Written;
  /** The score date; for a grace note, where it is played. */
  readonly date: Ticks;
  /** What the roll gave: the reading taken, at its corrected loudness. */
  readonly gave: Sounded;
  /** Each take's reading in take order; null where a take does not play it. */
  readonly readings: readonly (Read | null)[];
  /** The take whose reading the base text has. */
  readonly base: number;
  readonly differs: readonly Difference[];
}

/** A note of the score no take plays: its key sounds already at that date, or it is not on the roll. */
export interface Unplayed {
  readonly id: string;
  readonly written: Written;
  readonly date: Ticks;
  /** The roll time of its date. */
  readonly ms: Ms;
  /** The note on the same key and date that the takes do play. */
  readonly double: string | null;
}

export interface Readings {
  /** How many takes there are, and the preferred one's index. */
  readonly takes: number;
  readonly preferred: number;
  readonly notes: readonly ReadNote[];
  readonly unplayed: readonly Unplayed[];
  /** Each take's pedal presses, on the page's clock. */
  readonly presses: readonly (readonly Press[])[];
}

/** What the stops after the ideas show. */
export interface Base {
  readonly dynamics: Dynamics;
  readonly readings: Readings;
}

/** The mappings that reach every note: they make the scale, on which a shift corrects some notes. */
const wholePiece = (mappings: readonly Mapping[]): Mapping[] =>
  mappings.filter(({ reach }) => reach.kind === 'piece');

/** What the two stops show, from the roll and its layers; `dateAt` maps a roll time to a score date. */
export function baseOf(roll: RollData, layers: Layers, dateAt: (ms: Ms) => Ticks): Base {
  const played = new Map(roll.notes.map((note) => [note.id, note]));
  const graces = new Map(roll.graces.map((grace) => [grace.id, grace]));
  // the roll's notes as the preferred take plays them, at their corrected length and loudness
  const notes = roll.notes.map((note): LevelNote => {
    const { id, date, letter, alter, pitch, step } = note;
    return {
      key: id,
      id,
      date,
      letter,
      alter,
      pitch,
      step,
      hand: note.part === 1 ? 1 : 2,
      sounded: note.played,
    };
  });
  const presses = layers.takes.map((take) =>
    take.presses.map(({ kind, ms, duration }): Press => ({
      kind,
      ms: ms - take.zero,
      msEnd: ms + duration - take.zero,
    })),
  );
  const preferred = Math.max(
    0,
    layers.takes.findIndex((take) => take.preferred),
  );
  /** A reading on the page's clock, which starts at the take's first note. */
  const onPage = (take: number, reading: Reading | null): Read | null =>
    reading && {
      ms: reading.ms - layers.takes[take].zero,
      msEnd: reading.ms + reading.duration - layers.takes[take].zero,
      velocity: reading.velocity,
    };
  // a grace note has no correction of its own: its loudness goes through the whole-piece mappings
  const onTheScale = (velocity: number): number =>
    wholePiece(layers.corrections.mappings).reduce(
      (value, { points }) => Math.max(0, mapped(points, value)),
      velocity,
    );
  const read: ReadNote[] = [];
  const unplayed: Unplayed[] = [];
  for (const { id, date, pitch, readings, base, differs, double, velocity, calls } of layers.notes) {
    const note = played.get(id) ?? null;
    const grace = graces.get(id);
    const twin = double === null ? undefined : played.get(double);
    const spelled = spell(pitch, roll.signature);
    const written: Written = note ?? grace ?? twin ?? { ...spelled, step: stepOf(spelled) };
    const first = base === null ? null : onPage(base, readings[base]);
    if (base === null || !first) {
      if (date !== null) unplayed.push({ id, written, date, ms: roll.msAt(date), double });
      continue;
    }
    read.push({
      id,
      note,
      written,
      date: date ?? dateAt(first.ms),
      gave: note?.played ?? {
        ms: first.ms,
        msEnd: first.msEnd,
        velocity: velocity && calls.length > 0 ? velocity.corrected : onTheScale(first.velocity),
      },
      readings: readings.map((reading, take) => onPage(take, reading)),
      base,
      differs,
    });
  }

  return {
    dynamics: dynamicsFrom(notes, layers),
    readings: { takes: layers.takes.length, preferred, notes: read, unplayed, presses },
  };
}

/** What the dynamics show of the roll's notes (`notes`), as the layers correct them. */
function dynamicsFrom(notes: readonly LevelNote[], { notes: layered, corrections }: Layers): Dynamics {
  const shifts = hulledOf(corrections.shifts, new Map(notes.map((note) => [note.key, note])));
  const reached = new Set(shifts.flatMap(({ notes: its }) => its.map(({ key }) => key)));
  const mappedOf = new Map(layered.flatMap(({ id, velocity }) => (velocity ? [[id, velocity.mapped]] : [])));
  const windows = windowsOf(notes, shifts).map((window) =>
    window.map((note): Plotted => ({
      note,
      mapped: mappedOf.get(note.key) ?? note.sounded.velocity,
      shifted: reached.has(note.key),
    })),
  );
  const all = windows.flat();
  const dates = datesOf(notes);
  const around = new Map(
    shifts.map((hull) => {
      const [from, to] = stretchOf(dates, hull);
      return [hull.shift.call, all.filter(({ note }) => note.date >= from && note.date <= to)] as const;
    }),
  );
  const { lo, hi, ticks } = velocityScale(all.flatMap(({ note, mapped }) => [note.sounded.velocity, mapped]));
  return {
    shifts,
    around,
    windows,
    notes: new Map(all.map((plotted) => [plotted.note.key, plotted])),
    scale: { lo, hi, ticks: ticksOf(ticks, wholePiece(corrections.mappings)) },
  };
}

/** The corrections in figures, for the Dynamics stop's caption. */
export interface CorrectionsSaid {
  /** Each mapping's points, as [the roll's velocity, what it becomes]. */
  readonly mappings: readonly {
    readonly call: string;
    readonly points: readonly (readonly [number, number])[];
  }[];
  /** How many shifts there are, and how many notes they change. */
  readonly shifts: number;
  readonly shifted: number;
}

export const correctionsSaid = ({ corrections, notes }: Layers): CorrectionsSaid => ({
  mappings: corrections.mappings.map(({ call, points }) => ({ call, points })),
  shifts: corrections.shifts.length,
  shifted: notes.filter(({ velocity }) => velocity && Math.abs(velocity.mapped - velocity.corrected) > 1e-6)
    .length,
});

/** How the takes' readings agree, for the Base Text stop's caption. */
export interface ReadingsSaid {
  /** Notes some take plays; of those, read alike and read otherwise, and in what respect. */
  readonly played: number;
  readonly agree: number;
  readonly differ: number;
  readonly in: Readonly<Record<Difference, number>>;
  /** Score notes no take plays, and how many of them fall on a key that sounds already. */
  readonly unplayed: number;
  readonly doubles: number;
}

export function readingsSaid({ notes }: Layers): ReadingsSaid {
  const differing = notes.filter(({ differs }) => differs.length > 0);
  const count = (difference: Difference): number =>
    differing.filter(({ differs }) => differs.includes(difference)).length;
  const none = notes.filter(({ choice }) => choice === 'none');
  return {
    played: notes.length - none.length,
    agree: notes.filter(({ choice }) => choice === 'agree').length,
    differ: differing.length,
    in: {
      hole: count('hole'),
      onset: count('onset'),
      duration: count('duration'),
      velocity: count('velocity'),
    },
    unplayed: none.length,
    doubles: none.filter(({ double }) => double !== null).length,
  };
}

// What the piece rests on, as the roll draws it at the fader's two stops after the ideas (the
// layers themselves are made in layers/): what the roll gave, each note where the preferred take
// plays it and as loud as the reconstruction corrects it, with what a correction at its place
// changed; and every take's reading of each note, the one the base text takes and the one it sets
// aside, on the page's clock.
import type { Midi, Ms, Ticks } from '../shared/units.ts';
import { mapped } from './layers/corrections.ts';
import type { Difference, Layers, Reading } from './layers/types.ts';
import type { Level, LevelNote } from './levels.ts';
import type { Grace, Press } from './piece.ts';
import type { Sounded } from './rendering.ts';
import { spell, stepOf, type Spelled, type StaffName } from './staff.ts';
import type { RollData, RollNote } from './types.ts';

/** A note as it is written, for drawing it on its staff. */
export type Written = Spelled & { readonly staff: StaffName; readonly step: number };

/** What the roll gave, as the reconstruction corrects it. */
export interface Corrected {
  /** The roll's notes where the preferred take plays them, as long and as loud as corrected: laid as a level is. */
  readonly level: Level;
  /**
   * For a note that a correction at its place changed: the loudness it was read at, on the scale
   * the mapping opens for every note alike.
   */
  readonly read: ReadonlyMap<string, number>;
  /**
   * The grace notes, which the score gives no date and the reconstruction does not play: each as
   * the preferred take plays it, with the place in the score it is played at.
   */
  readonly graces: readonly { readonly grace: Grace; readonly date: Ticks; readonly sounded: Sounded }[];
  /** The pedals as the preferred take presses them. */
  readonly presses: readonly Press[];
}

/** A take's reading of a note, on the page's clock. */
export interface Read {
  readonly ms: Ms;
  readonly msEnd: Ms;
  /** As the roll was read, before anything is mapped or corrected. */
  readonly velocity: Midi;
  /** The symbol of the edition it is read from. */
  readonly symbol: string;
}

/** A note with every take's reading of it. */
export interface ReadNote {
  readonly id: string;
  /** The note of the roll it is, where the score has it: a grace note is none of them. */
  readonly note: RollNote | null;
  readonly written: Written;
  /** Where the score has it; a grace note where it is played. */
  readonly date: Ticks;
  /** What the roll gave for it: the reading taken, as loud as corrected. */
  readonly gave: Sounded;
  /** Its reading in each take, in the takes' order; null where a take does not play it. */
  readonly readings: readonly (Read | null)[];
  /** The take whose reading the base text has. */
  readonly base: number;
  readonly differs: readonly Difference[];
}

/** A note of the score that no take plays: written on a key that sounds there already, or not on the roll at all. */
export interface Unplayed {
  readonly id: string;
  readonly written: Written;
  readonly date: Ticks;
  /** Where the roll has its date. */
  readonly ms: Ms;
  /** The note of the same key on the same date that the takes do play. */
  readonly double: string | null;
}

export interface Readings {
  /** The takes, in the order their readings come in: which is preferred. */
  readonly takes: readonly { readonly id: string; readonly version: string; readonly preferred: boolean }[];
  readonly notes: readonly ReadNote[];
  readonly unplayed: readonly Unplayed[];
  /** Each take's presses of the pedals, on the page's clock. */
  readonly presses: readonly (readonly Press[])[];
}

/** What the fader's two stops after the ideas show. */
export interface Base {
  readonly corrected: Corrected;
  readonly readings: Readings;
}

const staffAt = (pitch: Midi): StaffName => (pitch >= 60 ? 'treble' : 'bass');

/**
 * What the two stops show, of the roll as the page has it and the layers under it. `dateAt` is
 * the roll's clock read backwards: the place in the score at a time.
 */
export function baseOf(roll: RollData, layers: Layers, dateAt: (ms: Ms) => Ticks): Base {
  const played = new Map(roll.notes.map((note) => [note.id, note]));
  const graces = new Map(roll.graces.map((grace) => [grace.id, grace]));
  const notes = roll.notes.map((note): LevelNote => {
    const { id, date, letter, alter, pitch, staff, step } = note;
    return {
      key: id,
      id,
      date,
      letter,
      alter,
      pitch,
      staff,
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
  /** A take's time on the page's clock, which begins with the take's first note. */
  const onPage = (take: number, reading: Reading | null): Read | null =>
    reading && {
      ms: reading.ms - layers.takes[take].zero,
      msEnd: reading.ms + reading.duration - layers.takes[take].zero,
      velocity: reading.velocity,
      symbol: reading.symbol,
    };
  // a grace note is none of the notes a correction names: for drawing it among them, its
  // loudness is put on the scale that the mappings over the whole piece open
  const onTheScale = (velocity: number): number =>
    layers.corrections.mappings
      .filter(({ reach }) => reach.kind === 'piece')
      .reduce((value, { points }) => Math.max(0, mapped(points, value)), velocity);
  const read: ReadNote[] = [];
  const unplayed: Unplayed[] = [];
  for (const { id, date, pitch, readings, base, differs, double, velocity, calls } of layers.notes) {
    const note = played.get(id) ?? null;
    const grace = graces.get(id);
    const twin = double === null ? undefined : played.get(double);
    const spelled = spell(pitch, roll.signature);
    const written: Written = note ??
      grace ??
      twin ?? { ...spelled, staff: staffAt(pitch), step: stepOf(spelled) };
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

  const gave = new Map(read.map((note) => [note.id, note]));
  return {
    corrected: {
      level: {
        notes: notes.sort((a, b) => b.sounded.velocity - a.sounded.velocity),
        voice: [],
        // the pedals are shown as the take presses them (`presses`)
        pedals: [],
        headAt: roll.msAt,
      },
      read: new Map(
        layers.notes.flatMap(({ id, velocity }) =>
          velocity && Math.abs(velocity.mapped - velocity.corrected) > 1e-6 && played.has(id)
            ? [[id, velocity.mapped] as const]
            : [],
        ),
      ),
      graces: roll.graces.flatMap((grace) => {
        const given = gave.get(grace.id);
        return given ? [{ grace, date: given.date, sounded: given.gave }] : [];
      }),
      presses: presses[preferred] ?? [],
    },
    readings: {
      takes: layers.takes.map(({ id, version, preferred }) => ({ id, version, preferred })),
      notes: read,
      unplayed,
      presses,
    },
  };
}

/** What the corrections come to, for saying it in a line. */
export interface CorrectionsSaid {
  /** The mappings' points, each [the roll's velocity, what it becomes]. */
  readonly mappings: readonly {
    readonly call: string;
    readonly points: readonly (readonly [number, number])[];
  }[];
  /** How many shifts there are, and how many notes they reach. */
  readonly shifts: number;
  readonly shifted: number;
}

export const correctionsSaid = ({ corrections, notes }: Layers): CorrectionsSaid => ({
  mappings: corrections.mappings.map(({ call, points }) => ({ call, points })),
  shifts: corrections.shifts.length,
  shifted: notes.filter(({ velocity }) => velocity && Math.abs(velocity.mapped - velocity.corrected) > 1e-6)
    .length,
});

/** How the takes' readings stand to one another, for saying it in a line. */
export interface ReadingsSaid {
  /** The notes at least one take plays; those all read alike; those read otherwise, and in what. */
  readonly played: number;
  readonly agree: number;
  readonly differ: number;
  readonly in: Readonly<Record<Difference, number>>;
  /** The notes of the score no take plays, and how many of them are written on a key that sounds already. */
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

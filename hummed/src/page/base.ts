// What the reconstruction rests on, for the stops after the ideas (the layers themselves are built
// in layers/): the shifts of the corrections with the notes they reach, and each shift's stretch as
// it sounds without the shift and with it; and every take's reading of each note, on the page's
// clock, with how loud the base text's reading is as read, as mapped and as corrected. Also the
// counts the stops' captions give.
import type { Midi, Ms, Ticks } from '../shared/units.ts';
import { mapped } from './layers/corrections.ts';
import type { Difference, LayerNote, Layers, Mapping, Reading, Shift, TravelPoint } from './layers/types.ts';
import type { LevelNote } from './levels.ts';
import type { Press } from './piece.ts';
import type { Remark } from './remarks.ts';
import type { Sounded } from './rendering.ts';
import { spell, stepOf, type Spelled } from './staff.ts';
import type { RollData, RollNote } from './types.ts';

/** A note as written, with its staff position. */
export type Written = Spelled & { readonly step: number };

/** What the corrections' stops show of the corrections, besides the roll's notes. */
export interface Corrected {
  /** Each shift with the notes it reaches, which its stop draws a hull round. */
  readonly shifts: readonly Hulled[];
  /**
   * The corrections a stop each, in the order of their stops (fader.ts, `STEPS`), as the calls of
   * their steps name them. A mapping no step names goes with the last, which is undone last; a
   * shift none names with the first, which is made last.
   */
  readonly steps: readonly Step[];
  /** What the shifts that reach a note change, by its key, each with its correction's place among them. */
  readonly changes: ReadonlyMap<string, readonly Change[]>;
  /**
   * Each shift's own stretch, by its call: its notes with those struck from the chord before it to
   * the chord after, in the order they are struck.
   */
  readonly around: ReadonlyMap<string, readonly LevelNote[]>;
  /**
   * How loud each note a shift reaches would be without it, by the shift's call and the note's key:
   * as mapped, and as any other shift that reaches it leaves it.
   */
  readonly without: ReadonlyMap<string, ReadonlyMap<string, number>>;
  /** The mappings that reach every note, which the stop's caption speaks of. */
  readonly mappings: readonly Mapping[];
}

/**
 * The calls of each correction's step (`steps`, by the ids of their texts), as the corrections'
 * texts (`said`, by the calls they name) have them; none for a step without a text.
 */
export function callsOfSteps(
  steps: readonly { readonly step: string }[],
  said: ReadonlyMap<string, Remark>,
): string[][] {
  const texts = [...new Set(said.values())];
  return steps.map(({ step }) => [...(texts.find(({ id }) => id === step)?.calls ?? [])]);
}

/** A correction with a stop of its own: its mappings, and its shifts with the notes they reach. */
export interface Step {
  readonly mappings: readonly Mapping[];
  readonly shifts: readonly Hulled[];
}

/** A shift's change of a note's velocity: by its call, and its correction's place among them. */
export interface Change {
  readonly call: string;
  readonly change: number;
  readonly step: number;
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

/** A note of a shift's stretch as the roll played it: its key, when, and how loud without the shift and with it. */
export interface Struck {
  readonly pitch: Midi;
  readonly ms: Ms;
  readonly msEnd: Ms;
  readonly before: number;
  readonly after: number;
}

/**
 * How loud a note is without one shift: as mapped, then as every other shift that reaches it leaves
 * it, in their order, never below nothing; null where the shift does not reach it.
 */
const withoutOne = (shift: Shift, layer: LayerNote | undefined, shifts: readonly Shift[]): number | null =>
  layer?.velocity && layer.calls.includes(shift.call)
    ? shifts
        .filter(({ call }) => call !== shift.call && layer.calls.includes(call))
        .reduce((velocity, { change }) => Math.max(0, velocity + change), layer.velocity.mapped)
    : null;

/**
 * A shift's stretch (`around`) to be heard: each note as the roll played it, and as loud as the
 * corrections leave it without this shift (the mapping, then any other shift that reaches it, in
 * their order) and with it. `layered` are the layers' notes by id, `shifts` all of them.
 */
export function heardOf(
  shift: Shift,
  around: readonly LevelNote[],
  layered: ReadonlyMap<string, LayerNote>,
  shifts: readonly Shift[],
): Struck[] {
  return around.map(({ key, pitch, sounded }) => ({
    pitch,
    ms: sounded.ms,
    msEnd: sounded.msEnd,
    before: withoutOne(shift, layered.get(key), shifts) ?? sounded.velocity,
    after: sounded.velocity,
  }));
}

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
  /**
   * How loud the reading taken is as the mapping leaves it, before any shift; a grace note, which no
   * shift reaches, as loud as it gave.
   */
  readonly mapped: number;
  /** Each take's reading in take order; null where a take does not play it. */
  readonly readings: readonly (Read | null)[];
  /** The take whose reading the base text has, and the take whose velocity (`LayerNote`). */
  readonly base: number;
  readonly velocityFrom: number;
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
  /** How many takes there are, and the preferred one's index; the call that chose it, if any. */
  readonly takes: number;
  readonly preferred: number;
  readonly choice: string | null;
  readonly notes: readonly ReadNote[];
  readonly unplayed: readonly Unplayed[];
  /** Each take's pedal presses, on the page's clock. */
  readonly presses: readonly (readonly Press[])[];
  /**
   * The base text's: the preferred take's, but where a choice of the pedalling takes another
   * take's presses over a stretch of the score; and as the corrections of the presses leave them.
   */
  readonly based: readonly BasedPress[];
}

/** A press of the base text, and where a correction redraws it, the line it goes along. */
export interface BasedPress extends Press {
  /** The pedal's positions (1 down, 0 up) on the page's clock, from where it goes down to its release. */
  readonly travel?: readonly TravelPoint[];
}

/** What the stops after the ideas show. */
export interface Base {
  readonly corrected: Corrected;
  readonly readings: Readings;
}

/** The mappings that reach every note: they make the scale, on which a shift corrects some notes. */
const wholePiece = (mappings: readonly Mapping[]): Mapping[] =>
  mappings.filter(({ reach }) => reach.kind === 'piece');

/** What the two stops show, from the roll and its layers; `dateAt` maps a roll time to a score date. */
/**
 * What the stops after the ideas show. `steps` are the calls of each correction's step, in the order
 * of their stops.
 */
export function baseOf(
  roll: RollData,
  layers: Layers,
  dateAt: (ms: Ms) => Ticks,
  steps: readonly (readonly string[])[],
): Base {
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
      harmonies: false,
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
  for (const {
    id,
    date,
    pitch,
    readings,
    base,
    velocityFrom,
    differs,
    double,
    velocity,
    calls,
  } of layers.notes) {
    const note = played.get(id) ?? null;
    const grace = graces.get(id);
    const twin = double === null ? undefined : played.get(double);
    const spelled = spell(pitch, roll.signature);
    const written: Written = note ?? grace ?? twin ?? { ...spelled, step: stepOf(spelled) };
    const first = base === null ? null : onPage(base, readings[base]);
    if (base === null || velocityFrom === null || !first) {
      if (date !== null) unplayed.push({ id, written, date, ms: roll.msAt(date), double });
      continue;
    }
    const corrected = velocity && calls.length > 0;
    const gave = note?.played ?? {
      ms: first.ms,
      msEnd: first.msEnd,
      velocity: corrected ? velocity.corrected : onTheScale(velocity?.read ?? first.velocity),
    };
    read.push({
      id,
      note,
      written,
      date: date ?? dateAt(first.ms),
      gave,
      mapped: corrected ? velocity.mapped : gave.velocity,
      readings: readings.map((reading, take) => onPage(take, reading)),
      base,
      velocityFrom,
      differs,
    });
  }

  return {
    corrected: correctedFrom(notes, layers, steps),
    readings: {
      takes: layers.takes.length,
      preferred,
      choice: layers.corrections.choice?.call ?? null,
      notes: read,
      unplayed,
      presses,
      based: basedPresses(layers, presses, preferred),
    },
  };
}

/** A press as it stands in the base text, and the take it is read from. */
interface Taken {
  readonly press: BasedPress;
  readonly take: number;
}

/**
 * The base text's pedal presses (`presses`, each take's on the page's clock): the preferred take's,
 * and over a stretch whose pedalling a choice takes from another take, that take's presses of the
 * pedals chosen, as MPM Desk's `MakeChoice` takes them; then as its `CorrectPedal` calls correct
 * them. A press has no date in the score, so each take has the stretch where it plays its notes;
 * the presses chosen are those sounding there, and the preferred take's go where they sound there
 * too or with one chosen, a press read alike but released apart being one press.
 */
export function basedPresses(
  { takes, notes, corrections }: Pick<Layers, 'takes' | 'notes' | 'corrections'>,
  presses: readonly (readonly Press[])[],
  preferred: number,
): BasedPress[] {
  const sounds = (press: Press, [from, to]: readonly [Ms, Ms]): boolean =>
    press.ms <= to && press.msEnd >= from;
  const of = (take: number): Taken[] => (presses[take] ?? []).map((press) => ({ press, take }));
  let based = of(preferred);
  for (const { from, to, take: id, pedals } of corrections.pedalling) {
    const take = takes.findIndex((one) => one.id === id);
    if (take < 0 || take === preferred) continue;
    const stretchOf = (k: number): [Ms, Ms] | null => {
      const ms = notes.flatMap(({ date, readings }) => {
        const reading = readings[k];
        return date !== null && date >= from && date <= to && reading ? [reading.ms - takes[k].zero] : [];
      });
      return ms.length > 0 ? [Math.min(...ms), Math.max(...ms)] : null;
    };
    const [theirs, ours] = [stretchOf(take), stretchOf(preferred)];
    const about = (press: Press): boolean => pedals.includes(press.kind);
    const taken = theirs ? of(take).filter(({ press }) => about(press) && sounds(press, theirs)) : [];
    based = [
      ...based.filter(
        ({ press }) =>
          !about(press) ||
          !(
            (ours !== null && sounds(press, ours)) ||
            taken.some(
              (one) => one.press.kind === press.kind && sounds(press, [one.press.ms, one.press.msEnd]),
            )
          ),
      ),
      ...taken,
    ];
  }

  // MPM Desk names a press by its pedal and the date of the first note struck from where it goes
  // down, by any take, each on its own clock
  const struck = notes
    .flatMap(({ date, readings }) =>
      date === null ? [] : readings.flatMap((reading) => (reading ? [{ ms: reading.ms, date }] : [])),
    )
    .sort((a, b) => a.ms - b.ms);
  const nameOf = ({ press, take }: Taken): string | null => {
    const first = struck.find(({ ms }) => ms >= press.ms + takes[take].zero);
    return first ? `${press.kind}-${first.date}` : null;
  };
  /** A press along a line from where it goes down, released where the line comes to rest. */
  const along = (kind: Press['kind'], ms: Ms, travel: readonly TravelPoint[]): BasedPress => ({
    kind,
    ms,
    msEnd: ms + (travel.at(-1)?.ms ?? 0),
    travel: travel.map((point) => ({ ms: ms + point.ms, position: point.position })),
  });
  for (const correction of corrections.pedals) {
    if (correction.kind === 'added') {
      const named = takes.findIndex((one) => one.id === correction.take);
      const take = named < 0 ? preferred : named;
      const ms = correction.onset - (takes[take]?.zero ?? 0);
      based = [...based, { press: along(correction.type, ms, correction.travel), take }];
      continue;
    }
    based = based.flatMap((one) =>
      nameOf(one) !== correction.pedal
        ? [one]
        : correction.kind === 'removed'
          ? []
          : [{ ...one, press: along(one.press.kind, one.press.ms, correction.travel) }],
    );
  }
  return based.map(({ press }) => press).sort((a, b) => a.ms - b.ms);
}

/**
 * What the corrections' stops show of the corrections over the roll's notes (`notes`), as the layers
 * correct them; `steps` are the calls of each correction's step, in the order of their stops.
 */
function correctedFrom(
  notes: readonly LevelNote[],
  { notes: layers, corrections }: Layers,
  steps: readonly (readonly string[])[],
): Corrected {
  const shifts = hulledOf(corrections.shifts, new Map(notes.map((note) => [note.key, note])));
  const layered = new Map(layers.map((layer) => [layer.id, layer]));
  const dates = datesOf(notes);
  const struck = [...notes].sort((a, b) => a.sounded.ms - b.sounded.ms);
  const count = Math.max(1, steps.length);
  const placeOf = (call: string, otherwise: number): number => {
    const named = steps.findIndex((calls) => calls.includes(call));
    return named < 0 ? otherwise : named;
  };
  const mappings = wholePiece(corrections.mappings);
  const changes = new Map<string, Change[]>();
  for (const { shift, notes: its } of shifts)
    for (const { key } of its)
      changes.set(key, [
        ...(changes.get(key) ?? []),
        { call: shift.call, change: shift.change, step: placeOf(shift.call, 0) },
      ]);
  return {
    shifts,
    steps: Array.from({ length: count }, (_, step) => ({
      mappings: mappings.filter(({ call }) => placeOf(call, count - 1) === step),
      shifts: shifts.filter(({ shift }) => placeOf(shift.call, 0) === step),
    })),
    changes,
    around: new Map(
      shifts.map((hull) => {
        const [from, to] = stretchOf(dates, hull);
        return [hull.shift.call, struck.filter(({ date }) => date >= from && date <= to)] as const;
      }),
    ),
    without: new Map(
      shifts.map(({ shift, notes: its }) => [
        shift.call,
        new Map(
          its.flatMap(({ key }) => {
            const velocity = withoutOne(shift, layered.get(key), corrections.shifts);
            return velocity === null ? [] : [[key, velocity] as const];
          }),
        ),
      ]),
    ),
    mappings,
  };
}

/** A correction in figures, for its stop's caption: its mappings' points, and what its shifts change. */
export interface CorrectionSaid {
  /** Each mapping's points, as [the roll's velocity, what it becomes]. */
  readonly mappings: readonly {
    readonly call: string;
    readonly points: readonly (readonly [number, number])[];
  }[];
  /** Its shifts, how many notes they change, by how much, ascending, and from where to where. */
  readonly shifts: number;
  readonly shifted: number;
  readonly changes: readonly number[];
  readonly from: Ticks | null;
  readonly to: Ticks | null;
}

/** A correction (its step's `calls`) in figures. */
export function correctionSaid({ corrections, notes }: Layers, calls: readonly string[]): CorrectionSaid {
  const shifts = corrections.shifts.filter(({ call }) => calls.includes(call));
  const reached = notes.filter((note) => shifts.some(({ call }) => note.calls.includes(call)));
  const dates = reached.flatMap(({ date }) => (date === null ? [] : [date]));
  return {
    mappings: corrections.mappings
      .filter(({ call }) => calls.includes(call))
      .map(({ call, points }) => ({ call, points })),
    shifts: shifts.length,
    shifted: reached.length,
    changes: [...new Set(shifts.map(({ change }) => change))].sort((a, b) => a - b),
    from: dates.length > 0 ? Math.min(...dates) : null,
    to: dates.length > 0 ? Math.max(...dates) : null,
  };
}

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

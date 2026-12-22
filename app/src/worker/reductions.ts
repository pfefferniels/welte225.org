// The harmonic reductions (reduction/: in half notes, in quarter notes, the accompaniment; the first
// two also struck again), performed with the MPM's tempo and dynamics alone, each chord rolled as the
// piece rolls it where it stands there; and the line the voice holds over them.
import {
  ARTICULATION_MAP,
  METRICAL_ACCENTUATION_MAP,
  MOVEMENT_MAP,
  ORNAMENTATION_MAP,
  RUBATO_MAP,
  withNext,
  withoutMaps,
  type InstructionRecord,
  type MpmRead,
  type MsmRecord,
  type OrnamentRecord,
} from 'espressivo';
import type { Reduction, SungNote } from '../reduction/types.ts';
import { performanceOf, revised, withEntries, type Score } from '../shared/documents.ts';
import { groupBy } from '../shared/math.ts';
import { memo } from '../shared/memo.ts';
import type { Roll } from '../shared/protocol.ts';
import { restruck, scoreNotes, type ScoreNote } from '../shared/score.ts';
import type { Follows, Reduced as ReducedName } from '../shared/shape.ts';
import { QUARTER, type Ticks } from '../shared/units.ts';
import { isGrace } from './harmonies.ts';
import { byDate, gridRepeat } from './repeats.ts';

const EIGHTH: Ticks = QUARTER / 2;
/** How far from its place in the half notes a chord is looked for in the piece: two bars. */
const REACH: Ticks = 2 * 4 * QUARTER;

/** A chord: the notes struck together at a date. */
export interface Chord {
  readonly date: Ticks;
  readonly notes: readonly ScoreNote[];
}

/** The chords of a score, every part together, in order; grace notes are left out. */
export const chordsOf = (msm: MsmRecord): Chord[] =>
  [
    ...groupBy(
      scoreNotes(msm).filter((note) => !isGrace(note)),
      (note) => note.date,
    ),
  ]
    .toSorted(([a], [b]) => a - b)
    .map(([date, notes]) => ({ date, notes }));

/** How alike two chords are: the share of their pitches they have in common. */
function likeness(a: Chord, b: Chord): number {
  const x = new Set(a.notes.map((n) => n.pitch));
  const y = new Set(b.notes.map((n) => n.pitch));
  const both = [...x].filter((p) => y.has(p)).length;
  return both / new Set([...x, ...y]).size;
}

/**
 * The chord of `others` most like this one, the nearest of equals, the first of those as near; null
 * where none has a pitch of it.
 */
function mostLike(chord: Chord, others: readonly Chord[]): Chord | null {
  const ranked = others
    .map((other) => ({ other, like: likeness(chord, other), apart: Math.abs(other.date - chord.date) }))
    .filter(({ like }) => like > 0)
    .toSorted((a, b) => b.like - a.like || a.apart - b.apart);
  return ranked.at(0)?.other ?? null;
}

/**
 * Where each chord of a written reduction stands in the piece: the accompaniment's chord most like
 * it within `REACH`, no earlier than where the chord before stands; a chord found nowhere stands
 * where it is.
 */
// [knowledge] The two dates differ where an appoggiatura is written out in the accompaniment.
function placesInPiece(chords: readonly Chord[], accompaniment: readonly Chord[]): Map<Ticks, Ticks> {
  const places = new Map<Ticks, Ticks>();
  let after = -Infinity;
  for (const chord of chords) {
    const near = accompaniment.filter(({ date }) => date >= after && Math.abs(date - chord.date) <= REACH);
    after = mostLike(chord, near)?.date ?? chord.date;
    places.set(chord.date, after);
  }
  return places;
}

/**
 * The half notes struck again on every quarter from each note's own date (`<id>-q<k>`); grace notes
 * as they are.
 */
const quartersScore = (halves: MsmRecord): MsmRecord =>
  restruck(halves, (note) => {
    if (isGrace(note)) return [note];
    const { id, date, duration, pitch } = note;
    return Array.from({ length: Math.ceil(duration / QUARTER) }, (_, k) => ({
      id: k === 0 ? id : `${id}-q${k}`,
      date: date + k * QUARTER,
      duration: Math.min(QUARTER, duration - k * QUARTER),
      pitch,
    }));
  });

/** The maps of the MPM the reductions leave out; and the pedals' moves, unless pedalled. */
const LEFT_OUT = [RUBATO_MAP, ARTICULATION_MAP, METRICAL_ACCENTUATION_MAP];

/**
 * For each strike of a reduction struck again, the place in the piece whose arpeggio rolls it: that
 * of the written chord it strikes again. Precondition: `written` is in order.
 */
const strikesInPiece = (
  written: readonly Chord[],
  struck: readonly Chord[],
  places: ReadonlyMap<Ticks, Ticks>,
): Map<Ticks, Ticks> =>
  new Map([
    ...struck.flatMap(({ date }): (readonly [Ticks, Ticks])[] => {
      const chord = written.findLast((other) => other.date <= date);
      return chord ? [[date, places.get(chord.date) ?? chord.date]] : [];
    }),
    ...places,
  ]);

/** The arpeggio of each date that has one, its first; a grace note's ornament, which names its note, is none. */
function arpeggiosIn(entries: readonly InstructionRecord[]): Map<Ticks, OrnamentRecord> {
  const arpeggios = entries.flatMap((entry) =>
    entry.kind === 'ornament' && entry.noteid === null && typeof entry.date === 'number'
      ? [[entry.date, entry] as const]
      : [],
  );
  // of a date's, the last set is its first
  return new Map(arpeggios.toReversed());
}

/** An arpeggio of the piece at another date, its notes in ascending pitch where it names them. */
const movedTo = (arpeggio: OrnamentRecord, date: Ticks): OrnamentRecord => ({
  ...arpeggio,
  ref: null,
  notes: arpeggio.notes.map((note) => ({ ...note, ref: null })),
  date,
  id: arpeggio.id === null ? null : `${arpeggio.id}-at-${date}`,
  noteOrder:
    typeof arpeggio.noteOrder === 'string' && arpeggio.noteOrder.startsWith('#')
      ? 'ascending pitch'
      : arpeggio.noteOrder,
});

/**
 * The MPM a reduction is performed with: its tempo and dynamics, its pedalling only where `pedalled`,
 * and at each strike the arpeggio the piece has where the chord stands (`strikes`: strike date to
 * place in the piece). With it, where each chord is rolled and as which arpeggio.
 */
export function reductionMpm(
  mpm: MpmRead,
  strikes: ReadonlyMap<Ticks, Ticks>,
  pedalled = false,
): { readonly mpm: MpmRead; readonly rolls: readonly Roll[] } {
  const arpeggios = arpeggiosIn(performanceOf(mpm).global.maps.get(ORNAMENTATION_MAP)?.entries ?? []);
  const moved = [...strikes]
    .toSorted(([a], [b]) => a - b)
    .flatMap(([date, place]) => {
      const arpeggio = arpeggios.get(place);
      return arpeggio ? [{ date, arpeggio }] : [];
    });
  return {
    mpm: withEntries(
      revised(mpm, (record) => withoutMaps(record, pedalled ? LEFT_OUT : [...LEFT_OUT, MOVEMENT_MAP])),
      ORNAMENTATION_MAP,
      (entries) =>
        byDate([
          ...entries.filter((entry) => entry.kind !== 'ornament'),
          ...moved.map(({ date, arpeggio }) => movedTo(arpeggio, date)),
        ]),
    ),
    rolls: moved.flatMap(({ date, arpeggio }) =>
      arpeggio.id === null ? [] : [{ date, ornament: arpeggio.id }],
    ),
  };
}

/** The melodic reduction's note at a place in the piece; in a rest the next before `until`, else the last. */
function sungAt(melodic: Reduction, place: Ticks, until: Ticks): SungNote | null {
  const notes = melodic.events.filter((e): e is SungNote => e.kind === 'note');
  return (
    notes.find((n) => n.start <= place && place < n.end) ??
    notes.find((n) => n.start > place && n.start < until) ??
    notes.filter((n) => n.start <= place).at(-1) ??
    null
  );
}

/**
 * What the voice sings over a reduction: for each written chord, held until the next, the melodic
 * reduction's note where it stands in the piece (the same note again is held on). Each follows the
 * lowest note of its chord, which a roll strikes first.
 */
function harmonicLine(
  chords: readonly Chord[],
  places: ReadonlyMap<Ticks, Ticks>,
  melodic: Reduction,
): Reduction {
  const placeOf = (chord: Chord): Ticks => places.get(chord.date) ?? chord.date;
  const events: SungNote[] = [];
  for (const [chord, next] of withNext(chords)) {
    const sung = sungAt(melodic, placeOf(chord), next ? placeOf(next) : Infinity);
    if (!sung) continue;
    const end = next?.date ?? Math.max(...chord.notes.map((note) => note.date + note.duration));
    const last = events.at(-1);
    if (last?.pitch === sung.pitch && last.end === chord.date) {
      events[events.length - 1] = { ...last, end, pedal: true };
      continue;
    }
    const lowest = chord.notes.reduce((a, b) => (b.pitch < a.pitch ? b : a));
    events.push({
      kind: 'note',
      id: `l${chord.date}`,
      ref: lowest.id,
      pitch: sung.pitch,
      start: chord.date,
      end,
      pedal: false,
    });
  }
  return { events, bars: melodic.bars };
}

/** A harmonic reduction: its score and its MPM, and where it rolls a chord as the piece rolls it. */
export interface Reduced extends Score {
  readonly rolls: readonly Roll[];
}

/** A reduction as written. */
type WrittenName = 'halves' | 'quarters' | 'accompaniment';

/** The scores the reductions are made from: the half notes, the quarters, the accompaniment. */
export type ReductionScores = Readonly<Record<WrittenName, MsmRecord>>;

/**
 * The reductions, each with an MPM of its own; and what the voice sings over each, from the melodic
 * reduction. Each made when first asked for.
 */
export interface Reductions {
  readonly reduced: (name: ReducedName) => Reduced;
  readonly line: (name: ReducedName, melodic: Reduction) => Reduction;
}

/** Which of the three written a reduction is, or strikes again. */
const writtenName = (name: ReducedName): WrittenName =>
  name.startsWith('halves') ? 'halves' : name.startsWith('quarters') ? 'quarters' : 'accompaniment';

/** A reduction as written, and where its chords stand in the piece (found among the accompaniment's). */
interface Written {
  readonly msm: MsmRecord;
  readonly chords: readonly Chord[];
  readonly places: ReadonlyMap<Ticks, Ticks>;
}

/**
 * `pedalled`: the accompaniment keeps the MPM's pedalling (the half notes and the quarters never do:
 * their chords are not where the piece's pedal changes).
 */
export function reductions(scores: ReductionScores, mpm: MpmRead, pedalled = false): Reductions {
  const chordsIn = memo((name: WrittenName) => chordsOf(scores[name]));
  const written = memo((name: WrittenName): Written => {
    const chords = chordsIn(name);
    return { msm: scores[name], chords, places: placesInPiece(chords, chordsIn('accompaniment')) };
  });
  const reduced = memo((name: ReducedName): Reduced => {
    const { msm, chords, places } = written(writtenName(name));
    const pedal = pedalled && writtenName(name) === 'accompaniment';
    if (!name.includes(' on ')) return { msm, ...reductionMpm(mpm, places, pedal) };
    const again = name === 'halves on quarters' ? quartersScore(msm) : gridRepeat(msm, EIGHTH);
    return { msm: again, ...reductionMpm(mpm, strikesInPiece(chords, chordsOf(again), places), pedal) };
  });
  const lines = memo((melodic: Reduction) =>
    memo((name: WrittenName) => {
      const { chords, places } = written(name);
      return harmonicLine(chords, places, melodic);
    }),
  );
  return { reduced, line: (name, melodic) => lines(melodic)(writtenName(name)) };
}

/** Whether the voice follows the piece: humming the melodic reduction over it, or singing its melody. */
const ofThePiece = (follows: Follows): follows is 'piece' | 'melody' =>
  follows === 'piece' || follows === 'melody';

/**
 * What the voice follows: the piece, or a reduction with its MPM, rolled as the piano rolls it (the
 * line's notes are the written reduction's, which one struck again strikes first by the same ids).
 */
export const voiceScore = (follows: Follows, piece: Score, r: () => Reductions): Score =>
  ofThePiece(follows) ? piece : r().reduced(follows);

/** What the voice sings: over the piece the melodic reduction; the melody (`melody`); over a reduction its line. */
export const sungReduction = (
  follows: Follows,
  melodic: Reduction,
  r: () => Reductions,
  melody: () => Reduction,
): Reduction =>
  follows === 'piece' ? melodic : follows === 'melody' ? melody() : r().line(follows, melodic);

// The MPM's rendering laid on the recording's clock. espressivo performs the MPM on its own clock,
// starting at zero; the rendering is re-anchored at every tempo on the chord where that tempo
// starts, as MPM Desk's chain does, so one stretch's timing error does not carry into the next.
import { millisecondsAt, scanl, type Tempo } from 'espressivo';
import type { Score } from '../shared/documents.ts';
import { groupBy } from '../shared/math.ts';
import { performScore, readPerformance } from '../shared/performance.ts';
import { startsOf } from '../shared/tempo.ts';
import { QUARTER, type Ms, type Ticks } from '../shared/units.ts';
import { along } from './geometry.ts';

/** A note as it sounds: struck, released, and how loud. */
export interface Sounded {
  readonly ms: Ms;
  readonly msEnd: Ms;
  readonly velocity: number;
}

/** A note as espressivo performs it, on the rendering's own clock. */
export interface Performed {
  readonly on: Ms;
  readonly off: Ms;
  readonly velocity: number;
}

export type PedalKind = 'sustain' | 'soft';

/** A pedal's position from a moment on, 0 to 127. */
export interface PedalMove {
  readonly kind: PedalKind;
  readonly date: Ticks;
  readonly ms: Ms;
  readonly value: number;
}

export interface Performance {
  readonly notes: ReadonlyMap<string, Performed>;
  readonly pedals: readonly PedalMove[];
}

/**
 * The MPM performed on the score, every note on its date. Grace notes, which the MPM holds as
 * ornaments, are not expanded: the roll draws them as recorded.
 */
export function perform(score: Score): Performance {
  const { notes, sustain, soft } = readPerformance(performScore(score, { expandOrnaments: false }));
  const moves = [
    ...sustain.map((move): PedalMove => ({ kind: 'sustain', ...move })),
    ...soft.map((move): PedalMove => ({ kind: 'soft', ...move })),
  ];
  // espressivo repeats some moves
  const once = new Map(moves.map((move) => [`${move.kind} ${move.ms} ${move.value}`, move]));
  return {
    notes: new Map(
      notes
        .filter(({ id }) => id !== '')
        .map(({ id, onMs, endMs, velocity }) => [id, { on: onMs, off: endMs, velocity }]),
    ),
    pedals: [...once.values()].sort((a, b) => a.ms - b.ms),
  };
}

/** A tempo, and where the stretch it governs lies on both clocks. */
export interface TempoSpan {
  /** Up to where the next begins; the last, to the score's end. */
  readonly tempo: Tempo;
  /** Where the tempo map alone starts the stretch, in rendering time. */
  readonly rendered: Ms;
  /** The offset from rendering time to the recording's clock for the stretch. */
  readonly lead: Ms;
}

/** A recorded note, against which the rendering is anchored. */
export interface Recorded {
  readonly id: string;
  readonly date: Ticks;
  readonly ms: Ms;
}

const mean = (values: readonly number[]): number => values.reduce((sum, x) => sum + x, 0) / values.length;

/**
 * The tempo map cut into the stretches its tempos govern, each anchored by how much later the chord
 * on its date was recorded than rendered (note by note, so a rolled chord anchors on its roll). A
 * tempo on no chord keeps the previous anchor; before any, the first recorded note anchors.
 */
export function placeTempos(
  tempos: readonly Tempo[],
  end: Ticks,
  performed: ReadonlyMap<string, Performed>,
  recorded: readonly Recorded[],
): TempoSpan[] {
  const late = (notes: readonly Recorded[]): number[] =>
    notes.flatMap((note) => {
      const rendered = performed.get(note.id);
      return rendered ? [note.ms - rendered.on] : [];
    });
  const chords = groupBy(recorded, (note) => note.date);
  const opening = Math.min(...recorded.map((note) => note.date));
  const closed = tempos.map((tempo, i) => (i === tempos.length - 1 ? { ...tempo, endDate: end } : tempo));
  const starts = startsOf(closed, QUARTER);
  const leads = scanl(closed, mean(late(chords.get(opening) ?? [])) || 0, (lead, { startDate }) => {
    const chord = late(chords.get(startDate) ?? []);
    return chord.length > 0 ? mean(chord) : lead;
  });
  // the first lead is the one before any tempo
  return closed.map((tempo, i) => ({ tempo, rendered: starts[i], lead: leads[i + 1] }));
}

/** The span governing a date: the last starting at or before it; before all, the first. */
export const governing = (spans: readonly TempoSpan[], date: Ticks): TempoSpan | undefined =>
  spans.findLast((span) => span.tempo.startDate <= date) ?? spans.at(0);

/** The rendering on the recording's clock. */
export interface Laid {
  /** Every rendered note, by id. */
  readonly notes: ReadonlyMap<string, Sounded>;
  readonly pedals: readonly { readonly kind: PedalKind; readonly ms: Ms; readonly value: number }[];
  /** The recording time of a score date: where bar lines stand. */
  readonly msAt: (date: Ticks) => Ms;
  /** The score date at a recording time: the inverse of `msAt`. */
  readonly dateAt: (ms: Ms) => Ticks;
}

/**
 * Lays a performance on the recording's clock, each note and pedal move offset by its governing
 * tempo's lead. `dates` are the score dates the inverse clock is sampled at (chords and beats);
 * between them it is linear.
 */
export function lay(
  performance: Performance,
  tempos: readonly Tempo[],
  recorded: readonly Recorded[],
  dates: readonly Ticks[],
  end: Ticks,
): Laid {
  const spans = placeTempos(tempos, end, performance.notes, recorded);
  const leadAt = (date: Ticks): Ms => governing(spans, date)?.lead ?? 0;
  const dateOf = new Map(recorded.map((note) => [note.id, note.date]));
  const notes = new Map<string, Sounded>();
  for (const [id, { on, off, velocity }] of performance.notes) {
    const date = dateOf.get(id);
    if (date === undefined) continue;
    const lead = leadAt(date);
    notes.set(id, { ms: on + lead, msEnd: off + lead, velocity });
  }
  const pedals = performance.pedals
    .map(({ kind, date, ms, value }) => ({ kind, ms: ms + leadAt(date), value }))
    .sort((a, b) => a.ms - b.ms);

  const msAt = (date: Ticks): Ms => {
    const span = governing(spans, date);
    return span ? span.lead + span.rendered + millisecondsAt(date, span.tempo, QUARTER) : date;
  };
  // the clock jumps where a tempo is re-anchored; the inverse keeps only forward steps, so a time
  // inside a jump maps to the tempo's own date
  const grid = [...new Set([0, ...dates, ...tempos.map((tempo) => tempo.startDate), end])];
  const forward: { readonly date: Ticks; readonly ms: Ms }[] = [];
  for (const date of grid.sort((a, b) => a - b)) {
    const ms = msAt(date);
    if (ms > (forward.at(-1)?.ms ?? -Infinity)) forward.push({ date, ms });
  }
  const [times, places] = [forward.map(({ ms }) => ms), forward.map(({ date }) => date)];
  return { notes, pedals, msAt, dateAt: (ms) => along(times, places, ms) };
}

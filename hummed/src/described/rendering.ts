// The MPM's rendering laid on the recording's clock. espressivo performs the MPM on its own clock,
// starting at zero; the rendering is re-anchored at every <tempo> on the chord where that tempo
// starts, as MPM Desk's chain does, so one stretch's timing error does not carry into the next.
import {
  computeMillisecondsAt,
  dynamicsAt,
  performMsmToData,
  resolveDynamics,
  type Dynamics,
} from 'espressivo';
import { groupBy } from '../shared/math.ts';
import type { Tempo } from '../shared/mpm.ts';
import { attribute, numberAttribute } from '../shared/parse.ts';
import { QUARTER, type Ms, type Ticks } from '../shared/units.ts';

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
 * Runs `work` with the console silenced: espressivo logs every score part without an MPM part, and
 * the reconstruction's MPM is global, with no part for either hand.
 */
export function quietly<T>(work: () => T): T {
  const { log, warn, error } = console;
  console.log = console.warn = console.error = (): void => undefined;
  try {
    return work();
  } finally {
    Object.assign(console, { log, warn, error });
  }
}

/**
 * The MPM performed on the score, every note on its date. Grace notes, which the MPM holds as
 * ornaments, are not expanded: the roll draws them as recorded.
 */
export function perform(msm: string, mpm: string): Performance {
  const data = quietly(() => performMsmToData({ msm, mpm }, { expandOrnaments: false }));
  const notes = new Map<string, Performed>();
  // the renderer repeats each pedal move in every part, some several times
  const pedals = new Map<string, PedalMove>();
  for (const part of data.parts) {
    for (const note of part.notes) {
      if (note.id === null) continue;
      notes.set(note.id, { on: note.milliseconds.date, off: note.milliseconds.end, velocity: note.velocity });
    }
    for (const stream of part.controlChanges) {
      const kind = stream.controller;
      if (kind !== 'sustain' && kind !== 'soft') continue;
      for (const { date, milliseconds: ms, value } of stream.points)
        pedals.set(`${kind} ${ms} ${value}`, { kind, date, ms, value });
    }
  }
  return { notes, pedals: [...pedals.values()].sort((a, b) => a.ms - b.ms) };
}

/**
 * The loudness the MPM's global dynamics call for at a date, as espressivo renders it: its curve,
 * before accents and articulations; null before its first instruction. An instruction whose volume
 * is not a number (a style's name) is left out.
 */
export function loudnessOf(mpm: string): (date: Ticks) => number | null {
  const global = /<global\b[\s\S]*?<\/global>/.exec(mpm)?.[0] ?? '';
  const tags = [...global.matchAll(/<dynamics\b[^>]*>/g)].map(([tag]) => tag);
  const dates = tags.map((tag) => numberAttribute(tag, 'date'));
  const instructions = tags.flatMap((tag, k): Dynamics[] => {
    const [date, volume] = [dates[k], numberAttribute(tag, 'volume')];
    if (date === undefined || volume === undefined) return [];
    const to = numberAttribute(tag, 'transition.to');
    return [
      resolveDynamics({
        startDate: date,
        endDate: dates.slice(k + 1).find((next) => next !== undefined) ?? Number.MAX_VALUE,
        volumeString: String(volume),
        volume,
        transitionToString: to === undefined ? null : String(to),
        transitionTo: to ?? null,
        curvature: numberAttribute(tag, 'curvature') ?? null,
        protraction: numberAttribute(tag, 'protraction') ?? null,
        subNoteDynamics: attribute(tag, 'subNoteDynamics') === 'true',
      }),
    ];
  });
  return (date) => {
    const governing = instructions.findLast(({ startDate }) => startDate <= date);
    return governing ? dynamicsAt(governing, date) : null;
  };
}

/** The stretch a tempo governs, and where it lies on both clocks. */
export interface TempoSpan {
  readonly tempo: Tempo;
  /** Where the next tempo starts; the score's end for the last. */
  readonly until: Ticks;
  /** Where the tempo map alone starts the segment, in rendering time. */
  readonly rendered: Ms;
  /** The offset from rendering time to the recording's clock for the segment. */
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
  let lead = mean(late(chords.get(opening) ?? [])) || 0;
  let rendered = 0;
  return tempos.map((tempo, i) => {
    const until = tempos.at(i + 1)?.date ?? end;
    const chord = late(chords.get(tempo.date) ?? []);
    if (chord.length > 0) lead = mean(chord);
    const segment = { tempo, until, rendered, lead };
    rendered += computeMillisecondsAt(until, { ...tempo, endDate: until }, QUARTER);
    return segment;
  });
}

/** The segment governing a date: the last starting at or before it; before all, the first. */
export const governing = (segments: readonly TempoSpan[], date: Ticks): TempoSpan | undefined =>
  segments.findLast((segment) => segment.tempo.date <= date) ?? segments.at(0);

/** The rendering on the recording's clock. */
export interface Laid {
  readonly segments: readonly TempoSpan[];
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
  const segments = placeTempos(tempos, end, performance.notes, recorded);
  const leadAt = (date: Ticks): Ms => governing(segments, date)?.lead ?? 0;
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

  const exact = (date: Ticks): Ms => {
    const segment = governing(segments, date);
    if (!segment) return date;
    const { tempo, until, rendered, lead } = segment;
    return lead + rendered + computeMillisecondsAt(date, { ...tempo, endDate: until }, QUARTER);
  };
  // the clock jumps where a tempo is re-anchored; the inverse keeps only forward steps, so a time
  // inside a jump maps to the tempo's own date
  const grid = [...new Set([0, ...dates, ...tempos.map((tempo) => tempo.date), end])].sort((a, b) => a - b);
  const table: { date: Ticks; ms: Ms }[] = [];
  for (const date of grid) {
    const ms = exact(date);
    const last = table.at(-1);
    if (!last || ms > last.ms) table.push({ date, ms });
  }
  const dateAt = (ms: Ms): Ticks => {
    const first = table.at(0);
    const last = table.at(-1);
    if (!first || !last) return ms;
    if (table.length === 1) return first.date;
    let lo = 0;
    let hi = table.length - 1;
    if (ms <= first.ms) hi = 1;
    else if (ms >= last.ms) lo = hi - 1;
    else
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (table[mid].ms <= ms) lo = mid;
        else hi = mid;
      }
    const a = table[lo];
    const b = table[hi];
    return a.date + ((ms - a.ms) / (b.ms - a.ms)) * (b.date - a.date);
  };
  return { segments, notes, pedals, msAt: exact, dateAt };
}

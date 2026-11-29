// The layers made of the texts the site publishes: every note of the score with each take's
// reading of it, the choice between them and what the corrections make of the base text's
// velocity; the takes with their pedals and their maps from the score's dates to their clocks; the
// corrections as such; and the rolls (rolls.ts). The performance's MPM is not read: nothing of
// these layers is in it, they are what it was fitted to.
import { fixed } from '../../shared/math.ts';
import type { Midi, Ms, Ticks } from '../../shared/units.ts';
import { readPiece, type WorkFile } from '../piece.ts';
import { alignmentsOf, choiceOf, correctorOf, readCorrections } from './corrections.ts';
import { readEdition } from './edition.ts';
import { datesOf } from './maps.ts';
import { LayersError } from './read.ts';
import { rollsOf } from './rolls.ts';
import { readTakes, type TakeRead, type When } from './takes.ts';
import {
  FORMAT,
  type Choice,
  type Difference,
  type LayerNote,
  type Layers,
  type PedalReading,
  type Reading,
  type Rolls,
  type Take,
} from './types.ts';

/** The texts the layers are made of. */
export interface Texts {
  /** ../mpm/score.msm and ../mpm/transcription.mei. */
  readonly msm: string;
  readonly mei: string;
  /** ../mpm/work.json, parsed. */
  readonly work: unknown;
}

const attribute = (tag: string, name: string): string | null =>
  new RegExp(`(?:^|\\s)${name.replace('.', '\\.')}="([^"]*)"`).exec(tag)?.[1] ?? null;

/** The notes of the score, in its order: by date, and within one from the lowest up. */
function writtenIn(msm: string): { id: string; date: Ticks; pitch: Midi }[] {
  return [...msm.matchAll(/<note\b[^>]*>/g)]
    .flatMap(([tag]) => {
      const id = attribute(tag, 'xml:id');
      const [date, pitch] = [Number(attribute(tag, 'date')), Number(attribute(tag, 'midi.pitch'))];
      return id !== null && Number.isFinite(date) && Number.isFinite(pitch) ? [{ id, date, pitch }] : [];
    })
    .sort((a, b) => a.date - b.date || a.pitch - b.pitch || a.id.localeCompare(b.id));
}

const readingOf = (when: When | undefined): Reading | null =>
  when
    ? { ms: when.ms, duration: when.duration, velocity: when.velocity, symbol: when.symbols[0] ?? '' }
    : null;

/**
 * Two emulations of one hole come out this far apart in time at most (the takes round to the
 * millisecond): readings no further apart are at the same time.
 */
const SAME_TIME: Ms = 2;

/** In what the readings of a note differ, where more than one take plays it. */
function differences(readings: readonly (Reading | null)[]): Difference[] {
  const played = readings.filter((reading) => reading !== null);
  const apart = (of: (reading: Reading) => number): number =>
    Math.max(...played.map(of)) - Math.min(...played.map(of));
  if (played.length < 2) return [];
  return [
    ...(played.some((reading) => reading.symbol !== played[0].symbol) ? (['hole'] as const) : []),
    ...(apart((reading) => reading.ms) > SAME_TIME ? (['onset'] as const) : []),
    ...(apart((reading) => reading.duration) > SAME_TIME ? (['duration'] as const) : []),
    ...(apart((reading) => reading.velocity) > 0 ? (['velocity'] as const) : []),
  ];
}

/** The index of the take the reconstruction prefers: the one its choice names, the first if it names none. */
function preferredAmong(takes: readonly TakeRead[], work: unknown): number {
  const prefer = choiceOf(work)?.prefer;
  return Math.max(
    0,
    takes.findIndex((take) => take.id === prefer),
  );
}

/** The layers that the reconstruction's own files give: the takes, the notes, the corrections. */
export function layersOf({ msm, mei, work }: Texts): Layers {
  const read = readTakes(mei);
  if (read.length === 0) throw new LayersError('the transcription has no take');
  const preferred = preferredAmong(read, work);
  const written = writtenIn(msm);
  const dated = new Map(written.map((note) => [note.id, note.date]));
  const playing = read.map(
    (take) => new Map(take.whens.flatMap((w) => (w.note === null ? [] : [[w.note, w]]))),
  );
  const readingsOf = (id: string): (Reading | null)[] => playing.map((whens) => readingOf(whens.get(id)));
  /** The take whose reading the base text has: the preferred one's, or that of the first that plays the note. */
  const baseOf = (readings: readonly (Reading | null)[]): number | null => {
    if (readings[preferred]) return preferred;
    const other = readings.findIndex((reading) => reading !== null);
    return other < 0 ? null : other;
  };

  const base = written.filter(({ id }) => baseOf(readingsOf(id)) !== null);
  const corrections = readCorrections(work, base);
  const correct = correctorOf(corrections);
  /** The notes the base text reads, by where they are written and on which key. */
  const sounding = new Map(base.map((note) => [`${note.date} ${note.pitch}`, note.id]));

  const layer = (id: string, date: Ticks | null, pitch: Midi): LayerNote => {
    const readings = readingsOf(id);
    const differs = differences(readings);
    const played = readings.filter((reading) => reading !== null).length;
    const choice: Choice =
      played === 0
        ? 'none'
        : played === 1 && read.length > 1
          ? 'only'
          : differs.length > 0
            ? 'preferred'
            : 'agree';
    const from = baseOf(readings);
    const taken = from === null ? null : readings[from];
    // the corrections reach the notes of the score; a grace note stays as the roll was read
    const through = taken && date !== null ? correct(id, taken.velocity) : null;
    return {
      id,
      date,
      pitch,
      readings,
      choice,
      differs,
      base: from,
      double: played === 0 && date !== null ? (sounding.get(`${date} ${pitch}`) ?? null) : null,
      velocity: taken && {
        read: taken.velocity,
        mapped: fixed(through?.mapped ?? taken.velocity, 4),
        corrected: fixed(through?.corrected ?? taken.velocity, 4),
      },
      calls: through?.calls ?? [],
    };
  };

  // the grace notes, which only the takes have: spelled as the page spells them (piece.ts)
  const graces = readPiece(msm, mei, work as WorkFile).graces;
  const zero = (take: TakeRead): number =>
    Math.min(...take.whens.filter((when) => when.note !== null).map((when) => when.ms));
  const aligned = alignmentsOf(work);
  const takes = read.map((take, k): Take => ({
    id: take.id,
    version: take.version,
    preferred: k === preferred,
    aligned: aligned.get(take.id) ?? null,
    emulation: take.emulation,
    zero: zero(take),
    dates: datesOf(
      take.whens.flatMap((when) => {
        const date = when.note === null ? undefined : dated.get(when.note);
        return date === undefined ? [] : [{ date, ms: when.ms }];
      }),
    ),
    presses: take.whens
      .flatMap((when): PedalReading[] =>
        when.note === null && (when.kind === 'sustain' || when.kind === 'soft')
          ? [{ kind: when.kind, ms: when.ms, duration: when.duration, symbols: when.symbols }]
          : [],
      )
      .sort((a, b) => a.ms - b.ms),
  }));

  return {
    format: FORMAT,
    takes,
    notes: [
      ...written.map(({ id, date, pitch }) => layer(id, date, pitch)),
      ...graces.map((grace) => layer(grace.id, null, grace.pitch)),
    ],
    corrections,
  };
}

/** The rolls under those layers, which the edition gives (../edition.jsonld, parsed). */
export function rollsUnder({ mei, work }: Pick<Texts, 'mei' | 'work'>, edition: unknown): Rolls {
  const takes = readTakes(mei);
  if (takes.length === 0) throw new LayersError('the transcription has no take');
  return rollsOf(readEdition(edition), takes, takes[preferredAmong(takes, work)].version);
}

const isRecord = (value: unknown): value is object => typeof value === 'object' && value !== null;

/** A value over several lines: a list of records one to a line, a record's entries likewise, two levels deep. */
function lines(value: unknown, indent: string, depth: number): string {
  if (Array.isArray(value) && value.length > 0 && value.every(isRecord))
    return `[\n${value.map((entry) => `${indent} ${JSON.stringify(entry)}`).join(',\n')}\n${indent}]`;
  if (isRecord(value) && !Array.isArray(value) && depth < 2) {
    const entries = Object.entries(value).map(
      ([key, entry]) => `${indent} ${JSON.stringify(key)}:${lines(entry, `${indent} `, depth + 1)}`,
    );
    return `{\n${entries.join(',\n')}\n${indent}}`;
  }
  return JSON.stringify(value);
}

/**
 * A file's text: one line for each note, symbol, edit or call, so that a change to the
 * reconstruction or the edition shows in the file as the lines it changes.
 */
export const serialize = (file: Layers | Rolls): string => `${lines(file, '', 0)}\n`;

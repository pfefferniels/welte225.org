// What a score (MSM) says: its notes, as they are written, and its time signatures.
import {
  msmEntry,
  type MsmDatedRecord,
  type MsmEntryRecord,
  type MsmPartRecord,
  type MsmRecord,
} from 'espressivo';
import { number } from './parse.ts';
import type { Midi, Ticks } from './units.ts';

/** How a note is written: its letter, and its alteration in semitones. */
export interface Spelling {
  readonly letter: string;
  readonly alter: number;
}

export interface ScoreNote {
  /** Its `xml:id`; '' where it has none. */
  readonly id: string;
  readonly date: Ticks;
  readonly duration: Ticks;
  readonly pitch: Midi;
  /** Null where the score does not say. */
  readonly spelling: Spelling | null;
}

export interface TimeSignature {
  readonly date: Ticks;
  readonly numerator: number;
  readonly denominator: number;
}

const entriesOf = (dated: MsmDatedRecord | null, mapName: string): readonly MsmEntryRecord[] =>
  dated?.maps.find((map) => map.localName === mapName)?.entries ?? [];

function spellingOf({ pitchname, accidentals }: MsmEntryRecord): Spelling | null {
  const alter = Number(accidentals ?? NaN);
  return pitchname === null || !Number.isFinite(alter) ? null : { letter: pitchname, alter };
}

/** An entry of a score as a note; null for a rest, or a note without a date, length or pitch. */
function noteOf(entry: MsmEntryRecord): ScoreNote | null {
  const [date, duration, pitch] = [entry.date, entry.duration, entry.midiPitch].map(number);
  if (entry.localName !== 'note' || date === null || duration === null || pitch === null) return null;
  return { id: entry.xmlId ?? '', date, duration, pitch, spelling: spellingOf(entry) };
}

/** A part's notes, in the score's order. */
export const notesOf = (part: MsmPartRecord): ScoreNote[] =>
  entriesOf(part.dated, 'score').flatMap((entry) => noteOf(entry) ?? []);

/** The notes of every part, one part after another. */
export const scoreNotes = (msm: MsmRecord): ScoreNote[] => msm.parts.flatMap(notesOf);

/** The time signatures of the first environment that has any, by date. */
export function timeSignaturesOf(msm: MsmRecord): TimeSignature[] {
  const read = [msm.global, ...msm.parts].map((environment) =>
    entriesOf(environment?.dated ?? null, 'timeSignatureMap').flatMap((entry): TimeSignature[] => {
      const [date, numerator, denominator] = [entry.date, entry.numerator, entry.denominator].map(number);
      if (date === null || !numerator || !denominator) return [];
      return [{ date, numerator, denominator }];
    }),
  );
  return (read.find((signatures) => signatures.length > 0) ?? []).toSorted((a, b) => a.date - b.date);
}

/** The part with its score's entries as `change` makes them, in order of their dates. */
export function withScoreEntries(
  part: MsmPartRecord,
  change: (entries: readonly MsmEntryRecord[]) => readonly MsmEntryRecord[],
): MsmPartRecord {
  if (part.dated === null) return part;
  const dateOf = (entry: MsmEntryRecord): Ticks => number(entry.date) ?? 0;
  const maps = part.dated.maps.map((map) =>
    map.localName === 'score'
      ? { ...map, entries: change(map.entries).toSorted((a, b) => dateOf(a) - dateOf(b)) }
      : map,
  );
  return { ...part, dated: { ...part.dated, maps } };
}

/** The score with those of its notes that `keep` holds, and everything that is no note. */
export const withNotes = (msm: MsmRecord, keep: (note: ScoreNote) => boolean): MsmRecord => ({
  ...msm,
  parts: msm.parts.map((part) =>
    withScoreEntries(part, (entries) =>
      entries.filter((entry) => {
        const note = noteOf(entry);
        return note === null || keep(note);
      }),
    ),
  ),
});

/** A note as it is struck: enough to write it into a score, where it is not spelled. */
export type Strike = Omit<ScoreNote, 'spelling'>;

export const entryOf = ({ id, date, duration, pitch }: Strike): MsmEntryRecord =>
  msmEntry('note', { date, duration, midiPitch: pitch, xmlId: id === '' ? null : id });

/** The score with each note replaced by its `strikes`, those of a date from the lowest up. */
export const restruck = (msm: MsmRecord, strikes: (note: ScoreNote) => readonly Strike[]): MsmRecord => ({
  ...msm,
  parts: msm.parts.map((part) => {
    const struck = notesOf(part)
      .flatMap(strikes)
      .toSorted((a, b) => a.pitch - b.pitch)
      .map(entryOf);
    return withScoreEntries(part, (entries) => [
      ...entries.filter(({ localName }) => localName !== 'note'),
      ...struck,
    ]);
  }),
});

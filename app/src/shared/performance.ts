// A score as espressivo performs it: its notes and its pedals, with espressivo's strays put right.
import { perform, type MsmEntryRecord, type MsmPartRecord, type MsmRecord } from 'espressivo';
import { performanceOf, type Score } from './documents.ts';
import { groupBy } from './math.ts';
import { number } from './parse.ts';
import type { Midi, Ms, Ticks } from './units.ts';

/** A performed note. */
export interface Note {
  /** Its `xml:id` in the score; '' where it has none. */
  readonly id: string;
  readonly pitch: Midi;
  readonly date: Ticks;
  readonly duration: Ticks;
  readonly velocity: Midi;
  /** Whether an ornament moved, accented or made it. */
  readonly ornamented: boolean;
  readonly onMs: Ms;
  readonly endMs: Ms;
}

/** A move of a controller: its value from a moment on. */
export interface ControlPoint {
  readonly date: Ticks;
  readonly ms: Ms;
  readonly value: Midi;
}

export interface Performance {
  /** Every part's, one part after another. */
  readonly notes: readonly Note[];
  /** The pedals' moves, in order; none where the MPM moves none. */
  readonly sustain: readonly ControlPoint[];
  readonly soft: readonly ControlPoint[];
}

/** What an ornament leaves on a note it moved, accented or made. */
const ORNAMENT_MARKS = [
  'ornamentDynamics',
  'ornamentDateOffset',
  'ornamentDuration',
  'ornamentNoteoffShift',
  'ornamentMillisecondsDateOffset',
  'ornamentMillisecondsDuration',
  'ornamentMillisecondsFromendOffset',
  'ornamentCarved',
  'ornamentGenerated',
  'ornamentRef',
  'ornamentSource',
  'ornamentSlot',
  'ornamentPass',
  'ornamentAnchor',
] as const satisfies readonly (keyof MsmEntryRecord)[];

const mapOf = (part: MsmPartRecord | undefined, name: string): readonly MsmEntryRecord[] =>
  part?.dated?.maps.find((map) => map.localName === name)?.entries ?? [];

/** A performed entry as a note, what the performance leaves unsaid as the MIDI export has it. */
function noteOf(entry: MsmEntryRecord): Note[] {
  const [date, duration, pitch] = [entry.date, entry.duration, entry.midiPitch].map(number);
  if (entry.localName !== 'note' || date === null || duration === null || pitch === null) return [];
  const onMs = number(entry.millisecondsDate) ?? date;
  return [
    {
      id: entry.id ?? entry.xmlId ?? '',
      pitch,
      date,
      duration,
      velocity: number(entry.velocity) ?? 100,
      ornamented: ORNAMENT_MARKS.some((mark) => entry[mark] !== null),
      onMs,
      endMs: number(entry.millisecondsDateEnd) ?? onMs + duration,
    },
  ];
}

function pointOf(entry: MsmEntryRecord): ControlPoint[] {
  const [date, value] = [entry.date, entry.value].map(number);
  if (date === null || value === null) return [];
  return [{ date, ms: number(entry.millisecondsDate) ?? date, value }];
}

/** A score performed; its MPM's ornaments expanded into the notes they play unless told otherwise. */
export const performScore = (
  { msm, mpm }: Score,
  options: { readonly expandOrnaments?: boolean } = {},
): MsmRecord => perform(performanceOf(mpm).performance, msm, options);

/** The volume's moves in a performed score, which render the dynamics within notes. */
export const volumeOf = (performed: MsmRecord): ControlPoint[] =>
  mapOf(performed.parts.at(0), 'channelVolumeMap').flatMap(pointOf);

/** The notes and the pedals of a performed score. */
export function readPerformance(performed: MsmRecord): Performance {
  // espressivo writes the global moves into every part alike
  const moves = mapOf(performed.parts.at(0), 'positionMap');
  const pedal = (name: string): ControlPoint[] =>
    moves.filter(({ controller }) => controller === name).flatMap(pointOf);
  return {
    notes: performed.parts.flatMap((part) => mapOf(part, 'score').flatMap(noteOf)),
    sustain: pedal('sustain'),
    soft: pedal('soft'),
  };
}

/** How long a note is given that ends before it starts. */
const FALLBACK_LENGTH: Ms = 1793;
/** A note this far from its chord's median onset is a stray; or this far, where its onset is its tick. */
const STRAY_MS: Ms = 10000;
const STRAY_AT_TICK_MS: Ms = 1000;

/** A chord with its strays back at its head, as far before its first note as that before the second. */
function gathered(chord: readonly Note[]): readonly Note[] {
  const onsets = chord.map((note) => note.onMs).toSorted((a, b) => a - b);
  const median = onsets[onsets.length >> 1];
  const isStray = (note: Note): boolean => {
    const off = Math.abs(note.onMs - median);
    return off > STRAY_MS || (off > STRAY_AT_TICK_MS && Math.abs(note.onMs - note.date) < 1e-6);
  };
  const strays = new Set(chord.filter(isStray));
  if (strays.size === 0) return chord;
  // the median is never a stray
  const [first, second] = chord
    .filter((note) => !strays.has(note))
    .map((note) => note.onMs)
    .toSorted((a, b) => a - b) as [Ms, Ms?];
  const gap = second === undefined ? 50 : Math.max(20, second - first);
  const onMs = Math.max(0, first - gap);
  return chord.map((note) => (strays.has(note) ? { ...note, onMs } : note));
}

/**
 * The notes with espressivo's strays put right: a note seconds away from its chord is put back at the
 * chord's head, one that ends before it starts is given a length.
 */
// [knowledge] Strongly exaggerated (from about ×1.8), espressivo leaves a few arpeggiated notes at
// their tick value in ms, or seconds away, or ending before their onset. Reported to
// espressivo#28.
export function repaired(notes: readonly Note[]): readonly Note[] {
  const inPlace = new Map(
    [...groupBy(notes, (note) => note.date).values()].flatMap((chord) => {
      const put = gathered(chord);
      return chord.map((note, k) => [note, put[k]] as const);
    }),
  );
  return notes.map((note) => {
    const put = inPlace.get(note) ?? note;
    return put.endMs > put.onMs ? put : { ...put, endMs: put.onMs + FALLBACK_LENGTH };
  });
}

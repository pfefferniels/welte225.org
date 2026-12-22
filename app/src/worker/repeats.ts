// The piece and the reductions struck again on a grid, the MPM that rolls the chords struck again,
// how the strikes of a note sound as one key, and the melody the voice sings: the piece's top voice.
import {
  filterMap,
  mpmNode,
  ORNAMENTATION_MAP,
  ORNAMENTATION_STYLE,
  ornamentDefinitionOf,
  ornamentScaleOf,
  pairwise,
  type InstructionRecord,
  type MpmRecord,
  type MsmRecord,
  type OrnamentDefinition,
  type OrnamentDefRecord,
  type OrnamentRecord,
} from 'espressivo';
import { performanceOf, withDefs, withEntries, type Score } from '../shared/documents.ts';
import { fixed, groupBy } from '../shared/math.ts';
import { number } from '../shared/parse.ts';
import type { Note } from '../shared/performance.ts';
import { restruck, scoreNotes, withNotes, type ScoreNote } from '../shared/score.ts';
import type { Ms, Ticks } from '../shared/units.ts';
import type { Reduction, ReductionEvent } from '../reduction/types.ts';
import { isGrace } from './harmonies.ts';

/** A strike of a note struck again: the note's id, and which strike of it this is, 0 the first. */
export interface StrikeId {
  readonly id: string;
  readonly k: number;
}

const idOf = ({ id, k }: StrikeId): string => (k === 0 ? id : `${id}-r${k}`);

/** Which strike of which note an id of a score struck again is of (`gridRepeat`). */
export function strikeOf(id: string): StrikeId {
  const again = /^(.*)-r(\d+)$/.exec(id);
  return again ? { id: again[1], k: Number(again[2]) } : { id, k: 0 };
}

/** `from`, then every multiple of `unit` after it before `end`. */
function gridFrom(from: Ticks, end: Ticks, unit: Ticks): Ticks[] {
  const first = (Math.floor(from / unit) + 1) * unit;
  const count = Math.max(0, Math.ceil((end - first) / unit));
  return [from, ...Array.from({ length: count }, (_, k) => first + k * unit)];
}

/**
 * A score with every note struck again on the grid of `unit` while it sounds. Grace notes, notes no
 * longer than `unit` and notes whose id `only` turns down stay as they are. The first strike keeps
 * the note's id and its whole length; the others are `<id>-r<k>`, each lasting to the next or to the
 * note's end. Performed, `strikesInOrder` lets each strike sound only until the next.
 */
// [knowledge] The first strike keeps the whole length so that what the MPM does to the note as a
// whole, an articulation above all, is done to the note and not to a sixteenth of it.
export const gridRepeat = (
  msm: MsmRecord,
  unit: Ticks,
  only: (id: string) => boolean = () => true,
): MsmRecord =>
  restruck(msm, (note) => {
    if (isGrace(note) || note.duration <= unit || !only(note.id)) return [note];
    const { id, date, duration, pitch } = note;
    const end = date + duration;
    return gridFrom(date, end, unit).map((at, k, dates) => ({
      id: idOf({ id, k }),
      date: at,
      duration: k === 0 ? duration : (dates.at(k + 1) ?? end) - at,
      pitch,
    }));
  });

/**
 * The least time a strike sounds before the next strike of its key, or before its note ends:
 * faster than this a key is not struck again but trembles.
 */
export const SHORTEST_STRIKE: Ms = 60;

/** When a strike is pressed and let go. */
type Pressed = Pick<Note, 'onMs' | 'endMs'>;

/** A performed note, and what it is played as; null where it is left out. */
type Replaced = readonly [note: Note, by: Note | null];

/**
 * The strikes of a note, in order, each pressed at its `onMs` and held up to the next, the last to
 * `end`; those left out that sound too short.
 */
function pressedInTurn(strikes: readonly { readonly note: Note; readonly onMs: Ms }[], end: Ms): Replaced[] {
  const kept: { readonly note: Note; readonly onMs: Ms }[] = [];
  for (const strike of strikes) {
    const before = kept.at(-1);
    if (!before || Math.min(strike.onMs - before.onMs, end - strike.onMs) >= SHORTEST_STRIKE)
      kept.push(strike);
  }
  const pressed = new Map(
    kept.map(({ note, onMs }, i) => [note, { ...note, onMs, endMs: kept.at(i + 1)?.onMs ?? end }]),
  );
  return strikes.map(({ note }) => [note, pressed.get(note) ?? null]);
}

/**
 * The performed strikes of each note struck again (`gridRepeat`) as one key pressed again and again,
 * among the other notes, in their order: each sounds until the next is pressed, the last until its
 * first strike ends, which is performed as long as the whole note. A strike closer than
 * `SHORTEST_STRIKE` to the one before it, or to its note's end, is left out.
 *
 * Given when the first strikes come without the MPM's ornaments (`unornamented`, by id), the strikes
 * again follow a first strike that an ornament moves: they divide what is left of the note as they
 * divided all of it. A strike whose key another note strikes at its date stays with that.
 */
export function strikesInOrder(
  notes: readonly Note[],
  unornamented: ReadonlyMap<string, Pressed> = new Map(),
): readonly Note[] {
  const keyOf = ({ pitch, date }: Note): string => `${pitch} ${date}`;
  const struckAt = groupBy(notes, keyOf);
  const isDoubled = (note: Note): boolean => (struckAt.get(keyOf(note)) ?? []).length > 1;
  const inTurn = (strikes: readonly Note[]): Replaced[] => {
    const again = strikes
      .filter((note) => strikeOf(note.id).k > 0)
      .toSorted((a, b) => strikeOf(a.id).k - strikeOf(b.id).k);
    const first = strikes.find((note) => strikeOf(note.id).k === 0);
    if (!first || again.length === 0) return strikes.map((note) => [note, note]);
    const plain = unornamented.get(first.id);
    const isMoved = (note: Note): boolean =>
      plain !== undefined && plain.endMs > plain.onMs && !isDoubled(note);
    const placed = again.map((note) => ({
      note,
      onMs: plain && isMoved(note) ? following(note.onMs, plain, first) : note.onMs,
    }));
    return pressedInTurn([{ note: first, onMs: first.onMs }, ...placed], first.endMs);
  };
  const replaced = new Map([...groupBy(notes, (note) => strikeOf(note.id).id).values()].flatMap(inTurn));
  return filterMap(notes, (note) => replaced.get(note) ?? null);
}

/** A moment of a note that lasts as `from`, where that note lasts as `to`. */
const following = (ms: Ms, from: Pressed, to: Pressed): Ms =>
  to.onMs + (ms - from.onMs) * ((to.endMs - to.onMs) / (from.endMs - from.onMs));

/** Whether an entry of a map is an ornament. */
const isOrnament = (entry: InstructionRecord): entry is OrnamentRecord => entry.kind === 'ornament';

/**
 * The first strikes of a score's notes struck again (`gridRepeat`) alone, to be performed without the
 * MPM's ornaments: when they come unmoved by a roll or a grace note (`strikesInOrder`). Null where no
 * note is struck again.
 */
export function firstStrikes({ msm, mpm }: Score): Score | null {
  const struck = new Set(
    scoreNotes(msm)
      .map((note) => strikeOf(note.id))
      .flatMap(({ id, k }) => (k > 0 ? [id] : [])),
  );
  if (struck.size === 0) return null;
  return {
    msm: withNotes(msm, (note) => struck.has(note.id)),
    mpm: withEntries(mpm, ORNAMENTATION_MAP, (entries) => entries.filter((entry) => !isOrnament(entry))),
  };
}

/** A chord's roll: the spread over its notes, and the velocities it adds to them. */
interface Roll {
  /** Where the spread begins, from the chord's date, and how long it is. */
  readonly offset: Ticks;
  readonly length: Ticks;
  readonly intensity: number;
  readonly noteOffShift: string;
  /** The velocity added to the first and to the last note. */
  readonly from: number;
  readonly to: number;
}

type RollAt = Roll & { readonly date: Ticks };

/** The roll an ornament of this `scale` makes. Precondition: its frame is in ticks. */
function rollOf({ spread, gradient }: OrnamentDefinition, scale: number): Roll {
  const frame = spread?.frame;
  const [offset, length] =
    frame === undefined
      ? [0, 0]
      : frame.format === 'v2'
        ? [frame.start, frame.length]
        : [frame.offset.value, frame.length.value];
  return {
    offset,
    length,
    intensity: spread?.intensity ?? 1,
    noteOffShift: spread?.noteOffShift ?? 'false',
    from: (gradient?.from ?? 0) * scale,
    to: (gradient?.to ?? 0) * scale,
  };
}

/** The rolls of the MPM's chords, by date; a grace note's ornament, which names its note, is none. */
function rollsOf(mpm: MpmRecord): RollAt[] {
  const { maps, styleCollections } = performanceOf(mpm).global;
  const defs = new Map(
    (styleCollections.get(ORNAMENTATION_STYLE)?.styleDefs ?? [])
      .flatMap((style) => style.defs)
      .flatMap((def) => (def.kind === 'ornamentDef' && def.name !== null ? [[def.name, def] as const] : [])),
  );
  return (maps.get(ORNAMENTATION_MAP)?.entries ?? [])
    .filter(isOrnament)
    .filter((ornament) => ornament.noteid === null)
    .flatMap((ornament): RollAt[] => {
      const def = typeof ornament.nameRef === 'string' ? defs.get(ornament.nameRef) : undefined;
      const definition = def && ornamentDefinitionOf(def);
      const date = number(ornament.date);
      if (!definition || (!definition.spread && !definition.gradient) || date === null) return [];
      return [{ date, ...rollOf(definition, ornamentScaleOf(ornament)) }];
    })
    .toSorted((a, b) => a.date - b.date);
}

/** The roll `t` of the way from one to another. */
function morphed(a: Roll, b: Roll, t: number): Roll {
  const at = (of: (roll: Roll) => number): number => fixed(of(a) + (of(b) - of(a)) * t, 4);
  return {
    offset: at((roll) => roll.offset),
    length: at((roll) => roll.length),
    intensity: at((roll) => roll.intensity),
    noteOffShift: (t < 0.5 ? a : b).noteOffShift,
    from: at((roll) => roll.from),
    to: at((roll) => roll.to),
  };
}

/** The roll at a date between the chords rolled (`rolls`, by date); null before the first, or on one. */
function rollAt(rolls: readonly RollAt[], date: Ticks): Roll | null {
  const before = rolls.findLast((roll) => roll.date < date);
  if (!before || rolls.some((roll) => roll.date === date)) return null;
  const after = rolls.find((roll) => roll.date > date) ?? before;
  const t = after === before ? 0 : (date - before.date) / (after.date - before.date);
  return morphed(before, after, t);
}

const definitionOf = (name: string, roll: Roll): OrnamentDefRecord =>
  mpmNode('ornamentDef', {
    name,
    dynamicsGradients: [mpmNode('dynamicsGradient', { transitionFrom: roll.from, transitionTo: roll.to })],
    temporalSpreads: [
      mpmNode('temporalSpread', {
        frameOffset: { value: roll.offset, suffix: 'ticks' },
        frameLength: { value: roll.length, suffix: 'ticks' },
        intensity: roll.intensity,
        noteoffShift: roll.noteOffShift,
      }),
    ],
  });

const byPitch = (a: ScoreNote, b: ScoreNote): number => a.pitch - b.pitch || (a.id < b.id ? -1 : 1);

/** The entries of a map in order of their dates, those of a date in the order given. */
export const byDate = (entries: readonly InstructionRecord[]): InstructionRecord[] =>
  entries.toSorted((a, b) => (number(a.date) ?? 0) - (number(b.date) ?? 0));

/**
 * The MPM for a piece struck again (`gridRepeat`): at every date where two or more notes are struck
 * again and the MPM rolls nothing, a roll of those strikes in ascending pitch, morphed between the
 * chords rolled before and after by how far it stands from each; after the last chord rolled, that
 * chord's roll. A note struck there for the first time is not rolled with them.
 */
// [knowledge] The strikes are named, not "ascending pitch": that rolls every note at the date, and
// where a part has none there, espressivo takes that part's next note into the roll.
export function repeatedMpm(mpm: MpmRecord, msm: MsmRecord): MpmRecord {
  const rolls = rollsOf(mpm);
  const again = groupBy(
    scoreNotes(msm).filter((note) => strikeOf(note.id).k > 0),
    (note) => note.date,
  );
  const made = [...again]
    .filter(([, notes]) => notes.length >= 2)
    .toSorted(([a], [b]) => a - b)
    .flatMap(([date, notes]) => {
      const roll = rollAt(rolls, date);
      if (!roll) return [];
      const name = `def_morph_${date}`;
      const ornament = mpmNode('ornament', {
        date,
        nameRef: name,
        scale: 1,
        noteOrder: notes.toSorted(byPitch).map((note) => note.id),
        id: `morph_${date}`,
      });
      return [{ definition: definitionOf(name, roll), ornament }];
    });
  return withEntries(
    withDefs(
      mpm,
      ORNAMENTATION_STYLE,
      made.map(({ definition }) => definition),
    ),
    ORNAMENTATION_MAP,
    (entries) => byDate([...entries, ...made.map(({ ornament }) => ornament)]),
  );
}

/**
 * The ids of the piece's top voice in a transcription (MEI): the notes of the right hand's upper
 * layer (staff 1, layer 1), chords and grace notes among them.
 */
export function topVoiceIds(mei: string): string[] {
  const ids: string[] = [];
  for (const staff of mei.matchAll(/<staff\b[^>]*\bn="1"[^>]*>([\s\S]*?)<\/staff>/g))
    for (const layer of staff[1].matchAll(/<layer\b[^>]*\bn="1"[^>]*>([\s\S]*?)<\/layer>/g))
      for (const note of layer[1].matchAll(/<note\b[^>]*\bxml:id="([^"]+)"/g)) ids.push(note[1]);
  return ids;
}

/** A score's id without the mark of a repeat written out (the MSM's `-rend2`). */
export const written = (id: string): string => id.replace(/-rend2$/, '');

/**
 * The melody as a line to sing: the piece's top voice (`top`, its ids), the highest note of a chord;
 * each note held up to the next, which follows the note itself; a rest wherever the melody has one;
 * moved by `octaves`.
 */
export function melodyLine(
  msm: MsmRecord,
  top: ReadonlySet<string>,
  bars: Reduction['bars'],
  octaves: number,
): Reduction {
  const chords = groupBy(
    scoreNotes(msm).filter((note) => top.has(written(note.id))),
    (note) => note.date,
  );
  const line = [...chords.values()]
    .map((chord) => chord.reduce((highest, note) => (note.pitch > highest.pitch ? note : highest)))
    .toSorted((a, b) => a.date - b.date);
  const sung = ({ id, pitch, date }: ScoreNote, end: Ticks): ReductionEvent => ({
    kind: 'note',
    id,
    ref: id,
    pitch: pitch + 12 * octaves,
    start: date,
    end,
    pedal: false,
  });
  const endOf = (note: ScoreNote): Ticks => note.date + note.duration;
  const held = pairwise(line).flatMap(([note, next]): ReductionEvent[] => {
    const end = Math.min(endOf(note), next.date);
    return [
      sung(note, end),
      ...(end < next.date ? [{ kind: 'rest', start: end, end: next.date } as const] : []),
    ];
  });
  return { events: [...held, ...line.slice(-1).map((note) => sung(note, endOf(note)))], bars };
}

// What the page says at the fader's two stops after the piece, in its focus line and beside a note
// that is pointed at: of the corrections, what they come to and what was done to one note; of the
// takes' readings, how far they agree and how each reads one note. Every call named opens in MPM
// Desk, every hole on the site.
import { instructionIri } from '../shared/instructions.ts';
import { correctionsSaid, readingsSaid } from './base.ts';
import type { Difference, LayerNote, Layers, Reach, Reading, Rolls } from './layers/types.ts';
import { where, type Bar } from './piece.ts';
import type { Said } from './said.ts';
import { nameOf } from './staff.ts';
import type { RollNote } from './types.ts';

const CALL = 'Open this call in MPM Desk';
const HOLE = 'Open this hole of the roll';
/** A symbol of the edition, as the site names it: by the first eight of its id. */
export const symbolIri = (symbol: string): string =>
  `https://welte225.org/${symbol.replace(/^(symbol_[0-9a-f]{8}).*$/, '$1')}`;

const figure = (value: number): string => String(Math.round(value * 10) / 10);
const signed = (value: number): string => (value < 0 ? `−${figure(-value)}` : `+${figure(value)}`);
const pointsOf = (points: readonly (readonly [number, number])[]): string =>
  points.map(([from, to]) => `${from} → ${to}`).join(', ');
const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

/** The takes' names: the sigla of the versions they emulate where the rolls are read, else by which is preferred. */
export function takeNames(layers: Layers, rolls: Pick<Rolls, 'versions'> | null): string[] {
  return layers.takes.map(
    (take) =>
      rolls?.versions.find(({ id }) => id === take.version)?.siglum ??
      (take.preferred ? 'the preferred take' : 'the other take'),
  );
}

const reachOf = (reach: Reach, bars: readonly Bar[]): string =>
  reach.kind === 'named'
    ? `${plural(reach.ids.length, 'note')} named`
    : reach.kind === 'piece'
      ? 'the whole piece'
      : reach.from === reach.to
        ? where(bars, reach.from)
        : `${where(bars, reach.from)} to ${where(bars, reach.to)}`;

/** What the corrections come to. */
export function correctionsIdle(layers: Layers): Said {
  const { mappings, shifts, shifted } = correctionsSaid(layers);
  const mapped =
    mappings.length > 0
      ? `every loudness mapped (${mappings.map((m) => pointsOf(m.points)).join('; ')})`
      : 'no loudness mapped';
  return {
    said: '',
    where: `The roll as it was read and corrected: ${mapped}, ${plural(shifted, 'note')} shifted in ${plural(shifts, 'place')}.`,
    links: [
      ...mappings.map(({ call }) => ({ label: 'The mapping', href: instructionIri(call), title: CALL })),
      ...(layers.corrections.choice
        ? [{ label: 'The choice of take', href: instructionIri(layers.corrections.choice.call), title: CALL }]
        : []),
    ],
    tip: [],
  };
}

const placeOf = (note: RollNote, bars: readonly Bar[]): string =>
  `${where(bars, note.date)}, ${note.part === 1 ? 'right hand' : 'left hand'}`;

/** What was done to one note. */
export function correctedNote(note: RollNote, layer: LayerNote, layers: Layers, bars: readonly Bar[]): Said {
  const { velocity } = layer;
  const { mappings, shifts } = layers.corrections;
  const its = shifts.filter(({ call }) => layer.calls.includes(call));
  if (!velocity) return { said: nameOf(note), where: placeOf(note, bars), links: [], tip: [] };
  const through = its.reduce((sum, { change }) => sum + change, 0);
  const shifted =
    its.length > 0 ? `shifted by ${signed(through)} to ${figure(velocity.corrected)}` : 'not shifted';
  return {
    said: nameOf(note),
    where: `${placeOf(note, bars)}: read at velocity ${figure(velocity.read)}, mapped to ${figure(velocity.mapped)}, ${shifted}.`,
    links: [
      ...mappings
        .filter(({ call }) => layer.calls.includes(call))
        .map(({ call, points }) => ({
          label: `Mapping ${pointsOf(points)}`,
          href: instructionIri(call),
          title: CALL,
        })),
      ...its.map(({ call, change, reach }) => ({
        label: `Shift ${signed(change)} (${reachOf(reach, bars)})`,
        href: instructionIri(call),
        title: CALL,
      })),
    ],
    tip: [
      ['read', `velocity ${figure(velocity.read)}`],
      ['mapped', `to ${figure(velocity.mapped)}`],
      ['shifted', its.length > 0 ? `by ${signed(through)}, to ${figure(velocity.corrected)}` : 'not at all'],
    ],
  };
}

const IN: Readonly<Record<Difference, string>> = {
  velocity: 'how loud',
  hole: 'the hole read',
  onset: 'when it is struck',
  duration: 'how long it is held',
};

/** The same in a word, for counting them in a line. */
const COUNTED: Readonly<Record<Difference, string>> = {
  velocity: 'loudness',
  hole: 'hole',
  onset: 'onset',
  duration: 'length',
};

/** How far the takes agree: said shortly, for the line has to hold it on a narrow window too. */
export function readingsIdle(layers: Layers, names: readonly string[]): Said {
  const { played, agree, differ, in: differs, unplayed } = readingsSaid(layers);
  const how = (Object.keys(COUNTED) as Difference[])
    .filter((difference) => differs[difference] > 0)
    .map((difference) => `${COUNTED[difference]} ${differs[difference]}`)
    .join(', ');
  const none = unplayed > 0 ? `; ${unplayed} the roll does not play` : '';
  const takes = names.join(' and ');
  return {
    said: '',
    where: `${takes.charAt(0).toUpperCase()}${takes.slice(1)} read ${plural(played, 'note')}: ${agree} alike, ${differ} otherwise (${how})${none}.`,
    links: layers.corrections.choice
      ? [{ label: 'The choice of take', href: instructionIri(layers.corrections.choice.call), title: CALL }]
      : [],
    tip: [],
  };
}

/** How each take reads one note. */
export function readNote(
  note: RollNote,
  layer: LayerNote,
  names: readonly string[],
  bars: readonly Bar[],
): Said {
  const read = layer.readings.flatMap((reading, take) => (reading ? [{ reading, take }] : []));
  // where the takes read a note alike, none of the readings is set aside: the base text has them all
  const alike = read.length > 1 && layer.differs.length === 0;
  const standing = (take: number): string =>
    read.length < 2 ? 'alone' : take === layer.base ? 'taken' : 'set aside';
  const heard = ({ velocity, duration }: Reading): string =>
    `velocity ${figure(velocity)}, ${Math.round(duration)} ms long`;
  const each = read
    .map(
      ({ reading, take }) => `${names[take]} reads velocity ${figure(reading.velocity)} (${standing(take)})`,
    )
    .join(', ');
  const differ =
    layer.differs.length > 0
      ? ` They differ in ${layer.differs.map((difference) => IN[difference]).join(' and in ')}.`
      : '';
  const takes = read.map(({ take }) => names[take]).join(' and ');
  return {
    said: nameOf(note),
    where: alike
      ? `${placeOf(note, bars)}: ${takes} read it alike, ${heard(read[0].reading)}.`
      : `${placeOf(note, bars)}: ${each}.${differ}`,
    links: read
      .filter(
        ({ reading }, k) =>
          reading.symbol !== '' && read.findIndex((other) => other.reading.symbol === reading.symbol) === k,
      )
      .map(({ reading, take }) => ({
        label: layer.differs.includes('hole') ? `The hole ${names[take]} reads` : 'Its hole',
        href: symbolIri(reading.symbol),
        title: HOLE,
      })),
    tip: read.map(({ reading, take }, k) => [
      names[take],
      alike ? (k === 0 ? heard(reading) : 'the same') : `${heard(reading)} · ${standing(take)}`,
    ]),
  };
}

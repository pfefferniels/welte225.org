// What is said at the Corrections and Base Text stops: what the corrections come to and what was done
// to a note; how far the takes' readings agree and how each reads a note. A call's button opens MPM
// Desk at it, a hole's opens the hole on the site.
import type { Ticks } from '../shared/units.ts';
import { correctionsSaid, readingsSaid } from './base.ts';
import type { Difference, LayerNote, Layers, Reach, Reading, Rolls } from './layers/types.ts';
import { where, type Bar } from './piece.ts';
import { callButton, CORRECTIONS_ROW, handOf, plural, type Button, type Said } from './said.ts';
import { nameOf, type Spelled } from './staff.ts';
import type { RollNote } from './types.ts';

/** A symbol of the edition's address on the site: its id up to the first eight digits of its UUID. */
export const symbolIri = (symbol: string): string =>
  `https://welte225.org/${symbol.replace(/^((?:symbol_)?[0-9a-f]{8}).*$/, '$1')}`;
/** The button of a hole of the roll, opening it on the site. */
const holeButton = (label: string, symbol: string): Button => ({
  under: '',
  label,
  href: symbolIri(symbol),
  title: `${symbolIri(symbol)}: open this hole of the roll`,
});
const CHOICE = 'The choice of take';

const figure = (value: number): string => String(Math.round(value * 10) / 10);
const signed = (value: number): string => (value < 0 ? `−${figure(-value)}` : `+${figure(value)}`);
const pointsOf = (points: readonly (readonly [number, number])[]): string =>
  points.map(([from, to]) => `${from} → ${to}`).join(', ');

/**
 * The takes' names: the sigla of the versions they emulate, once the rolls are read; else which is
 * preferred.
 */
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
    buttons: [
      ...mappings.map(({ call }) => callButton('', 'The mapping', call)),
      ...(layers.corrections.choice ? [callButton('', CHOICE, layers.corrections.choice.call)] : []),
    ],
    tip: [],
  };
}

/** A note's name and where it is. */
export interface Named {
  readonly name: string;
  readonly place: string;
}

export const named = (note: RollNote, bars: readonly Bar[]): Named => ({
  name: nameOf(note),
  place: `${where(bars, note.date)}, ${handOf(note.part)}`,
});
/** A grace note, which the score gives no date: where it is played. */
export const namedGrace = (grace: Spelled, date: Ticks, bars: readonly Bar[]): Named => ({
  name: nameOf(grace),
  place: `${where(bars, date)}, a grace note`,
});

/**
 * What was done to a note. A shift's button has the call's label where the page has one
 * (`labelOf`), and says its reach in its title.
 */
export function correctedNote(
  { name, place }: Named,
  layer: LayerNote,
  layers: Layers,
  bars: readonly Bar[],
  labelOf: (call: string) => string | undefined = () => undefined,
): Said {
  const { velocity } = layer;
  const { mappings, shifts } = layers.corrections;
  const its = shifts.filter(({ call }) => layer.calls.includes(call));
  if (!velocity) return { said: name, where: place, buttons: [], tip: [] };
  // a grace note is none of the notes the corrections name
  if (layer.calls.length === 0)
    return {
      said: name,
      at: place,
      where: `${place}: read at velocity ${figure(velocity.read)}. No correction names it, the score giving it no date; it is drawn on the mapping’s scale.`,
      buttons: [],
      tip: [
        ['read', `velocity ${figure(velocity.read)}`],
        ['corrected', 'not at all: no correction names it'],
      ],
    };
  const through = its.reduce((sum, { change }) => sum + change, 0);
  const shifted =
    its.length > 0 ? `shifted by ${signed(through)} to ${figure(velocity.corrected)}` : 'not shifted';
  return {
    said: name,
    at: place,
    where: `${place}: read at velocity ${figure(velocity.read)}, mapped to ${figure(velocity.mapped)}, ${shifted}.`,
    buttons: [
      ...mappings
        .filter(({ call }) => layer.calls.includes(call))
        .map(({ call, points }) => callButton(CORRECTIONS_ROW, `Mapping ${pointsOf(points)}`, call)),
      ...its.map(({ call, change, reach }) =>
        callButton(
          CORRECTIONS_ROW,
          labelOf(call) ?? `Velocity ${signed(change)}`,
          call,
          reachOf(reach, bars),
        ),
      ),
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

/** The same in a word, for counting them. */
const COUNTED: Readonly<Record<Difference, string>> = {
  velocity: 'loudness',
  hole: 'hole',
  onset: 'onset',
  duration: 'length',
};

/** How far the takes agree, shortly: the panel has to hold it on a narrow window too. */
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
    buttons: layers.corrections.choice ? [callButton('', CHOICE, layers.corrections.choice.call)] : [],
    tip: [],
  };
}

/** How each take reads one note. */
export function readNote({ name, place }: Named, layer: LayerNote, names: readonly string[]): Said {
  const read = layer.readings.flatMap((reading, take) => (reading ? [{ reading, take }] : []));
  // where the takes read a note alike, none of the readings is set aside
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
    said: name,
    at: place,
    where: alike
      ? `${place}: ${takes} read it alike, ${heard(read[0].reading)}.`
      : `${place}: ${each}.${differ}`,
    buttons: read
      .filter(
        ({ reading }, k) =>
          reading.symbol !== '' && read.findIndex((other) => other.reading.symbol === reading.symbol) === k,
      )
      .map(({ reading, take }) =>
        holeButton(
          layer.differs.includes('hole') ? `The hole ${names[take]} reads` : 'Its hole',
          reading.symbol,
        ),
      ),
    tip: read.map(({ reading, take }, k) => [
      names[take],
      alike ? (k === 0 ? heard(reading) : 'the same') : `${heard(reading)} · ${standing(take)}`,
    ]),
  };
}

/**
 * A note of the score that no take plays: the score writes its key twice at one place, in two
 * voices, and the roll's one hole for it is read as the other note (`twin`).
 */
export function unplayedNote({ name, place }: Named, twin: Named | null): Said {
  return {
    said: name,
    at: place,
    where: twin
      ? `${place}: no take plays it. The score writes this key twice here, in two voices; the roll has one hole for it, which the takes read as the other (${twin.place}).`
      : `${place}: no take plays it, and the roll has no hole that is read as it.`,
    buttons: [],
    tip: [['played', twin ? 'by no take: its key sounds as the other voice’s note' : 'by no take']],
  };
}

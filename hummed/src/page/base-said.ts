// What is said at the corrections', Base Text and Emulation stops: what a correction comes to, what
// was done to a note and what a shift did, and which version of a shift's stretch is heard; which
// take the base text follows; how far the takes' emulations agree, and how each reads a note. A
// correction's text, where it has one, heads what is said of it. A call's button opens MPM Desk at
// it, a hole's opens the hole on the site.
import type { Ticks } from '../shared/units.ts';
import type { Version } from './audition.ts';
import { correctionSaid, readingsSaid, type ShiftedNote } from './base.ts';
import { clamp } from './geometry.ts';
import type { Difference, LayerNote, Layers, Reach, Reading, Rolls, Shift } from './layers/types.ts';
import { where, type Bar } from './piece.ts';
import type { Remark } from './remarks.ts';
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

/** A correction's text, by its call, where it has one. */
export type TextOf = (call: string) => Remark | undefined;
const untold: TextOf = () => undefined;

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

/** Whether the reconstruction maps every note's loudness, which every shift is made after. */
const afterMapping = ({ corrections }: Layers): boolean =>
  corrections.mappings.some(({ reach }) => reach.kind === 'piece');

/** The most shifts a correction's stop has a button for each of; for more, their hulls have them. */
const BUTTONED = 3;

/**
 * What a correction comes to at its stop (its step's `calls`), headed by its text: every loudness
 * mapped, or so many notes shifted (after the mapping, where the reconstruction has one), by how
 * much, and for a few shifts where. At
 * the first of them (`first`), every modification is made. A shift's button has the call's label where
 * the page has one (`labelOf`).
 */
export function correctionIdle(
  layers: Layers,
  calls: readonly string[],
  {
    bars = [],
    first = false,
    textOf = untold,
    labelOf = () => undefined,
  }: {
    readonly bars?: readonly Bar[];
    readonly first?: boolean;
    readonly textOf?: TextOf;
    readonly labelOf?: (call: string) => string | undefined;
  } = {},
): Said {
  const { mappings, shifts, shifted, changes, from, to } = correctionSaid(layers, calls);
  const text = calls.map(textOf).find((one) => one !== undefined);
  const its = layers.corrections.shifts.filter(({ call }) => calls.includes(call));
  const by =
    changes.length === 0
      ? ''
      : changes.length === 1
        ? ` by ${signed(changes[0])}`
        : ` by ${signed(changes.at(-1) ?? 0)} to ${signed(changes[0])}`;
  const place =
    its.length <= BUTTONED && from !== null && to !== null && bars.length > 0
      ? ` (${from === to ? where(bars, from) : `${where(bars, from)} to ${where(bars, to)}`})`
      : '';
  const done =
    mappings.length > 0
      ? `Every loudness mapped (${mappings.map((m) => pointsOf(m.points)).join('; ')}), before any shift.`
      : `${plural(shifted, 'note')} shifted${shifts > 1 ? ` in ${plural(shifts, 'place')}` : ''}${afterMapping(layers) ? ' after the mapping,' : ''}${by}${place}.`;
  return {
    said: text?.text ?? '',
    draft: text?.draft === true,
    where: first
      ? `${done} With it every modification is made: the roll as the performance is fitted to it.`
      : done,
    buttons: [
      ...mappings.map(({ call }) => callButton('', 'The mapping', call)),
      ...(its.length <= BUTTONED
        ? its.map(({ call, change, reach }) =>
            callButton('', labelOf(call) ?? `Velocity ${signed(change)}`, call, reachOf(reach, bars)),
          )
        : []),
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
  const through = its.reduce((sum, { change }) => sum + change, 0);
  const shifted =
    its.length > 0 ? `shifted by ${signed(through)} to ${figure(velocity.corrected)}` : 'not shifted';
  const mapping = afterMapping(layers);
  return {
    said: name,
    at: place,
    where: `${place}: read at velocity ${figure(velocity.read)}, ${mapping ? `mapped to ${figure(velocity.mapped)}, ` : ''}${shifted}.`,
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
      ...(mapping ? [['mapped', `to ${figure(velocity.mapped)}`] as const] : []),
      ['shifted', its.length > 0 ? `by ${signed(through)}, to ${figure(velocity.corrected)}` : 'not at all'],
    ],
  };
}

/** The most notes of a shift its tip lists. */
const LISTED = 8;

/** Which of `count` rows a list of at most `most` shows, `to` exclusive: around row `at`, else from the first. */
export function listed(count: number, at: number, most = LISTED): { from: number; to: number } {
  if (count <= most) return { from: 0, to: count };
  const from = clamp(at - Math.floor(most / 2), 0, count - most);
  return { from, to: from + most };
}

/**
 * What a shift did, of its hull, under its text or else its call's label (`labelOf`, where the page
 * has one): where its notes are, and in the tip, under the label, each one's velocity as read,
 * mapped (where the reconstruction has a mapping, `mapped`) and corrected, the one `pointed` at
 * (by its key) marked.
 */
export function correctedShift(
  { call, change, reach }: Shift,
  notes: readonly ShiftedNote[],
  bars: readonly Bar[],
  {
    labelOf = () => undefined,
    textOf = untold,
    pointed = null,
    mapped: mapping = false,
  }: {
    readonly labelOf?: (call: string) => string | undefined;
    readonly textOf?: TextOf;
    readonly pointed?: string | null;
    readonly mapped?: boolean;
  } = {},
): Said {
  const dates = notes.map(({ note }) => note.date);
  const [first, last] = [Math.min(...dates), Math.max(...dates)];
  const span = first === last ? where(bars, first) : `${where(bars, first)} to ${where(bars, last)}`;
  const count = plural(notes.length, 'note');
  const label = labelOf(call) ?? `Velocity ${signed(change)}`;
  const text = textOf(call);
  const also = notes.filter(({ besides }) => besides !== 0).length;
  const too =
    also === 0 ? '' : notes.length === 1 ? ' and by another shift' : `, ${also} of them by another shift too`;
  const { from, to } = listed(
    notes.length,
    notes.findIndex(({ note }) => note.key === pointed),
  );
  const row = ({ note, read, mapped, corrected, besides }: ShiftedNote): readonly [string, string] => [
    nameOf(note),
    `${figure(read)} → ${mapping ? `${figure(mapped)} → ` : ''}${figure(corrected)}` +
      (besides !== 0 ? `, also ${signed(besides)} by another` : '') +
      (note.key === pointed ? '  ◂' : ''),
  ];
  return {
    said: text?.text ?? label,
    draft: text?.draft === true,
    at: `${count} · ${span}`,
    head: { name: label, at: `${count} · ${span}` },
    where: `${count} ${first === last ? 'at' : 'from'} ${span}: shifted by ${signed(change)}${mapping ? ' after the mapping' : ''}${too}.`,
    buttons: [callButton(CORRECTIONS_ROW, label, call, reachOf(reach, bars))],
    tip: [
      ['velocity', mapping ? 'read → mapped → corrected' : 'read → corrected'],
      ...(from > 0 ? [['', `… ${from} before`] as const] : []),
      ...notes.slice(from, to).map(row),
      ...(to < notes.length ? [['', `… ${notes.length - to} more`] as const] : []),
    ],
  };
}

const VERSIONS: Readonly<Record<Version, string>> = {
  before: 'before: without the shift',
  after: 'after: with the shift',
};

/** What is said of a shift while a version of its stretch is heard: which, in the tip and the panel. */
export const hearing = (said: Said, version: Version): Said => ({
  ...said,
  where: `${said.where} Playing ${VERSIONS[version]}.`,
  tip: [['playing', VERSIONS[version]], ...said.tip],
});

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

/**
 * Where choices of take over a stretch or of some notes take another take's loudness or timing of
 * notes the preferred take plays: how many notes, from which take; empty where none do.
 */
function chosenFrom(layers: Layers, names: readonly string[], preferred: number): string {
  const chosen = layers.takes.flatMap((_, take) => {
    if (take === preferred) return [];
    const of = (aspect: 'base' | 'velocityFrom'): number =>
      layers.notes.filter((note) => note.readings[preferred] !== null && note[aspect] === take).length;
    const [loud, timed] = [of('velocityFrom'), of('base')];
    const what = [
      ...(loud > 0 ? [`the loudness of ${plural(loud, 'note')}`] : []),
      ...(timed > 0 ? [`the onset and length of ${plural(timed, 'note')}`] : []),
    ];
    return what.length > 0 ? [`${what.join(' and ')} as ${names[take] ?? 'the other take'} reads them`] : [];
  });
  return chosen.length > 0 ? `, but ${chosen.join(', and ')}` : '';
}

/**
 * The base text, shortly: the roll as it was read, before any correction, each note as the take the
 * choice prefers reads it, or the one that alone plays it. Headed by the text of the choice of take.
 */
export function baseIdle(layers: Layers, names: readonly string[], textOf: TextOf = untold): Said {
  const preferred = Math.max(
    0,
    layers.takes.findIndex((take) => take.preferred),
  );
  const played = layers.notes.filter(({ base }) => base !== null);
  const others = played.filter(({ readings }) => readings[preferred] === null).length;
  const { choice } = layers.corrections;
  const text = choice ? textOf(choice.call) : undefined;
  const alone =
    others > 0
      ? `, and ${plural(others, 'note')} only the other take plays as it reads ${others === 1 ? 'it' : 'them'}`
      : '';
  return {
    said: text?.text ?? '',
    draft: text?.draft === true,
    where: `The roll as it was read, before any modification: ${plural(played.length, 'note')} as ${names[preferred] ?? 'the preferred take'} reads them${alone}${chosenFrom(layers, names, preferred)}.`,
    buttons: choice ? [callButton('', CHOICE, choice.call)] : [],
    tip: [],
  };
}

/**
 * How far the takes' emulations agree, shortly: the panel has to hold it on a narrow window too.
 * Headed by the text of the choice of take.
 */
export function readingsIdle(layers: Layers, names: readonly string[], textOf: TextOf = untold): Said {
  const { played, agree, differ, in: differs, unplayed } = readingsSaid(layers);
  const how = (Object.keys(COUNTED) as Difference[])
    .filter((difference) => differs[difference] > 0)
    .map((difference) => `${COUNTED[difference]} ${differs[difference]}`)
    .join(', ');
  const none = unplayed > 0 ? `; ${unplayed} the roll does not play` : '';
  const takes = names.join(' and ');
  const { choice } = layers.corrections;
  const text = choice ? textOf(choice.call) : undefined;
  return {
    said: text?.text ?? '',
    draft: text?.draft === true,
    where: `As emulated, ${takes} read ${plural(played, 'note')}: ${agree} alike, ${differ} otherwise (${how})${none}.`,
    buttons: choice ? [callButton('', CHOICE, choice.call)] : [],
    tip: [],
  };
}

/** How each take reads one note. */
export function readNote({ name, place }: Named, layer: LayerNote, names: readonly string[]): Said {
  const read = layer.readings.flatMap((reading, take) => (reading ? [{ reading, take }] : []));
  // where the takes read a note alike, none of the readings is set aside
  const alike = read.length > 1 && layer.differs.length === 0;
  // where a choice takes a note's velocity from one take and its time from another, each says which
  const standing = (take: number): string =>
    read.length < 2
      ? 'alone'
      : layer.base === layer.velocityFrom
        ? take === layer.base
          ? 'taken'
          : 'set aside'
        : take === layer.velocityFrom
          ? 'its loudness taken'
          : take === layer.base
            ? 'its onset and length taken'
            : 'set aside';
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

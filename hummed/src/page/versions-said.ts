// What is said at the versions on the fader's line: of a version, what changed since the one before
// it, in short; of a change, the edit's motivation in the edition's words and what it added, took
// away or moved, with a button into the site. Of a hole no change marked there nothing is said.
import type { Caption } from './base-reasons.ts';
import { where, type Bar } from './piece.ts';
import { plural, type Button, type Said } from './said.ts';
import type { Palette } from './sheet.ts';
import { movesOf, type Change, type LineVersion, type Timeline } from './versions.ts';

/** An entity of the edition on the site, by its id: the first eight of its hex digits. */
export const entityIri = (id: string): string => `https://welte225.org/${id.slice(0, 8)}`;

/** A button that opens something of the edition on the site. */
const siteButton = (label: string, href: string): Button => ({
  under: '',
  label,
  href,
  title: `${href}: open on the site`,
});

/** What an expression hole does, in words: `SlowCrescendoOn` is "slow crescendo on". */
const inWords = (type: string): string => type.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

/** The vocabulary's word for a change said only to be musical or technical, else null. */
const kindOf = (motivation: string): string | null =>
  /^https?:/.test(motivation) ? (motivation.split('/').at(-1) ?? null) : null;

/**
 * Why an edit was made: in the edition's own words where it has them, else whether it was musical or
 * technical; null where it says nothing.
 */
export function motivationOf(
  change: Pick<Change, 'edit'>,
  timeline: Pick<Timeline, 'motivations'>,
): string | null {
  const motivation = change.edit.motivation;
  if (motivation === null) return null;
  const own = timeline.motivations[motivation];
  if (own) return own;
  const kind = kindOf(motivation);
  return kind ? `A ${kind} change` : motivation;
}

/** How many holes a change added, took away and moved, in words. */
function counted(change: Change): string {
  const { moved, added, removed } = movesOf(change);
  return [
    ...(added.length > 0 ? [`${plural(added.length, 'hole')} added`] : []),
    ...(removed.length > 0 ? [`${plural(removed.length, 'hole')} taken away`] : []),
    ...(moved.length > 0 ? [`${plural(moved.length, 'hole')} moved`] : []),
  ].join(', ');
}

/** What is said of a version's stop while nothing is pointed at. */
export function versionIdle(version: LineVersion, timeline: Pick<Timeline, 'siglumOf'>): Said {
  const siglum = version.version.siglum;
  const button = siteButton(`${siglum} in the edition`, entityIri(version.version.id));
  if (version.since === null) {
    const own = version.version.basedOn;
    return {
      said: siglum,
      where: `The earliest version here, of ${plural(version.size, 'hole')}${own ? `: ${timeline.siglumOf(own)}, the first, with ${plural(version.version.changes.edits, 'edit')} of its own` : ''}.`,
      buttons: [button],
      tip: [],
    };
  }
  const all = version.changes.map(movesOf);
  const sum = (count: (one: ReturnType<typeof movesOf>) => number): number =>
    all.reduce((total, one) => total + count(one), 0);
  const [added, removed, moved] = [
    sum((one) => one.added.length),
    sum((one) => one.removed.length),
    sum((one) => one.moved.length),
  ];
  const what = [
    ...(added > 0 ? [`${plural(added, 'hole')} added`] : []),
    ...(removed > 0 ? [`${plural(removed, 'hole')} taken away`] : []),
    ...(moved > 0 ? [`${plural(moved, 'hole')} moved`] : []),
  ].join(', ');
  const undone = version.changes.filter((change) => change.undone).length;
  const lacks =
    undone > 0
      ? ` It lacks ${plural(undone, 'edit')} of ${version.since.siglum}’s own, which it does not descend from.`
      : '';
  return {
    said: siglum,
    where: `Since ${version.since.siglum}: ${plural(version.changes.length, 'change')}, ${what}.${lacks}`,
    buttons: [button],
    tip: [],
  };
}

/** The caption over the roll at a version's stop: what changed since the one before it, and the colours. */
export function versionCaption(version: LineVersion, palette: Palette): Caption | null {
  if (version.since === null) return null;
  return {
    said: `What ${version.version.siglum} changed since ${version.since.siglum}`,
    figures: [
      { colour: palette.addedLine, label: 'added' },
      { colour: palette.removedLine, label: 'taken away' },
      { colour: palette.moved, label: 'moved' },
    ],
  };
}

/** What is said of a change: why the edit was made, where, and what it did. */
export function changeSaid(change: Change, timeline: Timeline, bars: readonly Bar[]): Said {
  const holes = [...change.added, ...change.removed];
  const dates = holes.map(({ date }) => date);
  const [first, last] = [Math.min(...dates), Math.max(...dates)];
  const span = first === last ? where(bars, first) : `${where(bars, first)} to ${where(bars, last)}`;
  const named = [...new Set(holes.map(({ symbol, key }) => (key ? 'a note' : inWords(symbol.type ?? ''))))];
  const by = change.undone
    ? `an edit of ${change.edit.siglum}’s own, which the later version lacks`
    : `an edit of ${change.edit.siglum}`;
  const why = motivationOf(change, timeline);
  const what = counted(change);
  return {
    said: why ?? `An edit of ${change.edit.siglum}`,
    at: span,
    head: { name: why ?? `An edit of ${change.edit.siglum}`, at: span },
    where: `${span}: ${what} (${named.join(', ')}), by ${by}.`,
    buttons: [siteButton(`The edit of ${change.edit.siglum}`, entityIri(change.edit.id))],
    tip: [
      ['edit', change.undone ? `${change.edit.siglum}’s, undone` : change.edit.siglum],
      ['holes', what],
    ],
  };
}

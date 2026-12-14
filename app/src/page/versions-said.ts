// What is said at the versions on the fader's line: of a change, the edit's motivation in the
// edition's words and what it added, took away or moved, with a button into the site. Of a version
// as such nothing is said, nor of a hole the version shown or being made did not change; a hole
// clicked opens in Roll Desk.
import { ROLL_DESK } from './layers/scan.ts';
import { where, type Bar } from './piece.ts';
import { plural, type Button, type Said } from './said.ts';
import { movesOf, type Change, type Timeline } from './versions.ts';

/** A symbol of the edition, a hole of the roll, opened in Roll Desk by its id. */
export const rollDeskUrl = (id: string): string => `${ROLL_DESK}/${encodeURIComponent(id)}`;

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

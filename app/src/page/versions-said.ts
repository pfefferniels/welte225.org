// What is said at the versions on the fader's line: of a version, how many holes it has and how the
// changes of each come, in short; of a change, the edit's motivation in the edition's words and what
// it added, took away or moved, with a button into the site. Of a hole the version shown or being
// made did not change nothing is said.
import { where, type Bar } from './piece.ts';
import { plural, type Button, type Said } from './said.ts';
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

/**
 * What is said of a version's stop while nothing is pointed at: of the earliest, how many holes it
 * has; of a later one, how many too, and how what each version changed since the earliest comes on
 * the way from it, one after the other.
 */
export function versionIdle(version: LineVersion, timeline: Pick<Timeline, 'siglumOf' | 'versions'>): Said {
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
  const on = timeline.versions.slice(1, version.place + 1);
  const earliest = timeline.versions.at(0)?.version.siglum ?? '';
  const steps = on.map(({ version: one, changes }, k) =>
    k === 0 ? `${plural(changes.length, 'change')} of ${one.siglum}` : `${changes.length} of ${one.siglum}`,
  );
  const listed =
    steps.length > 1 ? `${steps.slice(0, -1).join(', ')} and ${steps.at(-1) ?? ''}` : (steps[0] ?? '');
  return {
    said: siglum,
    where: `Of ${plural(version.size, 'hole')}. From ${earliest} on, each version’s changes come in turn, ${listed}: the holes it took away fade out, those it moved go along their tracks, those it added fade in.`,
    buttons: [button],
    tip: [],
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

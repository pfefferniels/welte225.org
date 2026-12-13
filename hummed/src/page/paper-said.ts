// What is said at the copies at the ends of the fader's branches: of a copy, which version its
// paper shows against the one it stands for, what is marked on it, and whose its scan is; of a hole,
// what it is and which versions inserted and deleted it, and why, with buttons into the site.
import { symbolIri } from './base-said.ts';
import type { Hole, Paper, PaperCopy } from './paper.ts';
import { where, type Bar } from './piece.ts';
import { plural, type Button, type Said } from './said.ts';
import { creditOf, entityIri } from './scans.ts';
import { nameOf } from './staff.ts';
import type { RollData } from './types.ts';

/** A button that opens something of the edition on the site. */
const siteButton = (label: string, href: string): Button => ({
  under: '',
  label,
  href,
  title: `${href}: open on the site`,
});

/** Whose a copy's scan is; `brief`, its keeper alone, as beside a hole's buttons. */
export function creditButton({ copy }: PaperCopy, brief = false): Button {
  const { holder, href } = creditOf(copy);
  return {
    under: '',
    label: `Scan: ${brief ? holder.replace(/, via .*$/, '') : holder}`,
    href,
    title: `${holder}. ${href}: the scan, where it is described`,
  };
}

/** What an expression hole does, in words: `SlowCrescendoOn` is "slow crescendo on". */
const inWords = (type: string): string => type.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

/** What is said of a copy's stop while nothing is pointed at; `failed`, its scan could not be had. */
export function copyIdle(copy: PaperCopy, failed: boolean): Said {
  const { counts } = copy;
  const [shows, stands, against] = [copy.shows.siglum, copy.for.siglum, copy.against?.siglum ?? null];
  const siglum = copy.copy.siglum;
  const lacks = copy.holes
    .filter((hole) => hole.lacking)
    .map((hole) => inWords(hole.symbol.type ?? 'a hole'));
  const since = copy.since?.siglum ?? null;
  const parted = [
    counts.came > 0 && since && against
      ? ` Yellow: the ${counts.came} that came since ${since}, which ${against} has not.`
      : '',
    counts.went > 0 && since && against
      ? ` Blue: the ${counts.went} of ${since}’s that ${against} has not.`
      : '',
  ].join('');
  const marked =
    shows === stands
      ? parted
      : [
          counts.came > 0 ? ` Yellow: ${counts.came} that are not ${stands}’s.` : '',
          counts.went > 0 && against ? ` Blue: ${counts.went} that are gone by ${against}.` : '',
          counts.lacking > 0 ? ` Dashed: the ${counts.lacking} it lacks (${lacks.join(', ')}).` : '',
        ].join('');
  const what =
    shows === stands
      ? `${siglum} shows ${shows}: ${plural(counts.holes, 'hole')}.`
      : `No copy shows ${stands} itself: ${siglum} shows ${shows}, ${plural(counts.edits, 'edit')} on, with ${counts.carried} of ${stands}’s ${plural(counts.of, 'hole')}.`;
  return {
    said: `${stands} on ${siglum}`,
    where: `${what}${marked}${failed ? ' Its scan could not be fetched: the holes are drawn without their paper.' : ''}`,
    buttons: [creditButton(copy)],
    tip: [],
  };
}

/** An edit's motivation as the edition gives it: in its own words, or the vocabulary's term. */
function motivationOf(edit: string, paper: Pick<Paper, 'edits' | 'motivations'>): string {
  const motivation = paper.edits.get(edit)?.motivation ?? null;
  if (motivation === null) return '';
  const own = paper.motivations[motivation];
  if (own) return ` (‘${own}’)`;
  return ` (${/^https?:/.test(motivation) ? (motivation.split('/').at(-1) ?? '') : motivation})`;
}

/** What is said of a hole of a copy's paper, or of the place of one it lacks. */
export function holeSaid(
  hole: Hole,
  copy: PaperCopy,
  paper: Paper,
  bars: readonly Bar[],
  spelledAt: RollData['spelledAt'],
): Said {
  const { symbol, track } = hole;
  // a hole is named as the score spells its key where it sounds
  const name = hole.key
    ? nameOf(spelledAt(hole.pitch, hole.ms))
    : `${inWords(symbol.type ?? 'expression')}${symbol.scope ? ` (${symbol.scope})` : ''}`;
  const place = where(bars, hole.date);
  const came =
    symbol.inserted.edit === null
      ? `of ${paper.siglumOf(symbol.inserted.version)}’s text from the first`
      : `inserted in ${paper.siglumOf(symbol.inserted.version)}${motivationOf(symbol.inserted.edit, paper)}`;
  // only the versions on the copy's lines of descent
  const went = symbol.deleted.filter(({ version }) => copy.lines.has(version));
  const gone = went.map(
    ({ version, edit }) => `deleted in ${paper.siglumOf(version)}${motivationOf(edit, paper)}`,
  );
  const not = hole.lacking ? `; ${copy.copy.siglum} has no such hole` : '';
  const edits = [
    ...(symbol.inserted.edit === null
      ? []
      : [{ version: symbol.inserted.version, edit: symbol.inserted.edit }]),
    ...went,
  ];
  return {
    said: name.charAt(0).toUpperCase() + name.slice(1),
    where: `track ${track}, ${place}: ${[came, ...gone].join(', ')}${not}.`,
    buttons: [
      siteButton('Its symbol', symbolIri(symbol.id)),
      ...edits.map(({ version, edit }) =>
        siteButton(`The edit of ${paper.siglumOf(version)}`, entityIri(edit)),
      ),
      creditButton(copy, true),
    ],
    tip: [],
  };
}

/** Put the scans' credits into the info card: each copy's siglum and its scan's holder, as a link. */
export function putCredits(
  into: HTMLElement,
  credits: readonly { readonly siglum: string; readonly label: string; readonly href: string }[],
): void {
  if (credits.length === 0) return;
  into.replaceChildren(
    ...credits.flatMap(({ siglum, label, href }, index) => {
      const link = document.createElement('a');
      link.href = href;
      link.textContent = label;
      return [index > 0 ? '; ' : '', `${siglum}, `, link];
    }),
  );
}

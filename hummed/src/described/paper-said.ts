// What the page says at the fader's stops on the paper: of a version, how many holes its text has,
// what changed since the stop before, the copy that shows it and who keeps its scan, or that no
// copy shows it; and of a hole that is pointed at, what it is, whose text it came into and went out
// of, each edit with its motivation as the edition gives it. A symbol and an edit open on the site.
import { symbolIri } from './base-said.ts';
import type { Copy, Dated, Edit } from './layers/types.ts';
import type { Hole, Paper, Step } from './paper.ts';
import { where, type Bar } from './piece.ts';
import type { Said } from './said.ts';
import { creditOf } from './scans.ts';
import { nameOf, spell, type Signature } from './staff.ts';

const ENTITY = 'Open it in Roll Desk';
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;
/** An entity of the edition as the site names it: by the first eight of its id. */
const entityIri = (id: string): string => `https://welte225.org/${id.slice(0, 8)}`;

/** A day as it is said: 18 January 1909. */
function day(iso: string): string {
  const [year, month, date] = iso.split('-').map(Number);
  return `${date} ${MONTHS[month - 1] ?? ''} ${year}`;
}

/** When a copy was punched, as far as the edition says, and how sure it is. */
function punched(date: Dated | null): string {
  if (!date) return '';
  const when = date.within ? day(date.within) : date.after ? `after ${day(date.after)}` : '';
  const sure =
    date.certainty === null || date.certainty === 'true'
      ? ''
      : `, ${date.certainty === 'possible' ? 'possibly' : date.certainty}`;
  return when === '' ? '' : `punched ${when}${sure}`;
}

const keptBy = (copy: Copy): string => [copy.keeper, punched(copy.date)].filter(Boolean).join(', ');

/** What is said of a stop on the paper while nothing is pointed at. `failed`: its scan could not be had. */
export function paperIdle(paper: Paper, stop: number, failed: boolean): Said {
  const { version, copy, notes, expression } = paper.stops[stop];
  const way = paper.ways.at(stop - 1);
  const before = stop > 0 ? paper.stops[stop - 1].version.siglum : null;
  if (!copy) {
    // the versions based on it that copies do show are how it is known
    const based = paper.versions.filter(
      (other) => other.basedOn === version.id && paper.copies.some((one) => one.shows?.version === other.id),
    );
    const known =
      based.length > 0
        ? `; ${based.map(({ siglum }) => siglum).join(' and ')} ${based.length > 1 ? 'are' : 'is'} based on it`
        : '';
    return {
      said: '',
      where: `${version.siglum}${version.basedOn === null ? ', the first version' : ''}: ${plural(notes + expression, 'hole')}, ${notes} of them notes. No copy shows it at first hand${known}.`,
      links: [{ label: `${version.siglum} in Roll Desk`, href: entityIri(version.id), title: ENTITY }],
      tip: [],
    };
  }
  const of =
    way && way.versions.length > 1
      ? ` (${way.versions.map((v) => `${v.edits} of ${v.version.siglum}`).join(', ')})`
      : '';
  const since =
    way && before
      ? `; since ${before}, ${way.come} come and ${way.gone} gone, in ${plural(way.steps.length, 'edit')}${of}`
      : '';
  const credit = creditOf(copy.scan);
  const kept = keptBy(copy);
  return {
    said: '',
    where: `${version.siglum} as ${copy.siglum} shows it${kept ? ` (${kept})` : ''}: ${plural(notes + expression, 'hole')}${since}.${failed ? ' Its scan could not be fetched: the holes are drawn without their paper.' : ''}`,
    links: [
      ...(credit
        ? [
            {
              label: `Scan: ${credit.holder}`,
              href: credit.href,
              title: 'The scan, as its keeper describes it',
            },
          ]
        : []),
      { label: `${copy.siglum} in Roll Desk`, href: entityIri(copy.id), title: ENTITY },
    ],
    tip: [],
  };
}

/** What a stop on the paper draws, in a line under the roll. `failed`: its scan could not be had. */
export function paperHint(paper: Paper, stop: number, failed: boolean): string {
  const { version, copy } = paper.stops[stop];
  const before = stop > 0 ? paper.stops[stop - 1].version.siglum : null;
  if (!copy)
    return 'Dark: the holes of the notes. Gray: those of the expression and the pedals. Point at a hole.';
  const marked = before ? `: marked, what came since ${before}; dashed, what went` : '';
  return failed
    ? `${version.siglum}’s holes, without their paper${marked}. Point at a hole.`
    : `Over ${copy.siglum}’s scan, ${version.siglum}’s holes${marked}. Point at a hole.`;
}

/** What an expression hole does, in words: `SlowCrescendoOn` is "slow crescendo on". */
const inWords = (type: string): string =>
  type
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/^./, (first) => first.toUpperCase());

/** An edit's motivation as the edition gives it: in its own words, or one of the vocabulary's two. */
function motivationOf(edit: Edit, paper: Pick<Paper, 'motivations'>): string {
  if (edit.motivation === null) return '';
  const own = paper.motivations[edit.motivation];
  if (own) return `‘${own}’`;
  return /^https?:/.test(edit.motivation) ? (edit.motivation.split('/').at(-1) ?? '') : edit.motivation;
}

/** What is said of a hole: what it is, where, and whose text it came into and went out of. */
export function holeSaid(hole: Hole, paper: Paper, bars: readonly Bar[], signature: Signature): Said {
  const { symbol, track } = hole;
  const siglumOf = (id: string): string => paper.versions.find((version) => version.id === id)?.siglum ?? '?';
  const name = hole.key
    ? nameOf(spell(hole.pitch, signature))
    : `${inWords(symbol.type ?? 'expression')}${symbol.scope ? ` (${symbol.scope})` : ''}`;
  const place = where(bars, hole.date);
  const edits = new Map(
    paper.ways.flatMap(({ steps }) => steps.map((step) => [step.edit.id, step] as const)),
  );
  const because = (step: Step | undefined): string => {
    const why = step ? motivationOf(step.edit, paper) : '';
    return why === '' ? '' : ` (motivation: ${why})`;
  };
  const inserted = symbol.inserted.edit === null ? undefined : edits.get(symbol.inserted.edit);
  const came =
    symbol.inserted.edit === null
      ? `of ${siglumOf(symbol.inserted.version)}’s text from the first`
      : `inserted in ${siglumOf(symbol.inserted.version)}${because(inserted)}`;
  // the versions off the line the stops stand on are another story
  const went = symbol.deleted
    .filter(({ edit }) => edits.has(edit))
    .map(({ version, edit }) => ({ version, step: edits.get(edit) }));
  const mm = hole.mm.at(-1) ?? [symbol.from, symbol.to];
  return {
    said: name,
    at: `${place} · track ${track}`,
    where: `track ${track}, ${place}: ${[came, ...went.map(({ version, step }) => `deleted in ${siglumOf(version)}${because(step)}`)].join(', ')}.`,
    links: [
      { label: 'Its symbol', href: symbolIri(symbol.id), title: ENTITY },
      ...[inserted, ...went.map(({ step }) => step)].flatMap((step) =>
        step
          ? [
              {
                label: `The edit of ${step.version.siglum}`,
                href: entityIri(step.edit.id),
                title: ENTITY,
              },
            ]
          : [],
      ),
    ],
    tip: [
      ['hole', `${mm[0].toFixed(1)} to ${mm[1].toFixed(1)} mm, ${(mm[1] - mm[0]).toFixed(1)} long`],
      [symbol.inserted.edit === null ? 'text' : 'inserted', came.replace(/^inserted |^of /, '')],
      ...went.map(({ version, step }): [string, string] => [
        'deleted',
        `in ${siglumOf(version)}${because(step)}`,
      ]),
    ],
  };
}

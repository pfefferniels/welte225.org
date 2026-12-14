// What the page's panels hold (`Said`): words, and a button for each call of the reconstruction they
// come of, opening MPM Desk there. This makes it for an idea and puts it into the page; base-said.ts
// makes it for the stops past the ideas, of the work file's own texts.
import {
  CORRECTIONS,
  INSTRUCTION_KINDS,
  instructionIri,
  mpmDeskUrl,
  type Instruction,
  type InstructionKind,
} from '../shared/instructions.ts';
import { stretch, where, type Bar } from './piece.ts';
import { nameOf } from './staff.ts';
import type { Marked } from './types.ts';

/** A button: what it is listed under (a dimension of the performance, or ''), its words, where it opens. */
export interface Button {
  readonly under: string;
  readonly label: string;
  readonly href: string;
  readonly title: string;
}

/** What a panel holds: words, buttons, and where an idea is about, for the words' title. */
export interface Said {
  readonly said: string;
  readonly buttons: readonly Button[];
  readonly at?: string;
}

/** The dimensions the calls are listed under (shared/instructions.ts), in order, the corrections last. */
const ROWS: ReadonlyMap<InstructionKind, { readonly name: string; readonly order: number }> = new Map(
  [...INSTRUCTION_KINDS, CORRECTIONS].map(([kind, name], order) => [kind, { name, order }]),
);

/** The button of a call, opening MPM Desk at it; `more` is added to its title. */
export const callButton = (under: string, label: string, call: string, more = ''): Button => ({
  under,
  label,
  href: mpmDeskUrl(call),
  title: `${instructionIri(call.slice(0, 8))}: open in MPM Desk${more && ` (${more})`}`,
});

/** A count of things, in the singular or the plural. */
export const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

/** The hand a note of the roll is played with, by its part. */
export const handOf = (part: number): string => (part === 1 ? 'right hand' : 'left hand');

/** Where an idea is about, in bars and beats: its notes or its passage. */
function whereOf(marked: Marked, bars: readonly Bar[]): string {
  const { about } = marked.remark;
  if (about.kind === 'piece') return 'the whole piece';
  if (about.kind === 'arrow' && marked.ends)
    return `${nameOf(marked.ends[0])} → ${nameOf(marked.ends[1])}, ${where(bars, marked.ends[0].date)} to ${where(bars, marked.ends[1].date)}`;
  const hands = [...new Set(marked.own.map((note) => note.part))];
  const hand = about.kind !== 'span' && hands.length === 1 ? `, ${handOf(hands[0])}` : '';
  if (about.kind !== 'span' && marked.own.length === 1)
    return `${nameOf(marked.own[0])}, ${where(bars, marked.own[0].date)}${hand}`;
  const count = about.kind === 'span' ? '' : `${marked.own.length} notes, `;
  return `${count}${stretch(bars, about.from, about.to)}${hand}`;
}

/** What is said of an idea: its words, and a button for each instruction it wrote, by dimension. */
export function remarkSaid(
  marked: Marked,
  bars: readonly Bar[],
  instructions: ReadonlyMap<string, Instruction>,
): Said {
  const rowOf = ({ kind }: Instruction): { readonly name: string; readonly order: number } =>
    ROWS.get(kind) ?? { name: '', order: ROWS.size };
  const wrote = marked.remark.calls
    .flatMap((id) => instructions.get(id) ?? [])
    .sort((a, b) => rowOf(a).order - rowOf(b).order || a.from - b.from);
  return {
    said: marked.remark.text,
    at: whereOf(marked, bars),
    buttons: wrote.map((instruction) =>
      callButton(rowOf(instruction).name, instruction.label, instruction.id),
    ),
  };
}

/** Put what is said into a panel: the words, the buttons grouped. */
export function putSaid(
  line: { readonly said: HTMLElement; readonly calls: HTMLElement },
  { said, buttons, at }: Said,
): void {
  line.said.textContent = said;
  // the roll shows where an idea is; its title says it too
  line.said.title = at ? `${said} (${at})` : said;
  const groups: HTMLElement[] = [];
  let last: string | null = null;
  for (const { under, label, href, title } of buttons) {
    if (under !== last || groups.length === 0) {
      const group = document.createElement('span');
      group.className = 'group';
      if (under !== '') {
        const name = document.createElement('span');
        name.className = 'under';
        name.textContent = under;
        group.append(name);
      }
      groups.push(group);
      last = under;
    }
    const link = document.createElement('a');
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = label;
    link.title = title;
    groups[groups.length - 1].append(link);
  }
  line.calls.replaceChildren(...groups);
  line.calls.scrollLeft = 0;
}

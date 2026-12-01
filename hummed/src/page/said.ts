// What the page says in its panels and its tip (`Said`): a name, at most one sentence, and a button
// for each call of the reconstruction it comes of, opening MPM Desk there. This makes it for an idea
// and for a note as the MPM renders it, and puts it into the page; base-said.ts and paper-said.ts
// make it for the stops past the ideas.
import {
  CORRECTIONS,
  INSTRUCTION_KINDS,
  instructionIri,
  mpmDeskUrl,
  type Instruction,
  type InstructionKind,
} from '../shared/instructions.ts';
import { clamp } from './geometry.ts';
import { stretch, where, type Bar } from './piece.ts';
import { nameOf } from './staff.ts';
import type { Marked, RollNote } from './types.ts';

/** A button: what it is listed under (a dimension of the performance, or ''), its words, where it opens. */
export interface Button {
  readonly under: string;
  readonly label: string;
  readonly href: string;
  readonly title: string;
}

/** What is said: a name, a sentence, buttons, and lines for the tip beside the pointer. */
export interface Said {
  readonly said: string;
  /** Whether the name is a text not yet reviewed, marked as a draft. */
  readonly draft?: boolean;
  readonly where: string;
  readonly buttons: readonly Button[];
  /** The tip's lines: a label and what it is. */
  readonly tip: readonly (readonly [string, string])[];
  /** Where it is, in short, for the tip; a note of the roll says its own. */
  readonly at?: string;
  /**
   * The tip's head where it is not the name: a shift's label over its numbers, also for a note it
   * changes.
   */
  readonly head?: { readonly name: string; readonly at: string };
}

/** The dimensions the calls are listed under (shared/instructions.ts), in order, the corrections last. */
const ROWS: ReadonlyMap<InstructionKind, { readonly name: string; readonly order: number }> = new Map(
  [...INSTRUCTION_KINDS, CORRECTIONS].map(([kind, name], order) => [kind, { name, order }]),
);
export const CORRECTIONS_ROW = CORRECTIONS[1];

/** The button of a call, opening MPM Desk at it; `more` is added to its title. */
export const callButton = (under: string, label: string, call: string, more = ''): Button => ({
  under,
  label,
  href: mpmDeskUrl(call),
  title: `${instructionIri(call.slice(0, 8))}: open in MPM Desk${more && ` · ${more}`}`,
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
    where: '',
    at: whereOf(marked, bars),
    buttons: wrote.map((instruction) =>
      callButton(rowOf(instruction).name, instruction.label, instruction.id),
    ),
    tip: [],
  };
}

/** The tip's lines for a note of the roll at the ideas: as the MPM renders it. */
export const rendered = (note: RollNote): [string, string][] => [
  [
    'the MPM',
    `velocity ${Math.round(note.mpm.velocity)}, ${Math.round(note.mpm.msEnd - note.mpm.ms)} ms long`,
  ],
];

/** How a draft is marked: on its highlight, and said to those who do not see it. */
const DRAFT = 'Draft, not yet reviewed';

/** A name in a panel; a draft highlighted, with a note for screen readers. */
function nameIn(element: HTMLElement, said: string, draft: boolean): void {
  if (!draft || said === '') {
    element.textContent = said;
    return;
  }
  const mark = document.createElement('mark');
  mark.className = 'draft';
  mark.title = DRAFT;
  mark.textContent = said;
  const note = document.createElement('span');
  note.className = 'unseen';
  note.textContent = ` (${DRAFT})`;
  element.replaceChildren(mark, note);
}

/** Put what is said into a panel: the name, the sentence where it has room for one, the buttons grouped. */
export function putSaid(
  line: { readonly said: HTMLElement; readonly where?: HTMLElement; readonly calls: HTMLElement },
  { said, draft = false, where: sentence, buttons, at }: Said,
): void {
  nameIn(line.said, said, draft);
  // the roll shows where an idea is; its title says it too
  line.said.title = at && sentence === '' ? `${said} (${at})` : said;
  if (line.where) line.where.textContent = sentence;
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

/** A note's name and its place in short, for the tip. */
export const headOf = (note: RollNote, bars: readonly Bar[]): { name: string; at: string } => ({
  name: nameOf(note),
  at: `${where(bars, note.date)} · ${handOf(note.part)}`,
});

/**
 * Show the tip beside the pointer: a name and place, and lines under them; `frame` is what it stays
 * within.
 */
export function putTip(
  tip: HTMLElement,
  frame: { readonly gutter: number; readonly width: number; readonly height: number },
  { name, at }: { readonly name: string; readonly at: string },
  lines: readonly (readonly [string, string])[],
  x: number,
  y: number,
): void {
  const head = document.createElement('div');
  const bold = document.createElement('b');
  bold.textContent = name;
  head.append(bold, at === '' ? '' : ` · ${at}`);
  tip.replaceChildren(
    head,
    ...lines.map(([label, text]) => {
      const row = document.createElement('div');
      const key = document.createElement('span');
      key.className = 'k';
      key.textContent = label;
      row.append(key, text);
      return row;
    }),
  );
  tip.hidden = false;
  const left = clamp(x + 14, frame.gutter, frame.width - tip.offsetWidth - 8);
  const top = y + 16 + tip.offsetHeight > frame.height ? y - tip.offsetHeight - 10 : y + 16;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

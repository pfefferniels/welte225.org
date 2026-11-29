// What the page says under the roll and beside the pointer: of a remark, of a note. Each is a
// name, at most one sentence, and buttons (`Said`): one for each call of the reconstruction it
// comes of, as the front page has them where the music is (page/instructions-view.ts), named by
// what the call wrote and opening MPM Desk at it. Here they are made for a remark and for a note
// of the roll held against the MPM, and put into the page's focus line and its tip. What is said
// at the stops after the ideas is made in base-said.ts.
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

/** A button of the focus line: what it is listed under (a dimension of the performance, or nothing), its words, where it opens. */
export interface Button {
  readonly under: string;
  readonly label: string;
  readonly href: string;
  readonly title: string;
}

/** What is said: a name, a sentence, buttons, and the same in short for beside the pointer. */
export interface Said {
  readonly said: string;
  readonly where: string;
  readonly buttons: readonly Button[];
  /** Lines for beside the pointer: a label and what it is. */
  readonly tip: readonly (readonly [string, string])[];
  /** Where it is, in short, for beside the pointer; a note of the roll says its own. */
  readonly at?: string;
}

/** The dimensions the front page lists the calls under, in its order, the corrections last. */
const ROWS: ReadonlyMap<InstructionKind, { readonly name: string; readonly order: number }> = new Map(
  [...INSTRUCTION_KINDS, CORRECTIONS].map(([kind, name], order) => [kind, { name, order }]),
);
export const CORRECTIONS_ROW = CORRECTIONS[1];

/**
 * The button of a call: its words, and MPM Desk at that call behind it, as the front page's are.
 * `more` is added to what it says when pointed at.
 */
export const callButton = (under: string, label: string, call: string, more = ''): Button => ({
  under,
  label,
  href: mpmDeskUrl(call),
  title: `${instructionIri(call.slice(0, 8))}: open in MPM Desk${more && ` · ${more}`}`,
});

/** Where a remark is about: its notes or its passage, in bars and beats. */
function whereOf(marked: Marked, bars: readonly Bar[]): string {
  const { about } = marked.remark;
  if (about.kind === 'piece') return 'the whole piece';
  if (about.kind === 'arrow' && marked.ends)
    return `${nameOf(marked.ends[0])} → ${nameOf(marked.ends[1])}, ${where(bars, marked.ends[0].date)} to ${where(bars, marked.ends[1].date)}`;
  const hands = new Set(marked.own.map((note) => note.part));
  const hand =
    about.kind !== 'span' && hands.size === 1 ? (hands.has(1) ? ', right hand' : ', left hand') : '';
  if (about.kind !== 'span' && marked.own.length === 1)
    return `${nameOf(marked.own[0])}, ${where(bars, marked.own[0].date)}${hand}`;
  const count = about.kind === 'span' ? '' : `${marked.own.length} notes, `;
  return `${count}${stretch(bars, about.from, about.to)}${hand}`;
}

/**
 * A remark: its words, and what it became: a button for each instruction it wrote, in the order
 * and under the names the front page lists them. Where it is, the roll shows.
 */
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

/** How a note of the roll stands to what the MPM renders of it. */
export function againstTheMpm(note: RollNote): [string, string][] {
  const late = note.played.ms - note.mpm.ms;
  const loud = note.played.velocity - note.mpm.velocity;
  const long = note.played.msEnd - note.played.ms - (note.mpm.msEnd - note.mpm.ms);
  const off = [
    Math.abs(late) >= 8 ? `${Math.round(Math.abs(late))} ms ${late > 0 ? 'too early' : 'too late'}` : '',
    Math.abs(loud) >= 1.5 ? `${Math.abs(loud).toFixed(1)} ${loud > 0 ? 'too soft' : 'too loud'}` : '',
    Math.abs(long) >= 30 ? `${Math.round(Math.abs(long))} ms ${long > 0 ? 'too short' : 'too long'}` : '',
  ].filter(Boolean);
  return [
    [
      'played',
      `velocity ${Math.round(note.played.velocity)}, ${Math.round(note.played.msEnd - note.played.ms)} ms long`,
    ],
    ['the MPM', off.length > 0 ? `has it ${off.join(', ')}` : 'has it as it was played'],
  ];
}

/**
 * Put what is said into the focus line: the name, the sentence, and the buttons, those listed
 * under one name together after it.
 */
export function putSaid(
  line: { readonly said: HTMLElement; readonly where: HTMLElement; readonly calls: HTMLElement },
  { said, where: sentence, buttons, at }: Said,
): void {
  line.said.textContent = said;
  // where a remark is, its words say when asked: the roll shows it
  line.said.title = at && sentence === '' ? `${said} (${at})` : said;
  line.where.textContent = sentence;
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

/** A note's name and its place in short, for beside the pointer. */
export const headOf = (note: RollNote, bars: readonly Bar[]): { name: string; at: string } => ({
  name: nameOf(note),
  at: `${where(bars, note.date)} · ${note.part === 1 ? 'right hand' : 'left hand'}`,
});

/**
 * Put something beside the pointer: its name and place, and under them what is said of it, line by
 * line. `frame` is the roll the tip must stay within.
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

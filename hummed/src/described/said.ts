// What the page says under the roll and beside the pointer: of a remark, of a level, of a note.
// Each is a name, a sentence and links (`Said`); here they are made for a remark and for a note of
// the roll held against the MPM, and put into the page's focus line and its tip. What is said at
// the stops after the ideas is made in base-said.ts.
import { instructionIri, type Instruction } from '../shared/instructions.ts';
import { clamp } from './geometry.ts';
import { stretch, where, type Bar } from './piece.ts';
import { nameOf } from './staff.ts';
import type { Marked, RollNote } from './types.ts';

/** What is said: a name, a sentence, links, and the same in short for beside the pointer. */
export interface Said {
  readonly said: string;
  readonly where: string;
  readonly links: readonly { readonly label: string; readonly href: string; readonly title: string }[];
  /** Lines for beside the pointer: a label and what it is. */
  readonly tip: readonly (readonly [string, string])[];
  /** Where it is, in short, for beside the pointer; a note of the roll says its own. */
  readonly at?: string;
}

/** The calls whose labels do not say what they are of (a curve's two levels, a count of notes). */
const UNNAMED: Partial<Record<Instruction['kind'], string>> = {
  dynamics: 'Dynamics',
  accentuation: 'Accents',
  articulation: 'Articulation',
};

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
 * A remark: its words, its place, and what it became: its calls, each named by what it wrote and
 * opening in MPM Desk; those that say the same (a remark about the whole piece can have a
 * hundred) once, with how many.
 */
export function remarkSaid(
  marked: Marked,
  bars: readonly Bar[],
  instructions: ReadonlyMap<string, Instruction>,
): Said {
  const same = new Map<string, { readonly id: string; count: number }>();
  for (const id of marked.remark.calls) {
    const instruction = instructions.get(id);
    if (!instruction) continue;
    const kind = UNNAMED[instruction.kind];
    const label = kind ? `${kind}: ${instruction.label}` : instruction.label;
    const before = same.get(label);
    if (before) before.count += 1;
    else same.set(label, { id, count: 1 });
  }
  return {
    said: marked.remark.text,
    where: whereOf(marked, bars),
    links: [...same].map(([label, { id, count }]) => ({
      label: count > 1 ? `${label} × ${count}` : label,
      href: instructionIri(id),
      title: count > 1 ? 'Open the first of these calls in MPM Desk' : 'Open this call in MPM Desk',
    })),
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

/** Put what is said into the focus line: the name, the sentence, the links. */
export function putSaid(
  line: { readonly said: HTMLElement; readonly where: HTMLElement; readonly calls: HTMLElement },
  { said, where: sentence, links }: Said,
): void {
  line.said.textContent = said;
  line.said.title = said;
  line.where.textContent = sentence;
  line.calls.replaceChildren(
    ...links.map(({ label, href, title }) => {
      const link = document.createElement('a');
      link.href = href;
      link.textContent = label;
      link.title = title;
      return link;
    }),
  );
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

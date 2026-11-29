// The remarks' words as text on the sheet: their font by passage length, cached widths, how much of
// them fits, and the room words may take.
import type { Ticks } from '../shared/units.ts';
import type { Room } from './aside.ts';
import { clamp, fitted, type Point } from './geometry.ts';
import { markTop, type RangeMark } from './marks.ts';
import type { Sheet } from './sheet.ts';
import type { Marked } from './types.ts';

/** The height of a remark's words on their ground. */
export const WORDS = 20;

/** How far words keep inside the area between the ruler and the pedals, and inside the visible roll. */
export const INSET = { top: 3, bottom: 2, left: 6, right: 8 } as const;

/** Fonts by the passage's length in the score: a bar or more, half a bar or more, less. */
const FACES: readonly (readonly [Ticks, string])[] = [
  [2880, '600 16px'],
  [1440, '500 14.5px'],
  [0, '400 13.5px'],
];

/** A remark's passage length in the score. */
export const lengthOf = ({ remark }: Marked): Ticks => remark.about.to - remark.about.from;

/** A remark's words at rest in a frame: their font, their middle (no height where they found no room), and their room. */
export interface Resting {
  readonly font: string;
  readonly cx: number;
  readonly cy: number | null;
  readonly left: number;
  readonly right: number;
}

export class Lettering {
  readonly #sheet: Sheet;
  readonly #widths = new Map<string, number>();

  constructor(sheet: Sheet) {
    this.#sheet = sheet;
  }

  /** Where words may stand: between the ruler and the pedals, within the visible roll. */
  get room(): Room {
    const sheet = this.#sheet;
    return {
      top: sheet.top + INSET.top,
      bottom: sheet.floor - INSET.bottom,
      left: sheet.gutter + INSET.left,
      right: sheet.width - INSET.right,
    };
  }

  /** The font of a remark's words: the longer its passage, the larger. */
  face(marked: Marked): string {
    const reach = marked.remark.about.kind === 'piece' ? Infinity : lengthOf(marked);
    const face = FACES.find(([least]) => reach >= least) ?? FACES[FACES.length - 1];
    return `${face[1]} ${this.#sheet.palette.serif}`;
  }

  width(text: string, font: string): number {
    const key = `${font}\n${text}`;
    let width = this.#widths.get(key);
    if (width === undefined) {
      this.#sheet.c.font = font;
      width = this.#sheet.c.measureText(text).width;
      this.#widths.set(key, width);
    }
    return width;
  }

  /** A remark's words on one line, cut to `most` pixels (in steps of 6, to limit re-measuring); null where nothing fits. */
  fit(marked: Marked, font: string, most: number): string | null {
    return fitted(marked.remark.text.replace(/\s+/g, ' ').trim(), Math.ceil(most / 6) * 6, (text) =>
      this.width(text, font),
    );
  }

  /** Words at rest: as much as fits the visible part of their room, its width, its middle, and the room's width. */
  atRest(
    marked: Marked,
    words: Resting,
  ): { readonly text: string | null; readonly w: number; readonly at: number; readonly room: number } {
    const room = this.room;
    const from = Math.max(words.left, room.left);
    const to = Math.min(words.right, room.right);
    const text = words.cy === null ? null : this.fit(marked, words.font, to - from);
    const w = text === null ? 0 : this.width(text, words.font);
    return { text, w, at: Math.max(from + w / 2, Math.min(words.cx, to - w / 2)), room: to - from };
  }

  /** Where a lit remark's `w`-wide words stand: centred over the visible passage, above its mark. */
  litAt(w: number, xa: number, xb: number, mark: RangeMark): Point {
    const { gutter, width } = this.#sheet;
    const room = this.room;
    return {
      x: clamp((Math.max(xa, gutter) + Math.min(xb, width)) / 2, room.left + w / 2, room.right - w / 2),
      y: Math.max(markTop(mark) - 3 - WORDS / 2, room.top + WORDS / 2),
    };
  }
}

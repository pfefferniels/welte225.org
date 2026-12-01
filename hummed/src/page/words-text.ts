// The remarks' words as text on the sheet: their font by passage length, how they are drawn as the
// piece is played exaggerated, cached widths, how much of them fits, and the room words may take.
import type { Ticks } from '../shared/units.ts';
import type { Room } from './aside.ts';
import { clamp, fitted, lerp, type Point } from './geometry.ts';
import { markTop, type RangeMark } from './marks.ts';
import type { Remark } from './remarks.ts';
import type { Sheet } from './sheet.ts';
import type { Marked } from './types.ts';

/** The height of a remark's words on their ground. */
export const WORDS = 20;

/** How far words keep inside the area between the ruler and the pedals, and inside the visible roll. */
export const INSET = { top: 3, bottom: 2, left: 6, right: 8 } as const;

/** Weights and sizes as written, by the passage's length: a bar or more, half a bar or more, less. */
const FACES: readonly (readonly [Ticks, number, number])[] = [
  [2880, 600, 16],
  [1440, 500, 14.5],
  [0, 400, 13.5],
];

/**
 * Where the piece is played most exaggerated (×1.9), words are drawn `SWELL` times as large as
 * written and thickened by a stroke `HEAVIER` pixels wide; the less it is, the smaller and lighter,
 * down to as written at ×1. They are laid out at their largest, so they never move for it.
 */
export const SWELL = 1.15;
const HEAVIER = 0.65;

/** How words are drawn: scaled down from their layout, and thickened by a stroke this wide. */
export interface Swell {
  readonly scale: number;
  readonly stroke: number;
}

/** How words are drawn at an exaggeration from 0 to 1. */
export function swellAt(exaggerated: number): Swell {
  const most = clamp(exaggerated, 0, 1);
  return { scale: lerp(1 / SWELL, 1, most), stroke: HEAVIER * most };
}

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

  /** The font a remark's words are laid out in, at their largest: the longer its passage, the larger. */
  face(marked: Marked): string {
    return this.faceOf(marked.remark);
  }

  faceOf({ about }: Remark): string {
    const reach = about.kind === 'piece' ? Infinity : about.to - about.from;
    const [, weight, size] = FACES.find(([least]) => reach >= least) ?? FACES[FACES.length - 1];
    return `${weight} ${Math.round(size * SWELL * 100) / 100}px ${this.#sheet.palette.serif}`;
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

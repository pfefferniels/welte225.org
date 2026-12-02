// The corrections' texts at the Corrections stop, laid out as the ideas' words are at rest (words.ts):
// each over its shift's hull, whole where it is free, else cut against its neighbours or moved by
// whole lines (geometry.ts, `placeWords`), the widest hulls' first; where nothing fits it waits to be
// pointed at. A text stands again only a view's width on from where it stood: zoomed out, each once.
// The shift pointed at has its text in full over its hull.
import type { Room } from './aside.ts';
import { clamp, LEAST, placeWords, smoothstep } from './geometry.ts';

/** How far a text stands over the top of its hull. */
const OVER = 3;

/** A shift's text to be laid out: its hull across the sheet and the hull's top, and the text's whole width. */
export interface Hung {
  readonly xa: number;
  readonly xb: number;
  readonly top: number;
  readonly w: number;
}

/** Where a text stands: its middle, and the room it has either side. */
export interface Hanging {
  readonly cx: number;
  readonly cy: number;
  readonly left: number;
  readonly right: number;
}

/**
 * Of texts in the order their hulls come (at `x`), which stand at rest: each where the same text
 * did not stand less than `apart` before it.
 */
export function unrepeated(
  texts: readonly { readonly text: string; readonly x: number }[],
  apart: number,
): boolean[] {
  const stood = new Map<string, number>();
  return texts.map(({ text, x }) => {
    const before = stood.get(text);
    if (before !== undefined && x - before < apart) return false;
    stood.set(text, x);
    return true;
  });
}

/** Over a hull, at the height of a line `height` tall. */
const over = ({ top }: Hung, height: number): number => top - OVER - height / 2;

/**
 * Each text at rest, in the order given; null where it finds no room between `room`'s top and
 * bottom. `lo` and `hi` are as far as the roll reaches.
 */
export function atRest(
  words: readonly Hung[],
  height: number,
  room: Pick<Room, 'top' | 'bottom'>,
  lo: number,
  hi: number,
): (Hanging | null)[] {
  const wide = ({ xa, xb }: Hung): number => xb - xa;
  const order = words
    .map((_, k) => k)
    .sort((a, b) => wide(words[b]) - wide(words[a]) || words[a].xa - words[b].xa);
  const placed = placeWords(
    order.map((k) => {
      const word = words[k];
      return { cx: (word.xa + word.xb) / 2, cy: over(word, height), w: word.w, h: height, lo, hi };
    }),
    room.top,
    room.bottom,
  );
  const laid = words.map((): Hanging | null => null);
  order.forEach((k, i) => {
    const place = placed[i];
    const word = words[k];
    if (place)
      laid[k] = {
        cx: (word.xa + word.xb) / 2,
        cy: over(word, height) + place.off,
        left: place.left,
        right: place.left + place.width,
      };
  });
  return laid;
}

/** The text of the shift pointed at: centred over the part of its hull in view, above it, within `room`. */
export function litOver(word: Hung, height: number, room: Room): Hanging {
  const { xa, xb, w } = word;
  return {
    cx: clamp(
      (Math.max(xa, room.left) + Math.min(xb, room.right)) / 2,
      room.left + w / 2,
      room.right - w / 2,
    ),
    cy: Math.max(over(word, height), room.top + height / 2),
    left: room.left,
    right: room.right,
  };
}

/**
 * The part of a text's room in view, which as much of it as fits is drawn in, as near its middle as
 * that allows; and how far it shows, fading as that part grows narrower than its room, or than the
 * least words are cut to.
 */
export function inView(
  { left, right }: Hanging,
  room: Pick<Room, 'left' | 'right'>,
): { readonly from: number; readonly to: number; readonly shows: number } {
  const [from, to] = [Math.max(left, room.left), Math.min(right, room.right)];
  const enough = Math.max(1, Math.min(right - left, LEAST));
  return { from, to, shows: smoothstep(enough / 2, enough, to - from) };
}

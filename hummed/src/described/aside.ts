// An idea that is opened has its place to itself: where its staves, its notes and its own words
// stand, nothing of the other ideas lies over them. Their words go aside, to the nearest place that
// is free: up or down out of the band the staves take, or sideways past the end of the stretch,
// whichever is the shorter way; and where there is no such place, they give way. This is the
// reckoning of where; words.ts moves them there, with the page's easing, and back.
import { LEAST, type Rect } from './geometry.ts';

/** Where words may stand: between the ruler and the pedals, and what of the roll is seen. */
export interface Room {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

/** How far from a place words stand that have left it, and how far from other words on their line. */
const CLEAR = 6;
const APART = 14;
/** Words dodge others by whole lines, this many at the most. */
const LINES = 10;

const meets = (a: Rect, b: Rect, mx = 0, my = 0): boolean =>
  a.x < b.x + b.w + mx && a.x + a.w + mx > b.x && a.y < b.y + b.h + my && a.y + a.h + my > b.y;

/** Whether words stand in a place that is taken. */
export const within = (box: Rect, places: readonly Rect[]): boolean =>
  places.some((place) => meets(box, place));

/**
 * How far words go aside that stand in a place an opened idea takes: nothing where they stand in
 * none; else the shortest way out of all the places that leaves them clear of the other words
 * (`others`) and in the room there is: up or down by whole lines beyond the place, or sideways
 * past its end, as far as enough of them stays in sight. Null where there is no such way.
 */
export function aside(
  box: Rect,
  places: readonly Rect[],
  others: readonly Rect[],
  room: Room,
): { readonly dx: number; readonly dy: number } | null {
  if (!within(box, places)) return { dx: 0, dy: 0 };
  const line = box.h + 2;
  const ways: { dx: number; dy: number }[] = [];
  for (const place of places) {
    const up = place.y - CLEAR - (box.y + box.h);
    const down = place.y + place.h + CLEAR - box.y;
    for (let k = 0; k <= LINES; k++) ways.push({ dx: 0, dy: up - k * line }, { dx: 0, dy: down + k * line });
    ways.push(
      { dx: place.x - CLEAR - (box.x + box.w), dy: 0 },
      { dx: place.x + place.w + CLEAR - box.x, dy: 0 },
    );
  }
  let best: { dx: number; dy: number; cost: number } | null = null;
  for (const { dx, dy } of ways) {
    const moved = { x: box.x + dx, y: box.y + dy, w: box.w, h: box.h };
    if (moved.y < room.top || moved.y + moved.h > room.bottom) continue;
    // sideways, enough of them has to stay in sight to be read
    const seen = Math.min(moved.x + moved.w, room.right) - Math.max(moved.x, room.left);
    if (seen < Math.min(box.w, LEAST)) continue;
    if (within(moved, places) || others.some((other) => meets(moved, other, APART, 2))) continue;
    const cost = Math.abs(dx) + Math.abs(dy) + (box.w - seen);
    if (!best || cost < best.cost) best = { dx, dy, cost };
  }
  return best && { dx: best.dx, dy: best.dy };
}

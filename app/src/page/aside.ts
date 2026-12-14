// Moving words out of the places that lit ideas take: the shortest way up, down or sideways to free
// room, or nowhere. words.ts animates the move.
import { LEAST, type Rect } from './geometry.ts';

/** Where words may stand: between the ruler and the pedals, within the visible roll. */
export interface Room {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

/** The gap kept from a place that words leave, and from other words on their line. */
const CLEAR = 6;
const APART = 14;
/** The most lines words move up or down to dodge others. */
const LINES = 10;

const meets = (a: Rect, b: Rect, mx = 0, my = 0): boolean =>
  a.x < b.x + b.w + mx && a.x + a.w + mx > b.x && a.y < b.y + b.h + my && a.y + a.h + my > b.y;

/** Whether a box overlaps any of `places`. */
export const within = (box: Rect, places: readonly Rect[]): boolean =>
  places.some((place) => meets(box, place));

/**
 * The shortest move taking `box` out of all `places` without touching `others` and staying in
 * `room`: up or down by whole lines past a place, or sideways past its end while enough stays in
 * view. No move for a box outside every place; null where there is no way out.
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
    const seen = Math.min(moved.x + moved.w, room.right) - Math.max(moved.x, room.left);
    if (seen < Math.min(box.w, LEAST)) continue;
    if (within(moved, places) || others.some((other) => meets(moved, other, APART, 2))) continue;
    const cost = Math.abs(dx) + Math.abs(dy) + (box.w - seen);
    if (!best || cost < best.cost) best = { dx, dy, cost };
  }
  return best && { dx: best.dx, dy: best.dy };
}

// Hit-testing the roll as last drawn: a remark's words or arrow, the lit remark whose place the
// pointer is over, a note, and at the stops after the ideas anything else drawn there, a correction's
// words over everything under them.
import { enclosed, type Point, type Rect } from './geometry.ts';
import type { Drawn } from './notes.ts';
import type { Hit, Marked, Thing } from './types.ts';

/** A box, and the outline within it of what is not a box (a hull). */
type Outlined = Rect & { readonly outline?: readonly Point[] };
/** A thing drawn past the ideas; or its words, which are found before what lies under them. */
export type ThingAt = Outlined & { readonly thing: Thing; readonly words?: boolean };

/** What was drawn where. */
export interface Targets {
  /** Remarks' words and arrows, in drawing order. */
  marks: (Rect & { readonly marked: Marked })[];
  /** The areas that keep a lit remark under the pointer, the pointed one first. */
  holds: (Rect & { readonly marked: Marked })[];
  rects: Drawn[];
  /** Things drawn at the stops after the ideas that are not notes of the roll. */
  things: ThingAt[];
}

export const noTargets = (): Targets => ({ marks: [], holds: [], rects: [], things: [] });

/** The slack around a note or thing that still counts as on it. */
const SLACK = 2;

const near = (r: Outlined, x: number, y: number): boolean =>
  r.outline
    ? enclosed(r.outline, x, y)
    : x >= r.x - SLACK && x <= r.x + r.w + SLACK && y >= r.y - SLACK && y <= r.y + r.h + SLACK;

/** What is at a point; `top` is the ruler's lower edge, `gutter` the roll's left edge. */
export function hitAt(targets: Targets, x: number, y: number, top: number, gutter: number): Hit {
  const above = y < top - 5;
  const onRoll = !above && x >= gutter;
  const within = (r: Rect): boolean => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  const direct = targets.marks.findLast(within)?.marked ?? null;
  const held = targets.holds.find(within)?.marked ?? null;
  // of several notes or things, the smallest
  const smallest = <T extends Outlined>(rects: readonly T[]): T | null => {
    let best: T | null = null;
    for (const r of rects) if (near(r, x, y) && (!best || r.w * r.h < best.w * best.h)) best = r;
    return best;
  };
  // words drawn last lie over the rest, and so does the place of a note no take plays: it lies over
  // the readings of the note sounding its key
  const over = onRoll
    ? (targets.things.findLast((r) => r.words === true && within(r)) ??
      targets.things.find((r) => r.thing.kind === 'unplayed' && within(r)))
    : undefined;
  if (over) return { direct, held, note: null, thing: over.thing, above };
  const note = onRoll ? (smallest(targets.rects)?.note ?? null) : null;
  const thing = !note && onRoll ? (smallest(targets.things)?.thing ?? null) : null;
  return { direct, held, note, thing, above };
}

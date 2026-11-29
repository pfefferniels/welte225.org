// What the pointer finds on the roll as it was last drawn: a remark's words or its arrow; the
// remark that is lit, over whose passage the pointer is; a note; and at the stops after the ideas
// what is drawn there that is none of the roll's notes.
import type { Rect } from './geometry.ts';
import type { Drawn } from './notes.ts';
import type { Hit, Marked, RollNote, Thing } from './types.ts';

/** What was drawn where, for the pointer. */
export interface Targets {
  /** The remarks' words and arrows, the later drawn over the earlier. */
  marks: (Rect & { readonly marked: Marked })[];
  /** Where the pointer stays with a remark that is lit: over its notes. The one pointed at first. */
  holds: (Rect & { readonly marked: Marked })[];
  rects: Drawn[];
  shades: Drawn[];
  /** What the stops after the ideas draw that is no note of the roll. */
  things: (Rect & { readonly thing: Thing })[];
}

export const noTargets = (): Targets => ({ marks: [], holds: [], rects: [], shades: [], things: [] });

/** What is at a point; `top` is the ruler's lower edge, `gutter` the roll's left one. */
export function hitAt(targets: Targets, x: number, y: number, top: number, gutter: number): Hit {
  const above = y < top - 5;
  const within = (r: Rect): boolean => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  const direct = targets.marks.findLast(within)?.marked ?? null;
  const held = targets.holds.find(within)?.marked ?? null;
  let note: RollNote | null = null;
  if (!above && x >= gutter) {
    // the note itself, else the note whose shadow is there; of several, the smallest
    for (const rects of [targets.rects, targets.shades]) {
      let best: Drawn | null = null;
      for (const rect of rects) {
        if (x < rect.x - 2 || x > rect.x + rect.w + 2 || y < rect.y - 2 || y > rect.y + rect.h + 2) continue;
        if (!best || rect.w * rect.h < best.w * best.h) best = rect;
      }
      if (best) {
        note = best.note;
        break;
      }
    }
  }
  // the dotted place of a note that no take plays lies on the readings of the note that sounds its
  // key: within it, it is what is pointed at
  const place =
    above || x < gutter ? undefined : targets.things.find((r) => r.thing.kind === 'unplayed' && within(r));
  if (place) return { direct, held, note: null, thing: place.thing, above };
  let thing: Thing | null = null;
  if (!note && !above && x >= gutter) {
    let least = Infinity;
    for (const r of targets.things) {
      if (x < r.x - 2 || x > r.x + r.w + 2 || y < r.y - 2 || y > r.y + r.h + 2 || r.w * r.h >= least)
        continue;
      least = r.w * r.h;
      thing = r.thing;
    }
  }
  return { direct, held, note, thing, above };
}

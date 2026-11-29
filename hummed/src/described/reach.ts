// What a set of notes takes of the roll along its clock: from when to when they sound. An idea that
// is lit has the stretch of its notes, and of those played around them, to itself (roll.ts,
// words.ts); shown at a level, the stretch goes over into what that level plays there.
import type { Ms } from '../shared/units.ts';

/** What a set of notes takes of the roll: from when the first sounds to when the last ends. */
export interface Reach {
  readonly from: Ms;
  readonly to: Ms;
}

export function reachOf(notes: readonly { readonly ms: Ms; readonly msEnd: Ms }[]): Reach | null {
  if (notes.length === 0) return null;
  let [from, to] = [Infinity, -Infinity];
  for (const note of notes) {
    from = Math.min(from, note.ms);
    to = Math.max(to, note.msEnd);
  }
  return { from, to };
}

/** What two reaches take together: from the earlier beginning to the later end. */
export function bothReaches(a: Reach | null, b: Reach | null): Reach | null {
  if (!a || !b) return a ?? b;
  return { from: Math.min(a.from, b.from), to: Math.max(a.to, b.to) };
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** One reach on its way to another: where only one of them is, that one. */
export function mixReach(a: Reach | null, b: Reach | null, t: number): Reach | null {
  if (!a || !b) return a ?? b;
  return { from: lerp(a.from, b.from, t), to: lerp(a.to, b.to, t) };
}

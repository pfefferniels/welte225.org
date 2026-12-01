// The time span a set of notes takes on the roll, and how two spans combine and blend.
import type { Ms } from '../shared/units.ts';
import { lerp } from './geometry.ts';

/** From when the first note sounds to when the last ends. */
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

/** The span covering both. */
export function bothReaches(a: Reach | null, b: Reach | null): Reach | null {
  if (!a || !b) return a ?? b;
  return { from: Math.min(a.from, b.from), to: Math.max(a.to, b.to) };
}

/** `a` blended towards `b` by `t`; where only one exists, that one. */
export function mixReach(a: Reach | null, b: Reach | null, t: number): Reach | null {
  if (!a || !b) return a ?? b;
  return { from: lerp(a.from, b.from, t), to: lerp(a.to, b.to, t) };
}

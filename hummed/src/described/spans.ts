// Where the staves stand: only where notes stand on them. At rest the roll has no staff at all;
// an idea that is lit brings the lines of the staves its notes are written on, over the stretch
// they sound in, and they come and go softly at its two ends. This is the reckoning of it: what a
// set of notes takes of the roll, and how much of a staff's lines there is along the canvas where
// several such stretches lie over each other. staves.ts draws it.
import type { Ms } from '../shared/units.ts';
import type { StaffName } from './staff.ts';

export const STAVES: readonly StaffName[] = ['treble', 'bass'];

/** How much there is of each staff. */
export type OnStaves = Readonly<Record<StaffName, number>>;

/** What a set of notes takes of the roll: from when to when they sound, and how much of each staff they are on. */
export interface Reach {
  readonly from: Ms;
  readonly to: Ms;
  readonly on: OnStaves;
}

/**
 * The reach of notes: the staff of a note that counts wholly is wholly there, the staff of notes
 * that count for less (those played around an idea's own) as much as they do.
 */
export function reachOf(
  notes: readonly {
    readonly staff: StaffName;
    readonly ms: Ms;
    readonly msEnd: Ms;
    readonly weight?: number;
  }[],
): Reach | null {
  if (notes.length === 0) return null;
  const on = { treble: 0, bass: 0 };
  let [from, to] = [Infinity, -Infinity];
  for (const note of notes) {
    from = Math.min(from, note.ms);
    to = Math.max(to, note.msEnd);
    on[note.staff] = Math.max(on[note.staff], note.weight ?? 1);
  }
  return { from, to, on };
}

/** What two reaches take together: from the earlier beginning to the later end, each staff as much as it is in either. */
export function bothReaches(a: Reach | null, b: Reach | null): Reach | null {
  if (!a || !b) return a ?? b;
  return {
    from: Math.min(a.from, b.from),
    to: Math.max(a.to, b.to),
    on: { treble: Math.max(a.on.treble, b.on.treble), bass: Math.max(a.on.bass, b.on.bass) },
  };
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** One reach on its way to another: where only one of them is, that one, as much as there is of it. */
export function mixReach(a: Reach | null, b: Reach | null, t: number): Reach | null {
  const less = (reach: Reach, by: number): Reach => ({
    ...reach,
    on: { treble: reach.on.treble * by, bass: reach.on.bass * by },
  });
  if (!a) return b && less(b, t);
  if (!b) return less(a, 1 - t);
  return {
    from: lerp(a.from, b.from, t),
    to: lerp(a.to, b.to, t),
    on: { treble: lerp(a.on.treble, b.on.treble, t), bass: lerp(a.on.bass, b.on.bass, t) },
  };
}

/** A stretch of a staff with notes on it: the staff is drawn there, as much as there is of the notes. */
export interface StaffSpan {
  readonly staff: StaffName;
  readonly from: Ms;
  readonly to: Ms;
  readonly alpha: number;
  /** Over how long it comes at its beginning and goes at its end; null for a few pixels. */
  readonly fade: readonly [Ms, Ms] | null;
}

/** The spans of a reach: one for each staff it is on. */
export const spansOf = (reach: Reach | null, alpha: number): StaffSpan[] =>
  reach
    ? STAVES.flatMap((staff): StaffSpan[] =>
        alpha * reach.on[staff] > 0.01
          ? [
              {
                staff,
                from: reach.from,
                to: reach.to,
                alpha: alpha * reach.on[staff],
                fade: null,
              },
            ]
          : [],
      )
    : [];

/**
 * A stretch of lines on the canvas: nothing at `xa`, all of `alpha` after `comes` pixels, and
 * nothing again at `xb`, going over the last `goes`.
 */
export interface Soft {
  readonly xa: number;
  readonly xb: number;
  readonly comes: number;
  readonly goes: number;
  readonly alpha: number;
}

/** A stretch too short for its two ends has them meet in its middle. */
export function soft(xa: number, xb: number, comes: number, goes: number, alpha: number): Soft {
  const fit = Math.min(1, Math.max(0, xb - xa) / Math.max(1, comes + goes));
  return { xa, xb, comes: Math.max(0.01, comes * fit), goes: Math.max(0.01, goes * fit), alpha };
}

const strengthAt = ({ xa, xb, comes, goes, alpha }: Soft, x: number): number =>
  x <= xa || x >= xb ? 0 : alpha * Math.min(1, (x - xa) / comes, (xb - x) / goes);

/**
 * How much of a staff's lines there is from `from` to `to`, where stretches lie over each other
 * and `floor` of them is there everywhere: the strongest at each place, given at every corner of a
 * stretch; from one corner to the next it goes straight. Lines drawn one over the other would be
 * the darker where two stretches meet.
 */
export function profile(
  stretches: readonly Soft[],
  floor: number,
  from: number,
  to: number,
): { readonly x: number; readonly alpha: number }[] {
  const corners = new Set([from, to]);
  for (const { xa, xb, comes, goes } of stretches)
    for (const x of [xa, xa + comes, xb - goes, xb]) if (x > from && x < to) corners.add(x);
  return [...corners]
    .sort((a, b) => a - b)
    .map((x) => ({ x, alpha: Math.max(floor, ...stretches.map((stretch) => strengthAt(stretch, x))) }));
}

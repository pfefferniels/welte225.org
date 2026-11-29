// The maps that tie the layers to the score: a date of the score, a time of a take, a place on the
// roll's axis, each from the next. A take is at a date when the first note of that date sounds
// (straight lines between, as the site's reader of a take has it, take/roll.ts); the roll is at a
// place at a time by the law the emulation moves it by, fitted to the take's notes and their holes.
import type { Ms, Ticks } from '../../shared/units.ts';
import type { AxisMm, Take, TakeOnRoll } from './types.ts';

type Knots = readonly (readonly [number, number])[];

/**
 * A value read off knots that ascend in both: straight between them, and on beyond the first and
 * the last at the pace of the nearest two. `of` says which of the two is given.
 */
function through(knots: Knots, x: number, of: 0 | 1): number {
  const to = of === 0 ? 1 : 0;
  if (knots.length === 0) return NaN;
  if (knots.length === 1) return knots[0][to];
  let lo = 0;
  let hi = knots.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (knots[mid][of] <= x) lo = mid;
    else hi = mid;
  }
  const [a, b] = [knots[lo], knots[hi]];
  return a[to] + ((x - a[of]) * (b[to] - a[to])) / (b[of] - a[of]);
}

/** When a take is at a date of the score, on the take's own clock. */
export const msAtDate = (take: Pick<Take, 'dates'>, date: Ticks): Ms => through(take.dates, date, 0);
/** The date of the score a take is at, at a time of its own clock. */
export const dateAtMs = (take: Pick<Take, 'dates'>, ms: Ms): Ticks => through(take.dates, ms, 1);

type Law = Pick<TakeOnRoll, 'x0' | 'v' | 'a'>;

/** Where the roll is on the axis at a time of the take. */
export const mmAtMs = ({ x0, v, a }: Law, ms: Ms): AxisMm =>
  x0 + v * (ms / 1000) + (a * (ms / 1000) ** 2) / 2;
/** When the take is at a place on the axis. */
export const msAtMm = ({ x0, v, a }: Law, mm: AxisMm): Ms =>
  1000 * (Math.abs(a) < 1e-12 ? (mm - x0) / v : (Math.sqrt(v * v + 2 * a * (mm - x0)) - v) / a);

/** Where the roll is on the axis at a date of the score, as a take plays it. */
export const mmAtDate = (take: Pick<Take, 'dates'>, law: Law, date: Ticks): AxisMm =>
  mmAtMs(law, msAtDate(take, date));
/** The date of the score at a place on the axis, as a take plays it. */
export const dateAtMm = (take: Pick<Take, 'dates'>, law: Law, mm: AxisMm): Ticks =>
  dateAtMs(take, msAtMm(law, mm));

/**
 * The knots of a take's map: the first note to sound of every date. A date whose first note does
 * not come after the date before's is left out, so that the map ascends in both.
 */
export function datesOf(notes: readonly { readonly date: Ticks; readonly ms: Ms }[]): [Ticks, Ms][] {
  const first = new Map<Ticks, Ms>();
  for (const { date, ms } of notes) first.set(date, Math.min(first.get(date) ?? Infinity, ms));
  const knots: [Ticks, Ms][] = [];
  for (const knot of [...first].sort((a, b) => a[0] - b[0]))
    if (knots.length === 0 || knot[1] > knots[knots.length - 1][1]) knots.push(knot);
  return knots;
}

/**
 * The law `mm = x0 + v·t + a·t²/2` that lies nearest to points of [seconds, mm], by least squares,
 * and how far the points lie from it.
 */
export function fitLaw(points: readonly (readonly [number, number])[]): Law & { rms: number; worst: number } {
  // the normal equations of a parabola, solved by elimination
  const basis = (t: number): number[] => [1, t, t * t];
  const m = [0, 1, 2].map(() => [0, 0, 0, 0]);
  for (const [t, mm] of points) {
    const row = basis(t);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) m[i][j] += row[i] * row[j];
      m[i][3] += row[i] * mm;
    }
  }
  for (let i = 0; i < 3; i++) {
    let pivot = i;
    for (let r = i + 1; r < 3; r++) if (Math.abs(m[r][i]) > Math.abs(m[pivot][i])) pivot = r;
    [m[i], m[pivot]] = [m[pivot], m[i]];
    for (let r = 0; r < 3; r++) {
      if (r === i) continue;
      const factor = m[r][i] / m[i][i];
      for (let c = i; c < 4; c++) m[r][c] -= factor * m[i][c];
    }
  }
  const [x0, v, half] = m.map((row, i) => row[3] / row[i]);
  const law = { x0, v, a: 2 * half };
  const apart = points.map(([t, mm]) => Math.abs(mm - mmAtMs(law, t * 1000)));
  return {
    ...law,
    rms: Math.sqrt(apart.reduce((sum, d) => sum + d * d, 0) / Math.max(1, apart.length)),
    worst: Math.max(0, ...apart),
  };
}

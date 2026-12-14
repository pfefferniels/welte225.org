// Where the roll is on its axis at a time of a take: the law the emulation moves it by, fitted to
// the take's notes and the holes they are read from.
import type { Ms } from '../../shared/units.ts';
import type { AxisMm, TakeOnRoll } from './types.ts';

type Law = Pick<TakeOnRoll, 'x0' | 'v' | 'a'>;

/** Where the roll is on the axis at a time of the take. */
export const mmAtMs = ({ x0, v, a }: Law, ms: Ms): AxisMm =>
  x0 + v * (ms / 1000) + (a * (ms / 1000) ** 2) / 2;
/** When the take is at a place on the axis. */
export const msAtMm = ({ x0, v, a }: Law, mm: AxisMm): Ms =>
  1000 * (Math.abs(a) < 1e-12 ? (mm - x0) / v : (Math.sqrt(v * v + 2 * a * (mm - x0)) - v) / a);

/**
 * The law `mm = x0 + v·t + a·t²/2` nearest to points of [seconds, mm], by least squares, and how far
 * the points lie from it.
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

// A performance's clock: score time to performed time and back.
import { lowerBoundBy } from 'espressivo';
import { interp } from '../shared/math.ts';
import type { ControlPoint, Note } from '../shared/performance.ts';
import { QUARTER, type Ms, type Ticks } from '../shared/units.ts';

/** A score position and when it is performed. */
type Point = readonly [tick: Ticks, ms: Ms];

const round4 = (x: number): number => Math.round(x * 1e4) / 1e4;
/** How near another point a rolled chord's first note must be not to be needed: a beat. */
const BEAT: Ticks = QUARTER;

const byTick = (a: Point, b: Point): number => a[0] - b[0] || a[1] - b[1];

/** When the first ornamented note of each date is struck. */
function firstsOfRolls(notes: readonly Note[]): Point[] {
  const firsts = new Map<Ticks, Ms>();
  for (const { ornamented, date, onMs } of notes)
    if (ornamented) firsts.set(date, Math.min(firsts.get(date) ?? Infinity, onMs));
  return [...firsts];
}

/** The points no other of `near` lies within a beat of. O((points + near) × log near). */
function lonely(points: readonly Point[], near: readonly Point[]): Point[] {
  const sorted = near.toSorted(byTick);
  return points.filter(([tick]) => {
    const i = lowerBoundBy(sorted, ([other]) => other, tick);
    const after = sorted.at(i)?.[0] ?? Infinity;
    const before = i > 0 ? sorted[i - 1][0] : -Infinity;
    return after - tick >= BEAT && tick - before >= BEAT;
  });
}

/** Where the last notes to end do, and when the last of them does; none without notes. */
function endOf(notes: readonly Note[]): Point[] {
  const ends = notes.map((note): Point => [round4(note.date + note.duration), note.endMs]);
  if (ends.length === 0) return [];
  const last = ends.reduce((latest, [tick]) => Math.max(latest, tick), -Infinity);
  const ms = ends.reduce((latest, [tick, end]) => (tick === last ? Math.max(latest, end) : latest), 0);
  return [[last, round4(ms)]];
}

/** The points that go on from the last one kept, in both. */
function ascending(points: readonly Point[]): Point[] {
  const kept: Point[] = [];
  for (const point of points) {
    const last = kept.at(-1);
    if (!last || (point[0] > last[0] && point[1] > last[1])) kept.push(point);
  }
  return kept;
}

/**
 * Score time to performed time and back, through every unornamented onset, the first note of a chord
 * rolled whole where no other point lies within a beat of it, every pedal change, and the end of the
 * last chord, so that a note or air there keeps its length.
 */
// [knowledge] A roll's first note stands for its chord only where nothing else does: before the beat,
// it would unsettle the tempo the voice reads; but the reductions roll nearly every chord and have no
// pedal. The points are thinned to ascending ones because a note struck inexactly can come after a
// pedal change at a later tick, which is not moved.
export class Clock {
  /** Score positions, increasing. */
  readonly ticks: readonly Ticks[];
  /** Their performed times, increasing. */
  readonly ms: readonly Ms[];

  constructor(notes: readonly Note[], sustain: readonly ControlPoint[]) {
    const steady = [
      ...notes.filter((note) => !note.ornamented).map((note): Point => [note.date, note.onMs]),
      ...sustain.map((move): Point => [move.date, move.ms]),
    ].map(([tick, ms]): Point => [round4(tick), round4(ms)]);
    const rolled = lonely(firstsOfRolls(notes), steady).map(([tick, ms]): Point => [
      round4(tick),
      round4(ms),
    ]);
    const points = ascending([...steady, ...rolled, ...endOf(notes)].sort(byTick));
    this.ticks = points.map(([tick]) => tick);
    this.ms = points.map(([, ms]) => ms);
  }

  toMs(tick: Ticks): Ms {
    return interp(tick, this.ticks, this.ms);
  }

  toTicks(ms: Ms): Ticks {
    return interp(ms, this.ms, this.ticks);
  }
}

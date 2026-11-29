// What a setting that sounds weighs: a course of gains in context time, piecewise linear, as an
// AudioParam plays a series of linear ramps, so that the page knows what is heard without asking
// the audio thread. It comes in as a sine and goes out as a cosine, an equal-power crossfade's two
// halves, from wherever it is.

/** A gain at a time: where a ramp ends, and the next one begins. */
export interface Point {
  readonly time: number;
  readonly value: number;
}

/** The longest stretch a ramp covers within a fade: the cosine is drawn straight between its points. */
export const FADE_STEP = 0.004;
/** The fewest ramps a fade has. */
const FEWEST = 8;

/** The times of a fade's points after its start: evenly over its length, no further apart than a step. */
function steps(start: number, length: number): number[] {
  const n = Math.max(FEWEST, Math.ceil(length / FADE_STEP));
  return Array.from({ length: n }, (_, i) => start + (length * (i + 1)) / n);
}

/** An equal-power crossfade's gains: the one going out, and the one coming in, at a phase from 0 to 1. */
const fadeOutGain = (phase: number): number => Math.cos((Math.PI / 2) * Math.min(1, Math.max(0, phase)));
const fadeInGain = (phase: number): number => Math.sin((Math.PI / 2) * Math.min(1, Math.max(0, phase)));

export class Weight {
  /** The course, in time order: held before the first point and after the last. */
  readonly #points: Point[];
  /**
   * When it has faded out for good, once it has been faded out: kept apart from the course, which
   * forgets its points as the audio thread plays them.
   */
  #end: number | null = null;

  constructor(time: number, value: number) {
    this.#points = [{ time, value }];
  }

  /** A setting that comes in from nothing over `length` from `time`. */
  static fadingIn(time: number, length: number): Weight {
    const weight = new Weight(time, 0);
    for (const t of steps(time, length))
      weight.#points.push({ time: t, value: fadeInGain((t - time) / length) });
    return weight;
  }

  get points(): readonly Point[] {
    return this.#points;
  }

  /** When it has gone for good: the end of a fade out, or null while it still sounds on. */
  get end(): number | null {
    return this.#end;
  }

  /** The gain at a time. */
  at(time: number): number {
    const points = this.#points;
    const first = points.at(0);
    if (!first || time <= first.time) return first?.value ?? 0;
    let lo = 0;
    let hi = points.length - 1;
    if (time >= points[hi].time) return points[hi].value;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (points[mid].time <= time) lo = mid;
      else hi = mid;
    }
    const a = points[lo];
    const b = points[hi];
    return a.value + ((b.value - a.value) * (time - a.time)) / (b.time - a.time);
  }

  /**
   * Fade out from wherever it is at `time`, over `length`: the course is kept up to then and ends
   * there, at its gain then, and goes on from there to nothing. Returns the points that come after
   * `time`; the first of all is the point at `time` itself, which an AudioParam reaches by a ramp
   * along the course it was on.
   */
  fadeOut(time: number, length: number): readonly Point[] {
    const from = this.at(time);
    const kept = this.#points.filter((p) => p.time <= time);
    const added: Point[] = [];
    if (kept[kept.length - 1]?.time !== time) added.push({ time, value: from });
    for (const t of steps(time, length))
      added.push({ time: t, value: from * fadeOutGain((t - time) / length) });
    // the last at nothing exactly; one gone already by then stays gone from when it went
    added[added.length - 1] = { time: time + length, value: 0 };
    this.#points.length = 0;
    this.#points.push(...kept, ...added);
    const gone = this.#end;
    this.#end = from === 0 && gone !== null && gone <= time ? gone : time + length;
    return added;
  }

  /** Forget the course before `time`, as the audio thread has: only what is still to come is kept. */
  forget(time: number): void {
    const points = this.#points;
    let k = 0;
    while (k + 1 < points.length && points[k + 1].time <= time) k++;
    if (k > 0) points.splice(0, k);
  }
}

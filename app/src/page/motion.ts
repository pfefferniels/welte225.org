// Animation on the roll: one duration and one easing for every transition, and no transition for
// readers who prefer reduced motion.
import type { Ms } from '../shared/units.ts';

/** How long every transition takes. */
export const GLIDE: Ms = 280;

let calm: MediaQueryList | undefined;

/** The transition time for this reader: `GLIDE`, or 0 where reduced motion is preferred. */
export function glideTime(): Ms {
  calm ??= window.matchMedia('(prefers-reduced-motion: reduce)');
  return calm.matches ? 0 : GLIDE;
}

/** Cubic ease-in-out on 0 to 1, clamped. */
export function ease(t: number): number {
  const u = Math.min(1, Math.max(0, t));
  return u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
}

/** A value easing towards a target; re-aimed mid-way, it continues from where it is. */
export class Eased {
  #from: number;
  #to: number;
  #start = 0;
  #duration: Ms = 0;

  constructor(value: number) {
    this.#from = value;
    this.#to = value;
  }

  get target(): number {
    return this.#to;
  }

  at(now: number): number {
    if (this.#duration <= 0 || now - this.#start >= this.#duration) return this.#to;
    return this.#from + (this.#to - this.#from) * ease((now - this.#start) / this.#duration);
  }

  moving(now: number): boolean {
    return this.#from !== this.#to && this.#duration > 0 && now - this.#start < this.#duration;
  }

  /** Head for `target` from the value at `now`, over `duration` (0: at once). */
  aim(target: number, now: number, duration: Ms): void {
    if (target === this.#to) return;
    this.#from = this.at(now);
    this.#to = target;
    this.#start = now;
    this.#duration = duration;
  }

  /** Move both the current value and the target by `by` at once. */
  shift(by: number): void {
    this.#from += by;
    this.#to += by;
  }
}

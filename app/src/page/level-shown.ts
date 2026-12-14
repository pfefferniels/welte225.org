// A level shown on the roll, the transition to it from the level shown before, and the voice's
// sound laid on either while the transition lasts.
import { lerp } from './geometry.ts';
import { between, type Between } from './level-notes.ts';
import type { Laid } from './level-voice.ts';
import type { Level } from './levels.ts';
import { ease, GLIDE } from './motion.ts';

/** A transition at a moment: the amounts of each side, and how far it has replaced what it stands for. */
export interface LevelAt {
  readonly between: Between;
  readonly left: number;
  readonly right: number;
  readonly move: number;
  readonly voiced: number;
  /** How much of the roll's own notes it has replaced (1: all). */
  readonly share: number;
}

export class ShownLevel {
  #level: Level | null = null;
  #voiced = 0;
  #way: { readonly between: Between; readonly voiced: number; readonly start: number } | null = null;
  #sounding: readonly Laid[] = [];

  get level(): Level | null {
    return this.#level;
  }

  /** The voice's sound laid on the level shown and on the level on its way out. */
  get sounding(): readonly Laid[] {
    return this.#sounding;
  }

  /**
   * Shows `level` (null: the roll's own notes) with its voice at `voiced`, the transition starting at
   * `start` (−Infinity: none). Returns false where it is shown already.
   */
  show(level: Level | null, voiced: number, start: number): boolean {
    if (level === this.#level) return false;
    this.#way = { between: between(this.#level, level), voiced: this.#voiced, start };
    this.#level = level;
    this.#voiced = voiced;
    return true;
  }

  /** Keeps what of `laid` lies on the level shown, and the sound on the level on its way out; fades the pictures in. */
  sound(laid: readonly Laid[], now: number, glide: number): void {
    const out = this.#way?.between.left ?? null;
    const leaving = out ? this.#sounding.filter((one) => one.level === out) : [];
    this.#sounding = [...laid.filter((one) => one.level === this.#level), ...leaving];
    for (const { sung } of this.#sounding) sung.there.aim(1, now, glide);
  }

  /** The transition at `now`; null once it has ended on the roll's own notes. */
  at(now: number): LevelAt | null {
    const way = this.#way;
    if (!way) return null;
    const t = ease((now - way.start) / GLIDE);
    const { left, right } = way.between;
    if (t >= 1 && !right) {
      this.#way = null;
      return null;
    }
    return {
      between: way.between,
      left: 1 - t,
      right: t,
      move: t,
      voiced: lerp(way.voiced, this.#voiced, t),
      share: left && right ? 1 : right ? t : 1 - t,
    };
  }

  /** Whether the transition or a sound's fade is under way. */
  moving(now: number): boolean {
    return (
      (this.#way !== null && now - this.#way.start < GLIDE) ||
      this.#sounding.some((one) => one.sung.there.moving(now))
    );
  }
}

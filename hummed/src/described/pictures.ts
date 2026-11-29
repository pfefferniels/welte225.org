// The player's pictures of levels (passage.ts: `picture`), asked for once each, kept, and laid on
// the roll (levels.ts): each as it is, and with an idea brought out in it while that idea is chosen.
import { emphasisKey } from '../shared/emphasis.ts';
import { broughtOut, layLevel, type Ground, type Level } from './levels.ts';
import type { Emphasis, PassagePlayer, Picture } from './passage.ts';
import type { Marked } from './types.ts';

/** How many levels with an idea brought out are kept: what the fader has gone through of late. */
const BROUGHT_KEPT = 48;

/** An idea to bring out, and how. */
export interface BroughtOut {
  readonly marked: Marked;
  readonly emphasis: Emphasis;
}

export class Pictures {
  readonly #player: Pick<PassagePlayer, 'picture'>;
  readonly #elaborations: readonly number[];
  /** Told when a picture has come: its level is to be shown anew, gliding or not. */
  readonly #come: (level: number, glide: boolean) => void;
  #ground: Ground | null = null;
  readonly #pictures = new Map<number, Picture>();
  readonly #plain = new Map<number, Level>();
  /**
   * The levels with an idea brought out, by level, idea and emphasis; for each level the one made
   * last, and whose idea it is of; and the levels one is being made for.
   */
  readonly #brought = new Map<string, Level>();
  readonly #latest = new Map<number, { readonly of: string; readonly level: Level }>();
  readonly #making = new Set<number>();
  readonly #asked = new Set<number>();

  /** `elaborations` are the settings of the levels, by index. */
  constructor(
    player: Pick<PassagePlayer, 'picture'>,
    elaborations: readonly number[],
    come: (level: number, glide: boolean) => void,
  ) {
    this.#player = player;
    this.#elaborations = elaborations;
    this.#come = come;
  }

  /** The roll the levels are laid on, once it is there. */
  set ground(ground: Ground) {
    this.#ground = ground;
  }

  /** Ask for a level's picture, once; it is laid on the roll when it comes. */
  async want(level: number): Promise<void> {
    const ground = this.#ground;
    if (!ground || this.#asked.has(level)) return;
    this.#asked.add(level);
    try {
      const picture = await this.#player.picture(this.#elaborations[level]);
      this.#pictures.set(level, picture);
      this.#plain.set(level, layLevel(picture, ground));
      this.#come(level, false);
    } catch (error) {
      console.warn('A level could not be drawn.', error);
    }
  }

  /**
   * A level as it is to be drawn: with an idea brought out in it where that picture has come; else
   * as the last one made for that idea has it, or as it is. Null while there is nothing of it.
   *
   * One picture is made at a time for a level, the next asked for once it has come, wherever the
   * fader is by then: they come in order, and none is shown after a newer one.
   */
  laid(level: number, idea: BroughtOut | null): Level | null {
    const ground = this.#ground;
    const plain = this.#plain.get(level) ?? null;
    const picture = this.#pictures.get(level);
    const heard = idea?.marked.heard;
    if (!ground || !plain || !picture || !idea || !heard) return plain;
    const of = idea.marked.remark.id;
    const key = `${level} ${of} ${emphasisKey(idea.emphasis)}`;
    const made = this.#brought.get(key);
    if (made) {
      this.#latest.set(level, { of, level: made });
      return made;
    }
    const latest = this.#latest.get(level);
    if (this.#making.has(level)) return latest?.of === of ? latest.level : plain;
    this.#making.add(level);
    this.#player
      .picture(this.#elaborations[level], idea.emphasis)
      .then((out) => {
        // through the clock of the level as it is, the two set together where the passage begins
        const moved = layLevel(out, ground, picture.clock, heard.from);
        const brought = broughtOut(plain, moved, heard);
        this.#brought.set(key, brought);
        this.#latest.set(level, { of, level: brought });
        const oldest = this.#brought.keys().next();
        if (this.#brought.size > BROUGHT_KEPT && !oldest.done) this.#brought.delete(oldest.value);
      })
      .catch((error: unknown) => {
        console.warn('An idea could not be brought out in the picture of a level.', error);
      })
      .finally(() => {
        this.#making.delete(level);
        this.#come(level, true);
      });
    return latest?.of === of ? latest.level : plain;
  }
}

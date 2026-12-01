// The player's picture of a level (passage.ts: `picture`), asked for once, kept, and laid on the
// roll (levels.ts): as it is, and with an idea brought out in it while that idea is chosen.
import { emphasisKey } from '../shared/emphasis.ts';
import { broughtOut, layLevel, type Ground, type Level } from './levels.ts';
import type { Emphasis, PassagePlayer, Picture } from './passage.ts';
import type { Marked } from './types.ts';

/** How many pictures with an idea brought out are kept: what the fader has gone through of late. */
const BROUGHT_KEPT = 48;

/** An idea to bring out, and how. */
export interface BroughtOut {
  readonly marked: Marked;
  readonly emphasis: Emphasis;
}

export class Pictures {
  readonly #player: Pick<PassagePlayer, 'picture'>;
  readonly #elaboration: number;
  /** Told when a picture has come: the level is to be shown anew, gliding or not. */
  readonly #come: (glide: boolean) => void;
  #ground: Ground | null = null;
  #picture: Picture | null = null;
  #plain: Level | null = null;
  /**
   * The level with an idea brought out, by idea and emphasis; the one made last, and whose idea it
   * is of; and whether one is being made.
   */
  readonly #brought = new Map<string, Level>();
  #latest: { readonly of: string; readonly level: Level } | null = null;
  #making = false;
  #asked = false;

  /** `elaboration` is the level's setting. */
  constructor(player: Pick<PassagePlayer, 'picture'>, elaboration: number, come: (glide: boolean) => void) {
    this.#player = player;
    this.#elaboration = elaboration;
    this.#come = come;
  }

  /** The roll the levels are laid on, once it is there. */
  set ground(ground: Ground) {
    this.#ground = ground;
  }

  /** Ask for the level's picture, once; it is laid on the roll when it comes. */
  async want(): Promise<void> {
    const ground = this.#ground;
    if (!ground || this.#asked) return;
    this.#asked = true;
    try {
      const picture = await this.#player.picture(this.#elaboration);
      this.#picture = picture;
      this.#plain = layLevel(picture, ground);
      this.#come(false);
    } catch (error) {
      console.warn('A level could not be drawn.', error);
    }
  }

  /**
   * The level as it is to be drawn: with an idea brought out in it where that picture has come;
   * else as the last one made for that idea has it, or as it is. Null while there is nothing of it.
   *
   * One picture is made at a time, the next asked for once it has come, wherever the fader is by
   * then: they come in order, and none is shown after a newer one.
   */
  laid(idea: BroughtOut | null): Level | null {
    const ground = this.#ground;
    const plain = this.#plain;
    const picture = this.#picture;
    const heard = idea?.marked.heard;
    if (!ground || !plain || !picture || !idea || !heard) return plain;
    const of = idea.marked.remark.id;
    const key = `${of} ${emphasisKey(idea.emphasis)}`;
    const made = this.#brought.get(key);
    if (made) {
      this.#latest = { of, level: made };
      return made;
    }
    const latest = this.#latest;
    if (this.#making) return latest?.of === of ? latest.level : plain;
    this.#making = true;
    this.#player
      .picture(this.#elaboration, idea.emphasis)
      .then((out) => {
        // through the clock of the level as it is, the two set together where the passage begins
        const moved = layLevel(out, ground, picture.clock, heard.from);
        const brought = broughtOut(plain, moved, heard);
        this.#brought.set(key, brought);
        this.#latest = { of, level: brought };
        const oldest = this.#brought.keys().next();
        if (this.#brought.size > BROUGHT_KEPT && !oldest.done) this.#brought.delete(oldest.value);
      })
      .catch((error: unknown) => {
        console.warn('An idea could not be brought out in the picture of a level.', error);
      })
      .finally(() => {
        this.#making = false;
        this.#come(true);
      });
    return latest?.of === of ? latest.level : plain;
  }
}

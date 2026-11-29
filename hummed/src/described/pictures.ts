// The levels as the player pictures them (passage.ts: `picture`), asked for once each, kept, and
// laid on the roll (levels.ts): each as it is, and with an idea brought out in it for as long as
// that idea is chosen.
import type { Emphasis, PassagePlayer, Picture } from './passage.ts';
import { broughtOut, layLevel, type Ground, type Level } from './levels.ts';
import type { Marked } from './types.ts';

/** How many levels with an idea brought out are kept: what a slider has gone through of late. */
const BROUGHT_KEPT = 48;

/** An idea to bring out, and how: the instructions it wrote, and by how much. */
export interface BroughtOut {
  readonly marked: Marked;
  readonly emphasis: Emphasis;
}

export class Pictures {
  readonly #player: Pick<PassagePlayer, 'picture'>;
  readonly #elaborations: readonly number[];
  /** Told when a picture has come: the level it is of is to be shown anew, gliding or not. */
  readonly #come: (level: number, glide: boolean) => void;
  #ground: Ground | null = null;
  readonly #pictures = new Map<number, Picture>();
  readonly #plain = new Map<number, Level>();
  /**
   * The levels with an idea brought out, by level, idea and strength; for each level the one that
   * came last, and whose idea it is of; and the levels one is being made for.
   */
  readonly #brought = new Map<string, Level>();
  readonly #latest = new Map<number, { readonly of: string; readonly level: Level }>();
  readonly #making = new Set<number>();
  /** The levels whose own picture has been asked for. */
  readonly #asked = new Set<string>();

  /** `elaborations` are the settings of the levels, by their index. */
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

  /** Ask for a level's picture, once; when it has come it is laid on the roll. */
  async want(level: number): Promise<void> {
    const ground = this.#ground;
    if (!ground || this.#asked.has(String(level))) return;
    this.#asked.add(String(level));
    try {
      const picture = await this.#player.picture(this.#elaborations[level]);
      this.#pictures.set(level, picture);
      this.#plain.set(level, layLevel(picture, ground));
      this.#come(level, false);
    } catch (error) {
      console.warn('A level of the fader could not be drawn.', error);
    }
  }

  /**
   * A level as it is to be drawn: with an idea brought out in it, as strongly as asked, where that
   * picture has come; else as the one that came last for that idea has it, and until any has, as
   * it is. Null as long as there is nothing of the level.
   *
   * The strength follows a slider, which asks without end. So one picture is made at a time for a
   * level, and when it has come the next is asked for where the slider is by then: they come in
   * the order they were asked for, and none is shown after a newer one.
   */
  laid(level: number, idea: BroughtOut | null): Level | null {
    const ground = this.#ground;
    const plain = this.#plain.get(level) ?? null;
    const picture = this.#pictures.get(level);
    const heard = idea?.marked.heard;
    if (!ground || !plain || !picture || !idea || !heard) return plain;
    const of = idea.marked.remark.id;
    const key = `${level} ${of} ${idea.emphasis.factor}`;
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

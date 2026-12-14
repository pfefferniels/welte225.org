// An idea's passage as it is played and shown: the piece with its notes struck again in sixteenths,
// what the instructions the idea wrote govern as exaggerated as the fader has the piece played (the
// emphasis `base`), everything else held back the more the further that is (`heldBack`), and the
// voice humming as loud as the fader has it. The roll shows the player's picture of that over the
// passage and what is played around it (pictures.ts, levels.ts); as the passage is heard, the voice
// as it sounded takes the place of the voice guessed from its line. Where the fader has moved on since, that voice is laid on the new
// level as a guess until the passage is heard again.
import { EMPHASIS } from '../shared/emphasis.ts';
import { clip } from '../shared/math.ts';
import { ELABORATION, pianoPlays, type Plays } from '../shared/shape.ts';
import type { Ms, Ticks } from '../shared/units.ts';
import { Sung, type Laid } from './level-voice.ts';
import { within, type Level } from './levels.ts';
import { passageKey, type PassageVoice } from './passage.ts';
import type { BroughtOut, Pictures } from './pictures.ts';
import type { RollView } from './roll.ts';
import type { Marked } from './types.ts';

/** The setting of the elaboration table (shared/shape.ts) at which the piano plays this. */
export const elaborationOf = (plays: Plays): number =>
  ELABORATION.points.find((point) => pianoPlays(point) === plays) ?? ELABORATION.points[0];

/** An idea's passage is played as written, its notes struck again in sixteenths. */
export const SIXTEENTHS = elaborationOf('piece on sixteenths');
/**
 * How much is left of what an idea's instructions do not govern, where the piece is played
 * exaggerated by `factor`: all of it at ×1, less and less to nothing at ×1.9. The instructions
 * themselves are as exaggerated as everything is, so they stand out the more the further the fader is
 * toward the ideas: there, an idea of the rubato is heard on one tempo.
 */
export function heldBack(factor: number): number {
  const [least, most] = EMPHASIS.base;
  return Math.round(clip((most - factor) / (most - least), 0, 1) * 1000) / 1000;
}

/** How many passages' voices are kept as they sounded (each some 0.2 MB, and its picture). */
const VOICES_KEPT = 4;

/** What a voice is the voice of: an idea's passage, and how far everything was exaggerated in it. */
export interface Heard {
  readonly passage: string;
  readonly strength: number;
}

/**
 * The voice to guess from among those heard (`heard`, the latest last; `come` is how much of each
 * has come, 0 to 1): of the same passage, one that has come about as far as any, then the one
 * exaggerated the nearest, then the latest.
 */
export function nearest<T extends Heard & { readonly come: number }>(
  heard: readonly T[],
  wanted: Heard,
): T | null {
  const same = heard.filter(({ passage }) => passage === wanted.passage);
  const furthest = Math.max(0, ...same.map(({ come }) => come));
  let best: T | null = null;
  for (const one of same) {
    if (one.come <= 0 || one.come < 0.9 * furthest) continue;
    // as near to a millionth: strengths are sums of hundredths
    if (!best || Math.abs(one.strength - wanted.strength) <= Math.abs(best.strength - wanted.strength) + 1e-6)
      best = one;
  }
  return best;
}

/** What the roll shows of the chosen idea's passage. */
export class Local {
  readonly #pictures: Pictures;
  readonly #view: Pick<RollView, 'local' | 'sung'>;
  #prepared = false;
  /** The level shown, and the whole level it was cut from for which idea. */
  #shown: { readonly whole: Level; readonly marked: Marked; readonly cut: Level } | null = null;
  /** The cuts made, so that a level shown again is the same object and a voice laid on it stays. */
  readonly #cuts = new WeakMap<Level, { readonly marked: Marked; readonly cut: Level }>();
  /**
   * The voices the player reported last, by `passageKey`, the latest last, and each one laid; what
   * each passage shown is of; the passage the level shown is the picture of, and whether it is that
   * yet; and the guess that stands in for its voice meanwhile.
   */
  readonly #voices = new Map<string, PassageVoice>();
  readonly #sungs = new Map<string, Sung<PassageVoice>>();
  readonly #heard = new Map<string, Heard>();
  #wanted: (Heard & { readonly key: string }) | null = null;
  #sounds = false;
  #guess: Laid | null = null;

  /** `pictures` has the picture of the piece in sixteenths. */
  constructor(pictures: Pictures, view: Pick<RollView, 'local' | 'sung'>) {
    this.#pictures = pictures;
    this.#view = view;
  }

  /** An idea is chosen: the picture of the piece in sixteenths is asked for. */
  prepare(): void {
    if (this.#prepared) return;
    this.#prepared = true;
    void this.#pictures.want();
  }

  /**
   * Show the idea's passage in sixteenths, brought out as `emphasis` says, the voice as strong as
   * `voiced`; with no idea, the roll's own notes. Until its picture has come, the level as it is
   * stands in.
   */
  show(
    idea: { readonly marked: Marked; readonly emphasis?: BroughtOut['emphasis'] } | null,
    voiced: number,
    glide: boolean,
  ): void {
    if (!idea) {
      this.#shown = null;
      this.#view.local(null, 0, glide);
      this.#wanted = null;
      this.#lay();
      return;
    }
    void this.#pictures.want();
    const { marked, emphasis } = idea;
    const whole = this.#pictures.laid(emphasis ? { marked, emphasis } : null);
    if (whole && (this.#shown?.whole !== whole || this.#shown.marked !== marked))
      this.#shown = { whole, marked, cut: this.#cut(whole, marked) };
    if (!whole) this.#shown = null;
    this.#view.local(this.#shown?.cut ?? null, voiced, glide);
    this.#wanted = marked.heard && {
      key: passageKey({ ...marked.heard, elaboration: SIXTEENTHS, ...(emphasis && { emphasis }) }),
      passage: marked.remark.id,
      strength: emphasis?.base ?? 1,
    };
    if (this.#wanted) this.#heard.set(this.#wanted.key, this.#wanted);
    // the level shown is the picture of what plays once the idea is brought out in it
    this.#sounds = whole !== null && (!emphasis || whole !== this.#pictures.laid(null));
    this.#lay();
  }

  /** A level cut to an idea's passage: the same object each time. */
  #cut(whole: Level, marked: Marked): Level {
    if (!marked.heard) return whole;
    const kept = this.#cuts.get(whole);
    if (kept?.marked === marked) return kept.cut;
    const cut = within(whole, marked.heard);
    this.#cuts.set(whole, { marked, cut });
    return cut;
  }

  /**
   * The voice of a passage as it sounds, reported as it comes: drawn on the level shown where it is
   * that passage's, and as a guess where it is that passage's at another strength.
   */
  sung(voice: PassageVoice): void {
    // the idea chosen is heard again and again, at one strength and another
    this.#voices.delete(voice.key);
    this.#voices.set(voice.key, voice);
    const oldest = this.#voices.keys().next();
    if (this.#voices.size > VOICES_KEPT && !oldest.done) this.#voices.delete(oldest.value);
    this.#lay();
  }

  /**
   * Lay on the level shown what there is of its voice: its own as it sounded, and, as far as that
   * has not come, the same passage's at another strength, moved to this level's notes.
   */
  #lay(): void {
    const shown = this.#shown;
    const wanted = this.#wanted;
    // what is kept for a voice goes with it
    for (const key of this.#sungs.keys()) if (!this.#voices.has(key)) this.#sungs.delete(key);
    for (const key of this.#heard.keys())
      if (!this.#voices.has(key) && key !== wanted?.key) this.#heard.delete(key);
    const laid: Laid[] = [];
    const voice = shown && wanted && this.#sounds ? this.#voices.get(wanted.key) : undefined;
    if (shown && voice) {
      let sung = this.#sungs.get(voice.key);
      if (sung?.voice !== voice || sung.level !== shown.cut)
        this.#sungs.set(voice.key, (sung = Sung.heard(voice, shown.cut)));
      laid.push(sung.own);
    }
    let guess: Laid | null = null;
    if (shown && wanted && (!voice || voice.come < voice.columns)) {
      const from = nearest(
        [...this.#voices.values()].flatMap((other) => {
          const heard = other === voice ? undefined : this.#heard.get(other.key);
          return heard ? [{ ...heard, come: other.come / Math.max(1, other.columns), voice: other }] : [];
        }),
        wanted,
      );
      if (from) {
        let sung = this.#sungs.get(from.voice.key);
        if (sung?.voice !== from.voice)
          this.#sungs.set(from.voice.key, (sung = Sung.heard(from.voice, shown.cut)));
        // the same guess while it is of the same voice on the same level
        const before = this.#guess;
        guess = before?.sung === sung && before.level === shown.cut ? before : sung.movedTo(shown.cut);
        laid.push(guess);
      }
    }
    this.#guess = guess;
    this.#view.sung(laid);
  }

  /** Where the line is on the roll at a tick while the idea's passage plays; null where none is shown. */
  headAt(tick: Ticks): Ms | null {
    return this.#shown ? this.#shown.cut.headAt(tick) : null;
  }
}

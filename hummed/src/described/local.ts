// An idea's passage as it is played and shown. It is always the piece as written with its notes
// struck again in sixteenths (the elaboration table's point of that name, `SIXTEENTHS`), on everything
// exaggerated as far as the fader has the piece played (shared/emphasis.ts: the base), the
// instructions the idea wrote brought out a constant `BRING` further on top of that, and the voice
// humming over it as loud as the fader has it hum: so an idea is brought out relative to how
// exaggerated everything is where the fader stands, and is heard otherwise at the ideas than
// towards the corrections.
//
// The roll shows the player's picture of that setting (pictures.ts), as far as the idea's passage
// and what is played around it go (levels.ts), the idea brought out in it. The rest of the roll
// stays as it is. Once the passage has been heard so, the voice's line gives way to the voice as
// it sounded (level-voice.ts). And where the fader has moved on from there, the picture of what was
// heard goes with it: laid on the level as the fader now has it, each of its columns where that
// level has its place in the score, as a guess at what will be heard there, until the passage is
// played again and its own voice takes the guess's place as it comes.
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
 * How far the instructions an idea wrote are taken beyond everything, however far that is: a
 * quarter again, so that at the ideas, where everything is ×1.9, they are ×2.38.
 */
export const BRING = 1.25;

/** How many passages' voices are kept as they sounded (each some 0.2 MB, and its picture). */
const VOICES_KEPT = 4;

/** What a voice is the voice of: an idea's passage (`passage` names it), and how far everything was exaggerated in it. */
export interface Heard {
  readonly passage: string;
  readonly strength: number;
}

/**
 * The voice to guess from, of those that were heard (`heard`, the latest last; `come` is how much
 * of each has come, 0 to 1): one of the same passage. Of those, one that has come about as far as
 * any (a voice that was cut short shows little); of those, the one heard with everything
 * exaggerated the nearest; of those, the latest.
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
    // (as near: to a millionth, strengths being sums of hundredths)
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
  /** The level as it is shown, and what it was cut from for which idea: cut anew only when that changes. */
  #shown: { readonly whole: Level; readonly marked: Marked; readonly cut: Level } | null = null;
  /** A level cut to an idea's passage, kept: a level shown again is the same level, and a voice's picture on it stays. */
  readonly #cuts = new WeakMap<Level, { readonly marked: Marked; readonly cut: Level }>();
  /**
   * The voice as it sounds: the voices the player told of last, by the passages they are of (as
   * `passageKey` names them), the latest last, and each one's picture once it is made; what each
   * passage that was shown is (so a voice is known by what it is of); the passage the level shown
   * is to be the picture of (null where it is of none), and whether it is that already, so that
   * its voice is laid on it as it sounded; and the guess that stands for that voice meanwhile.
   */
  readonly #voices = new Map<string, PassageVoice>();
  readonly #sungs = new Map<string, Sung>();
  readonly #heard = new Map<string, Heard>();
  #wanted: (Heard & { readonly key: string }) | null = null;
  #sounds = false;
  #guess: Laid | null = null;

  /** `pictures` has the picture of the piece in sixteenths, its first. */
  constructor(pictures: Pictures, view: Pick<RollView, 'local' | 'sung'>) {
    this.#pictures = pictures;
    this.#view = view;
  }

  /** An idea is chosen: the picture of the piece in sixteenths is asked for. */
  prepare(): void {
    if (this.#prepared) return;
    this.#prepared = true;
    void this.#pictures.want(0);
  }

  /**
   * Show the idea's passage on the roll in sixteenths, brought out as `emphasis` says, the voice's
   * line as strong as `voiced`; with no idea, the roll's own notes are what is shown. Until its
   * picture has come the level stands in as it is.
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
    void this.#pictures.want(0);
    const { marked, emphasis } = idea;
    const whole = this.#pictures.laid(0, emphasis ? { marked, emphasis } : null);
    if (whole && (this.#shown?.whole !== whole || this.#shown.marked !== marked))
      this.#shown = { whole, marked, cut: this.#cut(whole, marked) };
    if (!whole) this.#shown = null;
    this.#view.local(this.#shown?.cut ?? null, voiced, glide);
    // the passage as it is played, and what it is: this idea's, however exaggerated everything is
    this.#wanted = marked.heard && {
      key: passageKey({ ...marked.heard, elaboration: SIXTEENTHS, ...(emphasis && { emphasis }) }),
      passage: marked.remark.id,
      strength: emphasis?.base ?? 1,
    };
    if (this.#wanted) this.#heard.set(this.#wanted.key, this.#wanted);
    // the level shown is the picture of the passage as it is played once it has the idea brought
    // out in it as the playing has (until that picture has come it is the level as it is)
    this.#sounds = whole !== null && (!emphasis || whole !== this.#pictures.laid(0, null));
    this.#lay();
  }

  /** A level as far as an idea's passage goes: the same one each time it is asked for. */
  #cut(whole: Level, marked: Marked): Level {
    if (!marked.heard) return whole;
    const kept = this.#cuts.get(whole);
    if (kept?.marked === marked) return kept.cut;
    const cut = within(whole, marked.heard);
    this.#cuts.set(whole, { marked, cut });
    return cut;
  }

  /**
   * The voice of a passage as it sounds (the player's, told as its sound comes): it is drawn on
   * the level shown in place of the voice's line where it is the voice of that very passage; and
   * where it is the voice of that passage at another strength, as a guess, until that is heard.
   */
  sung(voice: PassageVoice): void {
    // the last few are kept: the idea chosen is heard again and again, at one strength and another
    this.#voices.delete(voice.key);
    this.#voices.set(voice.key, voice);
    const oldest = this.#voices.keys().next();
    if (this.#voices.size > VOICES_KEPT && !oldest.done) this.#voices.delete(oldest.value);
    this.#lay();
  }

  /**
   * Lay on the level shown what there is of the voice: its own as it sounded, where the level is
   * the picture of the passage that was heard; and, as far as that has not come, the voice of the
   * same passage as it was heard at another strength, moved to this level's notes. Where neither
   * is, the line is all there is of the voice.
   */
  #lay(): void {
    const shown = this.#shown;
    const wanted = this.#wanted;
    // what is kept of a voice goes with it
    for (const key of this.#sungs.keys()) if (!this.#voices.has(key)) this.#sungs.delete(key);
    for (const key of this.#heard.keys())
      if (!this.#voices.has(key) && key !== wanted?.key) this.#heard.delete(key);
    const laid: Laid[] = [];
    const voice = shown && wanted && this.#sounds ? this.#voices.get(wanted.key) : undefined;
    if (shown && voice) {
      // its picture is made on the level it sounded on
      let sung = this.#sungs.get(voice.key);
      if (sung?.voice !== voice || sung.level !== shown.cut)
        this.#sungs.set(voice.key, (sung = new Sung(voice, shown.cut)));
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
          this.#sungs.set(from.voice.key, (sung = new Sung(from.voice, shown.cut)));
        // the same guess as long as it is of the same voice on the same level
        const before = this.#guess;
        guess = before?.sung === sung && before.level === shown.cut ? before : sung.on(shown.cut, true);
        laid.push(guess);
      }
    }
    this.#guess = guess;
    this.#view.sung(laid);
  }

  /** Where the line is on the roll while the idea's passage plays; null where none is shown. */
  headAt(tick: Ticks): Ms | null {
    return this.#shown ? this.#shown.cut.headAt(tick) : null;
  }
}

// A chosen idea's own slider: how much it is brought out. It is one slider, and as it goes up the
// idea's passage is played, and shown, in three ways one after another: the voice with the
// accompaniment, where it starts; then the piece as it is written; then, at its most, the piece
// with its notes struck again in sixteenths. The strength of the bringing out, by how much the
// instructions the idea wrote are exaggerated, rises along the whole of it. `STRETCHES` is the tie
// between the two, and all of it: a stretch of the slider, what is played there, and the strength
// at its two ends. The slider is continuous: the strength follows it without steps, and what is
// played changes where one stretch ends and the next begins.
//
// Where a stretch plays the piece as written, the roll shows its own notes; else the player's
// picture of that setting (pictures.ts), as far as the idea's passage and what is played around
// it go (levels.ts), the idea brought out in it. The rest of the roll stays as it is. The setting
// is the idea's: it starts, and follows the fader, where it brings the idea out as strongly as
// the fader has every instruction exaggerated (`positionOf`); moved by hand, it is set apart from
// the fader until that moves again. Once the passage has been heard so,
// the voice's line gives way to the voice as it sounded (level-voice.ts). And while the slider
// moves on from there, the picture of what was heard goes with it: laid on the level as the slider
// now has it, each of its columns where that level has its place in the score, as a guess at what
// will be heard there; let go of, the passage is played and its own voice takes the guess's place
// as it comes.
import { ELABORATION, pianoPlays, type Plays } from '../shared/shape.ts';
import type { Ms, Ticks } from '../shared/units.ts';
import { Sung, type Laid } from './level-voice.ts';
import { voicedAt, within, type Level } from './levels.ts';
import { passageKey, type PassageVoice } from './passage.ts';
import type { BroughtOut, Pictures } from './pictures.ts';
import type { RollView } from './roll.ts';
import type { Marked } from './types.ts';

export interface Stretch {
  /** Its name on the slider. */
  readonly name: string;
  /** Where on the slider it ends, the slider running from 0 to 1; it begins where the one before ends. */
  readonly to: number;
  /** What the piano plays there, as the front page's table names its steps. */
  readonly plays: Plays;
  /** How strongly the idea is brought out at its beginning and at its end. */
  readonly strength: readonly [number, number];
}

export const STRETCHES: readonly Stretch[] = [
  { name: 'voice and accompaniment', to: 1 / 3, plays: 'accompaniment', strength: [1.3, 1.5] },
  { name: 'as written', to: 2 / 3, plays: 'piece', strength: [1.5, 1.7] },
  { name: 'as written, in sixteenths', to: 1, plays: 'piece on sixteenths', strength: [1.7, 1.9] },
];
/**
 * Where an idea's slider starts, its middle; and how far the keys take it, of its whole length:
 * finely, and with Shift or the page keys by a larger step. The slider itself has no steps.
 */
export const START = 0.5;
export const FINE = 0.01;
export const COARSE = 0.1;
/** The piece as written: what a passage is played as that is not the chosen idea's, and how strongly brought out. */
export const WRITTEN = STRETCHES.findIndex(({ plays }) => plays === 'piece');
export const WRITTEN_STRENGTH = 1.5;

/** The setting of the front page's table at which the piano plays what a stretch names. */
export const elaborationOf = ({ plays }: Pick<Stretch, 'plays'>): number =>
  ELABORATION.points.find((point) => pianoPlays(point) === plays) ?? ELABORATION.points[0];

/** The stretch a place of the slider (0 to 1) is in, and how strongly the idea is brought out there. */
export function settingAt(position: number): { readonly stretch: number; readonly strength: number } {
  const at = Math.min(1, Math.max(0, position));
  // a place where two stretches meet is the beginning of the second
  const found = STRETCHES.findIndex(({ to }) => at < to - 1e-9);
  const stretch = found < 0 ? STRETCHES.length - 1 : found;
  const from = stretch === 0 ? 0 : STRETCHES[stretch - 1].to;
  const { to, strength } = STRETCHES[stretch];
  const gone = to > from ? (at - from) / (to - from) : 1;
  return { stretch, strength: Math.round((strength[0] + (strength[1] - strength[0]) * gone) * 100) / 100 };
}

/**
 * The place of the slider at which an idea is brought out as strongly as asked: where the strength
 * rises through it, and at the slider's ends beyond them.
 */
export function positionOf(strength: number): number {
  let from = 0;
  for (const {
    to,
    strength: [a, b],
  } of STRETCHES) {
    if (strength <= b) return strength <= a ? from : from + ((strength - a) / (b - a)) * (to - from);
    from = to;
  }
  return 1;
}

/** How many passages' voices are kept as they sounded (each some 0.2 MB, and its picture). */
const VOICES_KEPT = 4;

/** What a voice is the voice of: an idea's passage at a stretch of its slider (`passage` names the two), and how strongly the idea was brought out in it. */
export interface Heard {
  readonly passage: string;
  readonly strength: number;
}

/**
 * The voice to guess from, of those that were heard (`heard`, the latest last; `come` is how much
 * of each has come, 0 to 1): one of the same passage at the same stretch. Of those, one that has
 * come about as far as any (a voice that was cut short shows little); of those, the one heard at
 * the nearest strength; of those, the latest.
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

/** What the roll shows of the chosen idea's passage at a stretch of its slider. */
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

  /** `pictures` are those of the stretches, by their index. */
  constructor(pictures: Pictures, view: Pick<RollView, 'local' | 'sung'>) {
    this.#pictures = pictures;
    this.#view = view;
  }

  /** An idea is chosen and its slider there: the pictures of the stretches are asked for, so that the slider finds them. */
  prepare(): void {
    if (this.#prepared) return;
    this.#prepared = true;
    void (async () => {
      for (const [index] of STRETCHES.entries()) if (index !== WRITTEN) await this.#pictures.want(index);
    })();
  }

  /**
   * Show the idea's passage on the roll as a stretch has it, the idea brought out in it; as
   * written, and with no idea, the roll's own notes are what is shown. A stretch whose picture
   * has not come yet is shown when it has.
   */
  show(
    idea: { readonly marked: Marked; readonly emphasis?: BroughtOut['emphasis'] } | null,
    stretch: number,
    glide: boolean,
  ): void {
    if (!idea || stretch === WRITTEN) {
      this.#shown = null;
      this.#view.local(null, 0, glide);
      this.#wanted = null;
      this.#lay();
      return;
    }
    void this.#pictures.want(stretch);
    const { marked, emphasis } = idea;
    const whole = this.#pictures.laid(stretch, emphasis ? { marked, emphasis } : null);
    if (whole && (this.#shown?.whole !== whole || this.#shown.marked !== marked))
      this.#shown = { whole, marked, cut: this.#cut(whole, marked) };
    if (!whole) this.#shown = null;
    const elaboration = elaborationOf(STRETCHES[stretch]);
    this.#view.local(this.#shown?.cut ?? null, voicedAt(elaboration), glide);
    // the passage as it is played, and what it is: this idea's at this stretch, whatever the strength
    this.#wanted = marked.heard && {
      key: passageKey({ ...marked.heard, elaboration, ...(emphasis && { emphasis }) }),
      passage: `${marked.remark.id} ${stretch}`,
      strength: emphasis?.factor ?? 1,
    };
    if (this.#wanted) this.#heard.set(this.#wanted.key, this.#wanted);
    // the level shown is the picture of the passage as it is played once it has the idea brought
    // out in it as the playing has (until that picture has come it is the level as it is)
    this.#sounds = whole !== null && (!emphasis || whole !== this.#pictures.laid(stretch, null));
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

  /** Where the line is on the roll while the idea's passage plays as its stretch has it; null as written. */
  headAt(tick: Ticks): Ms | null {
    return this.#shown ? this.#shown.cut.headAt(tick) : null;
  }
}

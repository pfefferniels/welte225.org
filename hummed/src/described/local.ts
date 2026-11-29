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
// is the idea's: another idea starts where the slider starts. Once the passage has been heard so,
// the voice's line gives way to the voice as it sounded (level-voice.ts).
import { ELABORATION, pianoPlays, type Plays } from '../shared/shape.ts';
import type { Ms, Ticks } from '../shared/units.ts';
import { Sung } from './level-voice.ts';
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
 * Where an idea's slider starts; and how far the keys take it, of its whole length: finely, and
 * with Shift or the page keys by a larger step. The slider itself has no steps.
 */
export const START = 0;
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

/** How many passages' voices are kept as they sounded (each some 0.2 MB, and its image on the level it is shown on). */
const VOICES_KEPT = 4;

/** What the roll shows of the chosen idea's passage at a stretch of its slider. */
export class Local {
  readonly #pictures: Pictures;
  readonly #view: Pick<RollView, 'local' | 'sung'>;
  #prepared = false;
  /** The level as it is shown, and what it was cut from for which idea: cut anew only when that changes. */
  #shown: { readonly whole: Level; readonly marked: Marked; readonly cut: Level } | null = null;
  /**
   * The voice as it sounds: the voices the player told of last, by the passages they are of (as
   * `passageKey` names them); the passage whose sound the level shown is the picture of (null
   * where it is of none); and that passage's voice laid on the level, where there is one.
   */
  readonly #voices = new Map<string, PassageVoice>();
  #sounds: string | null = null;
  #sung: Sung | null = null;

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
      this.#sounds = null;
      this.#lay();
      return;
    }
    void this.#pictures.want(stretch);
    const { marked, emphasis } = idea;
    const whole = this.#pictures.laid(stretch, emphasis ? { marked, emphasis } : null);
    if (whole && (this.#shown?.whole !== whole || this.#shown.marked !== marked))
      this.#shown = { whole, marked, cut: marked.heard ? within(whole, marked.heard) : whole };
    if (!whole) this.#shown = null;
    const elaboration = elaborationOf(STRETCHES[stretch]);
    this.#view.local(this.#shown?.cut ?? null, voicedAt(elaboration), glide);
    // the level shown is the picture of the passage as it is played once it has the idea brought
    // out in it as the playing has (until that picture has come it is the level as it is)
    const played = whole !== null && (!emphasis || whole !== this.#pictures.laid(stretch, null));
    this.#sounds =
      played && marked.heard
        ? passageKey({ ...marked.heard, elaboration, ...(emphasis && { emphasis }) })
        : null;
    this.#lay();
  }

  /**
   * The voice of a passage as it sounds (the player's, told as its sound comes): it is drawn on
   * the level shown in place of the voice's line where it is the voice of that very passage.
   */
  sung(voice: PassageVoice): void {
    // the last few are kept: the idea chosen is heard again and again, at one strength and another
    this.#voices.delete(voice.key);
    this.#voices.set(voice.key, voice);
    const oldest = this.#voices.keys().next();
    if (this.#voices.size > VOICES_KEPT && !oldest.done) this.#voices.delete(oldest.value);
    this.#lay();
  }

  /** Lay its voice on the level shown, where that has been heard; else the line is all there is of the voice. */
  #lay(): void {
    const shown = this.#shown;
    const voice = this.#sounds === null ? undefined : this.#voices.get(this.#sounds);
    if (!shown || !voice) this.#sung = null;
    else if (this.#sung?.voice !== voice || this.#sung.level !== shown.cut)
      this.#sung = new Sung(voice, shown.cut, shown.whole.voice);
    this.#view.sung(this.#sung);
  }

  /** Where the line is on the roll while the idea's passage plays as its stretch has it; null as written. */
  headAt(tick: Ticks): Ms | null {
    return this.#shown ? this.#shown.cut.headAt(tick) : null;
  }
}

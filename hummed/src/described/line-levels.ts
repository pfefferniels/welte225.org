// What the roll draws for the piece played from the line, as the fader has it played (fader.ts,
// `Played`): from the ideas on, the player's picture of the piece exaggerated, with its voice as it
// sounds, or until that has come Grünfeld's playing's voice moved onto it as a guess; at the inner
// voice, its own level and voice. Under both, a voice guessed from the level's line stands in where
// nothing has come (level-notes.ts). Where nothing is exaggerated, the roll's own notes.
import type { Ms, Ticks } from '../shared/units.ts';
import { exaggeration, IDEAS, INNER, PIECE, playedKey, type Played } from './fader.ts';
import { Sung, type Laid } from './level-voice.ts';
import { layLevel, voicedOf, type Ground, type Level } from './levels.ts';
import type { PassagePlayer, PassageVoice } from './passage.ts';
import { Pictures } from './pictures.ts';
import type { RollView } from './roll.ts';

/** How many exaggerated levels are kept: what the fader has gone through of late. */
const EXAGGERATED_KEPT = 12;
/** How much of the inner voice's stop has to be shown before its pictures are asked for. */
const INNER_SHOWN = 0.01;

/** What tells exaggerated levels apart: the humming does not change one. */
const levelKey = ({ elaboration, factor }: Played): string => `${elaboration}×${factor}`;

export class LineLevels {
  readonly #player: Pick<PassagePlayer, 'picture' | 'voice'>;
  readonly #view: Pick<RollView, 'stage' | 'global' | 'inner'>;
  #ground: Ground | null = null;
  #end: Ticks = 0;
  readonly #exaggerated = new Map<string, Level>();
  readonly #asked = new Set<string>();
  /** The piece as Grünfeld plays it, and its voice as it sounds, drawn whole from its recording. */
  readonly #piece: Pictures;
  #pieceVoice: PassageVoice | null = null;
  #pieceSung: Sung<PassageVoice> | null = null;
  #pieceGuess: Laid | null = null;
  /**
   * The voice of the exaggerated piece as the workers render it while it plays, and what playing it
   * is of.
   */
  #live: { readonly voice: PassageVoice; readonly key: string } | null = null;
  #liveSung: Sung<PassageVoice> | null = null;
  /** The inner voice, the melody sung over the accompaniment, and its voice as it sounds. */
  readonly #inner: Pictures;
  #innerVoice: PassageVoice | null = null;
  #innerSung: Sung<PassageVoice> | null = null;

  constructor(
    player: Pick<PassagePlayer, 'picture' | 'voice'>,
    view: Pick<RollView, 'stage' | 'global' | 'inner'>,
  ) {
    this.#player = player;
    this.#view = view;
    this.#piece = new Pictures(player, PIECE, () => {
      this.showPlayed(false);
    });
    this.#inner = new Pictures(player, INNER, () => {
      this.showInner();
    });
  }

  /** The page has loaded: the roll the levels are laid on, and where the piece ends. */
  given(ground: Ground, end: Ticks): void {
    this.#ground = ground;
    this.#end = end;
    this.#piece.ground = ground;
    this.#inner.ground = ground;
  }

  /** Have the piece's voice as Grünfeld plays it drawn whole. */
  askPieceVoice(): void {
    if (!this.#ground) return;
    void this.#piece.want();
    this.#player.voice({ from: 0, to: this.#end, elaboration: PIECE }, (voice) => {
      this.#pieceVoice = voice;
      this.showPlayed(false);
    });
  }

  /** The voice of what plays from the line as it comes (`key` is its `playedKey`). */
  live(voice: PassageVoice, key: string): void {
    this.#live = { voice, key };
    this.showPlayed(false);
  }

  /**
   * Where the line is at a tick while the piece plays from it as `played`; null where no level of
   * that is laid.
   */
  headAt(tick: Ticks, played: Played): Ms | null {
    const level =
      played.elaboration === INNER ? this.#inner.laid(null) : this.#exaggerated.get(levelKey(played));
    return level ? level.headAt(tick) : null;
  }

  /** Draw what the fader has the piece played as; with `ask`, ask for its picture where it is not there. */
  showPlayed(glide: boolean, ask = false): void {
    const played = this.#view.stage.played;
    const emphasis = exaggeration(played);
    const ground = this.#ground;
    if (!emphasis || !ground) {
      this.#view.global(null, 0, glide);
      return;
    }
    const key = levelKey(played);
    const level = this.#exaggerated.get(key);
    if (level) {
      const voiced = voicedOf(played.hum ?? 0);
      this.#view.global(level, voiced, glide, this.#voicesOn(level, playedKey(played)));
      return;
    }
    if (!ask || this.#asked.has(key)) return;
    this.#asked.add(key);
    this.#player
      .picture(played.elaboration, emphasis)
      .then((picture) => {
        this.#exaggerated.set(key, layLevel(picture, ground));
        for (const old of this.#exaggerated.keys())
          if (this.#exaggerated.size > EXAGGERATED_KEPT && old !== key) this.#exaggerated.delete(old);
        this.showPlayed(false);
      })
      .catch((error: unknown) => {
        console.warn('What is played from the line could not be drawn.', error);
      })
      .finally(() => this.#asked.delete(key));
  }

  /**
   * Draw the inner voice's level and its voice, as far as they have come; with `ask`, ask for them
   * where the fader shows any of the inner voice.
   */
  showInner(ask = false): void {
    const { left } = this.#view.stage;
    if (ask && this.#ground && left.stop < IDEAS && left.amount > INNER_SHOWN) {
      void this.#inner.want();
      this.#player.voice({ from: 0, to: this.#end, elaboration: INNER }, (voice) => {
        this.#innerVoice = voice;
        this.showInner();
      });
    }
    const level = this.#inner.laid(null);
    if (!level) return;
    if (this.#innerVoice && (this.#innerSung?.voice !== this.#innerVoice || this.#innerSung.level !== level))
      this.#innerSung = Sung.heard(this.#innerVoice, level);
    this.#view.inner(level, this.#innerSung ? [this.#innerSung.own] : []);
  }

  /**
   * The voices laid on an exaggerated level (`key` names what it plays): its own as it sounds, as
   * far as that has come, and over the rest Grünfeld's playing's moved onto its notes.
   */
  #voicesOn(level: Level, key: string): Laid[] {
    const laid: Laid[] = [];
    const live = this.#live;
    if (live?.key === key) {
      if (this.#liveSung?.voice !== live.voice || this.#liveSung.level !== level)
        this.#liveSung = Sung.heard(live.voice, level);
      laid.push(this.#liveSung.own);
    }
    const whole = this.#piece.laid(null);
    if (this.#pieceVoice && whole) {
      if (this.#pieceSung?.voice !== this.#pieceVoice || this.#pieceSung.level !== whole)
        this.#pieceSung = Sung.heard(this.#pieceVoice, whole);
      // the same guess as long as it is of the same voice on the same level
      if (this.#pieceGuess?.sung !== this.#pieceSung || this.#pieceGuess.level !== level)
        this.#pieceGuess = this.#pieceSung.movedTo(level);
      laid.push(this.#pieceGuess);
    }
    return laid;
  }
}

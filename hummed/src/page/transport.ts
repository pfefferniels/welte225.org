// What plays, and the playhead: an idea's passage brought out (`bring`), or the piece from the
// line as the fader has it played (`playOn`). Every request takes a turn, and only the latest
// counts: one still being prepared when another comes is dropped.
import { emphasisKey, type Emphasis } from '../shared/emphasis.ts';
import type { Ms, Ticks } from '../shared/units.ts';
import type { Described } from './assemble.ts';
import { exaggeration, playedKey, type Played } from './fader.ts';
import { along, clamp } from './geometry.ts';
import type { LineLevels } from './line-levels.ts';
import { SIXTEENTHS, type Local } from './local.ts';
import type { PassageListeners, PassagePlayer, PassageRequest, PassageState } from './passage.ts';
import type { Sounded } from './rendering.ts';
import type { RollView } from './roll.ts';
import type { Marked } from './types.ts';

/** How long the notes of a passage's rendering are waited for before it is played without them. */
const NOTES_WAIT: Ms = 6000;
/**
 * How long the pointer rests on an idea before its passage plays, and how long it plays on after
 * the pointer left.
 */
const DWELL: Ms = 500;
const LINGER: Ms = 200;
/** The piece played from a line this close to the roll's end is played from its beginning. */
const NEAR_THE_END: Ms = 200;

/** What the transport needs of the page. */
export interface TransportPage {
  readonly view: RollView;
  readonly player: PassagePlayer;
  readonly own: Pick<Local, 'headAt' | 'sung'>;
  readonly lines: Pick<LineLevels, 'showPlayed' | 'showInner' | 'live' | 'headAt'>;
  described(): Described | null;
  /** How an idea's passage is brought out where the fader is. */
  emphasisOf(marked: Marked): Emphasis | undefined;
  /** Whether the fader is at the ideas. */
  atIdeas(): boolean;
  /** Told whenever what plays, or how, changes. */
  changed(): void;
}

/** An idea's passage as it is to be played and shown: its notes where its rendering has them. */
interface Rendering {
  readonly marked: Marked;
  readonly shown: ReadonlyMap<string, Sounded>;
  readonly from: Ticks;
  readonly to: Ticks;
  readonly emphasis: Emphasis | undefined;
}

export class Transport {
  readonly #page: TransportPage;
  #state: PassageState = 'stopped';
  /** The idea whose passage plays; null while the piece plays from the line, or nothing does. */
  #bringing: Marked | null = null;
  /** The idea whose passage is being rendered, to be played once it is. */
  #pending: Marked | null = null;
  /** Where the line rests, on the roll's clock. */
  #at: Ms = 0;
  #turn = 0;
  #unlocked = false;
  #hovering: ReturnType<typeof setTimeout> | undefined;
  /** While an idea's passage plays: its rendering's clock on the roll's, for the playhead. */
  #clock: { readonly dates: readonly Ticks[]; readonly ms: readonly Ms[] } | null = null;
  /** What the piece plays as from the line, as it was last asked for. */
  #line: Played | null = null;
  /** What an idea's passage was last played as (`#keyOf`). */
  #brought = '';
  #failed: string | null = null;

  constructor(page: TransportPage) {
    this.#page = page;
  }

  get state(): PassageState {
    return this.#state;
  }
  get bringing(): Marked | null {
    return this.#bringing;
  }
  /** Why nothing could be heard, the last time something was asked for. */
  get failed(): string | null {
    return this.#failed;
  }
  /** Whether a gesture has opened the sound: until then nothing plays by itself. */
  get unlocked(): boolean {
    return this.#unlocked;
  }
  /** Whether the piece plays, or is about to, from the line. */
  get fromLine(): boolean {
    return this.#state !== 'stopped' && !this.#bringing;
  }

  /** Open the sound, from a user gesture. */
  unlock(): void {
    this.#unlocked = true;
    try {
      this.#page.player.unlock();
    } catch (error) {
      // the roll is read all the same, and a passage says so when asked for
      console.warn('The sound could not be opened.', error);
    }
  }

  /** Whether the line plays the piece otherwise than as `played`. */
  playsOtherwise(played: Played): boolean {
    return this.#line === null || playedKey(this.#line) !== playedKey(played);
  }

  /** Whether an idea's passage was last played otherwise than it would be now. */
  broughtOtherwise(marked: Marked): boolean {
    return this.#keyOf(marked) !== this.#brought;
  }

  /** Whether an idea's passage is shown brought out, plays or is being prepared. */
  holds(marked: Marked): boolean {
    return this.#page.view.brought === marked || this.#bringing === marked || this.#pending === marked;
  }

  /** Show an idea's passage brought out, and play it. */
  async bring(marked: Marked, stillWanted: () => boolean = () => true): Promise<void> {
    const { view, own } = this.#page;
    this.halt();
    const mine = this.#turn;
    this.#pending = marked;
    const rendering = await this.#render(marked);
    if (mine !== this.#turn) return;
    this.#pending = null;
    if (!rendering || !stillWanted()) return;
    this.#show(rendering);
    this.#bringing = marked;
    this.#state = 'preparing';
    this.#page.changed();
    const { from, to, emphasis } = rendering;
    this.#brought = this.#keyOf(marked);
    // the roll draws the voice of the chosen idea's passage as it sounds
    const voiced: PassageListeners =
      marked === view.chosen && this.#page.atIdeas() ? { onVoice: own.sung.bind(own) } : {};
    await this.#start(
      mine,
      {
        from,
        to,
        elaboration: SIXTEENTHS,
        ...(emphasis && { emphasis }),
        hum: view.stage.played.hum ?? undefined,
      },
      this.#listeners(mine, () => {
        // the line goes back to where it rests, and the roll to the passage if it has scrolled on
        this.#bringing = null;
        view.playhead(this.#at, false);
        if (view.chosen === marked) view.reveal(marked);
        if (!this.#kept()) this.rest();
      }),
      voiced,
    );
  }

  /** Play the piece from the line to its end, as the fader has it played. */
  async playOn(from: Ms = this.#at): Promise<void> {
    const { view, lines } = this.#page;
    const d = this.#page.described();
    if (!d) return;
    this.halt();
    const played = view.stage.played;
    this.#line = played;
    const emphasis = exaggeration(played);
    lines.showPlayed(false, true);
    lines.showInner(true);
    if (view.brought) view.bring(null, true);
    this.#clock = null;
    const mine = this.#turn;
    // from the line where it is in view, else from the left edge of what is
    const seen = from >= view.inView.from && from < view.inView.to;
    const begin = seen ? from : Math.max(0, view.inView.from);
    const first = d.laid.dateAt(begin < d.roll.total - NEAR_THE_END ? begin : 0);
    this.#state = 'preparing';
    view.playhead(begin, false);
    view.follow(true);
    this.#page.changed();
    const key = playedKey(played);
    await this.#start(
      mine,
      {
        from: Math.max(0, first),
        to: d.piece.end,
        elaboration: played.elaboration,
        emphasis,
        hum: played.hum ?? undefined,
      },
      this.#listeners(mine, () => {
        // at its end the line goes back to the beginning
        this.#at = 0;
        view.follow(false);
        view.playhead(this.#at, false);
      }),
      // the exaggerated piece is rendered as it plays: its voice is drawn as it comes
      emphasis
        ? {
            onVoice: (voice) => {
              lines.live(voice, key);
            },
          }
        : {},
    );
  }

  /** Play or pause: the chosen idea's passage, or the piece from the line. */
  toggle(): void {
    const { view } = this.#page;
    if (!this.#page.described()) return;
    if (this.#state !== 'stopped') {
      // paused by hand, the piece's line stays where it has come to; a passage's goes back
      if (!this.#bringing) this.#at = view.playheadMs;
      this.halt();
      if (view.brought && !this.#kept()) this.rest();
      this.#page.changed();
      return;
    }
    const marked = view.chosen;
    if (marked) void this.bring(marked);
    else void this.playOn();
  }

  /** Leave the line at a place: what plays from it goes on from there. */
  leaveLine(ms: Ms): void {
    this.#at = clamp(ms, 0, this.#page.described()?.roll.total ?? 0);
    if (this.fromLine) void this.playOn(this.#at);
    else this.#page.view.playhead(this.#at, false);
  }

  /**
   * The pointer came to rest on an idea, or left it: its passage plays once dwelt on, and stops a
   * little after.
   */
  hover(marked: Marked | null): void {
    clearTimeout(this.#hovering);
    const free = this.#unlocked && (this.#state === 'stopped' || this.#bringing !== null);
    if (marked && free && marked !== this.#bringing)
      this.#hovering = setTimeout(() => {
        // clicked meanwhile, it plays already
        if (marked !== this.#bringing && marked !== this.#pending)
          void this.bring(marked, () => this.#page.view.pointed === marked);
      }, DWELL);
    else if (!marked)
      this.#hovering = setTimeout(() => {
        if (!this.#kept()) this.rest();
      }, LINGER);
  }

  /** Stop what plays, whoever asked for it; the line goes back to where it rests. */
  halt(): void {
    const { view, player } = this.#page;
    // what is still being prepared is not played after all
    this.#turn += 1;
    if (this.#state !== 'stopped') player.stop();
    this.#state = 'stopped';
    this.#bringing = null;
    this.#pending = null;
    view.follow(false);
    view.playhead(this.#at, false);
  }

  /**
   * Stop an idea's passage and put the notes back where the MPM has them; the piece from the line
   * plays on.
   */
  rest(): void {
    const { view } = this.#page;
    if (this.#bringing || this.#state === 'stopped') this.halt();
    if (view.brought) view.bring(null, true);
    this.#clock = null;
    this.#page.changed();
  }

  /** What an idea's passage is played as: the idea, how it is brought out, how loudly hummed over. */
  #keyOf(marked: Marked): string {
    const emphasis = this.#page.emphasisOf(marked) ?? { ids: [], factor: 1, attenuation: 1 };
    return `${marked.remark.id} ${emphasisKey(emphasis)} ${this.#page.view.stage.played.hum ?? ''}`;
  }

  /** Whether what is brought out, or about to be, stays: its idea is chosen or pointed at. */
  #kept(): boolean {
    const { view } = this.#page;
    const marked = this.#pending ?? this.#bringing ?? view.brought;
    return marked !== null && (marked === view.chosen || marked === view.pointed);
  }

  /**
   * The stretch of the score played for an idea, `to` exclusive: its passage, with the chord after
   * it for one that wrote articulations; for an idea about the whole piece, what is in view.
   */
  #passageOf(marked: Marked, d: Described): { from: Ticks; to: Ticks } {
    if (marked.heard) return marked.heard;
    const { piece, laid } = d;
    const { from, to } = this.#page.view.inView;
    const first = piece.dates.find((date) => laid.msAt(date) >= from) ?? 0;
    const last = piece.dates.findLast((date) => laid.msAt(date) <= to) ?? piece.end;
    return { from: first, to: piece.dates.find((date) => date > Math.max(first, last)) ?? piece.end };
  }

  /**
   * An idea's passage as espressivo performs it brought out: where its notes are drawn. An
   * exaggerated tempo moves every onset, so the rendering has a clock of its own; it is laid on
   * the roll's where the passage's first chord stands.
   */
  async #render(marked: Marked): Promise<Rendering | null> {
    const d = this.#page.described();
    if (!d) return null;
    const { from, to } = this.#passageOf(marked, d);
    const emphasis = this.#page.emphasisOf(marked);
    const plain: Rendering = { marked, shown: new Map(), from, to, emphasis };
    if (!emphasis) return plain;
    // without the rendering (its worker cannot start, or does not answer) the passage plays all the same
    const performed = await Promise.race([
      this.#page.player.notes(emphasis).catch(() => null),
      new Promise<null>((resolve) => setTimeout(resolve, NOTES_WAIT, null)),
    ]);
    if (!performed) return plain;
    const fresh = d.roll.notes.flatMap((note) => {
      const sounds = note.date >= from && note.date < to ? performed.get(note.id) : undefined;
      return sounds ? [{ note, sounds }] : [];
    });
    if (fresh.length === 0) return plain;
    const first = Math.min(...fresh.map(({ note }) => note.date));
    const opening = fresh.filter(({ note }) => note.date === first);
    const shift =
      Math.min(...opening.map(({ note }) => note.mpm.ms)) -
      Math.min(...opening.map(({ sounds }) => sounds.on));
    return {
      ...plain,
      shown: new Map(
        fresh.map(({ note, sounds }) => [
          note.id,
          { ms: sounds.on + shift, msEnd: sounds.off + shift, velocity: sounds.velocity },
        ]),
      ),
    };
  }

  /** Draw the notes where a rendering has them, and keep its clock for the playhead. */
  #show(rendering: Rendering): void {
    const { view } = this.#page;
    const d = this.#page.described();
    if (!d) return;
    if (rendering.shown.size === 0) {
      if (view.brought) view.bring(null, true);
      this.#clock = null;
      return;
    }
    // the first note of each date, as far as time goes on from one to the next
    const struck = new Map<Ticks, Ms>();
    for (const note of d.roll.notes) {
      const sounds = rendering.shown.get(note.id);
      if (sounds) struck.set(note.date, Math.min(struck.get(note.date) ?? Infinity, sounds.ms));
    }
    const dates: Ticks[] = [];
    const ms: Ms[] = [];
    for (const [date, on] of [...struck].sort((a, b) => a[0] - b[0])) {
      if (ms.length > 0 && on <= ms[ms.length - 1]) continue;
      dates.push(date);
      ms.push(on);
    }
    this.#clock = dates.length > 1 ? { dates, ms } : null;
    view.bring({ marked: rendering.marked, shown: rendering.shown }, true);
  }

  /** Where the player's place in the score is on the roll, as the notes are drawn now. */
  #msAt(tick: Ticks): Ms {
    const { view, own, lines } = this.#page;
    const bringing = this.#bringing;
    if (bringing) {
      const local = bringing === view.chosen && this.#page.atIdeas() ? own.headAt(tick) : null;
      if (local !== null) return local;
      if (this.#clock) return along(this.#clock.dates, this.#clock.ms, tick);
    } else if (this.#line) {
      // the piece from the line, where it is drawn at the level it plays at
      const levelled = lines.headAt(tick, this.#line);
      if (levelled !== null) return levelled;
    }
    return this.#page.described()?.laid.msAt(tick) ?? 0;
  }

  /** What a playing reports, as long as it is the latest: where it is, and that it is over. */
  #listeners(mine: number, over: () => void): PassageListeners {
    return {
      onTick: (tick) => {
        if (mine === this.#turn) this.#page.view.playhead(this.#msAt(tick), true);
      },
      onState: (next) => {
        if (mine !== this.#turn) return;
        this.#state = next;
        if (next === 'stopped') over();
        this.#page.changed();
      },
    };
  }

  async #start(
    mine: number,
    request: PassageRequest,
    heard: PassageListeners,
    more: PassageListeners = {},
  ): Promise<void> {
    this.#failed = null;
    try {
      await this.#page.player.play(request, { ...heard, ...more });
    } catch {
      if (mine !== this.#turn) return;
      this.#state = 'stopped';
      this.#bringing = null;
      this.#failed = 'The roll could not be heard here.';
      this.#page.view.playhead(this.#at, false);
      this.#page.changed();
    }
  }
}

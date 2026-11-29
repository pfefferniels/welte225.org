// A copy's paper on the roll (paper.ts, holes.ts, scans.ts): which copy the fader is at or on its
// way to, where its paper lies down the sheet as the roll is laid out, zoomed and scrolled, and
// its drawing over what is left of the takes' readings. The roll's view (roll.ts) asks it at each
// turn; of the roll it has the sheet, and the scroller it scrolls down.
import type { Ms, Ticks } from '../shared/units.ts';
import { paintReadings, type Found } from './base-notes.ts';
import type { Base } from './base.ts';
import { STOPS, type Stage } from './fader.ts';
import { clamp } from './geometry.ts';
import { bandOf, MIDDLE, paintCopy, type Band } from './holes.ts';
import type { LevelNote, Standing } from './levels.ts';
import { ease } from './motion.ts';
import type { Paper, PaperCopy } from './paper.ts';
import type { PedalKind } from './rendering.ts';
import { Scans } from './scans.ts';
import type { Sheet } from './sheet.ts';
import type { RollData } from './types.ts';

/** The copy the fader is on its way to, or at, and how far it has come from the takes' readings. */
export interface OnCopy {
  readonly copy: PaperCopy;
  readonly gone: number;
}

/** What a frame of the paper is drawn with: the roll's pedals' rows, the idea that is chosen. */
export interface PaperFrame {
  readonly data: Pick<RollData, 'signature' | 'msAt'>;
  readonly base: Base;
  readonly pedals: readonly (readonly [PedalKind, string])[];
  readonly standing: ((note: Pick<LevelNote, 'id' | 'date' | 'pitch'>) => Standing) | null;
  readonly heard: { readonly from: Ticks; readonly to: Ticks } | null;
  readonly now: number;
}

export class PaperOnRoll {
  readonly #sheet: Sheet;
  readonly #scroller: HTMLElement;
  readonly #spacer: HTMLElement;
  readonly #scans: Scans;
  #paper: Paper | null = null;
  /** The hole that is pointed at, by its symbol's id. */
  hole: string | null = null;
  /** How much paper lies under the frame that is drawn (0 to 1). */
  papered = 0;
  /** Whether the roll showed a copy's paper when it was last laid out: it is then scrolled down as well. */
  #shown = false;
  /** The track at the sheet's middle on a paper taller than the sheet: the other copy is shown at the same. */
  #midway: number = MIDDLE;

  /** `redraw` when something of a scan has come; `missing` when a scan turns out not to be had. */
  constructor(
    sheet: Sheet,
    scroller: HTMLElement,
    spacer: HTMLElement,
    redraw: () => void,
    missing: () => void,
  ) {
    this.#sheet = sheet;
    this.#scroller = scroller;
    this.#spacer = spacer;
    this.#scans = new Scans(redraw, missing);
  }

  /** The copies' paper, once the rolls are read. */
  set copies(paper: Paper) {
    this.#paper = paper;
  }

  /** Whether the scan of the copy at a stop was asked for and could not be had. */
  scanFailed(stop: number): boolean {
    const copy = this.#paper?.copies.at(STOPS[stop].branch ?? -1);
    return copy ? this.#scans.failed(copy.copy) : false;
  }

  /** How many requests for tiles were cancelled because the roll was scrolled on first. */
  get cancelled(): number {
    return this.#scans.cancelled;
  }

  /** The copy the fader is at or on its way to: none at Base Text itself, nor before the takes' readings are there. */
  on(stage: Stage, based: boolean): OnCopy | null {
    const stop = STOPS[stage.right.stop];
    const copy = stop.shows.the === 'copy' ? this.#paper?.copies.at(stop.branch ?? -1) : undefined;
    return copy && based && stage.move > 0 ? { copy, gone: stage.move } : null;
  }

  /** Where a copy's paper lies on the sheet as it is laid out, zoomed and scrolled. */
  band(on: OnCopy | null): Band | null {
    return on && this.#paper && bandOf(this.#sheet, on.copy, this.#paper);
  }

  /**
   * The roll is laid out. A copy's paper is scrolled down as well as along: when the roll first
   * shows one (`anew`: or the copy is another) it lies whole under the ruler, or, taller than the
   * sheet, with the track at the sheet's middle that was there on the paper last shown: at first
   * the middle of the keys in use.
   */
  layout(on: OnCopy | null, anew: boolean): void {
    const sheet = this.#sheet;
    const band = this.band(on);
    this.#spacer.style.height = `${1 + Math.ceil(band?.over ?? 0)}px`;
    this.#scroller.classList.toggle('tall', band !== null);
    if (band && (anew || !this.#shown)) {
      const middle = (sheet.top + sheet.height) / 2;
      this.#down(band.tall ? sheet.down + band.y(this.#midway) - middle : band.rest, band);
    }
    this.#shown = band !== null;
  }

  /**
   * Before a step of the zoom: what, called after it, keeps the track that is at the sheet's
   * middle there. Gone out of, the paper comes to lie whole under the ruler again.
   */
  zooming(on: OnCopy | null): () => void {
    const sheet = this.#sheet;
    const before = this.band(on);
    return () => {
      const after = this.band(on);
      if (!before || !after) return;
      const middle = (sheet.top + sheet.height) / 2;
      const top = middle - ((middle - before.top) / before.rowH) * after.rowH;
      const down = sheet.down + after.top - top;
      this.#down(after.rowH < before.rowH ? clamp(down, after.rest, after.over - after.rest) : down, after);
    };
  }

  #down(to: number, band: Band): void {
    this.#scroller.scrollTop = clamp(to, 0, band.over);
    this.#sheet.down = this.#scroller.scrollTop;
  }

  /** A frame begins: how far the roll is scrolled down, and the track that is at the sheet's middle. */
  scrolled(on: OnCopy | null): void {
    const sheet = this.#sheet;
    sheet.down = this.#scroller.scrollTop;
    this.papered = 0;
    const band = this.band(on);
    if (band?.tall) this.#midway = band.trackAt((sheet.top + sheet.height) / 2);
  }

  /**
   * A copy's paper where the fader is, and on the way to it what is left of the takes' readings.
   * Until the rolls are read, and if they cannot be, the readings stay.
   */
  paint(on: OnCopy | null, { data, base, pedals, standing, heard, now }: PaperFrame): Found {
    const sheet = this.#sheet;
    const paper = this.#paper;
    const band = this.band(on);
    const whole = on ? 1 - ease(on.gone) : 1;
    const readings: Found =
      whole > 0.003
        ? paintReadings(
            sheet,
            base,
            pedals,
            // the readings of the take the copy stands for are drawn as they become its holes
            { left: 0, right: 1, move: 1, whole, without: on?.copy.take ?? -1 },
            standing,
            data.signature,
          )
        : { rects: [], things: [] };
    if (!paper || !on || !band) return readings;
    const passage: { ms: Ms; msEnd: Ms } | null =
      standing && heard ? { ms: data.msAt(heard.from), msEnd: data.msAt(heard.to) } : null;
    const drawn = paintCopy(sheet, band, paper, on.copy, {
      gone: on.gone,
      base,
      scans: this.#scans,
      standing,
      passage,
      pointed: this.hole,
      now,
    });
    this.papered = drawn.papered;
    return { rects: readings.rects, things: [...readings.things, ...drawn.things] };
  }
}

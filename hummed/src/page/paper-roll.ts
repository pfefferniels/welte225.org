// A copy's paper on the roll (paper.ts, holes.ts, scans.ts): which copy the fader is at or heading
// to, the paper's vertical layout and scroll as the roll is laid out, zoomed and scrolled, and its
// drawing over what remains of the emulation where the branches meet (base-roll.ts).
import { paintRests, type Found, type Hung, type RestsFrame } from './base-roll.ts';
import type { Base } from './base.ts';
import { STOPS, type Stage } from './fader.ts';
import { clamp } from './geometry.ts';
import { bandOf, MIDDLE, paintCopy, type Band } from './holes.ts';
import { ease } from './motion.ts';
import type { Paper, PaperCopy } from './paper.ts';
import { Scans } from './scans.ts';
import type { PedalRows, Sheet } from './sheet.ts';
import type { RollData } from './types.ts';

/** The copy the fader is at or heading to, and how far it has come from the emulation. */
export interface OnCopy {
  readonly copy: PaperCopy;
  readonly gone: number;
}

/** What a frame of the paper is drawn with besides the paper: the emulations as the frame has them. */
export interface PaperFrame {
  readonly data: Pick<RollData, 'signature'>;
  readonly base: Base;
  readonly pedals: PedalRows;
  readonly now: number;
  readonly frame: RestsFrame;
}

export class PaperOnRoll {
  readonly #sheet: Sheet;
  readonly #scroller: HTMLElement;
  readonly #spacer: HTMLElement;
  readonly #scans: Scans;
  #paper: Paper | null = null;
  /** The hole pointed at, by its symbol's id. */
  hole: string | null = null;
  /** How much scan lies under the frame last drawn (0 to 1). */
  papered = 0;
  /** Whether a copy's paper was shown at the last layout. */
  #shown = false;
  /** The track at the sheet's middle on a paper taller than the sheet, kept when switching copies. */
  #midway: number = MIDDLE;

  /** `redraw` when a tile arrives; `missing` when a scan turns out unavailable. */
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

  set copies(paper: Paper) {
    this.#paper = paper;
  }

  /** Whether the scan of the copy at a stop was requested and failed. */
  scanFailed(stop: number): boolean {
    const copy = this.#paper?.copies.at(STOPS[stop].branch ?? -1);
    return copy ? this.#scans.failed(copy.copy) : false;
  }

  /** The copy the fader is at or heading to; none at Emulation itself, or before the readings (`based`) exist. */
  on(stage: Stage, based: boolean): OnCopy | null {
    const stop = STOPS[stage.right.stop];
    const copy = stop.shows.the === 'copy' ? this.#paper?.copies.at(stop.branch ?? -1) : undefined;
    return copy && based && stage.move > 0 ? { copy, gone: stage.move } : null;
  }

  /** Where a copy's paper lies on the sheet as currently laid out. */
  band(on: OnCopy | null): Band | null {
    return on && this.#paper && bandOf(this.#sheet, on.copy, this.#paper);
  }

  /**
   * After a layout: sizes the vertical scroll. When a paper is first shown (or `anew`, another
   * copy), it lies whole under the ruler; if taller than the sheet, the track last centred stays
   * centred (at first the middle of the keys).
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
   * Call before a zoom step; the returned function, called after it, keeps the track at the sheet's
   * middle in place. Zooming out, the paper settles back whole under the ruler.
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

  /** At the start of a frame: reads the vertical scroll, and notes the track at the sheet's middle. */
  scrolled(on: OnCopy | null): void {
    const sheet = this.#sheet;
    sheet.down = this.#scroller.scrollTop;
    this.papered = 0;
    const band = this.band(on);
    if (band?.tall) this.#midway = band.trackAt((sheet.top + sheet.height) / 2);
  }

  /**
   * The copy's paper, and on the way to it what remains of the takes' emulations; until the rolls are
   * read (or if they cannot be), the emulations alone.
   */
  paint(
    on: OnCopy | null,
    { data, base, pedals, now, frame }: PaperFrame,
  ): Found & { readonly hung: readonly Hung[] } {
    const sheet = this.#sheet;
    const paper = this.#paper;
    const band = this.band(on);
    const whole = on ? 1 - ease(on.gone) : 1;
    const readings =
      whole > 0.003
        ? paintRests(
            sheet,
            base,
            // the copy's take's readings are drawn by the paper as they turn into its holes
            { ...frame, whole, without: on?.copy.take ?? -1 },
            pedals,
            data.signature,
          )
        : { rects: [], things: [], hung: [] };
    if (!paper || !on || !band) return readings;
    const drawn = paintCopy(sheet, band, paper, on.copy, {
      gone: on.gone,
      alone: frame.rests.alone,
      base,
      scans: this.#scans,
      pointed: this.hole,
      now,
    });
    this.papered = drawn.papered;
    return { rects: readings.rects, things: [...readings.things, ...drawn.things], hung: readings.hung };
  }
}

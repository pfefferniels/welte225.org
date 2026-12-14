// The versions on the roll (versions.ts, holes.ts): whether the fader is at or heading to them, the
// tracks' vertical layout and scroll as the roll is laid out, zoomed and scrolled, and their drawing
// over what remains of the emulation (base-roll.ts).
import { paintRests, type Found, type Hung, type RestsFrame } from './base-roll.ts';
import type { Base } from './base.ts';
import { Curves } from './dynamics.ts';
import type { Stage } from './fader.ts';
import { clamp } from './geometry.ts';
import { bandOf, MIDDLE, paintVersions, type Band } from './holes.ts';
import type { PedalRows, Sheet } from './sheet.ts';
import type { RollData } from './types.ts';
import type { Timeline } from './versions.ts';

/** How far the readings have turned into the versions' holes, where they have at all. */
export interface OnVersions {
  readonly timeline: Timeline;
  readonly holes: number;
}

/** What a frame of the versions is drawn with besides them: the emulations as the frame has them. */
export interface VersionsRollFrame {
  readonly data: Pick<RollData, 'signature'>;
  readonly base: Base;
  readonly pedals: PedalRows;
  readonly frame: RestsFrame;
}

export class VersionsOnRoll {
  readonly #sheet: Sheet;
  readonly #scroller: HTMLElement;
  readonly #spacer: HTMLElement;
  #timeline: Timeline | null = null;
  /** The versions' dynamics, each worked out when first drawn or, the rest, when the page is idle. */
  #curves: Curves | null = null;
  #warming = false;
  /** The hole pointed at, by its symbol's id; the change pointed at, by its edit's id. */
  hole: string | null = null;
  change: string | null = null;
  /** Whether the tracks were shown at the last layout. */
  #shown = false;
  /** The track at the sheet's middle on a band taller than the sheet, kept as it is zoomed. */
  #midway: number = MIDDLE;

  constructor(sheet: Sheet, scroller: HTMLElement, spacer: HTMLElement) {
    this.#sheet = sheet;
    this.#scroller = scroller;
    this.#spacer = spacer;
  }

  get timeline(): Timeline | null {
    return this.#timeline;
  }
  set timeline(timeline: Timeline | null) {
    this.#timeline = timeline;
    this.#curves = timeline && new Curves(timeline);
  }

  /** Works out the dynamics of the versions not yet drawn, one at a time while the page is idle. */
  #warm(): void {
    const curves = this.#curves;
    const next = curves?.pending ?? null;
    if (!curves || next === null || this.#warming) return;
    this.#warming = true;
    const go = (): void => {
      this.#warming = false;
      if (this.#curves !== curves) return;
      curves.at(next);
      this.#warm();
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(go, { timeout: 3000 });
    else setTimeout(go, 300);
  }

  /** Whether the versions show at a stage: once the readings begin to turn into holes, and the readings (`based`) exist. */
  on(stage: Stage, based: boolean): OnVersions | null {
    const holes = stage.rests.holes;
    return this.#timeline && based && holes > 0 ? { timeline: this.#timeline, holes } : null;
  }

  /** Where the roll's tracks lie on the sheet as currently laid out. */
  band(on: OnVersions | null): Band | null {
    return on && bandOf(this.#sheet, on.timeline);
  }

  /**
   * After a layout: sizes the vertical scroll. When the tracks are first shown, they lie whole under
   * the ruler; if taller than the sheet, the track last centred stays centred (at first the middle
   * of the keys).
   */
  layout(on: OnVersions | null): void {
    const sheet = this.#sheet;
    const band = this.band(on);
    this.#spacer.style.height = `${1 + Math.ceil(band?.over ?? 0)}px`;
    this.#scroller.classList.toggle('tall', band !== null);
    if (band && !this.#shown) {
      const middle = (sheet.top + sheet.height) / 2;
      this.#down(band.tall ? sheet.down + band.y(this.#midway) - middle : band.rest, band);
    }
    this.#shown = band !== null;
  }

  /**
   * Call before a zoom step; the returned function, called after it, keeps the track at the sheet's
   * middle in place. Zooming out, the tracks settle back whole under the ruler.
   */
  zooming(on: OnVersions | null): () => void {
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
  scrolled(on: OnVersions | null): void {
    const sheet = this.#sheet;
    sheet.down = this.#scroller.scrollTop;
    const band = this.band(on);
    if (band?.tall) this.#midway = band.trackAt((sheet.top + sheet.height) / 2);
  }

  /**
   * The versions' holes, and on the way to them what remains of the takes' emulations; until the
   * rolls are read (or if they cannot be), the emulations alone.
   */
  paint(
    on: OnVersions | null,
    { data, base, pedals, frame }: VersionsRollFrame,
  ): Found & { readonly hung: readonly Hung[] } {
    const sheet = this.#sheet;
    const band = this.band(on);
    const whole = on ? 1 - on.holes : 1;
    const readings =
      whole > 0.003
        ? paintRests(
            sheet,
            base,
            // the earliest version's take's readings are drawn by the versions as they turn into its holes
            { ...frame, whole, without: on?.timeline.take ?? -1 },
            pedals,
            data.signature,
          )
        : { rects: [], things: [], hung: [] };
    if (!on || !band) return readings;
    const drawn = paintVersions(sheet, band, on.timeline, {
      rests: frame.rests,
      base,
      pointed: this.hole,
      lit: this.change,
      curves: this.#curves,
    });
    this.#warm();
    return { rects: readings.rects, things: [...readings.things, ...drawn.things], hung: readings.hung };
  }
}

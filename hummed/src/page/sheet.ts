// The canvas the roll is drawn on: its layout, zoom and scroll, the mapping from time, staff position
// and velocity to pixels, and the page's colours. RollView sets it; every painter reads it.
import type { Ms } from '../shared/units.ts';
import { lerp, limited, solidity, tallness, type LoudnessScale, type Rect, type Rows } from './geometry.ts';
import type { PedalKind, Sounded } from './rendering.ts';

/** The height of a row of remarks about the whole piece, and of the ruler. */
export const LANE = 22;
export const RULER = 18;
/** A pedal row's height, and the distance from one row's top to the next. */
export const PEDAL = 9;
export const PEDAL_ROW = PEDAL + 4;
/** How far the roll scrolls past its end. */
export const AFTER = 60;

/** The least a note's height in proportion to its velocity is, in notes at the scale's level. */
const LEAST_EVEN = 0.15;

/** The pedal rows drawn, in order: each pedal's kind and its label. */
export type PedalRows = readonly (readonly [PedalKind, string])[];

export interface Palette {
  readonly ground: string;
  readonly roll: string;
  readonly ink: string;
  readonly muted: string;
  readonly faint: string;
  readonly rule: string;
  /** The roll's notes, of either hand: colour is left to tell the takes apart. */
  readonly note: string;
  readonly grace: string;
  /** The piano's notes under the hummed voice, and the humming. */
  readonly piano: string;
  readonly hum: string;
  /** The takes' colours in their order, as MPM Desk has them. */
  readonly takes: readonly string[];
  /** On a copy's paper: holes marked as came and went, off a scan and over one; other marks over a scan. */
  readonly came: string;
  readonly cameOnPaper: string;
  readonly went: string;
  readonly wentOnPaper: string;
  readonly onPaper: string;
  /** The ground of a text not yet reviewed. */
  readonly draft: string;
  readonly sans: string;
  readonly serif: string;
}

/** A note's box and its opacity. */
export interface NoteRect extends Rect {
  readonly ink: number;
}

export class Sheet {
  readonly c: CanvasRenderingContext2D;
  #palette: Palette | null = null;
  readonly #rgb = new Map<string, readonly number[] | null>();
  width = 0;
  height = 0;
  /** The heights of the panels lying over the sheet's top and bottom; only the ground is drawn there. */
  over = 0;
  under = 0;
  /** The roll's left edge while unscrolled, aligned with the panels. */
  readonly gutter = 16;
  /** How many rows of remarks about the whole piece there are, and the ruler's lower edge. */
  lanes = 0;
  top = 0;
  /** Room above the highest note, and below the lowest for the pedals. */
  head = 56;
  foot = 8;
  rows: Rows = { rowH: 8, unit: 8, lo: 13, hi: 41, pad: 0 };
  /** Pixels per millisecond, and the scroll: along, and down where a copy's paper is taller than the sheet. */
  ppt = 0.03;
  left = 0;
  down = 0;
  scale: LoudnessScale = { level: 1, perOctave: 1 };

  constructor(c: CanvasRenderingContext2D) {
    this.c = c;
  }

  /** The stylesheet's colours and fonts, read once: reading them per frame forces a style recalculation. */
  get palette(): Palette {
    if (this.#palette) return this.#palette;
    const style = getComputedStyle(document.documentElement);
    const get = (name: string, fallback: string): string => style.getPropertyValue(name).trim() || fallback;
    this.#palette = {
      ground: get('--bg', '#ffffff'),
      roll: get('--roll', '#fcfcfd'),
      ink: get('--fg', '#111111'),
      muted: get('--muted', '#5b6270'),
      faint: get('--faint', '#8a909c'),
      rule: get('--rule', '#e5e7eb'),
      note: get('--note', '#1f4e8c'),
      grace: get('--grace', '#6b3fa0'),
      piano: get('--piano', '#344860'),
      hum: get('--hum', '#b81c2c'),
      takes: [get('--take-1', '#e6194b'), get('--take-2', '#3cb44b')],
      came: get('--came', '#c2590a'),
      cameOnPaper: get('--came-on-paper', '#ffd24a'),
      went: get('--went', '#1565c0'),
      wentOnPaper: get('--went-on-paper', '#8fe6ff'),
      onPaper: get('--on-paper', '#ffffff'),
      draft: get('--draft', '#fff2a8'),
      sans: get('--sans', 'Helvetica, Arial, sans-serif'),
      serif: get('--serif', 'Georgia, serif'),
    };
    return this.#palette;
  }

  /** A colour's red, green and blue, as the canvas normalises it to hex; null for one it does not. */
  #channels(colour: string): readonly number[] | null {
    let rgb = this.#rgb.get(colour);
    if (rgb === undefined) {
      this.c.fillStyle = colour;
      rgb =
        /^#(..)(..)(..)$/
          .exec(this.c.fillStyle)
          ?.slice(1)
          .map((part) => parseInt(part, 16)) ?? null;
      this.#rgb.set(colour, rgb);
    }
    return rgb;
  }

  /** A colour at an alpha, as `rgba()`. */
  tint(colour: string, alpha: number): string {
    const rgb = this.#channels(colour);
    return rgb === null
      ? alpha > 0.5
        ? colour
        : 'transparent'
      : `rgba(${rgb.join(', ')}, ${alpha.toFixed(3)})`;
  }

  /** A colour a part `t` of the way from one to another, as `rgb()`; the nearer where either is not known. */
  mix(from: string, to: string, t: number): string {
    if (t <= 0) return from;
    if (t >= 1) return to;
    const [a, b] = [this.#channels(from), this.#channels(to)];
    if (!a || !b) return t < 0.5 ? from : to;
    return `rgb(${a.map((value, k) => Math.round(value + (b[k] - value) * t)).join(', ')})`;
  }

  /** The lower edge of the notes' area; the pedal rows lie below it. */
  get floor(): number {
    return this.height - this.foot;
  }
  /** The width of the roll in view. */
  get view(): number {
    return this.width - this.gutter;
  }

  x(ms: Ms): number {
    return this.gutter + ms * this.ppt - this.left;
  }
  /** The time at canvas x: the inverse of `x`. */
  msAt(x: number): Ms {
    return (x - this.gutter + this.left) / this.ppt;
  }
  /** The middle of a row; a fractional row lies between two positions. */
  y(row: number): number {
    return this.top + this.head + this.rows.pad + (this.rows.hi - row + 0.5) * this.rows.rowH;
  }
  /** The top of pedal row `row`. */
  pedalRow(row: number): number {
    return this.floor + 6 + row * PEDAL_ROW;
  }
  /** Whether any of `xa` to `xb` is within the canvas. */
  seen(xa: number, xb: number): boolean {
    return xb >= 0 && xa <= this.width;
  }

  /**
   * A note's box in its position's row: the louder, the taller and the more solid. Its height is as
   * the loudness scale has it, which tells the louder notes apart and draws the softer ones alike;
   * or, as far as `even` says, in proportion to its velocity, which tells the softer ones apart too.
   * Either is limited alike (geometry.ts: `limited`), so that no note is drawn too tall.
   */
  rect(note: { readonly step: number }, sounded: Sounded, even = 0): NoteRect {
    const tall = tallness(this.scale, sounded.velocity);
    const h =
      this.rows.unit *
      (even <= 0
        ? tall
        : lerp(tall, limited(Math.max(LEAST_EVEN, sounded.velocity / this.scale.level)), even));
    return {
      x: this.x(sounded.ms),
      y: this.y(note.step) - h / 2,
      w: Math.max(2, (sounded.msEnd - sounded.ms) * this.ppt),
      h,
      ink: solidity(this.scale, sounded.velocity),
    };
  }

  rounded(x: number, y: number, w: number, h: number, r: number): void {
    this.c.beginPath();
    this.c.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
  }
  line(x0: number, y0: number, x1: number, y1: number): void {
    this.c.beginPath();
    this.c.moveTo(x0, y0);
    this.c.lineTo(x1, y1);
    this.c.stroke();
  }
}

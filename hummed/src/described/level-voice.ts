// The hummed voice of a level drawn as it sounds: its melodic-range spectrogram (the player's
// `PassageVoice`), reduced to the fundamental and laid among the level's notes in place of its line
// (level-notes.ts). Each column lies where the roll's line is while it is heard (`Level.headAt`),
// and each frequency at the height of its pitch among the staff positions, as far up as the line is
// drawn (`VOICE_DRAWN_UP`).
//
// Staff positions are no pitch scale: the key's pitches stand on their positions, and any pitch
// between two of them lies between the two in proportion, so a whole tone and a half tone each span
// one position. Partials are left out, since on the staff they would read as other voices.
//
// The picture is rendered once into an offscreen image (time across, the sheet's rows down),
// extended as columns arrive and rebuilt when the rows change. A voice heard on one level can be
// laid on another as a guess (`Sung.on`): the image is cut into slices between columns, each
// stretched to where that level has those columns, and drawn paler.
import { INKS } from '../shared/spectrogram.ts';
import type { Ms } from '../shared/units.ts';
import { along, smoothstep } from './geometry.ts';
import { VOICE_DRAWN_UP, type Level } from './levels.ts';
import { Eased } from './motion.ts';
import type { Stretch } from './notes.ts';
import type { PassageVoice } from './passage.ts';
import type { Reach } from './reach.ts';
import type { Sheet } from './sheet.ts';
import { spell, stepOf, type Signature } from './staff.ts';

/** The mapping between pitches and the sheet's rows. */
export interface PitchRows {
  /** The row of a pitch; fractional between the key's pitches. */
  readonly rowOf: (pitch: number) => number;
  /** The pitch at a row: the inverse of `rowOf`. */
  readonly at: (row: number) => number;
}

/**
 * The key's pitches on their staff positions, anything between interpolated, through all octaves;
 * each pitch drawn `up` semitones over itself.
 */
export function pitchRows(signature: Signature, up: number): PitchRows {
  const pitches: number[] = [];
  const steps: number[] = [];
  for (let pitch = 0; pitch <= 127; pitch++) {
    const spelled = spell(pitch, signature);
    // the key's own pitches are those written without an accidental
    if (spelled.alter !== (signature.get(spelled.letter) ?? 0)) continue;
    pitches.push(pitch);
    steps.push(stepOf(spelled));
  }
  return {
    rowOf: (pitch) => along(pitches, steps, pitch + up),
    at: (row) => along(steps, pitches, row) - up,
  };
}

const hertz = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12);
const pitchAt = (hz: number): number => 69 + 12 * Math.log2(hz / 440);

/** The extent of a voice's image on the roll's clock and the sheet's rows, and its resolution. */
export interface Frame {
  /** The roll time at the left edge, and pixels per ms. */
  readonly from: Ms;
  readonly perMs: number;
  readonly width: number;
  /** The row at the top edge, and pixels per row. */
  readonly top: number;
  readonly perRow: number;
  readonly height: number;
}

/**
 * For each pixel line of an image, from the top: the row of the voice's columns it shows
 * (fractional; -1 for none), and its weight.
 */
export interface Lines {
  readonly row: Float32Array;
  readonly weight: Float32Array;
}

/** The rows over which the image fades out at its lower edge. */
const FOOT = 1.5;

/**
 * Maps each line of an image to the frequency of the pitch in its row: full weight up to row
 * `full`, fading towards the image's top, and fading at its foot.
 */
export function imageLines(
  frame: Pick<Frame, 'top' | 'perRow' | 'height'>,
  voice: Pick<PassageVoice, 'rows' | 'fmin' | 'fmax'>,
  rows: PitchRows,
  full: number,
): Lines {
  const row = new Float32Array(frame.height).fill(-1);
  const weight = new Float32Array(frame.height);
  const octaves = Math.log(voice.fmax / voice.fmin);
  const bottom = frame.top - frame.height / frame.perRow;
  for (let y = 0; y < frame.height; y++) {
    const at = frame.top - (y + 0.5) / frame.perRow;
    const hz = hertz(rows.at(at));
    if (hz > voice.fmax || hz < voice.fmin) continue;
    row[y] = ((voice.rows - 1) * Math.log(voice.fmax / hz)) / octaves;
    const above = frame.top > full ? (frame.top - at) / (frame.top - full) : 1;
    weight[y] = Math.min(1, above, (at - bottom) / FOOT);
  }
  return { row, weight };
}

/** A value holding from a time on, until the next one's time. */
export interface From {
  readonly from: Ms;
  readonly value: number;
}

/**
 * The time over which a change of strength is blended, half before the change: a column covers
 * about that much sound, so a sharp step would show as an edge. Also the fade at the passage's ends,
 * and at the front of what has arrived so far.
 */
const TURN: Ms = 120;
const ENDS: Ms = 120;
const FRONT: Ms = 90;

/**
 * The value holding at `ms` (`held` in time order; the first also holds before its time), blended
 * linearly into the next over `turn` centred on the next one's time.
 */
export function turning(held: readonly From[], ms: Ms, turn: Ms, otherwise: number): number {
  if (held.length === 0) return otherwise;
  let i = 0;
  while (i + 1 < held.length && held[i + 1].from <= ms) i++;
  const here = held[i];
  const before = i > 0 ? held[i - 1] : undefined;
  const after = held.at(i + 1);
  if (before && ms - here.from < turn / 2)
    return before.value + (here.value - before.value) * (0.5 + (ms - here.from) / turn);
  if (after && after.from - ms < turn / 2)
    return here.value + (after.value - here.value) * (0.5 - (after.from - ms) / turn);
  return here.value;
}

/**
 * A column has a fundamental where its darkest grey is at least this far from white; the
 * fundamental is the lowest band reaching `OWN` of that darkness.
 */
const SOUNDING = 24;
const OWN = 0.4;
/** Around the fundamental a column is kept whole within this many semitones, and fades out by this. */
const BAND: readonly [number, number] = [2, 3.5];

/**
 * The fundamental's row in a column (rows from the top, the highest frequency first): the lowest
 * band at least `OWN` as loud as the column's loudest, at that band's peak; -1 where the column is
 * silent.
 */
export function fundamentalOf(greys: ArrayLike<number>, rows: number, column: number): number {
  const base = column * rows;
  let darkest = 255;
  for (let r = 0; r < rows; r++) darkest = Math.min(darkest, greys[base + r]);
  if (255 - darkest < SOUNDING) return -1;
  const enough = 255 - OWN * (255 - darkest);
  let r = rows - 1;
  while (r > 0 && greys[base + r] > enough) r--;
  // up to the band's peak
  while (r > 0 && greys[base + r - 1] <= greys[base + r]) r--;
  return r;
}

/**
 * Writes the opacity of the image's pixel columns `x0` to `x1` into `pixels` (RGBA, `x1 - x0` wide,
 * alpha only): as loud as the voice is there, times its strength then, keeping only the band around
 * each column's fundamental. `at` gives each voice column's roll time, non-decreasing. Transparent
 * where no column has arrived.
 */
export function ink(
  pixels: Uint8ClampedArray,
  frame: Frame,
  x0: number,
  x1: number,
  voice: Pick<PassageVoice, 'rows' | 'greys' | 'come' | 'fmin' | 'fmax'>,
  at: ArrayLike<Ms>,
  lines: Lines,
  strengths: readonly From[] = [],
): void {
  const { rows, greys, come } = voice;
  const wide = x1 - x0;
  const semitone = (rows - 1) / (12 * Math.log2(voice.fmax / voice.fmin));
  const [whole, none] = [BAND[0] * semitone, BAND[1] * semitone];
  const kept = (row: number, own: number): number => {
    if (own < 0) return 0;
    const off = Math.abs(row - own);
    return off <= whole ? 1 : off >= none ? 0 : (none - off) / (none - whole);
  };
  const owns = new Map<number, number>();
  const ownOf = (column: number): number => {
    let own = owns.get(column);
    if (own === undefined) owns.set(column, (own = fundamentalOf(greys, rows, column)));
    return own;
  };
  const [first, last] = [at[0], at[at.length - 1]];
  // the front of what has arrived, while more is to come
  const front = come > 0 && come < at.length ? at[come - 1] : Infinity;
  let k = 0;
  for (let x = x0; x < x1; x++) {
    const ms = frame.from + (x + 0.5) / frame.perMs;
    while (k + 1 < come && at[k + 1] <= ms) k++;
    const outside = come === 0 || ms < at[k] || (k + 1 >= come && ms > at[k]);
    const ends = Math.min(1, (ms - first) / ENDS, (last - ms) / ENDS, (front - ms) / FRONT);
    const strong = outside ? 0 : turning(strengths, ms, TURN, 1) * ends;
    const a = k * rows;
    const b = k + 1 < come ? a + rows : a;
    const between = b > a ? (ms - at[k]) / (at[k + 1] - at[k]) : 0;
    const [ownA, ownB] = strong > 0 ? [ownOf(k), ownOf(b > a ? k + 1 : k)] : [-1, -1];
    for (let y = 0, p = (x - x0) * 4 + 3; y < frame.height; y++, p += wide * 4) {
      const r = lines.row[y];
      if (r < 0 || strong <= 0) {
        pixels[p] = 0;
        continue;
      }
      const r0 = Math.floor(r);
      const r1 = Math.min(rows - 1, r0 + 1);
      const down = r - r0;
      const left = (255 - (greys[a + r0] + down * (greys[a + r1] - greys[a + r0]))) * kept(r, ownA);
      const right = (255 - (greys[b + r0] + down * (greys[b + r1] - greys[b + r0]))) * kept(r, ownB);
      pixels[p] = (left + between * (right - left)) * lines.weight[y] * strong;
    }
  }
}

/** Image pixels per ms of the roll: a pixel per voice column (10 ms). */
const PER_MS = 0.1;
/** The widest image; longer passages get fewer pixels per ms. */
const WIDEST = 8192;
/** Rows the image reaches above the sheet's highest row (fading over them) and below its lowest. */
const ABOVE = 3;
const BELOW = 1.5;

/** Where a voice's picture lies on the sheet, in pixels: its start, how far it has arrived, its end. */
export interface Covered {
  readonly from: number;
  readonly come: number;
  readonly to: number;
}

/** Each voice column's roll time while a level plays, never going back. */
export function columnsOn(
  voice: Pick<PassageVoice, 'columns' | 'ticks'>,
  level: Pick<Level, 'headAt'>,
): Float64Array {
  const at = new Float64Array(voice.columns);
  let before = -Infinity;
  for (let k = 0; k < voice.columns; k++) {
    before = Math.max(before, level.headAt(voice.ticks[k]));
    at[k] = before;
  }
  return at;
}

/** A vertical slice of an image: `sw` pixels from `sx`, drawn over `dw` from `dx`, at opacity `share`. */
export interface Slice {
  readonly sx: number;
  readonly sw: number;
  readonly dx: number;
  readonly dw: number;
  readonly share: number;
}

/** The narrowest slice drawn, in sheet pixels. */
const SLICE = 2;

/**
 * Slices an image whose columns were made at `own` so that they lie at `at` instead, each slice the
 * stretch between two columns, laid between where those columns now are (`x` maps a time to a
 * whole canvas pixel, so slices meet without seams). Only the `come` columns that have arrived, and
 * only what lies within `left` to `right`. Before `after` only `under` of it is laid (another
 * picture takes its place there), fading to all of it over `FRONT`.
 */
export function slices(
  frame: Pick<Frame, 'from' | 'perMs' | 'width'>,
  own: ArrayLike<Ms>,
  at: ArrayLike<Ms>,
  come: number,
  x: (ms: Ms) => number,
  [left, right]: readonly [number, number],
  after: Ms = -Infinity,
  under = 0,
): Slice[] {
  const cut: Slice[] = [];
  const last = Math.min(come, own.length, at.length) - 1;
  const sourceAt = (k: number): number =>
    Math.min(frame.width, Math.max(0, (own[k] - frame.from) * frame.perMs));
  let from = 0;
  let dx = last >= 0 ? x(at[0]) : 0;
  for (let k = 1; k <= last; k++) {
    const to = x(at[k]);
    if (to - dx < SLICE && k < last) continue;
    const [sx, sw] = [sourceAt(from), sourceAt(k) - sourceAt(from)];
    const beyond = Math.min(1, Math.max(0, ((at[from] + at[k]) / 2 - after) / FRONT + 1));
    const share = under + (1 - under) * beyond;
    if (sw > 0 && to > dx && to >= left && dx <= right && share > 0)
      cut.push({ sx, sw, dx, dw: to - dx, share });
    from = k;
    dx = to;
  }
  return cut;
}

/** A voice's offscreen image, and what it was rendered for. */
interface Image {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  readonly frame: Frame;
  readonly lines: Lines;
  /** Keys of the rows and the strengths it was rendered for. */
  readonly rows: string;
  strengths: string;
  /** How many of the voice's columns it holds. */
  come: number;
}

/** A voice laid on a level: each column's roll time there, and whether it is a guess. */
export interface Laid {
  readonly sung: Sung;
  readonly level: Level;
  readonly at: Float64Array;
  /** Heard otherwise than this level plays: the picture is only moved to its notes. */
  readonly guessed: boolean;
}

/** A guess's opacity, since it is not what would be heard. */
export const GUESSED = 0.6;

/** A laid voice's span from its first column to its last (it starts before the first written note); null without columns. */
export const reachOfLaid = ({ at }: Pick<Laid, 'at'>): Reach | null =>
  at.length < 2 ? null : { from: at[0], to: at[at.length - 1] };

/** How a voice's picture is laid by `Sung.paint`. */
export interface Laying {
  /** Its strength over time, on its own level's clock. */
  readonly strengths: readonly From[];
  /** Each column's roll time; by default where it was heard. */
  readonly at?: ArrayLike<Ms>;
  /** For a guess: up to here the heard voice has arrived, and only `under` of the guess is laid. */
  readonly after?: Ms;
  readonly under?: number;
  /** Only over this stretch of the roll, fading at its ends. */
  readonly window?: Pick<Stretch, 'from' | 'to' | 'fade'> | null;
}

/**
 * A voice as it sounds, rendered into a picture on the level it was heard on: drawn by
 * `paintLevels` in place of that level's line, or moved onto another's.
 */
export class Sung {
  readonly voice: PassageVoice;
  /** The level it was heard on. */
  readonly level: Level;
  /** Each column's roll time on that level. */
  readonly at: Float64Array;
  /** The voice laid where it sounded. */
  readonly own: Laid;
  /** How much of the picture is shown, 0 to 1; the caller fades it in. */
  readonly there = new Eased(0);
  #image: Image | null = null;

  constructor(voice: PassageVoice, level: Level) {
    this.voice = voice;
    this.level = level;
    this.at = columnsOn(voice, level);
    this.own = { sung: this, level, at: this.at, guessed: false };
  }

  /** The voice laid on `level`: as it sounded on its own level, else (or when `guessed`) as a guess. */
  on(level: Level, guessed: boolean): Laid {
    if (level === this.level && !guessed) return this.own;
    return { sung: this, level, at: level === this.level ? this.at : columnsOn(this.voice, level), guessed };
  }

  /**
   * Lays the picture on the sheet as far as it has arrived, at opacity `alpha`. Returns where it
   * lies, for the line to give way to; null without columns.
   */
  paint(
    sheet: Sheet,
    signature: Signature,
    alpha: number,
    { strengths, at = this.at, after = -Infinity, under = 0, window = null }: Laying,
  ): Covered | null {
    const { voice } = this;
    if (voice.columns < 2 || voice.come < 1) return null;
    const covered = {
      from: sheet.x(at[0]),
      come: sheet.x(at[voice.come - 1]),
      to: sheet.x(at[at.length - 1]),
    };
    if (alpha <= 0.003 || !sheet.seen(covered.from, covered.come)) return covered;
    const { canvas, frame } = this.#made(sheet, signature, strengths);
    const { c } = sheet;
    const [top, tall] = [sheet.y(frame.top), (frame.height / frame.perRow) * sheet.rows.rowH];
    const smooth = c.imageSmoothingEnabled;
    c.imageSmoothingEnabled = true;
    if (!window && at === this.at && (after === -Infinity || under >= 1)) {
      // where it sounded: what has arrived, in one piece
      const wide = Math.min(frame.width, Math.ceil((at[voice.come - 1] - frame.from) * frame.perMs));
      if (wide >= 1) {
        c.globalAlpha = Math.min(1, alpha);
        const dw = (wide / frame.perMs) * sheet.ppt;
        c.drawImage(canvas, 0, 0, wide, frame.height, sheet.x(frame.from), top, dw, tall);
      }
    } else {
      const scale = Math.abs(c.getTransform().a) || 1;
      const x = (ms: Ms): number => Math.round(sheet.x(ms) * scale) / scale;
      const [fadeIn, fadeOut] = window?.fade ?? [0, 0];
      const weight = (ms: Ms): number =>
        window
          ? smoothstep(window.from, window.from + fadeIn, ms) *
            (1 - smoothstep(window.to - fadeOut, window.to, ms))
          : 1;
      const seen = window
        ? ([Math.max(0, x(window.from)), Math.min(sheet.width, x(window.to))] as const)
        : ([0, sheet.width] as const);
      for (const { sx, sw, dx, dw, share } of slices(frame, this.at, at, voice.come, x, seen, after, under)) {
        const there = weight(sheet.msAt(dx + dw / 2));
        if (there <= 0.003) continue;
        c.globalAlpha = Math.min(1, alpha) * share * there;
        c.drawImage(canvas, sx, 0, sw, frame.height, dx, top, dw, tall);
      }
    }
    c.globalAlpha = 1;
    c.imageSmoothingEnabled = smooth;
    return covered;
  }

  /** The image for the sheet's current rows and `strengths`, holding every column that has arrived. */
  #made(sheet: Sheet, signature: Signature, strengths: readonly From[]): Image {
    const { voice, at } = this;
    const { rows } = sheet;
    // as many pixels per row as the canvas has
    const scale = Math.abs(sheet.c.getTransform().d) || 1;
    const laid = `${rows.rowH} ${rows.lo} ${rows.hi} ${scale}`;
    let image = this.#image;
    if (image?.rows !== laid) {
      const pitches = pitchRows(signature, VOICE_DRAWN_UP);
      const span = Math.max(1, at[at.length - 1] - at[0]);
      const perMs = Math.min(PER_MS, WIDEST / span);
      const perRow = rows.rowH * scale;
      const full = rows.hi;
      const top = Math.min(full + ABOVE, pitches.rowOf(pitchAt(voice.fmax)));
      const bottom = Math.max(rows.lo - BELOW, pitches.rowOf(pitchAt(voice.fmin)));
      const frame: Frame = {
        from: at[0],
        perMs,
        width: Math.max(1, Math.ceil(span * perMs)),
        top,
        perRow,
        height: Math.max(1, Math.round((top - bottom) * perRow)),
      };
      const canvas = image?.canvas ?? document.createElement('canvas');
      // resizing also clears it
      canvas.width = frame.width;
      canvas.height = frame.height;
      const context = image?.context ?? canvas.getContext('2d');
      if (!context) throw new Error('no 2D canvas');
      const lines = imageLines(frame, voice, pitches, full);
      image = { canvas, context, frame, lines, rows: laid, strengths: '', come: 0 };
      this.#image = image;
    }
    const strong = strengths.map(({ from, value }) => `${from}:${value}`).join(' ');
    if (image.strengths !== strong) {
      image.strengths = strong;
      image.come = 0;
    }
    if (image.come < voice.come) {
      // the new columns, from a little before the last front, where it faded out
      const { frame, context } = image;
      const x = (column: number): number => (at[column] - frame.from) * frame.perMs;
      const x0 = Math.max(0, Math.floor(x(Math.max(0, image.come - 1)) - FRONT * frame.perMs) - 1);
      const x1 = Math.min(frame.width, Math.ceil(x(voice.come - 1)) + 1);
      if (x1 > x0) {
        const pixels = new ImageData(x1 - x0, frame.height);
        const [red, green, blue] = humInk(sheet);
        for (let p = 0; p < pixels.data.length; p += 4) {
          pixels.data[p] = red;
          pixels.data[p + 1] = green;
          pixels.data[p + 2] = blue;
        }
        ink(pixels.data, frame, x0, x1, voice, at, image.lines, strengths);
        context.putImageData(pixels, x0, 0);
      }
      image.come = voice.come;
    }
    return image;
  }
}

/** The humming's colour from the stylesheet, as RGB. */
function humInk(sheet: Sheet): readonly [number, number, number] {
  const parts = /(\d+), (\d+), (\d+)/.exec(sheet.tint(sheet.palette.hum, 1));
  return parts ? [Number(parts[1]), Number(parts[2]), Number(parts[3])] : INKS.hum;
}

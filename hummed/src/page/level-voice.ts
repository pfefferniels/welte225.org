// The hummed voice of a level drawn as it sounds: its melodic-range spectrogram (the player's
// `PassageVoice`), reduced to the fundamental and laid among the level's notes (level-notes.ts).
// Each column lies where the roll's line is while it is heard (`Level.headAt`),
// and each frequency at the height of its pitch among the staff positions, as far up as the line is
// drawn (`VOICE_DRAWN_UP`).
//
// Staff positions are no pitch scale: the key's pitches stand on their positions, and any pitch
// between two of them lies between the two in proportion, so a whole tone and a half tone each span
// one position. Partials are left out, since on the staff they would read as other voices.
//
// The picture is rendered into an offscreen image (time across, the sheet's rows down), a stretch at
// a time as it comes into view, again as columns arrive, and anew when the rows change. A voice heard
// on one level can be laid on another as a guess (`Sung.movedTo`): the image is cut into slices
// between columns, each stretched to where that level has those columns, and drawn paler; so is a
// voice made from a level's line (level-guess.ts). A guess gives way to what is laid before it as far
// as that has come.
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

export const hertz = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12);
const pitchAt = (hz: number): number => 69 + 12 * Math.log2(hz / 440);

/** What is drawn of a voice: its columns, as far as they have come. */
export interface Columns extends Pick<PassageVoice, 'rows' | 'fmin' | 'fmax' | 'columns' | 'come' | 'greys'> {
  /** Makes the columns from `first` up to `end` before they are read, where they are made as they are drawn. */
  readonly make?: (first: number, end: number) => void;
}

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
  voice: Pick<Columns, 'rows' | 'fmin' | 'fmax'>,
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
 * How much of a voice is laid at `ms` (at most 1; none at 0 or below): fading in from its first
 * column, out to its last and to the front of what has come (`Infinity` once all has).
 */
const envelope = (ms: Ms, first: Ms, last: Ms, front: Ms): number =>
  Math.min(1, (ms - first) / ENDS, (last - ms) / ENDS, (front - ms) / FRONT);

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
 * transparent as given; alpha only): as loud as the voice is there, times its strength then, in the
 * band around each column's fundamental, leaving the rest. `at` gives each voice column's roll time,
 * non-decreasing.
 */
export function ink(
  pixels: Uint8ClampedArray,
  frame: Frame,
  x0: number,
  x1: number,
  voice: Pick<Columns, 'rows' | 'greys' | 'come' | 'fmin' | 'fmax'>,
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
  // the image's lines that show a row of the voice's: the rows rise down the image
  const [firstLine, endLine] = [
    lines.row.findIndex((row) => row >= 0),
    lines.row.findLastIndex((row) => row >= 0) + 1,
  ];
  /** The first line that shows `row` or one below it. */
  const lineOf = (row: number): number => {
    let [lo, hi] = [firstLine, endLine];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (lines.row[mid] < row) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const [first, last] = [at[0], at[at.length - 1]];
  // the front of what has arrived, while more is to come
  const front = come > 0 && come < at.length ? at[come - 1] : Infinity;
  let k = Math.max(0, columnAt(at, come, frame.from + (x0 + 0.5) / frame.perMs));
  for (let x = x0; x < x1; x++) {
    const ms = frame.from + (x + 0.5) / frame.perMs;
    while (k + 1 < come && at[k + 1] <= ms) k++;
    const outside = endLine === 0 || come === 0 || ms < at[k] || (k + 1 >= come && ms > at[k]);
    const strong = outside ? 0 : turning(strengths, ms, TURN, 1) * envelope(ms, first, last, front);
    if (strong <= 0) continue;
    const a = k * rows;
    const b = k + 1 < come ? a + rows : a;
    const between = b > a ? (ms - at[k]) / (at[k + 1] - at[k]) : 0;
    const [ownA, ownB] = [ownOf(k), ownOf(b > a ? k + 1 : k)];
    if (Math.max(ownA, ownB) < 0) continue;
    // only the band about the two columns' fundamentals
    const [y0, y1] = [
      lineOf(Math.min(ownA < 0 ? Infinity : ownA, ownB < 0 ? Infinity : ownB) - none),
      lineOf(Math.max(ownA, ownB) + none),
    ];
    for (let y = y0, p = (x - x0) * 4 + 3 + y0 * wide * 4; y < y1; y++, p += wide * 4) {
      const r = lines.row[y];
      const r0 = Math.floor(r);
      const r1 = Math.min(rows - 1, r0 + 1);
      const down = r - r0;
      const left = (255 - (greys[a + r0] + down * (greys[a + r1] - greys[a + r0]))) * kept(r, ownA);
      const right = (255 - (greys[b + r0] + down * (greys[b + r1] - greys[b + r0]))) * kept(r, ownB);
      pixels[p] = (left + between * (right - left)) * lines.weight[y] * strong;
    }
  }
}

/** The last of the `come` columns at or before `ms` (`at` non-decreasing); -1 before the first. */
function columnAt(at: ArrayLike<Ms>, come: number, ms: Ms): number {
  let [lo, hi] = [0, come];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (at[mid] <= ms) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** Image pixels per ms of the roll: a pixel per voice column (10 ms). */
const PER_MS = 0.1;
/** The widest image; longer passages get fewer pixels per ms. */
const WIDEST = 8192;
/** Rows the image reaches above the sheet's highest row (fading over them) and below its lowest. */
const ABOVE = 3;
const BELOW = 1.5;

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

/** A voice laid before a guess, as far as it has come and is shown: the guess gives way to it there. */
export interface Cover {
  /** Its first column's roll time and its last's, and the front of what has come (`Infinity` once all has). */
  readonly first: Ms;
  readonly last: Ms;
  readonly front: Ms;
  /** How much of it is shown, 0 to 1. */
  readonly there: number;
}

/** Where a laid voice has come, as a cover; null while nothing has. */
export function coverOf({ sung, at }: Laid, now: number): Cover | null {
  const { come } = sung.voice;
  if (come < 1 || at.length < 2) return null;
  return {
    first: at[0],
    last: at[at.length - 1],
    front: come < at.length ? at[come - 1] : Infinity,
    there: sung.there.at(now),
  };
}

/** How much of a guess is laid at `ms` under `covers`: what they leave of it, each as `ink` lays it. */
export function uncovered(covers: readonly Cover[], ms: Ms): number {
  let share = 1;
  for (const { first, last, front, there } of covers)
    share *= 1 - there * Math.max(0, envelope(ms, first, last, front));
  return share;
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
/** Slices are cut from a column that is a multiple of this, so that they are cut alike as the sheet scrolls. */
const SLICED_FROM = 64;

/**
 * Slices an image whose columns were made at `own` so that they lie at `at` instead, each slice the
 * stretch between two columns, laid between where those columns now are (`x` maps a time to a
 * whole canvas pixel, so slices meet without seams). Only the `come` columns that have arrived, and
 * only what lies within `left` to `right`; under `covers`, only what they leave of it.
 */
export function slices(
  frame: Pick<Frame, 'from' | 'perMs' | 'width'>,
  own: ArrayLike<Ms>,
  at: ArrayLike<Ms>,
  come: number,
  x: (ms: Ms) => number,
  [left, right]: readonly [number, number],
  covers: readonly Cover[] = [],
): Slice[] {
  const cut: Slice[] = [];
  const last = Math.min(come, own.length, at.length) - 1;
  const sourceAt = (k: number): number =>
    Math.min(frame.width, Math.max(0, (own[k] - frame.from) * frame.perMs));
  // from the last column left of what is seen, back to a multiple of `SLICED_FROM`
  let [lo, hi] = [0, Math.max(0, last)];
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (x(at[mid]) <= left) lo = mid;
    else hi = mid - 1;
  }
  let from = lo - (lo % SLICED_FROM);
  let dx = last >= 0 ? x(at[from]) : 0;
  for (let k = from + 1; k <= last && dx <= right; k++) {
    const to = x(at[k]);
    if (to - dx < SLICE && k < last) continue;
    const [sx, sw] = [sourceAt(from), sourceAt(k) - sourceAt(from)];
    const share = uncovered(covers, (at[from] + at[k]) / 2);
    if (sw > 0 && to > dx && to >= left && dx <= right && share > 0)
      cut.push({ sx, sw, dx, dw: to - dx, share });
    from = k;
    dx = to;
  }
  return cut;
}

/** The image is inked in stretches of this many pixels, each once it is to be drawn. */
const STRETCH = 256;

/** A voice's offscreen image, and what it was rendered for. */
interface Image {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  readonly frame: Frame;
  readonly lines: Lines;
  /** Keys of the rows and the strengths it was rendered for. */
  readonly rows: string;
  strengths: string;
  /** For each stretch, how many of the voice's columns had come when it was inked; -1 where it is not. */
  readonly inked: Int32Array;
}

/**
 * What a voice laid on a level is: heard there; heard otherwise than this level plays, its picture
 * only moved to its notes; or made from this level's line (level-guess.ts). The latter two are
 * guesses, and each gives way to those before it.
 */
export type Kind = 'heard' | 'moved' | 'made';
export const KINDS: readonly Kind[] = ['heard', 'moved', 'made'];

/** A voice laid on a level: each column's roll time there, and what it is. */
export interface Laid {
  readonly sung: Sung;
  readonly level: Level;
  readonly at: Float64Array;
  readonly kind: Kind;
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
  /** Each column's roll time; by default where it was heard or made. */
  readonly at?: ArrayLike<Ms>;
  /** For a guess: the voices laid before it, which it gives way to as far as they have come. */
  readonly under?: readonly Cover[];
  /** Only over this stretch of the roll, fading at its ends. */
  readonly window?: Pick<Stretch, 'from' | 'to' | 'fade'> | null;
}

/**
 * A voice rendered into a picture on the level it was heard on or made from: drawn by `paintLevels`
 * among that level's notes, or, heard, moved onto another's.
 */
export class Sung<Voice extends Columns = Columns> {
  readonly voice: Voice;
  /** The level it was heard on or made from. */
  readonly level: Level;
  /** Each column's roll time on that level. */
  readonly at: Float64Array;
  /** The voice laid where it sounded or was made. */
  readonly own: Laid;
  /** How much of the picture is shown, 0 to 1; the caller fades it in. */
  readonly there = new Eased(0);
  #image: Image | null = null;

  constructor(voice: Voice, level: Level, at: Float64Array, kind: Exclude<Kind, 'moved'>) {
    this.voice = voice;
    this.level = level;
    this.at = at;
    this.own = { sung: this, level, at, kind };
  }

  /** A voice heard on `level`, its columns where that level is at their ticks. */
  static heard(voice: PassageVoice, level: Level): Sung<PassageVoice> {
    return new Sung(voice, level, columnsOn(voice, level), 'heard');
  }

  /** The voice laid on another level as a guess: its picture moved to that level's notes. */
  movedTo(this: Sung<PassageVoice>, level: Level): Laid {
    const at = level === this.level ? this.at : columnsOn(this.voice, level);
    return { sung: this, level, at, kind: 'moved' };
  }

  /** Lays the picture on the sheet as far as it has arrived, at opacity `alpha`. */
  paint(
    sheet: Sheet,
    signature: Signature,
    alpha: number,
    { strengths, at = this.at, under = [], window = null }: Laying,
  ): void {
    const { voice } = this;
    if (voice.columns < 2 || voice.come < 1 || alpha <= 0.003) return;
    if (!sheet.seen(sheet.x(at[0]), sheet.x(at[voice.come - 1]))) return;
    const image = this.#made(sheet, signature, strengths);
    const { canvas, frame } = image;
    const { c } = sheet;
    const [top, tall] = [sheet.y(frame.top), (frame.height / frame.perRow) * sheet.rows.rowH];
    const smooth = c.imageSmoothingEnabled;
    c.imageSmoothingEnabled = true;
    if (!window && at === this.at && under.every(({ there }) => there <= 0)) {
      // where it sounded: what has arrived, in one piece, inked as far as it is in view
      const wide = Math.min(frame.width, Math.ceil((at[voice.come - 1] - frame.from) * frame.perMs));
      const sourceAt = (x: number): number => (sheet.msAt(x) - frame.from) * frame.perMs;
      if (wide >= 1) {
        this.#inked(image, sheet, strengths, sourceAt(0), Math.min(wide, sourceAt(sheet.width)));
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
      const cut = slices(frame, this.at, at, voice.come, x, seen, under);
      const end = cut.at(-1);
      if (end) this.#inked(image, sheet, strengths, cut[0].sx, end.sx + end.sw);
      for (const { sx, sw, dx, dw, share } of cut) {
        const there = weight(sheet.msAt(dx + dw / 2));
        if (there <= 0.003) continue;
        c.globalAlpha = Math.min(1, alpha) * share * there;
        c.drawImage(canvas, sx, 0, sw, frame.height, dx, top, dw, tall);
      }
    }
    c.globalAlpha = 1;
    c.imageSmoothingEnabled = smooth;
  }

  /** The image for the sheet's current rows and `strengths`, inked where `#inked` has inked it. */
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
      const inked = new Int32Array(Math.ceil(frame.width / STRETCH)).fill(-1);
      image = { canvas, context, frame, lines, rows: laid, strengths: '', inked };
      this.#image = image;
    }
    const strong = strengths.map(({ from, value }) => `${from}:${value}`).join(' ');
    if (image.strengths !== strong) {
      image.strengths = strong;
      image.inked.fill(-1);
    }
    return image;
  }

  /**
   * Inks the image's stretches from pixel `x0` to `x1`, and one either side, where they are not as
   * the voice has come now.
   */
  #inked(image: Image, sheet: Sheet, strengths: readonly From[], x0: number, x1: number): void {
    const { voice, at } = this;
    const { frame, context, inked } = image;
    // inked as far as a front, it stays as it is up to a little before it, where it began to fade out
    const settled = (come: number): number =>
      come >= voice.columns
        ? Infinity
        : come < 1
          ? -Infinity
          : (at[come - 1] - FRONT - frame.from) * frame.perMs - 1;
    const first = Math.max(0, Math.floor(x0 / STRETCH) - 1);
    const end = Math.min(inked.length, Math.ceil(x1 / STRETCH) + 1);
    for (let k = first; k < end; k++) {
      const was = inked[k];
      if (was === voice.come || (was >= 0 && (k + 1) * STRETCH <= settled(was))) continue;
      const [from, to] = [k * STRETCH, Math.min(frame.width, (k + 1) * STRETCH)];
      const columnOf = (x: number): number => columnAt(at, voice.come, frame.from + x / frame.perMs);
      voice.make?.(Math.max(0, columnOf(from)), columnOf(to) + 2);
      const pixels = new ImageData(to - from, frame.height);
      // the humming's colour throughout, transparent until inked
      new Uint32Array(pixels.data.buffer).fill(humInk(sheet));
      ink(pixels.data, frame, from, to, voice, at, image.lines, strengths);
      context.putImageData(pixels, from, 0);
      inked[k] = voice.come;
    }
  }
}

/** The humming's colour from the stylesheet, as the four bytes of a transparent pixel. */
function humInk(sheet: Sheet): number {
  const parts = /(\d+), (\d+), (\d+)/.exec(sheet.tint(sheet.palette.hum, 1));
  const rgb = parts ? [Number(parts[1]), Number(parts[2]), Number(parts[3])] : INKS.hum;
  return new Uint32Array(Uint8ClampedArray.of(...rgb, 0).buffer)[0];
}

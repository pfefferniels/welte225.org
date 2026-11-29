// The voice of a level as it sounds, drawn among its notes in place of its line (level-notes.ts):
// the spectrogram the front page shows of the humming, in the melodic range and in the humming's
// red, of the very sound that is played (the player's `PassageVoice`: its columns, drawn off the
// page's thread by the front page's own analysis). It is laid where the level's notes are laid: a
// column where the line is on the roll while that column is heard (`Level.headAt`), and each
// frequency at the height its pitch has among the staff positions.
//
// A staff is no scale of pitch: it has a position for each letter, and the key says which pitch
// that is. So the pitches of the key stand on their positions, as the page writes them (staff.ts:
// `spell`, `stepOf`), and every pitch between two of them lies between the two positions in
// proportion: the whole tone from G to A takes one position, as the half tone from A to B flat
// does. A glide from a note to the next crosses the positions between them. A pitch the key does
// not have, which the page writes on its letter's position with an accidental, sounds half a
// position off that, between the key's two neighbours. The positions are one system from the
// lowest to the highest (geometry.ts), so the picture goes up through all of them without a break.
//
// It is drawn as one line, the melody: of each column only its own pitch, the lowest band of it
// that is about as loud as its loudest, and what lies within a few semitones of that
// (`fundamentalOf`). The partials the front page draws with it, the octave, the twelfth and what
// the melodic range holds above them, are left out: on the staff positions they would stand as
// other voices. Up to the sheet's highest row all of it is there; over the three positions above
// that it thins out, and beyond them there is none.
//
// The picture is made once into an image, the roll's clock from left to right and the sheet's rows
// from top to bottom, and that image is laid in every frame. It is made further as columns come,
// and anew when the rows change (the window's height). It comes as everything on the page does,
// over the page's glide, also where all of it is there at once.
//
// A voice that was heard is also laid on a level it was not heard on, as a guess at what would
// sound there (`Sung.on`): while an idea's slider moves, the passage as it was heard last stands
// for the passage as the slider now has it, until that is heard. Nothing is worked out of the
// sound for it. The image is cut into slices down its height, and each is laid where that level's
// clock has its columns: shifted, and stretched or pressed to the room they have there (`slices`).
// So the notes of the picture stand with the notes of the level as they move, at once; what the
// other strength does to the sound itself, the picture cannot know, and it is drawn paler for it.
import { INKS } from '../shared/spectrogram.ts';
import type { Ms } from '../shared/units.ts';
import { along, smoothstep } from './geometry.ts';
import type { Level } from './levels.ts';
import type { Stretch } from './notes.ts';
import { Eased } from './motion.ts';
import type { PassageVoice } from './passage.ts';
import type { Reach } from './reach.ts';
import type { Sheet } from './sheet.ts';
import { spell, stepOf, type Signature } from './staff.ts';

/** Where pitches lie on a sheet's rows, and which pitch lies in a row. */
export interface PitchRows {
  /** The row of a pitch: of a key as the page writes it, or of what lies between two. */
  readonly rowOf: (pitch: number) => number;
  /** The pitch in a row, or between two rows. */
  readonly at: (row: number) => number;
}

/**
 * The rows of a key: its pitches on their positions, what is between two of them between the two,
 * in one system through all the octaves.
 */
export function pitchRows(signature: Signature): PitchRows {
  const pitches: number[] = [];
  const steps: number[] = [];
  for (let pitch = 0; pitch <= 127; pitch++) {
    const spelled = spell(pitch, signature);
    // a pitch of the key is written without an accidental: altered as the key alters its letter
    if (spelled.alter !== (signature.get(spelled.letter) ?? 0)) continue;
    pitches.push(pitch);
    steps.push(stepOf(spelled));
  }
  return {
    rowOf: (pitch) => along(pitches, steps, pitch),
    at: (row) => along(steps, pitches, row),
  };
}

const hertz = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12);
const pitchAt = (hz: number): number => 69 + 12 * Math.log2(hz / 440);

/** An image of a voice: what of the roll's clock and of the sheet's rows it holds, at how many pixels. */
export interface Frame {
  /** The roll's time at its left edge, and its pixels to a ms. */
  readonly from: Ms;
  readonly perMs: number;
  readonly width: number;
  /** The row at its upper edge, and its pixels to a row. */
  readonly top: number;
  readonly perRow: number;
  readonly height: number;
}

/**
 * For each line of an image, from the top: which row of the voice's columns it shows (between two,
 * a fraction; -1: none), and how much of it.
 */
export interface Lines {
  readonly row: Float32Array;
  readonly weight: Float32Array;
}

/** The image ends softly at its lower edge, over so many rows. */
const FOOT = 1.5;

/**
 * The lines of an image: each shows the frequency of the pitch in its row, as the sheet's rows have
 * the pitches. All of it up to the row `full`, less and less from there to the image's top.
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

/** What holds from a time on, until the next one's time: how strongly a voice is drawn. */
export interface From {
  readonly from: Ms;
  readonly value: number;
}

/**
 * A change of strength takes this long, half of it before its time: a column is of about as much
 * sound, and a step in the ink would stand in the picture as an edge. And the picture comes and
 * goes over so long at the passage's two ends, where its sound does; and where it has come to so
 * far it ends over so long, the line going on from there.
 */
const TURN: Ms = 120;
const ENDS: Ms = 120;
const FRONT: Ms = 90;

/**
 * What holds at a time (`held` in the order of time; the first also before its time), going over
 * from one to the next within `turn`, half of it before the next one's time.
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

/** A column has its own pitch where its loudest is at least this dark; and its own pitch is the lowest band that is this much of that. */
const SOUNDING = 24;
const OWN = 0.4;
/** Around its own pitch a column is drawn whole within so many semitones, and nothing from so many on. */
const BAND: readonly [number, number] = [2, 3.5];

/**
 * Where the voice's own pitch is in a column, among its rows (from the top, the highest frequency
 * first): the lowest band that is at least `OWN` as loud as the column's loudest, at its loudest;
 * -1 where the column has nothing of the voice. Its partials lie over it, an octave and more.
 */
export function fundamentalOf(greys: ArrayLike<number>, rows: number, column: number): number {
  const base = column * rows;
  let darkest = 255;
  for (let r = 0; r < rows; r++) darkest = Math.min(darkest, greys[base + r]);
  if (255 - darkest < SOUNDING) return -1;
  const enough = 255 - OWN * (255 - darkest);
  let r = rows - 1;
  while (r > 0 && greys[base + r] > enough) r--;
  // up to the band's loudest
  while (r > 0 && greys[base + r - 1] <= greys[base + r]) r--;
  return r;
}

/**
 * Ink the image's columns from `x0` up to `x1` into `pixels` (RGBA, `x1 - x0` wide and as high as
 * the image; only the opacity is written): as opaque as the voice is loud there, and as strongly
 * as it is drawn then, of each column only its own pitch (`fundamentalOf`). `at` is where each of
 * the voice's columns lies on the roll's clock, never going back. Nothing where no column has come.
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
  // a semitone in the voice's rows, and how much of a row is kept about a column's own pitch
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
  // how far it has come, as long as more is to come
  const front = come > 0 && come < at.length ? at[come - 1] : Infinity;
  let k = 0;
  for (let x = x0; x < x1; x++) {
    const ms = frame.from + (x + 0.5) / frame.perMs;
    while (k + 1 < come && at[k + 1] <= ms) k++;
    // before the first column that has come, or after the last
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

/** An image has so many pixels to a second of the roll: a column to a hundredth of a second, as the voice has. */
const PER_MS = 0.1;
/** No image is wider than this; a longer passage has fewer pixels to a second. */
const WIDEST = 8192;
/** The image reaches this many rows beyond the sheet's highest, thinning out over them, and this many under its lowest. */
const ABOVE = 3;
const BELOW = 1.5;

/** What of the roll a voice's picture stands on, in the sheet's pixels: from where, how far it has come, and where it will end. */
export interface Covered {
  readonly from: number;
  readonly come: number;
  readonly to: number;
}

/** Where each column of a voice lies on the roll's clock while a level plays. */
export function columnsOn(
  voice: Pick<PassageVoice, 'columns' | 'ticks'>,
  level: Pick<Level, 'headAt'>,
): Float64Array {
  const at = new Float64Array(voice.columns);
  let before = -Infinity;
  for (let k = 0; k < voice.columns; k++) {
    // the roll's clock goes on with the score's; where a level's own does not, a column stays
    before = Math.max(before, level.headAt(voice.ticks[k]));
    at[k] = before;
  }
  return at;
}

/** A slice of a voice's image down its height: so much of its width from `sx`, laid from `dx` over `dw`, `share` of it. */
export interface Slice {
  readonly sx: number;
  readonly sw: number;
  readonly dx: number;
  readonly dw: number;
  readonly share: number;
}

/** A slice is laid over this many pixels of the sheet at the least: each is stretched by itself. */
const SLICE = 2;

/**
 * An image whose columns were made to lie at `own`, laid so that they lie at `at` instead: cut
 * into slices, each the image between two of the voice's columns, laid from where the first of
 * them now is to where the second is (`x`: where a time of the roll is on the sheet, on a whole
 * pixel of the canvas, so that the slices meet without a seam). So what lies between two columns
 * is stretched or pressed evenly, and the whole is shifted with them. Only what has come of the
 * voice, and what of it is seen from `left` to `right`. Up to `after` on the roll's clock only
 * `under` of it is laid (another picture lies there, and takes its place as it comes), all of it
 * from there on, coming over the time before it in which a picture ends where it has come to.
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

/** The image a voice is made into, for the sheet's rows and the strengths as they were then. */
interface Image {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  readonly frame: Frame;
  readonly lines: Lines;
  /** What it was made for: the rows, and the strengths. */
  readonly rows: string;
  strengths: string;
  /** How many of the voice's columns are in it. */
  come: number;
}

/**
 * A voice laid on a level: where each of its columns lies there. It is the level it was heard on,
 * or another, which it is then a guess at.
 */
export interface Laid {
  readonly sung: Sung;
  readonly level: Level;
  readonly at: Float64Array;
  /** Heard otherwise than this level is played: its picture is only moved to this level's notes. */
  readonly guessed: boolean;
}

/** How much of its ink a guess has: it is not what would be heard. */
export const GUESSED = 0.6;

/**
 * What a voice laid on a level takes of the roll, from its first column to its last: its sound
 * begins before the first note that is written. Null where it has no columns.
 */
export const reachOfLaid = ({ at }: Pick<Laid, 'at'>): Reach | null =>
  at.length < 2 ? null : { from: at[0], to: at[at.length - 1] };

/**
 * A voice as it sounds, made into a picture on the level it was heard on: what `paintLevels` draws
 * in place of that level's line, and, moved to it, in place of another's.
 */
export class Sung {
  readonly voice: PassageVoice;
  /** The level its picture is made on: its columns lie where that level's line is while they are heard. */
  readonly level: Level;
  /** Where each column lies on the roll's clock there. */
  readonly at: Float64Array;
  /** The voice where it sounded. */
  readonly own: Laid;
  /** How much of its picture is there (0 to 1): whoever shows it has it come, and the line under it go. */
  readonly there = new Eased(0);
  #image: Image | null = null;

  constructor(voice: PassageVoice, level: Level) {
    this.voice = voice;
    this.level = level;
    this.at = columnsOn(voice, level);
    this.own = { sung: this, level, at: this.at, guessed: false };
  }

  /**
   * The voice laid on a level: each column where that level's line is at the place in the score
   * the column was heard at. On its own level that is where it sounded; anywhere, `guessed` says
   * whether it is the voice of what the level plays or stands for one that is still to be heard.
   */
  on(level: Level, guessed: boolean): Laid {
    if (level === this.level && !guessed) return this.own;
    return { sung: this, level, at: level === this.level ? this.at : columnsOn(this.voice, level), guessed };
  }

  /**
   * Lay the voice on the sheet as far as it has come: `alpha` of it, and of that as much from when
   * to when as `strengths` say (on its own level's clock). Its columns lie at `at`: where it
   * sounded, or where another level has them, or on the way from the one to the other. Of a guess
   * only `under` is laid up to `after` on the roll's clock: up to there the voice it stands for
   * has come, and is there by as much as the guess is not. With a `window` it is laid only over
   * that stretch of the roll, coming and going at its ends: the voice of the piece around the
   * line as it plays. Returns where it stands, for the line to stay out of; null where there is
   * nothing of it to lay.
   */
  paint(
    sheet: Sheet,
    signature: Signature,
    alpha: number,
    strengths: readonly From[],
    at: ArrayLike<Ms> = this.at,
    after: Ms = -Infinity,
    under = 0,
    window: Pick<Stretch, 'from' | 'to' | 'fade'> | null = null,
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
    if (window) {
      // over the window alone, slice by slice, each as much as the window has of it
      const scale = Math.abs(c.getTransform().a) || 1;
      const x = (ms: Ms): number => Math.round(sheet.x(ms) * scale) / scale;
      const [fadeIn, fadeOut] = window.fade ?? [0, 0];
      const msAt = (px: number): Ms => (px - sheet.gutter + sheet.left) / sheet.ppt;
      const weight = (ms: Ms): number =>
        smoothstep(window.from, window.from + fadeIn, ms) *
        (1 - smoothstep(window.to - fadeOut, window.to, ms));
      const seen = [Math.max(0, x(window.from)), Math.min(sheet.width, x(window.to))] as const;
      for (const { sx, sw, dx, dw, share } of slices(frame, this.at, at, voice.come, x, seen, after, under)) {
        const there = weight(msAt(dx + dw / 2));
        if (there <= 0.003) continue;
        c.globalAlpha = Math.min(1, alpha) * share * there;
        c.drawImage(canvas, sx, 0, sw, frame.height, dx, top, dw, tall);
      }
    } else if (at === this.at && (after === -Infinity || under >= 1)) {
      // where it sounded: as much of the image as has come, in one piece
      const wide = Math.min(frame.width, Math.ceil((at[voice.come - 1] - frame.from) * frame.perMs));
      if (wide >= 1) {
        c.globalAlpha = Math.min(1, alpha);
        c.drawImage(
          canvas,
          0,
          0,
          wide,
          frame.height,
          sheet.x(frame.from),
          top,
          (wide / frame.perMs) * sheet.ppt,
          tall,
        );
      }
    } else {
      const scale = Math.abs(c.getTransform().a) || 1;
      const x = (ms: Ms): number => Math.round(sheet.x(ms) * scale) / scale;
      const seen = [0, sheet.width] as const;
      for (const { sx, sw, dx, dw, share } of slices(frame, this.at, at, voice.come, x, seen, after, under)) {
        c.globalAlpha = Math.min(1, alpha) * share;
        c.drawImage(canvas, sx, 0, sw, frame.height, dx, top, dw, tall);
      }
    }
    c.globalAlpha = 1;
    c.imageSmoothingEnabled = smooth;
    return covered;
  }

  /** The image for the sheet's rows and the strengths as they are, with every column that has come. */
  #made(sheet: Sheet, signature: Signature, strengths: readonly From[]): Image {
    const { voice, at } = this;
    const { rows } = sheet;
    // as many pixels to a row as the canvas has
    const scale = Math.abs(sheet.c.getTransform().d) || 1;
    const laid = `${rows.rowH} ${rows.lo} ${rows.hi} ${scale}`;
    let image = this.#image;
    if (image?.rows !== laid) {
      const pitches = pitchRows(signature);
      const span = Math.max(1, at[at.length - 1] - at[0]);
      const perMs = Math.min(PER_MS, WIDEST / span);
      const perRow = rows.rowH * scale;
      // what the sheet's rows hold of the frequencies the voice is drawn in: all of it up to the
      // highest row, thinning out above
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
      // (a canvas given a size is empty again)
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
      // other strengths: all of it anew
      image.strengths = strong;
      image.come = 0;
    }
    if (image.come < voice.come) {
      // the image's columns between the last column that was in it and the last that has come
      const { frame, context } = image;
      // (and where it ended softly at the last one)
      const x = (column: number): number => (at[column] - frame.from) * frame.perMs;
      const x0 = Math.max(0, Math.floor(x(Math.max(0, image.come - 1)) - FRONT * frame.perMs) - 1);
      const x1 = Math.min(frame.width, Math.ceil(x(voice.come - 1)) + 1);
      if (x1 > x0) {
        const pixels = new ImageData(x1 - x0, frame.height);
        const [red, green, blue] = inkOf(sheet);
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

/** The humming's ink as the stylesheet has it; as the front page has it where the canvas does not say. */
function inkOf(sheet: Sheet): readonly [number, number, number] {
  const parts = /(\d+), (\d+), (\d+)/.exec(sheet.tint(sheet.palette.hum, 1));
  return parts ? [Number(parts[1]), Number(parts[2]), Number(parts[3])] : INKS.hum;
}

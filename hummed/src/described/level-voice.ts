// The voice of a level as it sounds, drawn on the staves in place of its line (level-notes.ts): the
// spectrogram the front page shows of the humming, in the melodic range and in the humming's red,
// of the very sound that is played (the player's `PassageVoice`: its columns, drawn off the page's
// thread by the front page's own analysis). It is laid where the level's notes are laid: a column
// where the line is on the roll while that column is heard (`Level.headAt`), and each frequency at
// the height its pitch has on the staves.
//
// A staff is no scale of pitch: it has a position for each letter, and the key says which pitch
// that is. So the pitches of the key stand on their positions, as the page writes them (staff.ts:
// `spell`, `stepOf`), and every pitch between two of them lies between the two positions in
// proportion: the whole tone from G to A takes one position, as the half tone from A to B flat
// does. A glide from a note to the next crosses the lines between them. A pitch the key does not
// have, which the page writes on its letter's position with an accidental, sounds half a position
// off that, between the key's two neighbours. From middle C up the positions are the treble
// staff's, lifted as far as that staff stands above the bass's (a level's notes are written so);
// the rows between what the two staves hold stay empty.
//
// The voice's partials are drawn with it, as the front page has them: the octave, the twelfth and
// what the melodic range holds above them, each at its own pitch's height, so those of a line in
// the bass staff stand in the treble staff too. Up to the treble staff's top line all of it is
// there; over the four positions above that it thins out, and beyond them there is none.
//
// The picture is made once into an image, the roll's clock from left to right and the sheet's rows
// from top to bottom, and that image is laid in every frame. It is made further as columns come,
// and anew when the rows change (the window's height). It comes as everything on the page does,
// over the page's glide, also where all of it is there at once; and the staves' lines run under
// all of it (`reach`), from where its sound begins.
import { INKS } from '../shared/spectrogram.ts';
import type { Ms } from '../shared/units.ts';
import { along } from './geometry.ts';
import type { Level } from './levels.ts';
import { Eased } from './motion.ts';
import type { PassageVoice } from './passage.ts';
import type { Sheet } from './sheet.ts';
import type { Reach } from './spans.ts';
import { spell, stepOf, TREBLE, type Signature } from './staff.ts';

/** From here up a level's notes are written on the treble staff (levels.ts). */
const MIDDLE_C = 60;
/**
 * The two staves part between the key under middle C and middle C: where in between, the note that
 * is sung says (`partingFor`). What sounds within so much of a key of the parting goes over from
 * the one staff to the other.
 */
const PARTS: readonly [number, number] = [MIDDLE_C - 1, MIDDLE_C];
const PARTING_SOFT = 0.5;
/** A partial this near the parting, in keys, would be cut by it; and so many of a note's partials are asked. */
const CLEAR = 1;
const PARTIALS = 8;

/**
 * Where the two staves part while a note is sung: what sounds from there up lies on the treble
 * staff's positions, what sounds below on the bass staff's. A note's partials lie on keys (the
 * octave of C3 on middle C, the twelfth of E2 on the B under it), each with a skirt of nearly a
 * key to either side, and a parting through a partial shows it twice, a half on either staff, cut
 * as with a ruler. So the parting is halfway between the two keys unless a partial of the note is
 * within a key of that; then at the key farther from the partial. The partial itself is so always
 * where the page would write its key: from middle C up on the treble staff.
 */
export function partingFor(pitch: number): number {
  const clear = (at: number): number =>
    Math.min(...Array.from({ length: PARTIALS }, (_, k) => Math.abs(pitch + 12 * Math.log2(k + 1) - at)));
  const middle = (PARTS[0] + PARTS[1]) / 2;
  if (clear(middle) >= CLEAR) return middle;
  return clear(PARTS[0]) >= clear(PARTS[1]) ? PARTS[0] : PARTS[1];
}

/** Where pitches lie on a sheet's rows, and which pitch lies in a row. */
export interface PitchRows {
  /** The row of a pitch: of a key as the page writes it, or of what lies between two. */
  readonly rowOf: (pitch: number) => number;
  /**
   * The pitch in a row, and whose row it is where the staves part: the bass staff's (-1), which
   * shows what sounds below the parting, or the treble's (1), which shows the rest; 0 where there
   * is no parting. Null between the staves, where no pitch is written.
   */
  readonly at: (row: number) => { readonly pitch: number; readonly staff: -1 | 0 | 1 } | null;
}

/**
 * On the two staves in a key, the treble staff's positions lifted by `shift` rows: the pitches of
 * the key on their positions, what is between two of them between the two.
 */
export function staffRows(signature: Signature, shift: number): PitchRows {
  const pitches: number[] = [];
  const steps: number[] = [];
  for (let pitch = 0; pitch <= 127; pitch++) {
    const spelled = spell(pitch, signature);
    // a pitch of the key is written without an accidental: altered as the key alters its letter
    if (spelled.alter !== (signature.get(spelled.letter) ?? 0)) continue;
    pitches.push(pitch);
    steps.push(stepOf(spelled));
  }
  const step = (pitch: number): number => along(pitches, steps, pitch);
  const pitchOn = (position: number): number => along(steps, pitches, position);
  const middle = (PARTS[0] + PARTS[1]) / 2;
  // each staff's rows reach as far as the parting may lie; staves that stand no further apart than
  // that part in the middle, once and for all
  const apart = step(PARTS[1] + PARTING_SOFT) < step(PARTS[0] - PARTING_SOFT) + shift;
  const under = step(apart ? PARTS[1] + PARTING_SOFT : middle);
  const over = step(apart ? PARTS[0] - PARTING_SOFT : middle) + shift;
  return {
    rowOf: (pitch) => step(pitch) + (pitch >= middle ? shift : 0),
    at: (row) => {
      if (row <= under) return { pitch: pitchOn(row), staff: apart ? -1 : 0 };
      return row >= over ? { pitch: pitchOn(row - shift), staff: apart ? 1 : 0 } : null;
    },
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
 * a fraction; -1: none), and how much of it; the pitch it is of, and whose line it is where the
 * staves part (`PitchRows.at`).
 */
export interface Lines {
  readonly row: Float32Array;
  readonly weight: Float32Array;
  readonly pitch: Float32Array;
  readonly staff: Int8Array;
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
  const pitch = new Float32Array(frame.height);
  const staff = new Int8Array(frame.height);
  const octaves = Math.log(voice.fmax / voice.fmin);
  const bottom = frame.top - frame.height / frame.perRow;
  for (let y = 0; y < frame.height; y++) {
    const at = frame.top - (y + 0.5) / frame.perRow;
    const there = rows.at(at);
    if (!there) continue;
    const hz = hertz(there.pitch);
    if (hz > voice.fmax || hz < voice.fmin) continue;
    row[y] = ((voice.rows - 1) * Math.log(voice.fmax / hz)) / octaves;
    const above = frame.top > full ? (frame.top - at) / (frame.top - full) : 1;
    weight[y] = Math.min(1, above, (at - bottom) / FOOT);
    pitch[y] = there.pitch;
    staff[y] = there.staff;
  }
  return { row, weight, pitch, staff };
}

/** What holds from a time on, until the next one's time: how strongly a voice is drawn, or where the staves part. */
export interface From {
  readonly from: Ms;
  readonly value: number;
}

/**
 * A change of strength takes this long, half of it before its time: a column is of about as much
 * sound, and a step in the ink would stand in the picture as an edge. The parting of the staves
 * takes as long as a column's sound is to go from one note's place to the next's: around the turn
 * from one note to another both are in the picture, each with its partials. And the picture comes
 * and goes over so long at the passage's two ends, where its sound does; and where it has come to
 * so far it ends over so long, the line going on from there.
 */
const TURN: Ms = 120;
const PARTING_TURN: Ms = 190;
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

/** What an image is inked by, beside the voice: how strongly from when to when, and where the staves part. */
export interface Inking {
  readonly strengths: readonly From[];
  readonly partings: readonly From[];
}

/**
 * Ink the image's columns from `x0` up to `x1` into `pixels` (RGBA, `x1 - x0` wide and as high as
 * the image; only the opacity is written): as opaque as the voice is loud there, and as strongly
 * as it is drawn then. `at` is where each of the voice's columns lies on the roll's clock, never
 * going back. Nothing where no column has come.
 */
export function ink(
  pixels: Uint8ClampedArray,
  frame: Frame,
  x0: number,
  x1: number,
  voice: Pick<PassageVoice, 'rows' | 'greys' | 'come'>,
  at: ArrayLike<Ms>,
  lines: Lines,
  { strengths, partings }: Inking = { strengths: [], partings: [] },
): void {
  const { rows, greys, come } = voice;
  const wide = x1 - x0;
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
    const parting = turning(partings, ms, PARTING_TURN, (PARTS[0] + PARTS[1]) / 2);
    const a = k * rows;
    const b = k + 1 < come ? a + rows : a;
    const between = b > a ? (ms - at[k]) / (at[k + 1] - at[k]) : 0;
    for (let y = 0, p = (x - x0) * 4 + 3; y < frame.height; y++, p += wide * 4) {
      const r = lines.row[y];
      if (r < 0 || strong <= 0) {
        pixels[p] = 0;
        continue;
      }
      const r0 = Math.floor(r);
      const r1 = Math.min(rows - 1, r0 + 1);
      const down = r - r0;
      const left = greys[a + r0] + down * (greys[a + r1] - greys[a + r0]);
      const right = greys[b + r0] + down * (greys[b + r1] - greys[b + r0]);
      // of what sounds about the parting, a staff's line shows its own side
      const beyond = (lines.pitch[y] - parting) * lines.staff[y];
      const share = lines.staff[y] === 0 ? 1 : Math.min(1, Math.max(0, 0.5 + beyond / (2 * PARTING_SOFT)));
      pixels[p] = (255 - (left + between * (right - left))) * lines.weight[y] * strong * share;
    }
  }
}

/** An image has so many pixels to a second of the roll: a column to a hundredth of a second, as the voice has. */
const PER_MS = 0.1;
/** No image is wider than this; a longer passage has fewer pixels to a second. */
const WIDEST = 8192;
/** The image reaches so many rows under the sheet's lowest, and, thinning out, so many positions above the treble staff's top line. */
const BEYOND = 1.5;
const ABOVE = 4;

/** What of the roll a voice's picture stands on, in the sheet's pixels: from where, how far it has come, and where it will end. */
export interface Covered {
  readonly from: number;
  readonly come: number;
  readonly to: number;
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

/** A level's voice as it sounds, laid on the level: what `paintLevels` draws in place of its line. */
export class Sung {
  readonly voice: PassageVoice;
  /** The level it is the voice of: its columns are laid where that level's line is while they are heard. */
  readonly level: Level;
  /** Where each column lies on the roll's clock. */
  readonly #at: Float64Array;
  /** Where the staves part from note to note. */
  readonly #partings: readonly From[];
  /**
   * What it takes of the roll, for the staves' lines to run under: from its first column to its
   * last, on the treble staff, where its partials stand whatever is sung, and on the bass staff
   * where a note of it is sung there. Null where it has no columns.
   */
  readonly reach: Reach | null;
  /** How much of it is there (0 to 1): whoever shows it has it come, and the line under it go. */
  readonly there = new Eased(0);
  #image: Image | null = null;

  /**
   * `sung` are the notes of the voice's line with those before and after what the level shows of
   * it: the passage begins and ends in the middle of notes.
   */
  constructor(voice: PassageVoice, level: Level, sung: Level['voice'] = level.voice) {
    this.voice = voice;
    this.level = level;
    this.#at = new Float64Array(voice.columns);
    let before = -Infinity;
    for (let k = 0; k < voice.columns; k++) {
      // the roll's clock goes on with the score's; where a level's own does not, a column stays
      before = Math.max(before, level.headAt(voice.ticks[k]));
      this.#at[k] = before;
    }
    // of the notes that sound within the passage, the last before it among them
    const [first, last] = [this.#at.at(0) ?? 0, this.#at.at(-1) ?? 0];
    const heard = sung.filter((note, i) => note.ms <= last && (sung.at(i + 1)?.ms ?? Infinity) > first);
    this.#partings = heard.map((note) => ({ from: note.ms, value: partingFor(note.pitch) }));
    const low = heard.some((note) => note.pitch < MIDDLE_C);
    this.reach = voice.columns < 2 ? null : { from: first, to: last, on: { treble: 1, bass: low ? 1 : 0 } };
  }

  /**
   * Lay the voice on the sheet as far as it has come: `alpha` of it, and of that as much from when
   * to when as `strengths` say. Returns where it stands, for the line to stay out of; null where
   * there is nothing of it to lay.
   */
  paint(sheet: Sheet, signature: Signature, alpha: number, strengths: readonly From[]): Covered | null {
    const { voice } = this;
    const at = this.#at;
    if (voice.columns < 2 || voice.come < 1) return null;
    const covered = {
      from: sheet.x(at[0]),
      come: sheet.x(at[voice.come - 1]),
      to: sheet.x(at[at.length - 1]),
    };
    if (alpha <= 0.003 || !sheet.seen(covered.from, covered.come)) return covered;
    const { canvas, frame } = this.#made(sheet, signature, strengths);
    const { c } = sheet;
    // as much of the image as has come
    const wide = Math.min(frame.width, Math.ceil((at[voice.come - 1] - frame.from) * frame.perMs));
    if (wide < 1) return covered;
    const smooth = c.imageSmoothingEnabled;
    c.imageSmoothingEnabled = true;
    c.globalAlpha = Math.min(1, alpha);
    c.drawImage(
      canvas,
      0,
      0,
      wide,
      frame.height,
      sheet.x(frame.from),
      sheet.y(frame.top),
      (wide / frame.perMs) * sheet.ppt,
      (frame.height / frame.perRow) * sheet.rows.rowH,
    );
    c.globalAlpha = 1;
    c.imageSmoothingEnabled = smooth;
    return covered;
  }

  /** The image for the sheet's rows and the strengths as they are, with every column that has come. */
  #made(sheet: Sheet, signature: Signature, strengths: readonly From[]): Image {
    const { voice } = this;
    const at = this.#at;
    const { rows } = sheet;
    // as many pixels to a row as the canvas has
    const scale = Math.abs(sheet.c.getTransform().d) || 1;
    const laid = `${rows.rowH} ${rows.shift} ${rows.lo} ${rows.hi} ${scale}`;
    let image = this.#image;
    if (image?.rows !== laid) {
      const pitches = staffRows(signature, rows.shift);
      const span = Math.max(1, at[at.length - 1] - at[0]);
      const perMs = Math.min(PER_MS, WIDEST / span);
      const perRow = rows.rowH * scale;
      // what the sheet's rows hold of the frequencies the voice is drawn in: all of it up to the
      // treble staff's top line, thinning out above
      const full = TREBLE[4] + rows.shift;
      const top = Math.min(full + ABOVE, pitches.rowOf(pitchAt(voice.fmax)));
      const bottom = Math.max(rows.lo - BEYOND, pitches.rowOf(pitchAt(voice.fmin)));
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
        ink(pixels.data, frame, x0, x1, voice, at, image.lines, { strengths, partings: this.#partings });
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

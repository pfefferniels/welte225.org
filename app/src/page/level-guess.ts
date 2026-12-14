// A level's voice guessed from its line, to stand where none has been heard: a picture made at once
// of what the level sings (each note's pitch, where it is taken up and let go, how hard it is sung)
// as the melodic spectrogram shows a hummed voice (shared/spectrogram.ts). Its fundamental alone, as
// wide as in the recordings and as dark as the effort; onsets and releases as soft as the analysis
// window makes them; the pitch sliding from note to note as the voice's does, scooping up into a
// note after a breath, and never quite still. Laid like a heard voice (level-voice.ts: `Sung`), as a
// guess, it gives way to any voice laid before it as that comes.
import { seededRandom, type Random } from '../shared/math.ts';
import { SPECTROGRAM, SPECTROGRAM_STYLES } from '../shared/spectrogram.ts';
import { SAMPLE_RATE, type Ms } from '../shared/units.ts';
import { hertz, Sung, type Columns, type Laid } from './level-voice.ts';
import { effortAt, type Level, type LevelVoice } from './levels.ts';
import { VOICE_STYLE } from './passage-voice.ts';

/** A column every hundredth of a second, as a heard voice's. */
const STEP: Ms = 1000 / SPECTROGRAM.columnsPerSecond;
/** The columns reach this far before the first note and after the last: room for the blur. */
const MARGIN: Ms = 300;
/** A note is sung on into the next where that is taken up within this of its end. */
const SUNG_ON: Ms = 40;
/** A note before a breath fades out over this much of its end, at most half of it. */
const RELEASE: Ms = 400;
/**
 * A step wider than this many semitones the voice does not slide but breaks off for, silent before
 * the note for `most` ms at most and `share` of the note before, and leaps (hummer/vocal-map.ts).
 */
const SLIDE_MOST = 5;
const BREAK = { most: 90, share: 0.5 } as const;
/**
 * The pitch follows what it aims at as VocalTractLab's does (hummer/gestures.ts): a critically damped
 * system of this order and time constant, half way there `halfWay` time constants after the aim
 * changes. A note is aimed at so that the voice is half way to it `late` after it is taken up.
 */
const FOLLOW = { order: 5, timeConstant: 37, halfWay: 4.67, late: 40 } as const;
const AHEAD: Ms = FOLLOW.halfWay * FOLLOW.timeConstant - FOLLOW.late;
/**
 * The voice's inexactness: a note after a breath scoops up from as far as `scoop` semitones below
 * for its first `scooped` ms; a note lands off its pitch (a spread of `land` semitones) and settles
 * to `keep` of that within `settle` ms, then wobbles about it (a spread of `wobble`), aiming anew
 * every `every` ms; and its loudness flutters by up to `flutter` of itself every `fluttering` ms.
 */
const INEXACT = {
  scoop: 1,
  scooped: 80,
  land: 0.15,
  keep: 0.35,
  settle: 200,
  wobble: 0.14,
  every: 150,
  flutter: 0.15,
  fluttering: 60,
} as const;
/** The inexactness is drawn from this seed: a line is guessed alike every time. */
const SEED = 225;
/** The analysis window the melodic spectrogram is made with, in ms. */
const WINDOW: Ms = (SPECTROGRAM_STYLES[VOICE_STYLE].window / SAMPLE_RATE) * 1000;
/**
 * How wide the fundamental is at half its darkness, in Hz, as in the recordings in voice/; and its
 * shape, a raised cosine out to as far either side, tabled.
 */
const WIDTH = 12;
const SHAPE = Float64Array.from({ length: 65 }, (_, j) => 0.5 + 0.5 * Math.cos((Math.PI * j) / 64));
/**
 * How dark the fundamental is, as in the recordings: in proportion to the effort, `scale` times it
 * at `pitch`, and darker by a factor √2 an octave higher.
 */
const DARK = { scale: 1.8, pitch: 48 } as const;

/** A voice guessed from a line: its columns, and each one's roll time. */
export interface Guessed {
  readonly voice: Columns;
  readonly at: Float64Array;
}

/** A note a voice is guessed from. */
export type GuessedNote = Pick<LevelVoice, 'pitch' | 'ms' | 'msEnd' | 'effort'>;

/** The voice guessed from a line on the roll's clock; null without a note. */
export function guessed(line: readonly GuessedNote[]): Guessed | null {
  const notes = [...line].sort((a, b) => a.ms - b.ms);
  if (notes.length === 0) return null;
  const from = notes[0].ms - MARGIN;
  const columns = Math.ceil((Math.max(...notes.map(({ msEnd }) => msEnd)) + MARGIN - from) / STEP) + 1;
  const at = Float64Array.from({ length: columns }, (_, k) => from + k * STEP);
  const random = seededRandom(SEED);
  const { aim, leaps, dark } = sungOver(notes, at, random);
  follow(aim, leaps);
  const { sounds, pitch } = heardOver(aim, dark, random);
  return { voice: madeAsDrawn(sounds, pitch), at };
}

/**
 * What the voice does over the columns at `at` (the notes in order): where it aims its pitch, each
 * note's from `AHEAD` of it (across a breath, from the breath's middle where that is earlier;
 * before a leap, from the silence before it) to where the next one's is aimed at; where it leaps;
 * and how dark it sounds while it sings a note.
 */
function sungOver(
  notes: readonly GuessedNote[],
  at: Float64Array,
  random: Random,
): { readonly aim: Float64Array; readonly leaps: Uint8Array; readonly dark: Float64Array } {
  const columns = at.length;
  const column = (ms: Ms): number => Math.min(columns, Math.max(0, Math.ceil((ms - at[0]) / STEP)));
  const aim = new Float64Array(columns);
  const leaps = new Uint8Array(columns);
  const dark = new Float64Array(columns);
  const breathes = (i: number): boolean =>
    i === 0 || i === notes.length || notes[i].ms - notes[i - 1].msEnd >= SUNG_ON;
  const leaping = (i: number): boolean =>
    i > 0 && i < notes.length && Math.abs(notes[i].pitch - notes[i - 1].pitch) > SLIDE_MOST;
  /** Where the voice breaks off before note `i`, where it leaps to it; else where it slides. */
  const breaksAt = (i: number): Ms =>
    notes[i].ms - (leaping(i) ? Math.min(BREAK.most, BREAK.share * (notes[i].ms - notes[i - 1].ms)) : 0);
  /** Where note `i` is aimed at from. */
  const aimedFrom = (i: number): Ms => {
    const note = notes[i];
    if (leaping(i)) return breaksAt(i);
    if (!breathes(i)) return note.ms - AHEAD;
    return i > 0 ? Math.min(note.ms - AHEAD, (notes[i - 1].msEnd + note.ms) / 2) : -Infinity;
  };
  notes.forEach((note, i) => {
    const next = notes.at(i + 1) ?? null;
    const scoop = breathes(i) ? -INEXACT.scoop * random.uniform(0, 1) : 0;
    const land = random.normal(0, INEXACT.land);
    const aimed = note.ms - AHEAD;
    let [wobble, wobbled] = [0, aimed + INEXACT.settle];
    const first = column(aimedFrom(i));
    if (leaping(i) && first < columns) leaps[first] = 1;
    for (let k = first; k < column(next ? aimedFrom(i + 1) : Infinity); k++) {
      const ms = at[k];
      if (ms >= wobbled) [wobble, wobbled] = [random.normal(0, INEXACT.wobble), wobbled + INEXACT.every];
      const off = ms < aimed + INEXACT.settle ? land : INEXACT.keep * land + wobble;
      aim[k] = note.pitch + (ms < aimed + INEXACT.scooped ? scoop : 0) + off;
    }
    // sung on, the note is held up to the next or to where the voice breaks off; before a breath, it
    // fades out
    const end = !next
      ? note.msEnd
      : breathes(i + 1)
        ? Math.min(note.msEnd, breaksAt(i + 1))
        : breaksAt(i + 1);
    const release = breathes(i + 1) ? Math.min(RELEASE, (end - note.ms) / 2) : 0;
    const darkness = DARK.scale * 2 ** ((note.pitch - DARK.pitch) / 24);
    const length = Math.max(STEP, note.msEnd - note.ms);
    for (let k = column(note.ms); k < column(end); k++) {
      const ms = at[k];
      const level = darkness * effortAt(note, (ms - note.ms) / length);
      dark[k] = release > 0 && ms > end - release ? (level * (end - ms)) / release : level;
    }
  });
  return { aim, leaps, dark };
}

/** The pitch following its aim (`FOLLOW`), in place; across a leap it is there at once. */
function follow(aim: Float64Array, leaps: Uint8Array): void {
  const share = 1 - Math.exp(-STEP / FOLLOW.timeConstant);
  for (let stage = 0; stage < FOLLOW.order; stage++)
    for (let k = 1; k < aim.length; k++) if (!leaps[k]) aim[k] = aim[k - 1] + (aim[k] - aim[k - 1]) * share;
}

/**
 * The voice as the analysis window hears it (near enough: two running means as long as half of it
 * make a triangle as wide at half its height): in each column how loud it sounds about it, at the
 * pitch of what sounds most there; and with its flutter, which the window leaves.
 */
function heardOver(
  aim: Float64Array,
  dark: Float64Array,
  random: Random,
): { readonly sounds: Float64Array; readonly pitch: Float64Array } {
  const half = Math.round((WINDOW / 2 / STEP - 1) / 2);
  const window = (values: Float64Array): Float64Array => meanOf(meanOf(values, half), half);
  const sounds = window(dark);
  const pitched = window(dark.map((level, k) => level * aim[k]));
  const pitch = pitched.map((sum, k) => (sounds[k] > 0 ? sum / sounds[k] : aim[k]));
  const fluttering = Math.round(INEXACT.fluttering / STEP);
  let flutters = [1, 1];
  for (let k = 0; k < sounds.length; k++) {
    if (k % fluttering === 0) flutters = [flutters[1], 1 + random.uniform(-INEXACT.flutter, INEXACT.flutter)];
    sounds[k] *= flutters[0] + ((flutters[1] - flutters[0]) * (k % fluttering)) / fluttering;
  }
  return { sounds, pitch };
}

/**
 * The voice's columns, each made as it is first drawn (`Columns.make`): its fundamental alone, at
 * its pitch, as dark as it sounds.
 */
function madeAsDrawn(sounds: Float64Array, pitch: Float64Array): Columns {
  const columns = sounds.length;
  const { rows } = SPECTROGRAM;
  const { fmin, fmax } = SPECTROGRAM_STYLES[VOICE_STYLE];
  const rowOf = (hz: number): number => ((rows - 1) * Math.log(fmax / hz)) / Math.log(fmax / fmin);
  const hzOf = Float64Array.from({ length: rows }, (_, r) => fmax * (fmin / fmax) ** (r / (rows - 1)));
  const greys = new Uint8Array(columns * rows);
  const made = new Uint8Array(columns);
  const make = (first: number, end: number): void => {
    for (let k = Math.max(0, first); k < Math.min(columns, end); k++) {
      if (made[k]) continue;
      made[k] = 1;
      greys.fill(255, k * rows, (k + 1) * rows);
      const level = sounds[k];
      if (level * 255 < 0.5) continue;
      const f = hertz(pitch[k]);
      const top = Math.max(0, Math.ceil(rowOf(f + WIDTH)));
      const bottom = Math.min(rows - 1, Math.floor(rowOf(Math.max(fmin, f - WIDTH))));
      for (let r = top; r <= bottom; r++) {
        const off = Math.abs(hzOf[r] - f);
        if (off < WIDTH) {
          const shaped = level * SHAPE[Math.round((off / WIDTH) * (SHAPE.length - 1))];
          greys[k * rows + r] = Math.round(255 * (1 - Math.min(1, shaped)));
        }
      }
    }
  };
  return { rows, fmin, fmax, columns, come: columns, greys, make };
}

/** The mean of `values` over the `2 * half + 1` about each, nothing beyond either end. */
function meanOf(values: Float64Array, half: number): Float64Array {
  const mean = new Float64Array(values.length);
  const n = 2 * half + 1;
  let sum = 0;
  for (let k = -half; k < values.length; k++) {
    sum += (k + half < values.length ? values[k + half] : 0) - (k - half > 0 ? values[k - half - 1] : 0);
    if (k >= 0) mean[k] = sum / n;
  }
  return mean;
}

/**
 * How many levels' guesses are kept, the one asked for last last: as many as are shown at once
 * (the chosen idea's, the line's and the inner voice's, either side of a transition). Each has an
 * image the width of its level.
 */
const KEPT = 6;
const guesses = new Map<Level, Laid | null>();

/** The voice guessed from a level's line, laid on it as a guess and shown at once; null without a line. */
export function guessOf(level: Level): Laid | null {
  let laid = guesses.get(level);
  if (laid === undefined) {
    const guess = guessed(level.voice);
    laid = guess && new Sung(guess.voice, level, guess.at, 'made').own;
    laid?.sung.there.aim(1, 0, 0);
  }
  guesses.delete(level);
  guesses.set(level, laid);
  const oldest = guesses.keys().next();
  if (guesses.size > KEPT && !oldest.done) guesses.delete(oldest.value);
  return laid;
}

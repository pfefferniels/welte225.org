// The voice of a level as it sounds, laid among its notes (described/level-voice.ts): where a
// pitch lies on the sheet's rows, held against where the page writes the notes of the key; the
// image a voice's columns are made into, a column where the roll has its time and a frequency in
// the row of its pitch; how that image is laid on another level, in slices; and on which level a
// voice is laid at all (described/local.ts): as it sounded on the one that is the picture of the
// very passage that was heard, and as a guess where the same passage is shown at another strength.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  columnsOn,
  fundamentalOf,
  imageLines,
  ink,
  pitchRows,
  reachOfLaid,
  slices,
  Sung,
  turning,
  type Frame,
  type Laid,
} from '../src/described/level-voice.ts';
import type { Level } from '../src/described/levels.ts';
import { elaborationOf, Local, nearest, STRETCHES, WRITTEN } from '../src/described/local.ts';
import { passageKey, type Emphasis, type PassageVoice } from '../src/described/passage.ts';
import type { Pictures } from '../src/described/pictures.ts';
import { spell, stepOf, type Signature } from '../src/described/staff.ts';
import type { Marked } from '../src/described/types.ts';
import { SPECTROGRAM, SPECTROGRAM_STYLES } from '../src/shared/spectrogram.ts';

/** The piece's key, one flat. */
const F_MAJOR: Signature = new Map([['b', -1]]);
const KEY = [0, 2, 4, 5, 7, 9, 10];
const inKey = (pitch: number): boolean => KEY.includes(pitch % 12);
const written = (pitch: number): number => stepOf(spell(pitch, F_MAJOR));
/** The positions of F3, A3 and the B flat over middle C; and the highest row of the sheet these images are made for. */
const [F3, A3, B_FLAT_4] = [24, 26, 34];
const HIGHEST = 41;

describe('where a pitch lies among the staff positions', () => {
  const rows = pitchRows(F_MAJOR);

  it('has every pitch of the key where the page writes its note', () => {
    for (let pitch = 24; pitch <= 96; pitch++)
      if (inKey(pitch)) assert.equal(rows.rowOf(pitch), written(pitch), `key ${pitch}`);
    assert.equal(rows.rowOf(53), F3);
    assert.equal(rows.rowOf(70), B_FLAT_4);
  });

  it('has what sounds between two notes of the key between their positions, in proportion', () => {
    // a whole tone and a half tone take a position each: halfway is half a position
    assert.equal(rows.rowOf(54), 24.5);
    assert.equal(rows.rowOf(52.5), 23.5);
    assert.equal(rows.rowOf(57.25), 26.25);
    // a pitch the key does not have is half a position off where the page writes it with its accidental
    assert.equal(rows.rowOf(59), written(59) + 0.5);
    assert.equal(rows.rowOf(66), written(66) - 0.5);
  });

  it('is one system: a glide goes up through every position, across middle C as anywhere', () => {
    for (let pitch = 30; pitch + 0.1 <= 90; pitch += 0.1)
      assert.ok(rows.rowOf(pitch + 0.1) > rows.rowOf(pitch), `at ${pitch}`);
    // the A under middle C, the B flat, middle C, the D: a position each
    assert.deepEqual([57, 58, 60, 62].map(rows.rowOf), [26, 27, 28, 29]);
    // an octave is seven positions wherever it lies
    for (let pitch = 29; pitch <= 77; pitch += 12)
      assert.equal(rows.rowOf(pitch + 12) - rows.rowOf(pitch), 7);
  });

  it('reads the pitch off a row again, in every row and between any two', () => {
    for (let pitch = 30; pitch <= 90; pitch += 0.25)
      assert.ok(Math.abs(rows.at(rows.rowOf(pitch)) - pitch) < 1e-9, `pitch ${pitch}`);
    assert.equal(rows.at(28), 60);
    assert.equal(rows.at(27.5), 59);
    assert.equal(rows.at(31), 65);
  });

  it('follows the key: in two sharps the F sharp is on the F', () => {
    const d = pitchRows(
      new Map([
        ['f', 1],
        ['c', 1],
      ]),
    );
    assert.equal(d.rowOf(54), F3);
    assert.equal(d.rowOf(53), F3 - 0.5);
    assert.equal(d.rowOf(61), 28);
  });
});

describe('what holds from note to note', () => {
  const held = [
    { from: 1000, value: 1 },
    { from: 2000, value: 0.4 },
    { from: 3000, value: 0.8 },
  ];

  it('holds from a note’s time on, and before the first', () => {
    assert.equal(turning(held, 0, 100, 0), 1);
    assert.equal(turning(held, 1500, 100, 0), 1);
    assert.equal(turning(held, 2500, 100, 0), 0.4);
    assert.equal(turning(held, 9000, 100, 0), 0.8);
    assert.equal(turning([], 9000, 100, 0.7), 0.7);
  });

  it('goes over from one to the next within the turn, halfway at the next one’s time', () => {
    assert.ok(Math.abs(turning(held, 2000, 100, 0) - 0.7) < 1e-12);
    assert.ok(Math.abs(turning(held, 1975, 100, 0) - 0.85) < 1e-12);
    assert.ok(Math.abs(turning(held, 2025, 100, 0) - 0.55) < 1e-12);
    assert.equal(turning(held, 1950, 100, 0), 1);
    assert.equal(turning(held, 2050, 100, 0), 0.4);
  });
});

describe('the image of a voice', () => {
  const style = SPECTROGRAM_STYLES.melodic;
  const { rows } = SPECTROGRAM;
  /** The row of the voice's columns a pitch lies in, from the top. */
  const rowAt = (pitch: number): number =>
    Math.round(
      ((rows - 1) * Math.log(style.fmax / (440 * 2 ** ((pitch - 69) / 12)))) /
        Math.log(style.fmax / style.fmin),
    );
  /** A voice of so many columns, each a single tone at full ink: `pitches[k]` in column k. */
  const voiceOf = (pitches: readonly number[], come = pitches.length) => {
    const greys = new Uint8Array(pitches.length * rows).fill(255);
    pitches.slice(0, come).forEach((pitch, k) => {
      greys[k * rows + rowAt(pitch)] = 0;
    });
    return { rows, fmin: style.fmin, fmax: style.fmax, columns: pitches.length, come, greys };
  };
  /** An image of two seconds of the roll from 10 s on, 16 pixels to a row, from four rows over the sheet's highest down to row 10. */
  const top = HIGHEST + 4;
  const frame: Frame = { from: 10000, perMs: 0.1, width: 200, top, perRow: 16, height: (top - 10) * 16 };
  const positions = pitchRows(F_MAJOR);
  const lines = imageLines(frame, voiceOf([]), positions, HIGHEST);
  /** The image's line in the middle of a row. */
  const lineOf = (row: number): number => Math.round((frame.top - row) * frame.perRow - 0.5);
  /** The opacity of the image's column `x`, line by line. */
  const column = (pixels: Uint8ClampedArray, wide: number, x: number): number[] =>
    Array.from({ length: frame.height }, (_, y) => pixels[(y * wide + x) * 4 + 3]);
  const darkest = (opacities: readonly number[]): number => opacities.indexOf(Math.max(...opacities));
  /** Ink the whole image of a voice whose columns lie at `at`. */
  const inked = (
    voice: ReturnType<typeof voiceOf>,
    at: readonly number[],
    strengths?: Parameters<typeof ink>[7],
  ): Uint8ClampedArray => {
    const pixels = new Uint8ClampedArray(frame.width * frame.height * 4);
    ink(pixels, frame, 0, frame.width, voice, at, lines, strengths);
    return pixels;
  };

  it('shows in each line the frequency of the pitch in its row', () => {
    const hz = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12);
    const source = (row: number): number => lines.row[lineOf(row)];
    const expected = (pitch: number): number =>
      ((rows - 1) * Math.log(style.fmax / hz(pitch))) / Math.log(style.fmax / style.fmin);
    // within half a row of the columns: an image line is a sixteenth of a position, which is up
    // to an eighth of a key
    assert.ok(Math.abs(source(F3) - expected(53)) < 0.5);
    assert.ok(Math.abs(source(28) - expected(60)) < 0.5);
    assert.ok(Math.abs(source(B_FLAT_4) - expected(70)) < 0.5);
    // every row has its frequency, those about middle C as any other: the picture has no break
    for (let row = 14; row <= HIGHEST; row += 0.5) {
      assert.ok(lines.row[lineOf(row)] >= 0, `row ${row}`);
      assert.ok(Math.abs(source(row) - expected(positions.at(row))) < 0.5, `row ${row}`);
    }
    // all of it up to the sheet's highest row, thinning out over the positions above
    assert.equal(lines.weight[lineOf(HIGHEST - 0.5)], 1);
    assert.ok(Math.abs(lines.weight[lineOf(HIGHEST + 2)] - 0.5) < 0.05);
    assert.ok(lines.weight[lineOf(HIGHEST + 3.9)] < 0.06);
    // and ending softly at the foot
    assert.ok(lines.weight[frame.height - 1] < 0.05);
    assert.equal(lines.weight[lineOf(13)], 1);
  });

  it('lays a note on its line or in its space, and a column where the roll has its time', () => {
    // 100 columns a hundredth of a second of sound apart, laid over two seconds of the roll (a
    // level that goes twice as fast as the roll): F3 for the first half, then A3
    const pitches = Array.from({ length: 100 }, (_, k) => (k < 50 ? 53 : 57));
    const at = pitches.map((_, k) => 10000 + k * 20);
    const pixels = inked(voiceOf(pitches), at);
    // F3 at its position, A3 two over it; a pixel of the image is 10 ms of the roll
    for (const x of [20, 40, 80])
      assert.ok(Math.abs(darkest(column(pixels, frame.width, x)) - lineOf(F3)) <= 4);
    for (const x of [120, 150, 180])
      assert.ok(Math.abs(darkest(column(pixels, frame.width, x)) - lineOf(A3)) <= 4);
    assert.ok(Math.max(...column(pixels, frame.width, 50)) > 200);
    // to the pixel: the middle of the ink is where the tone's own pitch has its row (the columns'
    // rows are a sixth of a key apart, so the tone drawn is a hair off the note's)
    for (const [x, note] of [
      [50, 53],
      [150, 57],
    ]) {
      const drawn =
        69 + 12 * Math.log2((style.fmax * (style.fmin / style.fmax) ** (rowAt(note) / (rows - 1))) / 440);
      const opacities = column(pixels, frame.width, x);
      const middle =
        opacities.reduce((sum, o, y) => sum + o * y, 0) / opacities.reduce((sum, o) => sum + o, 0);
      assert.ok(
        Math.abs(middle - ((frame.top - positions.rowOf(drawn)) * frame.perRow - 0.5)) < 0.5,
        `note ${note}`,
      );
    }
    // it comes and goes softly at the passage's two ends
    assert.ok(Math.max(...column(pixels, frame.width, 0)) < 40);
    assert.ok(Math.max(...column(pixels, frame.width, 197)) < 40);
  });

  it('has nothing where no column has come yet, and ends softly where it has come to', () => {
    const pitches = Array.from({ length: 100 }, () => 53);
    const at = pitches.map((_, k) => 10000 + k * 20);
    const pixels = inked(voiceOf(pitches, 50), at);
    // the 50th column lies at 10 980 ms: pixel 98
    assert.ok(Math.max(...column(pixels, frame.width, 60)) > 200);
    assert.ok(Math.max(...column(pixels, frame.width, 96)) < 80);
    for (const x of [99, 120, 199]) assert.equal(Math.max(...column(pixels, frame.width, x)), 0);
    // more of it come, only its new part need be inked: the same as all of it inked at once
    const whole = inked(voiceOf(pitches, 80), at);
    const part = new Uint8ClampedArray(120 * frame.height * 4);
    ink(part, frame, 80, 200, voiceOf(pitches, 80), at, lines);
    for (const x of [80, 100, 140, 158, 199])
      assert.deepEqual(column(part, 120, x - 80), column(whole, frame.width, x));
  });

  it('is drawn as strongly as it is said from note to note', () => {
    const pitches = Array.from({ length: 100 }, () => 53);
    const at = pitches.map((_, k) => 10000 + k * 20);
    const strengths = [
      { from: 10000, value: 1 },
      { from: 11000, value: 0.38 },
    ];
    const pixels = inked(voiceOf(pitches), at, strengths);
    const strong = Math.max(...column(pixels, frame.width, 50));
    const weak = Math.max(...column(pixels, frame.width, 150));
    assert.ok(Math.abs(weak / strong - 0.38) < 0.02);
    // going over from the one to the other about the note's time
    const turn = Math.max(...column(pixels, frame.width, 100));
    assert.ok(turn < strong && turn > weak);
  });

  it('is one line, the melody: of a column its own pitch alone, not the partials over it', () => {
    // a tone on F3 with its octave and its twelfth, each fainter, for two seconds
    const columns = 100;
    const greys = new Uint8Array(columns * rows).fill(255);
    for (let k = 0; k < columns; k++)
      for (const [pitch, grey] of [
        [53, 0],
        [65, 60],
        [72, 120],
      ] as const)
        greys[k * rows + rowAt(pitch)] = grey;
    const voice = { rows, fmin: style.fmin, fmax: style.fmax, columns, come: columns, greys };
    assert.equal(fundamentalOf(greys, rows, 10), rowAt(53));
    const at = Array.from({ length: columns }, (_, k) => 10000 + k * 20);
    const pixels = inked(voice, at);
    for (const x of [40, 100, 160]) {
      const opacities = column(pixels, frame.width, x);
      assert.ok(Math.abs(darkest(opacities) - lineOf(F3)) <= 4);
      // nothing at the octave or the twelfth
      for (const pitch of [65, 72])
        assert.equal(opacities[lineOf(positions.rowOf(pitch))], 0, `pitch ${pitch}`);
    }
    // where the octave is louder than its own pitch, that is still the lowest band about as loud
    const louder = new Uint8Array(rows).fill(255);
    louder[rowAt(53)] = 80;
    louder[rowAt(65)] = 0;
    assert.equal(fundamentalOf(louder, rows, 0), rowAt(53));
    // a column with nothing of the voice has no pitch of its own
    assert.equal(fundamentalOf(new Uint8Array(rows).fill(250), rows, 0), -1);
  });

  it('shows a partial about middle C once, in its own row: the octave of C3 as the twelfth of E2', () => {
    // a tone on middle C for a second, then on the B under it
    const pitches = Array.from({ length: 100 }, (_, k) => (k < 50 ? 60 : 59));
    const at = pitches.map((_, k) => 10000 + k * 20);
    const pixels = inked(voiceOf(pitches), at);
    for (const [x, pitch] of [
      [40, 60],
      [160, 59],
    ]) {
      const opacities = column(pixels, frame.width, x);
      const line = lineOf(positions.rowOf(pitch));
      assert.ok(Math.abs(darkest(opacities) - line) <= 4, `pitch ${pitch}`);
      // and nowhere else: nothing of it further off than its own skirt reaches
      opacities.forEach((opacity, y) => {
        if (Math.abs(y - line) > 2 * frame.perRow) assert.equal(opacity, 0, `pitch ${pitch}, line ${y}`);
      });
    }
  });
});

describe('a voice’s image laid on another level', () => {
  /** An image of four seconds of the roll from 10 s on, a pixel to 10 ms; a column of the voice every 100 ms. */
  const frame = { from: 10000, perMs: 0.1, width: 400 };
  const own = Float64Array.from({ length: 41 }, (_, k) => 10000 + k * 100);
  /** The sheet at a pixel to 20 ms, the roll's 10 s at its pixel 200; whole pixels. */
  const x = (ms: number): number => Math.round(200 + (ms - 10000) * 0.05);
  const all = [-1e6, 1e6] as const;
  const joined = (cut: ReturnType<typeof slices>): void => {
    for (let i = 1; i < cut.length; i++) {
      assert.equal(cut[i].dx, cut[i - 1].dx + cut[i - 1].dw, `slice ${i}`);
      assert.ok(Math.abs(cut[i].sx - (cut[i - 1].sx + cut[i - 1].sw)) < 1e-9, `slice ${i}`);
    }
  };

  it('has each column where the level’s line is at the column’s place in the score, never going back', () => {
    const voice = { columns: 5, ticks: Float64Array.of(0, 100, 200, 150, 300) };
    assert.deepEqual(
      [...columnsOn(voice, { headAt: (tick) => 1000 + 2 * tick })],
      [1000, 1200, 1400, 1400, 1600],
    );
  });

  it('is the image as it is where the columns lie as it was made for them', () => {
    const cut = slices(frame, own, own, own.length, x, all);
    joined(cut);
    // all of the image, over as much of the sheet as its four seconds take, each slice as wide as its part
    assert.deepEqual([cut[0].sx, cut[0].dx], [0, 200]);
    const end = cut[cut.length - 1];
    assert.deepEqual([end.sx + end.sw, end.dx + end.dw], [400, 400]);
    for (const { sw, dw, share } of cut) assert.deepEqual([dw / sw, share], [0.5, 1]);
  });

  it('is shifted with the columns, and stretched or pressed between them to the room they have', () => {
    // half a second later; the first two seconds take three, the last two take one
    const at = own.map((ms) => 500 + (ms < 12000 ? 10000 + (ms - 10000) * 1.5 : 13000 + (ms - 12000) * 0.5));
    const cut = slices(frame, own, at, own.length, x, all);
    joined(cut);
    assert.equal(cut[0].dx, x(10500));
    const end = cut[cut.length - 1];
    assert.deepEqual([end.sx + end.sw, end.dx + end.dw], [400, x(14500)]);
    for (const { sx, sw, dx, dw } of cut) {
      assert.ok(dw >= 2);
      // a pixel of the image is 10 ms there and 15 ms or 5 ms here, at a pixel of the sheet to 20 ms
      const stretched = sx + sw <= 200 ? 0.75 : sx >= 200 ? 0.25 : null;
      if (stretched !== null) assert.ok(Math.abs(dw / sw - stretched) < 0.11, `at ${dx}`);
    }
    // what stands at the image's middle stands where the level has that column
    const middle = cut.find(({ sx, sw }) => sx <= 200 && sx + sw >= 200);
    assert.ok(middle);
    assert.ok(Math.abs(middle.dx + ((200 - middle.sx) / middle.sw) * middle.dw - x(at[20])) <= 1);
  });

  it('is laid as far as the voice has come, and only where it is seen', () => {
    const half = slices(frame, own, own, 21, x, all);
    const end = half[half.length - 1];
    assert.deepEqual([end.sx + end.sw, end.dx + end.dw], [200, 300]);
    assert.deepEqual(slices(frame, own, own, 1, x, all), []);
    assert.deepEqual(slices(frame, own, own, 0, x, all), []);
    const seen = slices(frame, own, own, own.length, x, [250, 300]);
    assert.ok(seen.length > 0 && seen.length < half.length);
    for (const { dx, dw } of seen) assert.ok(dx + dw >= 250 && dx <= 300);
  });

  it('gives way to the voice it stands for, up to where that has come', () => {
    // that voice has come to 12 s, and ends there over 90 ms
    const cut = slices(frame, own, own, own.length, x, all, 12000);
    for (const { dx, dw, share } of cut) {
      const middle = 10000 + (dx + dw / 2 - 200) / 0.05;
      if (middle >= 12000) assert.equal(share, 1, `at ${dx}`);
      else assert.ok(share > 0 && share < 1 && middle > 12000 - 90, `at ${dx}`);
    }
    assert.equal(cut[cut.length - 1].dx + cut[cut.length - 1].dw, 400);
    assert.ok(cut[0].dx >= x(11900));
    // while that voice is still coming into sight, as much of the guess stays under it as it is not there
    const under = slices(frame, own, own, own.length, x, all, 12000, 0.4);
    assert.deepEqual([under[0].sx, under[0].dx, under[0].share], [0, 200, 0.4]);
    for (const { dx, dw, share } of under) {
      const middle = 10000 + (dx + dw / 2 - 200) / 0.05;
      assert.ok(middle >= 12000 ? share === 1 : share >= 0.4 && share < 1, `at ${dx}`);
    }
  });
});

describe('the voice a guess is taken from', () => {
  const heard = (passage: string, strength: number, come = 1) => ({ passage, strength, come });
  it('is one of the same passage at the same stretch, heard at the nearest strength', () => {
    const [a, b, c] = [heard('r1 0', 1.3), heard('r1 0', 1.45), heard('r1 2', 1.38)];
    assert.equal(nearest([a, b, c], { passage: 'r1 0', strength: 1.36 }), a);
    assert.equal(nearest([a, b, c], { passage: 'r1 0', strength: 1.4 }), b);
    assert.equal(nearest([a, b, c], { passage: 'r1 2', strength: 1.9 }), c);
    assert.equal(nearest([a, b, c], { passage: 'r2 0', strength: 1.3 }), null);
    assert.equal(nearest([], { passage: 'r1 0', strength: 1.3 }), null);
  });
  it('is the latest of two as near, and none that was cut short while another came whole', () => {
    const [a, b] = [heard('r1 0', 1.3), heard('r1 0', 1.5)];
    assert.equal(nearest([a, b], { passage: 'r1 0', strength: 1.4 }), b);
    assert.equal(nearest([b, a], { passage: 'r1 0', strength: 1.4 }), a);
    const short = heard('r1 0', 1.41, 0.3);
    assert.equal(nearest([a, b, short], { passage: 'r1 0', strength: 1.4 }), b);
    // where nothing came further, what there is of it
    assert.equal(nearest([short], { passage: 'r1 0', strength: 1.4 }), short);
    assert.equal(nearest([heard('r1 0', 1.4, 0)], { passage: 'r1 0', strength: 1.4 }), null);
  });
});

describe('the level a voice is laid on', () => {
  /**
   * A level of a note or two of the voice. The roll's clock is the score's here; a level with the
   * idea brought out goes as many times slower as it is brought out.
   */
  const levelOf = (name: string): Level & { readonly name: string } => {
    const slower = Number(name.split(' ').at(1) ?? 1);
    return {
      name,
      notes: [],
      pedals: [],
      voice: [
        { key: 'a', date: 720, end: 1440, pitch: 53, step: 24, ms: 720 * slower, msEnd: 1440 * slower },
        { key: 'b', date: 2880, end: 3600, pitch: 57, step: 26, ms: 2880 * slower, msEnd: 3600 * slower },
      ],
      headAt: (tick) => tick * slower,
    };
  };
  const marked = {
    remark: { id: 'r1' },
    heard: { from: 0, to: 2160 },
    own: [],
    around: [],
  } as unknown as Marked;
  const strength = (factor: number): Emphasis => ({ ids: ['tempo_720'], factor, attenuation: 0.35 });
  /** A voice as the player tells of one: of the idea's passage at a stretch, brought out so. */
  const voiceOf = (stretch: number, emphasis?: Emphasis): PassageVoice => ({
    key: passageKey({ from: 0, to: 2160, elaboration: elaborationOf(STRETCHES[stretch]), emphasis }),
    rows: 360,
    fmin: 40,
    fmax: 1500,
    columns: 4,
    come: 4,
    ticks: Float64Array.of(0, 700, 1400, 2100),
    greys: new Uint8Array(4 * 360),
  });

  /** A page as far as the slider knows it: the levels' pictures as they have come, and what the roll is told. */
  function page(): {
    readonly local: Local;
    readonly come: Set<string>;
    /** The level the roll was told of last; the voice laid on it as it sounded, and on which level; and the voice laid as a guess. */
    readonly shown: () => {
      level: Level | null;
      voice: PassageVoice | null;
      on: Level | null;
      guess: PassageVoice | null;
    };
    readonly laid: () => readonly Laid[];
  } {
    const come = new Set<string>();
    const levels = new Map<string, Level>();
    const made = (name: string): Level => {
      let level = levels.get(name);
      if (!level) levels.set(name, (level = levelOf(name)));
      return level;
    };
    const pictures = {
      want: () => Promise.resolve(),
      // a level with the idea brought out once that picture has come; until then the level as it is
      laid: (stretch: number, idea: { emphasis: Emphasis } | null) =>
        idea && come.has(`${stretch} ${idea.emphasis.factor}`)
          ? made(`${stretch} ${idea.emphasis.factor}`)
          : made(`${stretch}`),
    } as unknown as Pictures;
    let level: Level | null = null;
    let laid: readonly Laid[] = [];
    const local = new Local(pictures, {
      local: (next) => {
        level = next;
      },
      sung: (next) => {
        laid = next;
      },
    });
    const shown = (): ReturnType<ReturnType<typeof page>['shown']> => {
      const heard = laid.find((one) => !one.guessed);
      const guess = laid.find((one) => one.guessed);
      return {
        level,
        voice: heard?.sung.voice ?? null,
        on: heard?.level ?? null,
        guess: guess?.sung.voice ?? null,
      };
    };
    return { local, come, shown, laid: () => laid };
  }

  it('takes the roll from where its sound begins, and is not there until whoever shows it has it come', () => {
    const level = levelOf('0');
    // the passage begins before the first note that is written in it: the note before is still sung
    const sung = new Sung(voiceOf(0), { ...level, voice: level.voice.slice(0, 1) });
    assert.deepEqual(reachOfLaid(sung.own), { from: 0, to: 2100 });
    assert.ok(sung.own.at[0] < level.voice[0].ms);
    // laid on a level that goes slower, it takes what its columns take there
    const there = reachOfLaid(sung.on(levelOf('0 2'), true));
    assert.deepEqual(there, { from: 0, to: 4200 });
    assert.equal(reachOfLaid({ at: Float64Array.of(1000) }), null);
    // none of it is there until whoever shows it has it come
    assert.equal(sung.there.at(performance.now()), 0);
    sung.there.aim(1, 1000, 280);
    assert.ok(sung.there.at(1140) > 0 && sung.there.at(1140) < 1);
    assert.equal(sung.there.at(1280), 1);
  });

  it('is the level with the idea brought out as the passage was played, not the one shown until that has come', () => {
    const { local, come, shown } = page();
    const heard = voiceOf(0, strength(1.3));
    local.show({ marked, emphasis: strength(1.3) }, 0, false);
    local.sung(heard);
    // the level as it is stands in: the voice of the idea brought out is not laid on it
    assert.ok(shown().level);
    assert.equal(shown().voice, null);
    come.add('0 1.3');
    local.show({ marked, emphasis: strength(1.3) }, 0, false);
    assert.equal(shown().voice, heard);
    // on the level as the roll shows it: what the idea's passage holds of it
    assert.equal(shown().on, shown().level);
    assert.equal(shown().level?.voice.length, 1);
  });

  it('is the level of that very passage: of another strength, stretch or passage it is not', () => {
    const { local, come, shown } = page();
    for (const key of ['0 1.3', '0 1.4', '2 1.8']) come.add(key);
    local.show({ marked, emphasis: strength(1.3) }, 0, false);
    local.sung(voiceOf(0, strength(1.4)));
    local.sung(voiceOf(2, strength(1.3)));
    local.sung({ ...voiceOf(0, strength(1.3)), key: passageKey({ from: 720, to: 2160, elaboration: 0.14 }) });
    assert.equal(shown().voice, null);
    const heard = voiceOf(0, strength(1.3));
    local.sung(heard);
    assert.equal(shown().voice, heard);
    // the slider moves on: the line again, until that strength has been heard
    local.show({ marked, emphasis: strength(1.4) }, 0, true);
    assert.equal(shown().voice?.key, voiceOf(0, strength(1.4)).key);
    local.show({ marked, emphasis: strength(1.8) }, 2, true);
    assert.equal(shown().voice, null);
    // and back: what was heard there is kept, as it came
    local.show({ marked, emphasis: strength(1.3) }, 0, true);
    assert.equal(shown().voice, heard);
    assert.equal(shown().on, shown().level);
    // more of it come, it is the same voice on the same level
    const laid = shown().on;
    local.sung(heard);
    assert.equal(shown().on, laid);
  });

  it('is none as written, with no idea, and for an idea about the whole piece', () => {
    const { local, come, shown } = page();
    come.add('0 1.3');
    const heard = voiceOf(0, strength(1.3));
    local.sung(heard);
    local.show({ marked, emphasis: strength(1.3) }, 0, false);
    assert.equal(shown().voice, heard);
    local.show({ marked, emphasis: strength(1.5) }, WRITTEN, false);
    assert.deepEqual([shown().level, shown().voice], [null, null]);
    local.show({ marked, emphasis: strength(1.3) }, 0, false);
    assert.equal(shown().voice, heard);
    local.show(null, 0, false);
    assert.deepEqual([shown().level, shown().voice], [null, null]);
    // the passage of an idea about the whole piece is what is in view: no level is cut to it
    local.show({ marked: { ...marked, heard: null }, emphasis: strength(1.3) }, 0, false);
    assert.ok(shown().level);
    assert.equal(shown().voice, null);
  });

  it('is the level as it is for an idea that wrote nothing to bring out', () => {
    const { local, shown } = page();
    const heard = voiceOf(0);
    local.show({ marked }, 0, false);
    local.sung(voiceOf(0, strength(1.3)));
    assert.equal(shown().voice, null);
    local.sung(heard);
    assert.equal(shown().voice, heard);
  });

  it('has the voice as it was heard go with the slider: a guess, each column where the level now shown has its place', () => {
    const { local, come, shown, laid } = page();
    const at = (one: Laid): number[] => [...one.at].map((ms) => Math.round(ms * 1000) / 1000);
    for (const key of ['0 1.3', '0 1.4', '0 1.5']) come.add(key);
    const heard = voiceOf(0, strength(1.3));
    local.show({ marked, emphasis: strength(1.3) }, 0, false);
    local.sung(heard);
    assert.deepEqual([shown().voice, shown().guess], [heard, null]);
    assert.deepEqual(at(laid()[0]), [0, 910, 1820, 2730]);
    // the slider moves: nothing is heard of the passage so, and what was heard stands for it
    local.show({ marked, emphasis: strength(1.4) }, 0, true);
    assert.deepEqual([shown().voice, shown().guess], [null, heard]);
    const [guess] = laid();
    assert.equal(guess.level, shown().level);
    assert.deepEqual(at(guess), [0, 980, 1960, 2940]);
    // its picture is the one that was made where it sounded, moved; and stays the same guess while nothing changes
    local.show({ marked, emphasis: strength(1.4) }, 0, true);
    assert.equal(laid()[0], guess);
    local.show({ marked, emphasis: strength(1.5) }, 0, true);
    assert.equal(laid()[0].sung, guess.sung);
    assert.deepEqual(at(laid()[0]), [0, 1050, 2100, 3150]);
    // back where it was heard, it is the voice as it sounded, in that same picture
    local.show({ marked, emphasis: strength(1.3) }, 0, true);
    assert.deepEqual([shown().voice, shown().guess], [heard, null]);
    assert.equal(laid()[0].sung, guess.sung);
    assert.equal(laid()[0], guess.sung.own);
  });

  it('lets the guess give way to the passage’s own voice as that comes, and go when it has come', () => {
    const { local, come, shown, laid } = page();
    for (const key of ['0 1.3', '0 1.4']) come.add(key);
    const heard = voiceOf(0, strength(1.3));
    local.show({ marked, emphasis: strength(1.3) }, 0, false);
    local.sung(heard);
    local.show({ marked, emphasis: strength(1.4) }, 0, true);
    // let go of, the passage is played: its voice comes, column by column
    const coming = { ...voiceOf(0, strength(1.4)), come: 2 };
    local.sung(coming);
    assert.deepEqual([shown().voice, shown().guess], [coming, heard]);
    assert.deepEqual(
      laid().map((one) => one.guessed),
      [false, true],
    );
    const whole = { ...coming, come: 4 };
    local.sung(whole);
    assert.deepEqual([shown().voice, shown().guess], [whole, null]);
    // and from then on it is what the slider guesses from where it is the nearer
    for (const key of ['0 1.38', '0 1.32']) come.add(key);
    local.show({ marked, emphasis: strength(1.38) }, 0, true);
    assert.equal(shown().guess, whole);
    local.show({ marked, emphasis: strength(1.32) }, 0, true);
    assert.equal(shown().guess, heard);
  });

  it('guesses from the same idea’s passage at the same stretch alone, and on whatever level stands in', () => {
    const { local, come, shown } = page();
    for (const key of ['0 1.3', '2 1.8']) come.add(key);
    const heard = voiceOf(0, strength(1.3));
    local.show({ marked, emphasis: strength(1.3) }, 0, false);
    local.sung(heard);
    // another stretch is played otherwise: nothing heard there yet
    local.show({ marked, emphasis: strength(1.8) }, 2, true);
    assert.deepEqual([shown().voice, shown().guess], [null, null]);
    // another idea's passage, though it be the same stretch of the score: it brings out other instructions
    const other = { ...marked, remark: { id: 'r2' } } as unknown as Marked;
    local.show({ marked: other, emphasis: { ...strength(1.35), ids: ['dynamics_720'] } }, 0, true);
    assert.deepEqual([shown().voice, shown().guess], [null, null]);
    // the picture of a strength has not come: the level that stands in has the guess
    local.show({ marked, emphasis: strength(1.45) }, 0, true);
    assert.ok(shown().level);
    assert.deepEqual([shown().voice, shown().guess], [null, heard]);
    // as written, and with no idea, there is none
    local.show({ marked, emphasis: strength(1.5) }, WRITTEN, true);
    assert.equal(shown().guess, null);
    local.show(null, 0, true);
    assert.equal(shown().guess, null);
  });

  it('keeps a voice’s picture for as long as the voice: on its level again, it is that picture', () => {
    const { local, come, laid } = page();
    for (const key of ['0 1.3', '0 1.4']) come.add(key);
    const [a, b] = [voiceOf(0, strength(1.3)), voiceOf(0, strength(1.4))];
    local.show({ marked, emphasis: strength(1.3) }, 0, false);
    local.sung(a);
    const first = laid()[0].sung;
    assert.ok(first instanceof Sung);
    local.show({ marked, emphasis: strength(1.4) }, 0, true);
    local.sung(b);
    assert.notEqual(laid()[0].sung, first);
    local.show({ marked, emphasis: strength(1.3) }, 0, true);
    assert.equal(laid()[0].sung, first);
  });
});

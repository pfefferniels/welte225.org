// A level's voice drawn as it sounds (described/level-voice.ts): pitches on the staff rows, the
// voice's image, and its slices laid on another level and under the voices laid before it; which
// level a voice is laid on, as heard or as a guess (described/local.ts); and the transition between
// levels shown (level-shown.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  columnsOn,
  coverOf,
  fundamentalOf,
  imageLines,
  ink,
  pitchRows,
  reachOfLaid,
  slices,
  Sung,
  turning,
  uncovered,
  type Cover,
  type Frame,
  type Laid,
} from '../src/described/level-voice.ts';
import { ShownLevel } from '../src/described/level-shown.ts';
import type { Level } from '../src/described/levels.ts';
import { Local, nearest, SIXTEENTHS } from '../src/described/local.ts';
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

describe('pitch rows', () => {
  const rows = pitchRows(F_MAJOR, 0);

  it('put every pitch of the key on its written position', () => {
    for (let pitch = 24; pitch <= 96; pitch++)
      if (inKey(pitch)) assert.equal(rows.rowOf(pitch), written(pitch), `key ${pitch}`);
    assert.equal(rows.rowOf(53), F3);
    assert.equal(rows.rowOf(70), B_FLAT_4);
  });

  it('put pitches between two of the key’s proportionally between their positions', () => {
    // a whole tone and a half tone take a position each: halfway is half a position
    assert.equal(rows.rowOf(54), 24.5);
    assert.equal(rows.rowOf(52.5), 23.5);
    assert.equal(rows.rowOf(57.25), 26.25);
    // a pitch outside the key is half a position off its written position
    assert.equal(rows.rowOf(59), written(59) + 0.5);
    assert.equal(rows.rowOf(66), written(66) - 0.5);
  });

  it('rise through every position without a break, across middle C too', () => {
    for (let pitch = 30; pitch + 0.1 <= 90; pitch += 0.1)
      assert.ok(rows.rowOf(pitch + 0.1) > rows.rowOf(pitch), `at ${pitch}`);
    // the A under middle C, the B flat, middle C, the D: a position each
    assert.deepEqual([57, 58, 60, 62].map(rows.rowOf), [26, 27, 28, 29]);
    // an octave is seven positions wherever it lies
    for (let pitch = 29; pitch <= 77; pitch += 12)
      assert.equal(rows.rowOf(pitch + 12) - rows.rowOf(pitch), 7);
  });

  it('map rows back to pitches', () => {
    for (let pitch = 30; pitch <= 90; pitch += 0.25)
      assert.ok(Math.abs(rows.at(rows.rowOf(pitch)) - pitch) < 1e-9, `pitch ${pitch}`);
    assert.equal(rows.at(28), 60);
    assert.equal(rows.at(27.5), 59);
    assert.equal(rows.at(31), 65);
  });

  it('draw a pitch as far over itself as asked: the voice two octaves up', () => {
    const up = pitchRows(F_MAJOR, 24);
    assert.equal(up.rowOf(53), written(77));
    assert.equal(up.rowOf(54), written(77) + 0.5);
    assert.equal(up.at(written(77)), 53);
  });

  it('follow the key: in two sharps F sharp is on F', () => {
    const d = pitchRows(
      new Map([
        ['f', 1],
        ['c', 1],
      ]),
      0,
    );
    assert.equal(d.rowOf(54), F3);
    assert.equal(d.rowOf(53), F3 - 0.5);
    assert.equal(d.rowOf(61), 28);
  });
});

describe('turning', () => {
  const held = [
    { from: 1000, value: 1 },
    { from: 2000, value: 0.4 },
    { from: 3000, value: 0.8 },
  ];

  it('holds a value from its time on, and the first before it', () => {
    assert.equal(turning(held, 0, 100, 0), 1);
    assert.equal(turning(held, 1500, 100, 0), 1);
    assert.equal(turning(held, 2500, 100, 0), 0.4);
    assert.equal(turning(held, 9000, 100, 0), 0.8);
    assert.equal(turning([], 9000, 100, 0.7), 0.7);
  });

  it('blends into the next over the turn, halfway at its time', () => {
    assert.ok(Math.abs(turning(held, 2000, 100, 0) - 0.7) < 1e-12);
    assert.ok(Math.abs(turning(held, 1975, 100, 0) - 0.85) < 1e-12);
    assert.ok(Math.abs(turning(held, 2025, 100, 0) - 0.55) < 1e-12);
    assert.equal(turning(held, 1950, 100, 0), 1);
    assert.equal(turning(held, 2050, 100, 0), 0.4);
  });
});

describe('a voice’s image', () => {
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
  const positions = pitchRows(F_MAJOR, 0);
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

  it('shows in each line the frequency of its row’s pitch', () => {
    const hz = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12);
    const source = (row: number): number => lines.row[lineOf(row)];
    const expected = (pitch: number): number =>
      ((rows - 1) * Math.log(style.fmax / hz(pitch))) / Math.log(style.fmax / style.fmin);
    // within half a row of the columns: an image line is a sixteenth of a position, which is up
    // to an eighth of a key
    assert.ok(Math.abs(source(F3) - expected(53)) < 0.5);
    assert.ok(Math.abs(source(28) - expected(60)) < 0.5);
    assert.ok(Math.abs(source(B_FLAT_4) - expected(70)) < 0.5);
    // every row has its frequency, without a break about middle C
    for (let row = 14; row <= HIGHEST; row += 0.5) {
      assert.ok(lines.row[lineOf(row)] >= 0, `row ${row}`);
      assert.ok(Math.abs(source(row) - expected(positions.at(row))) < 0.5, `row ${row}`);
    }
    // full weight up to the sheet's highest row, fading over the positions above
    assert.equal(lines.weight[lineOf(HIGHEST - 0.5)], 1);
    assert.ok(Math.abs(lines.weight[lineOf(HIGHEST + 2)] - 0.5) < 0.05);
    assert.ok(lines.weight[lineOf(HIGHEST + 3.9)] < 0.06);
    // and fading at the foot
    assert.ok(lines.weight[frame.height - 1] < 0.05);
    assert.equal(lines.weight[lineOf(13)], 1);
  });

  it('lays a tone on its position, and a column at its roll time', () => {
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
    // it fades in and out at the passage's ends
    assert.ok(Math.max(...column(pixels, frame.width, 0)) < 40);
    assert.ok(Math.max(...column(pixels, frame.width, 197)) < 40);
  });

  it('is empty where no column has arrived, and fades at the front', () => {
    const pitches = Array.from({ length: 100 }, () => 53);
    const at = pitches.map((_, k) => 10000 + k * 20);
    const pixels = inked(voiceOf(pitches, 50), at);
    // the 50th column lies at 10 980 ms: pixel 98
    assert.ok(Math.max(...column(pixels, frame.width, 60)) > 200);
    assert.ok(Math.max(...column(pixels, frame.width, 96)) < 80);
    for (const x of [99, 120, 199]) assert.equal(Math.max(...column(pixels, frame.width, x)), 0);
    // inking only the new part gives the same as inking it all at once
    const whole = inked(voiceOf(pitches, 80), at);
    const part = new Uint8ClampedArray(120 * frame.height * 4);
    ink(part, frame, 80, 200, voiceOf(pitches, 80), at, lines);
    for (const x of [80, 100, 140, 158, 199])
      assert.deepEqual(column(part, 120, x - 80), column(whole, frame.width, x));
  });

  it('follows the strengths from note to note', () => {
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
    // blending about the note's time
    const turn = Math.max(...column(pixels, frame.width, 100));
    assert.ok(turn < strong && turn > weak);
  });

  it('keeps only each column’s fundamental, not its partials', () => {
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
    // where the octave is louder, the fundamental is still the lowest band nearly as loud
    const louder = new Uint8Array(rows).fill(255);
    louder[rowAt(53)] = 80;
    louder[rowAt(65)] = 0;
    assert.equal(fundamentalOf(louder, rows, 0), rowAt(53));
    // a silent column has none
    assert.equal(fundamentalOf(new Uint8Array(rows).fill(250), rows, 0), -1);
  });

  it('draws a tone about middle C in its own row only', () => {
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
      // and nowhere beyond its own band
      opacities.forEach((opacity, y) => {
        if (Math.abs(y - line) > 2 * frame.perRow) assert.equal(opacity, 0, `pitch ${pitch}, line ${y}`);
      });
    }
  });
});

describe('slices', () => {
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

  it('place each column at the level’s time for its tick, never going back', () => {
    const voice = { columns: 5, ticks: Float64Array.of(0, 100, 200, 150, 300) };
    assert.deepEqual(
      [...columnsOn(voice, { headAt: (tick) => 1000 + 2 * tick })],
      [1000, 1200, 1400, 1400, 1600],
    );
  });

  it('are the image unchanged where the columns lie as made', () => {
    const cut = slices(frame, own, own, own.length, x, all);
    joined(cut);
    // all of the image, over as much of the sheet as its four seconds take, each slice as wide as its part
    assert.deepEqual([cut[0].sx, cut[0].dx], [0, 200]);
    const end = cut[cut.length - 1];
    assert.deepEqual([end.sx + end.sw, end.dx + end.dw], [400, 400]);
    for (const { sw, dw, share } of cut) assert.deepEqual([dw / sw, share], [0.5, 1]);
  });

  it('shift with the columns and stretch or squeeze between them', () => {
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

  it('cover only what has arrived and what is in view', () => {
    const half = slices(frame, own, own, 21, x, all);
    const end = half[half.length - 1];
    assert.deepEqual([end.sx + end.sw, end.dx + end.dw], [200, 300]);
    assert.deepEqual(slices(frame, own, own, 1, x, all), []);
    assert.deepEqual(slices(frame, own, own, 0, x, all), []);
    const seen = slices(frame, own, own, own.length, x, [250, 300]);
    assert.ok(seen.length > 0 && seen.length < half.length);
    for (const { dx, dw } of seen) assert.ok(dx + dw >= 250 && dx <= 300);
  });

  it('are cut alike however far the sheet has scrolled', () => {
    // a column every 10 ms, a pixel to 20 ms: slices of several columns each
    const dense = Float64Array.from({ length: 401 }, (_, k) => 10000 + k * 10);
    const edges = (seen: readonly [number, number]): number[] =>
      slices(frame, dense, dense, dense.length, x, seen).map(({ dx }) => dx);
    const both = (dx: number): boolean => dx >= 253 && dx <= 300;
    const [near, on] = [edges([250, 300]).filter(both), edges([253, 303]).filter(both)];
    assert.ok(near.length > 10);
    assert.deepEqual(near, on);
  });

  /** Each slice's share, by the roll time at its middle. */
  const shares = (cut: ReturnType<typeof slices>): Map<number, number> =>
    new Map(cut.map(({ dx, dw, share }) => [10000 + (dx + dw / 2 - 200) / 0.05, share]));

  it('give way to the voices before them as far as those have come', () => {
    // a voice from 10.5 s to 14 s that has come to 12 s: it fades in over 120 ms, out over 90 at its front
    const before: Cover = { first: 10500, last: 14000, front: 12000, there: 1 };
    const cut = shares(slices(frame, own, own, own.length, x, all, [before]));
    assert.equal(cut.get(10450), 1);
    assert.ok(Math.abs((cut.get(10550) ?? 0) - (1 - 50 / 120)) < 1e-9);
    // none where that voice is wholly laid
    for (let middle = 10650; middle < 11900; middle += 100) assert.equal(cut.has(middle), false);
    assert.ok(Math.abs((cut.get(11950) ?? 0) - (1 - 50 / 90)) < 1e-9);
    for (let middle = 12050; middle < 14000; middle += 100) assert.equal(cut.get(middle), 1);
    // once all of it has come, up to its last column
    const whole = shares(slices(frame, own, own, own.length, x, all, [{ ...before, front: Infinity }]));
    assert.equal(whole.has(12050), false);
    assert.ok(Math.abs((whole.get(13950) ?? 0) - (1 - 50 / 120)) < 1e-9);
    // while it fades in, the guess stays under it as much as it is not yet shown
    const fading = shares(slices(frame, own, own, own.length, x, all, [{ ...before, there: 0.6 }]));
    assert.ok(Math.abs((fading.get(11050) ?? 0) - 0.4) < 1e-9);
    // under two, what both leave
    const other: Cover = { first: 10000, last: 11000, front: Infinity, there: 0.5 };
    assert.ok(Math.abs(uncovered([before, other], 10550) - (1 - 50 / 120) * 0.5) < 1e-9);
    assert.equal(uncovered([], 10550), 1);
  });
});

describe('nearest', () => {
  const heard = (passage: string, strength: number, come = 1) => ({ passage, strength, come });
  it('picks the same passage heard at the nearest strength', () => {
    const [a, b, c] = [heard('r1 0', 1.3), heard('r1 0', 1.45), heard('r1 2', 1.38)];
    assert.equal(nearest([a, b, c], { passage: 'r1 0', strength: 1.36 }), a);
    assert.equal(nearest([a, b, c], { passage: 'r1 0', strength: 1.4 }), b);
    assert.equal(nearest([a, b, c], { passage: 'r1 2', strength: 1.9 }), c);
    assert.equal(nearest([a, b, c], { passage: 'r2 0', strength: 1.3 }), null);
    assert.equal(nearest([], { passage: 'r1 0', strength: 1.3 }), null);
  });
  it('prefers the latest of equals, and a whole voice to one cut short', () => {
    const [a, b] = [heard('r1 0', 1.3), heard('r1 0', 1.5)];
    assert.equal(nearest([a, b], { passage: 'r1 0', strength: 1.4 }), b);
    assert.equal(nearest([b, a], { passage: 'r1 0', strength: 1.4 }), a);
    const short = heard('r1 0', 1.41, 0.3);
    assert.equal(nearest([a, b, short], { passage: 'r1 0', strength: 1.4 }), b);
    // with nothing better, a voice cut short
    assert.equal(nearest([short], { passage: 'r1 0', strength: 1.4 }), short);
    assert.equal(nearest([heard('r1 0', 1.4, 0)], { passage: 'r1 0', strength: 1.4 }), null);
  });
});

describe('the level a voice is laid on', () => {
  /**
   * A level of a note or two of the voice. The roll's clock is the score's here; a level with the
   * idea brought out goes as many times slower as everything is exaggerated (`brought 1.3`).
   */
  const levelOf = (name: string): Level & { readonly name: string } => {
    const slower = Number(name.split(' ').at(1) ?? 1);
    return {
      name,
      notes: [],
      pedals: [],
      voice: [
        {
          key: 'a',
          date: 720,
          end: 1440,
          pitch: 53,
          step: 38,
          ms: 720 * slower,
          msEnd: 1440 * slower,
          effort: [0.4, 0.4],
        },
        {
          key: 'b',
          date: 2880,
          end: 3600,
          pitch: 57,
          step: 40,
          ms: 2880 * slower,
          msEnd: 3600 * slower,
          effort: [0.4, 0.4],
        },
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
  /** The idea brought out on everything exaggerated as far as the fader has it. */
  const strength = (base: number): Emphasis => ({ ids: ['tempo_720'], factor: 1.5, attenuation: 1, base });
  /** A voice as the player tells of one: of the idea's passage in sixteenths, brought out so. */
  const voiceOf = (emphasis?: Emphasis): PassageVoice => ({
    key: passageKey({ from: 0, to: 2160, elaboration: SIXTEENTHS, emphasis }),
    rows: 360,
    fmin: 40,
    fmax: 1500,
    columns: 4,
    come: 4,
    ticks: Float64Array.of(0, 700, 1400, 2100),
    greys: new Uint8Array(4 * 360),
  });

  /** A page as far as an idea's passage knows it: the levels' pictures as they have come, and what the roll is told. */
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
      laid: (idea: { emphasis: Emphasis } | null) =>
        idea && come.has(String(idea.emphasis.base)) ? made(`brought ${idea.emphasis.base}`) : made('plain'),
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
    // what an idea's passage lays are the voices the player told of
    const told = (one?: Laid): PassageVoice | null => (one ? (one.sung.voice as PassageVoice) : null);
    const shown = (): ReturnType<ReturnType<typeof page>['shown']> => {
      const heard = laid.find((one) => one.kind === 'heard');
      const guess = laid.find((one) => one.kind === 'moved');
      return {
        level,
        voice: told(heard),
        on: heard?.level ?? null,
        guess: told(guess),
      };
    };
    return { local, come, shown, laid: () => laid };
  }

  it('spans from where the sound begins, and starts hidden', () => {
    const level = levelOf('plain');
    // the passage begins before the first note that is written in it: the note before is still sung
    const sung = Sung.heard(voiceOf(), { ...level, voice: level.voice.slice(0, 1) });
    assert.deepEqual(reachOfLaid(sung.own), { from: 0, to: 2100 });
    assert.ok(sung.own.at[0] < level.voice[0].ms);
    // laid on a level that goes slower, it takes what its columns take there
    const moved = sung.movedTo(levelOf('brought 2'));
    assert.deepEqual([sung.own.kind, moved.kind], ['heard', 'moved']);
    const there = reachOfLaid(moved);
    assert.deepEqual(there, { from: 0, to: 4200 });
    assert.equal(reachOfLaid({ at: Float64Array.of(1000) }), null);
    // none of it is there until whoever shows it has it come
    assert.equal(sung.there.at(performance.now()), 0);
    sung.there.aim(1, 1000, 280);
    assert.ok(sung.there.at(1140) > 0 && sung.there.at(1140) < 1);
    assert.equal(sung.there.at(1280), 1);
  });

  it('covers, for a guess under it, what has come of it as far as it is shown', () => {
    const level = levelOf('plain');
    assert.equal(coverOf(Sung.heard({ ...voiceOf(), come: 0 }, level).own, 0), null);
    const coming = Sung.heard({ ...voiceOf(), come: 2 }, level);
    assert.deepEqual(coverOf(coming.own, 0), { first: 0, last: 2100, front: 700, there: 0 });
    coming.there.aim(1, 1000, 0);
    assert.equal(coverOf(coming.own, 1000)?.there, 1);
    assert.equal(coverOf(Sung.heard(voiceOf(), level).own, 0)?.front, Infinity);
  });

  it('is the level with the idea brought out, once that has been drawn', () => {
    const { local, come, shown } = page();
    const heard = voiceOf(strength(1.3));
    local.show({ marked, emphasis: strength(1.3) }, 1, false);
    local.sung(heard);
    // the level as it is stands in: the voice of the idea brought out is not laid on it
    assert.ok(shown().level);
    assert.equal(shown().voice, null);
    come.add('1.3');
    local.show({ marked, emphasis: strength(1.3) }, 1, false);
    assert.equal(shown().voice, heard);
    // on the level as the roll shows it: what the idea's passage holds of it
    assert.equal(shown().on, shown().level);
    assert.equal(shown().level?.voice.length, 1);
  });

  it('matches the passage, exaggeration and setting exactly', () => {
    const { local, come, shown } = page();
    for (const key of ['1.3', '1.4']) come.add(key);
    local.show({ marked, emphasis: strength(1.3) }, 1, false);
    local.sung(voiceOf(strength(1.4)));
    local.sung({
      ...voiceOf(strength(1.3)),
      key: passageKey({ from: 0, to: 2160, elaboration: 0.14, emphasis: strength(1.3) }),
    });
    local.sung({
      ...voiceOf(strength(1.3)),
      key: passageKey({ from: 720, to: 2160, elaboration: SIXTEENTHS }),
    });
    assert.equal(shown().voice, null);
    const heard = voiceOf(strength(1.3));
    local.sung(heard);
    assert.equal(shown().voice, heard);
    // the fader moves on: the voice heard so
    local.show({ marked, emphasis: strength(1.4) }, 1, true);
    assert.equal(shown().voice?.key, voiceOf(strength(1.4)).key);
    // and back: what was heard there is kept, as it came
    local.show({ marked, emphasis: strength(1.3) }, 1, true);
    assert.equal(shown().voice, heard);
    assert.equal(shown().on, shown().level);
    // more of it come, it is the same voice on the same level
    const laid = shown().on;
    local.sung(heard);
    assert.equal(shown().on, laid);
  });

  it('is none without an idea, or for an idea about the whole piece', () => {
    const { local, come, shown } = page();
    come.add('1.3');
    const heard = voiceOf(strength(1.3));
    local.sung(heard);
    local.show({ marked, emphasis: strength(1.3) }, 1, false);
    assert.equal(shown().voice, heard);
    local.show(null, 1, false);
    assert.deepEqual([shown().level, shown().voice], [null, null]);
    // the passage of an idea about the whole piece is what is in view: no level is cut to it
    local.show({ marked: { ...marked, heard: null }, emphasis: strength(1.3) }, 1, false);
    assert.ok(shown().level);
    assert.equal(shown().voice, null);
  });

  it('is the plain level for an idea with nothing to bring out', () => {
    const { local, shown } = page();
    const heard = voiceOf();
    local.show({ marked }, 1, false);
    local.sung(voiceOf(strength(1.3)));
    assert.equal(shown().voice, null);
    local.sung(heard);
    assert.equal(shown().voice, heard);
  });

  it('moves the heard voice with the fader as a guess on the level shown', () => {
    const { local, come, shown, laid } = page();
    const at = (one: Laid): number[] => [...one.at].map((ms) => Math.round(ms * 1000) / 1000);
    for (const key of ['1.3', '1.4', '1.5']) come.add(key);
    const heard = voiceOf(strength(1.3));
    local.show({ marked, emphasis: strength(1.3) }, 1, false);
    local.sung(heard);
    assert.deepEqual([shown().voice, shown().guess], [heard, null]);
    assert.deepEqual(at(laid()[0]), [0, 910, 1820, 2730]);
    // the fader moves: nothing is heard of the passage so, and what was heard stands for it
    local.show({ marked, emphasis: strength(1.4) }, 1, true);
    assert.deepEqual([shown().voice, shown().guess], [null, heard]);
    const [guess] = laid();
    assert.equal(guess.level, shown().level);
    assert.deepEqual(at(guess), [0, 980, 1960, 2940]);
    // its picture is the one that was made where it sounded, moved; and stays the same guess while nothing changes
    local.show({ marked, emphasis: strength(1.4) }, 1, true);
    assert.equal(laid()[0], guess);
    local.show({ marked, emphasis: strength(1.5) }, 1, true);
    assert.equal(laid()[0].sung, guess.sung);
    assert.deepEqual(at(laid()[0]), [0, 1050, 2100, 3150]);
    // back where it was heard, it is the voice as it sounded, in that same picture
    local.show({ marked, emphasis: strength(1.3) }, 1, true);
    assert.deepEqual([shown().voice, shown().guess], [heard, null]);
    assert.equal(laid()[0].sung, guess.sung);
    assert.equal(laid()[0], guess.sung.own);
  });

  it('lets the guess give way to the passage’s own voice as it arrives', () => {
    const { local, come, shown, laid } = page();
    for (const key of ['1.3', '1.4']) come.add(key);
    const heard = voiceOf(strength(1.3));
    local.show({ marked, emphasis: strength(1.3) }, 1, false);
    local.sung(heard);
    local.show({ marked, emphasis: strength(1.4) }, 1, true);
    // the fader come to rest, the passage is played: its voice comes, column by column
    const coming = { ...voiceOf(strength(1.4)), come: 2 };
    local.sung(coming);
    assert.deepEqual([shown().voice, shown().guess], [coming, heard]);
    assert.deepEqual(
      laid().map((one) => one.kind),
      ['heard', 'moved'],
    );
    const whole = { ...coming, come: 4 };
    local.sung(whole);
    assert.deepEqual([shown().voice, shown().guess], [whole, null]);
    // and from then on it is what is guessed from where it is the nearer
    for (const key of ['1.38', '1.32']) come.add(key);
    local.show({ marked, emphasis: strength(1.38) }, 1, true);
    assert.equal(shown().guess, whole);
    local.show({ marked, emphasis: strength(1.32) }, 1, true);
    assert.equal(shown().guess, heard);
  });

  it('guesses only from the same idea, on whatever level stands in', () => {
    const { local, come, shown } = page();
    come.add('1.3');
    const heard = voiceOf(strength(1.3));
    local.show({ marked, emphasis: strength(1.3) }, 1, false);
    local.sung(heard);
    // another idea's passage, though it be the same stretch of the score: it brings out other instructions
    const other = { ...marked, remark: { id: 'r2' } } as unknown as Marked;
    local.show({ marked: other, emphasis: { ...strength(1.35), ids: ['dynamics_720'] } }, 1, true);
    assert.deepEqual([shown().voice, shown().guess], [null, null]);
    // the picture of an exaggeration has not come: the level that stands in has the guess
    local.show({ marked, emphasis: strength(1.45) }, 1, true);
    assert.ok(shown().level);
    assert.deepEqual([shown().voice, shown().guess], [null, heard]);
    // with no idea there is none
    local.show(null, 1, true);
    assert.equal(shown().guess, null);
  });

  it('keeps a voice’s picture for as long as the voice', () => {
    const { local, come, laid } = page();
    for (const key of ['1.3', '1.4']) come.add(key);
    const [a, b] = [voiceOf(strength(1.3)), voiceOf(strength(1.4))];
    local.show({ marked, emphasis: strength(1.3) }, 1, false);
    local.sung(a);
    const first = laid()[0].sung;
    assert.ok(first instanceof Sung);
    local.show({ marked, emphasis: strength(1.4) }, 1, true);
    local.sung(b);
    assert.notEqual(laid()[0].sung, first);
    local.show({ marked, emphasis: strength(1.3) }, 1, true);
    assert.equal(laid()[0].sung, first);
  });
});

describe('a level shown on the roll', () => {
  const level = (): Level => ({ notes: [], voice: [], pedals: [], headAt: (tick) => tick });
  const voice: PassageVoice = {
    key: 'voice',
    rows: 360,
    fmin: 40,
    fmax: 1500,
    columns: 2,
    come: 2,
    ticks: Float64Array.of(0, 100),
    greys: new Uint8Array(720),
  };

  it('moves from the level before over the glide, and ends on the roll’s own notes', () => {
    const shown = new ShownLevel();
    const [a, b] = [level(), level()];
    assert.equal(shown.show(a, 1, -Infinity), true);
    assert.equal(shown.show(a, 1, 0), false);
    shown.show(b, 0.5, 1000);
    const half = shown.at(1140);
    assert.deepEqual(
      [half?.between.left, half?.between.right, half?.left, half?.right, half?.share, half?.voiced],
      [a, b, 0.5, 0.5, 1, 0.75],
    );
    assert.equal(shown.moving(1100), true);
    assert.equal(shown.moving(1300), false);
    shown.show(null, 0, 2000);
    assert.equal(shown.at(2140)?.share, 0.5);
    assert.equal(shown.at(2400), null);
  });

  it('keeps the sound laid on the level on its way out', () => {
    const shown = new ShownLevel();
    const [a, b] = [level(), level()];
    shown.show(a, 1, -Infinity);
    const onA = Sung.heard(voice, a).own;
    shown.sound([onA], 0, 0);
    assert.deepEqual(shown.sounding, [onA]);
    // switching to b before b's sound has come: a's stays, to fade with it
    shown.show(b, 1, 1000);
    shown.sound([], 1000, 0);
    assert.deepEqual(shown.sounding, [onA]);
    const onB = Sung.heard(voice, b).own;
    shown.sound([onA, onB], 1100, 0);
    assert.deepEqual(shown.sounding, [onB, onA]);
  });
});

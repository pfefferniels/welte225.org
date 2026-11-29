// The voice of a level as it sounds, laid on the staves (described/level-voice.ts): where a pitch
// lies on the sheet's rows, held against where the page writes the notes of the key; where the two
// staves part while a note is sung; the image a voice's columns are made into, a column where the
// roll has its time and a frequency in the row of its pitch; and on which level a voice is laid at
// all (described/local.ts): the one that is the picture of the very passage that was heard.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  imageLines,
  ink,
  partingFor,
  staffRows,
  Sung,
  turning,
  type Frame,
} from '../src/described/level-voice.ts';
import type { Level } from '../src/described/levels.ts';
import { elaborationOf, Local, STRETCHES, WRITTEN } from '../src/described/local.ts';
import { passageKey, type Emphasis, type PassageVoice } from '../src/described/passage.ts';
import type { Pictures } from '../src/described/pictures.ts';
import { BASS, spell, stepOf, TREBLE, type Signature } from '../src/described/staff.ts';
import type { Marked } from '../src/described/types.ts';
import { SPECTROGRAM, SPECTROGRAM_STYLES } from '../src/shared/spectrogram.ts';

/** The piece's key, one flat; and how far the page lifts the treble staff's positions. */
const F_MAJOR: Signature = new Map([['b', -1]]);
const SHIFT = 7;
const KEY = [0, 2, 4, 5, 7, 9, 10];
const inKey = (pitch: number): boolean => KEY.includes(pitch % 12);
const written = (pitch: number): number => stepOf(spell(pitch, F_MAJOR)) + (pitch >= 60 ? SHIFT : 0);

describe('where a pitch lies on the staves', () => {
  const rows = staffRows(F_MAJOR, SHIFT);

  it('has every pitch of the key where the page writes its note, on either staff', () => {
    for (let pitch = 24; pitch <= 96; pitch++)
      if (inKey(pitch)) assert.equal(rows.rowOf(pitch), written(pitch), `key ${pitch}`);
    // F3 on the bass staff's fourth line, the B flat on the treble's middle line
    assert.equal(rows.rowOf(53), BASS[3]);
    assert.equal(rows.rowOf(70), TREBLE[2] + SHIFT);
  });

  it('has what sounds between two notes of the key between their positions, in proportion', () => {
    // a whole tone and a half tone take a position each: halfway is half a position
    assert.equal(rows.rowOf(54), 24.5);
    assert.equal(rows.rowOf(52.5), 23.5);
    assert.equal(rows.rowOf(57.25), 26.25);
    // a glide goes up through the lines: a higher pitch is never lower on its staff
    for (const [from, to] of [
      [30, 59.4],
      [59.6, 90],
    ])
      for (let pitch = from; pitch + 0.1 <= to; pitch += 0.1)
        assert.ok(rows.rowOf(pitch + 0.1) > rows.rowOf(pitch), `at ${pitch}`);
    // a pitch the key does not have is half a position off where the page writes it with its accidental
    assert.equal(rows.rowOf(59), written(59) + 0.5);
    assert.equal(rows.rowOf(66), written(66) - 0.5);
  });

  it('reads the pitch off a row again, on the staff the row is of', () => {
    for (let pitch = 30; pitch <= 90; pitch += 0.25) {
      const there = rows.at(rows.rowOf(pitch));
      assert.ok(there);
      assert.ok(Math.abs(there.pitch - pitch) < 1e-9, `pitch ${pitch}`);
      assert.equal(there.staff, pitch >= 59.5 ? 1 : -1);
    }
  });

  it('parts the staves between the B under middle C and middle C, and leaves the rows between them empty', () => {
    // each staff's rows reach half a key past either: the bass's up to C4 and a half, the treble's down to B flat and a half
    const [under, over] = [rows.rowOf(59.4), rows.rowOf(59.6)];
    assert.ok(over - under > SHIFT - 0.2);
    assert.deepEqual(rows.at(28.2), { pitch: 60.4, staff: -1 });
    assert.equal(rows.at(28.3), null);
    assert.equal(rows.at(34), null);
    assert.deepEqual(rows.at(27.25 + SHIFT), { pitch: 58.5, staff: 1 });
    // staves that do not stand apart go on from one to the other
    const close = staffRows(F_MAJOR, 0);
    for (let row = 20; row <= 36; row += 0.5) assert.equal(close.at(row)?.staff, 0);
    assert.equal(close.at(28)?.pitch, 60);
    assert.equal(close.rowOf(60) - close.rowOf(58), 1);
  });

  it('follows the key: in two sharps the F sharp is on the F', () => {
    const d = staffRows(
      new Map([
        ['f', 1],
        ['c', 1],
      ]),
      SHIFT,
    );
    assert.equal(d.rowOf(54), BASS[3]);
    assert.equal(d.rowOf(53), BASS[3] - 0.5);
    assert.equal(d.rowOf(61), 28 + SHIFT);
  });
});

describe('where the staves part while a note is sung', () => {
  it('is halfway between the B and middle C unless a partial of the note lies there', () => {
    // A2: its partials are an octave and more from there
    assert.equal(partingFor(45), 59.5);
    assert.equal(partingFor(46), 59.5);
    assert.equal(partingFor(53), 59.5);
  });

  it('gives way to a partial: middle C goes to the treble staff whole, the B to the bass', () => {
    // the octave of C3, the twelfth of F2, the double octave of C2: on middle C
    for (const pitch of [48, 41, 36]) assert.equal(partingFor(pitch), 59);
    // the twelfth of E2, the octave of B2: on the B
    for (const pitch of [40, 47]) assert.equal(partingFor(pitch), 60);
    // no note the voice sings has a partial nearer the parting than its skirt reaches
    for (let pitch = 33; pitch <= 60; pitch++) {
      const parting = partingFor(pitch);
      const partials = Array.from({ length: 8 }, (_, k) => pitch + 12 * Math.log2(k + 1));
      assert.ok(Math.min(...partials.map((partial) => Math.abs(partial - parting))) > 0.95, `note ${pitch}`);
      // and its partial is on the staff the page writes that key on
      for (const partial of partials)
        if (Math.abs(partial - 59.5) < 1) assert.equal(partial >= parting, Math.round(partial) >= 60);
    }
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
  /** An image of two seconds of the roll from 10 s on, 16 pixels to a row, from the treble staff's top line plus four down to row 10. */
  const top = TREBLE[4] + SHIFT + 4;
  const frame: Frame = { from: 10000, perMs: 0.1, width: 200, top, perRow: 16, height: (top - 10) * 16 };
  const staves = staffRows(F_MAJOR, SHIFT);
  const lines = imageLines(frame, voiceOf([]), staves, TREBLE[4] + SHIFT);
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
    inking?: Parameters<typeof ink>[7],
  ): Uint8ClampedArray => {
    const pixels = new Uint8ClampedArray(frame.width * frame.height * 4);
    ink(pixels, frame, 0, frame.width, voice, at, lines, inking);
    return pixels;
  };

  it('shows in each line the frequency of the pitch in its row', () => {
    const hz = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12);
    const source = (row: number): number => lines.row[lineOf(row)];
    const expected = (pitch: number): number =>
      ((rows - 1) * Math.log(style.fmax / hz(pitch))) / Math.log(style.fmax / style.fmin);
    // within half a row of the columns: an image line is a sixteenth of a position, which is up
    // to an eighth of a key
    assert.ok(Math.abs(source(BASS[3]) - expected(53)) < 0.5);
    assert.ok(Math.abs(source(28 + SHIFT) - expected(60)) < 0.5);
    assert.ok(Math.abs(source(TREBLE[2] + SHIFT) - expected(70)) < 0.5);
    // nothing between the staves
    assert.equal(lines.row[lineOf(32)], -1);
    // all of it up to the treble staff's top line, thinning out over the four positions above
    assert.equal(lines.weight[lineOf(TREBLE[4] + SHIFT - 0.5)], 1);
    assert.ok(Math.abs(lines.weight[lineOf(TREBLE[4] + SHIFT + 2)] - 0.5) < 0.05);
    assert.ok(lines.weight[lineOf(TREBLE[4] + SHIFT + 3.9)] < 0.06);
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
    // F3 on the bass staff's fourth line, A3 on its top line; a pixel of the image is 10 ms of the roll
    for (const x of [20, 40, 80])
      assert.ok(Math.abs(darkest(column(pixels, frame.width, x)) - lineOf(BASS[3])) <= 4);
    for (const x of [120, 150, 180])
      assert.ok(Math.abs(darkest(column(pixels, frame.width, x)) - lineOf(BASS[4])) <= 4);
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
        Math.abs(middle - ((frame.top - staves.rowOf(drawn)) * frame.perRow - 0.5)) < 0.5,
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
    const pixels = inked(voiceOf(pitches), at, { strengths, partings: [] });
    const strong = Math.max(...column(pixels, frame.width, 50));
    const weak = Math.max(...column(pixels, frame.width, 150));
    assert.ok(Math.abs(weak / strong - 0.38) < 0.02);
    // going over from the one to the other about the note's time
    const turn = Math.max(...column(pixels, frame.width, 100));
    assert.ok(turn < strong && turn > weak);
  });

  it('shows a partial at the parting on one staff: where the note that is sung has the staves part', () => {
    // a tone on middle C throughout; C3 is sung, then E2
    const pitches = Array.from({ length: 100 }, () => 60);
    const at = pitches.map((_, k) => 10000 + k * 20);
    const partings = [
      { from: 10000, value: partingFor(48) },
      { from: 11000, value: partingFor(40) },
    ];
    const pixels = inked(voiceOf(pitches), at, { strengths: [], partings });
    const [low, high] = [lineOf(28), lineOf(28 + SHIFT)];
    // under C3 it is the treble staff's, a ledger line under it; under E2 the staves part at middle C itself
    const first = column(pixels, frame.width, 40);
    assert.ok(Math.abs(darkest(first) - high) <= 4);
    assert.ok(Math.max(...first.slice(low - 8, low + 8)) === 0);
    const second = column(pixels, frame.width, 160);
    assert.ok(Math.max(...second.slice(low - 8, low + 8)) > 60);
    assert.ok(Math.max(...second.slice(high - 8, high + 8)) > 60);
  });
});

describe('the level a voice is laid on', () => {
  /** A level of a note or two of the voice; the roll's clock is the score's here. */
  const levelOf = (name: string): Level & { readonly name: string } => ({
    name,
    notes: [],
    pedals: [],
    voice: [
      { key: 'a', date: 720, end: 1440, pitch: 53, staff: 'bass', step: 24, ms: 720, msEnd: 1440 },
      { key: 'b', date: 2880, end: 3600, pitch: 57, staff: 'bass', step: 26, ms: 2880, msEnd: 3600 },
    ],
    headAt: (tick) => tick,
  });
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
    /** The level and the voice the roll was told of last. */
    readonly shown: () => { level: Level | null; voice: PassageVoice | null; on: Level | null };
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
    let sung: { voice: PassageVoice; level: Level } | null = null;
    const local = new Local(pictures, {
      local: (next) => {
        level = next;
      },
      sung: (next) => {
        sung = next;
      },
    });
    return { local, come, shown: () => ({ level, voice: sung?.voice ?? null, on: sung?.level ?? null }) };
  }

  it('takes the roll from where its sound begins, on the staves that carry it', () => {
    const level = levelOf('0');
    // the passage begins before the first note that is written in it: the note before is still sung
    const sung = new Sung(voiceOf(0), { ...level, voice: level.voice.slice(0, 1) }, level.voice);
    assert.deepEqual(sung.reach, { from: 0, to: 2100, on: { treble: 1, bass: 1 } });
    assert.ok(sung.reach.from < level.voice[0].ms);
    // sung from middle C up, nothing of it stands on the bass staff; its partials are the treble's anyway
    const high = level.voice.map((note) => ({ ...note, pitch: note.pitch + 12, staff: 'treble' as const }));
    assert.deepEqual(new Sung(voiceOf(0), { ...level, voice: high }, high).reach?.on, { treble: 1, bass: 0 });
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
});

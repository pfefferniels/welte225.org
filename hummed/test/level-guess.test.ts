// A level's voice guessed from its line (described/level-guess.ts): its fundamental where each note
// is sung, as dark as it is sung hard, coming and going softly, sliding, breaking off and breathing
// as the voice does; made alike every time, a column as it is drawn, and laid on its level once. And
// how hard a note of a level is sung along it, where an idea's stretch cuts it (levels.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { effortOf } from '../src/hummer/index.ts';
import { guessed, guessOf, type GuessedNote } from '../src/described/level-guess.ts';
import { fundamentalOf } from '../src/described/level-voice.ts';
import { effortAt, within, type Level, type LevelVoice } from '../src/described/levels.ts';
import { SPECTROGRAM, SPECTROGRAM_STYLES } from '../src/shared/spectrogram.ts';

const { rows } = SPECTROGRAM;
const { fmin, fmax } = SPECTROGRAM_STYLES.melodic;
/** The pitch a row of the columns stands for. */
const pitchOfRow = (row: number): number =>
  69 + 12 * Math.log2((fmax * (fmin / fmax) ** (row / (rows - 1))) / 440);

/** A note of the line: `pitch` from `ms` to `msEnd`, sung as hard throughout. */
const note = (pitch: number, ms: number, msEnd: number, effort = 0.4): GuessedNote => ({
  pitch,
  ms,
  msEnd,
  effort: [effort, effort],
});

/** A line's guess with all its columns made, and at a time: its fundamental's pitch (null where silent) and how dark it is. */
function guessOver(line: readonly GuessedNote[]): {
  readonly at: Float64Array;
  readonly greys: Uint8Array;
  readonly pitchAt: (ms: number) => number | null;
  readonly darkAt: (ms: number) => number;
  /** The mean darkness from one time to another. */
  readonly darkOver: (from: number, to: number) => number;
} {
  const guess = guessed(line);
  assert.ok(guess);
  const { voice, at } = guess;
  voice.make?.(0, voice.columns);
  const column = (ms: number): number => Math.round((ms - at[0]) / 10);
  const darkAt = (ms: number): number => {
    const k = column(ms);
    return (255 - Math.min(...voice.greys.subarray(k * rows, (k + 1) * rows))) / 255;
  };
  const darkOver = (from: number, to: number): number => {
    const times = Array.from({ length: (to - from) / 10 + 1 }, (_, k) => from + 10 * k);
    return times.reduce((sum, ms) => sum + darkAt(ms), 0) / times.length;
  };
  return {
    at,
    greys: voice.greys,
    pitchAt: (ms) => {
      const own = fundamentalOf(voice.greys, rows, column(ms));
      return own < 0 ? null : pitchOfRow(own);
    },
    darkAt,
    darkOver,
  };
}

describe('a voice guessed from a line', () => {
  it('is none without a note', () => {
    assert.equal(guessed([]), null);
  });

  it('spans the line with room for its blur, a column every hundredth of a second', () => {
    const { at } = guessOver([note(53, 1000, 2000), note(57, 2000, 3000)]);
    assert.ok(at[0] <= 800 && at[at.length - 1] >= 3200);
    for (let k = 1; k < at.length; k++) assert.ok(Math.abs(at[k] - at[k - 1] - 10) < 1e-9);
  });

  it('holds a note at its pitch, never quite still', () => {
    const { pitchAt } = guessOver([note(53, 1000, 3000)]);
    const held = Array.from({ length: 101 }, (_, k) => pitchAt(1500 + 10 * k));
    for (const pitch of held) assert.ok(pitch !== null && Math.abs(pitch - 53) < 0.75, `at ${pitch}`);
    assert.ok(new Set(held).size > 1);
  });

  it('is as dark as a note is sung hard, and darker the higher it is sung', () => {
    const [soft, hard] = [0.2, 0.4].map((effort) =>
      guessOver([note(53, 1000, 3000, effort)]).darkOver(1500, 2500),
    );
    assert.ok(soft > 0.2 && Math.abs(hard / soft - 2) < 0.3, `${soft} ${hard}`);
    const [low, high] = [48, 60].map((pitch) =>
      guessOver([note(pitch, 1000, 3000, 0.25)]).darkOver(1500, 2500),
    );
    assert.ok(Math.abs(high / low - Math.SQRT2) < 0.2, `${low} ${high}`);
  });

  it('follows how hard a note is sung over it', () => {
    // sung hard, then not at all in the middle, then hard again
    const { darkAt } = guessOver([{ pitch: 53, ms: 1000, msEnd: 3000, effort: [0.4, 0.4, 0, 0, 0.4, 0.4] }]);
    assert.ok(darkAt(1300) > 0.3 && darkAt(2700) > 0.3);
    assert.ok(darkAt(2000) < 0.05);
  });

  it('comes and goes as softly as the analysis window hears it', () => {
    const { darkAt, darkOver } = guessOver([note(53, 1000, 2000)]);
    const held = darkOver(1150, 1450);
    assert.equal(darkAt(900), 0);
    assert.ok(darkAt(1000) > 0.25 * held && darkAt(1000) < 0.75 * held);
    // before a breath it fades out over the end of the note
    assert.ok(darkAt(1900) < 0.4 * held);
    assert.equal(darkAt(2100), 0);
  });

  it('slides from note to note sung on, and is silent over a breath', () => {
    const sliding = guessOver([note(53, 1000, 2000), note(57, 2000, 3000)]);
    const [before, between, after] = [1800, 2000, 2300].map((ms) => sliding.pitchAt(ms));
    assert.ok(before !== null && Math.abs(before - 53) < 0.75);
    assert.ok(between !== null && between > 53.5 && between < 56.5, `${between}`);
    assert.ok(after !== null && Math.abs(after - 57) < 0.75);
    assert.ok(sliding.darkAt(2000) > 0.5 * sliding.darkOver(1300, 1700));
    const breathing = guessOver([note(53, 1000, 1800), note(57, 2400, 3400)]);
    assert.equal(breathing.darkAt(2100), 0);
    assert.ok(Math.abs((breathing.pitchAt(2900) ?? 0) - 57) < 0.75);
  });

  it('breaks off before a step too wide to slide, and leaps', () => {
    const { pitchAt, darkAt, darkOver } = guessOver([note(53, 1000, 2000), note(65, 2000, 3000)]);
    assert.ok(darkAt(1960) < 0.6 * darkOver(1300, 1700));
    assert.ok((pitchAt(1850) ?? 0) < 54);
    assert.ok((pitchAt(2100) ?? 0) > 64);
  });

  it('is made alike every time, a column as it is drawn', () => {
    const line = [note(53, 1000, 2000), note(57, 2000, 3000)];
    assert.deepEqual(guessOver(line).greys, guessOver(line).greys);
    const guess = guessed(line);
    assert.ok(guess);
    const { voice } = guess;
    voice.make?.(10, 20);
    // only the columns asked for are made
    assert.equal(voice.greys[5 * rows], 0);
    assert.equal(voice.greys[15 * rows], 255);
    assert.equal(voice.greys[25 * rows], 0);
  });
});

describe('the guess laid on a level', () => {
  const voice = (pitch: number, ms: number, msEnd: number, effort: number[]): LevelVoice => ({
    key: `voice:${ms}:${pitch}`,
    date: ms,
    end: msEnd,
    pitch,
    step: 30,
    ms,
    msEnd,
    effort,
  });
  const levelOf = (line: LevelVoice[]): Level => ({
    notes: [],
    voice: line,
    pedals: [],
    headAt: (tick) => tick,
  });

  it('is made once a level, a guess shown at once; none without a line', () => {
    const level = levelOf([voice(53, 1000, 2000, [0.4, 0.4])]);
    const laid = guessOf(level);
    assert.ok(laid);
    assert.equal(guessOf(level), laid);
    assert.deepEqual([laid.kind, laid.level, laid.sung.there.at(0)], ['made', level, 1]);
    assert.equal(laid.at, laid.sung.at);
    assert.equal(guessOf(levelOf([])), null);
  });

  it('is kept for as many levels as are shown at once, the latest asked for', () => {
    const levels = Array.from({ length: 8 }, (_, k) => levelOf([voice(53 + k, 1000, 2000, [0.4, 0.4])]));
    // one shown all along, the others one after another
    const kept = guessOf(levels[0]);
    const made = levels.slice(1).map((level) => {
      const laid = guessOf(level);
      guessOf(levels[0]);
      return laid;
    });
    assert.equal(guessOf(levels[0]), kept);
    assert.equal(guessOf(levels[7]), made[6]);
    // one asked for longest ago is made anew
    assert.notEqual(guessOf(levels[1]), made[0]);
  });

  it('reads how hard a note is sung along it', () => {
    const sung = { effort: [0, 1, 0.5] };
    assert.deepEqual(
      [0, 0.25, 0.5, 0.75, 1, 2].map((share) => effortAt(sung, share)),
      [0, 0.5, 1, 0.75, 0.5, 0.5],
    );
    assert.equal(effortAt({ effort: [0.3] }, 0.5), 0.3);
  });

  it('is cut where an idea’s stretch ends, as hard as it was sung until then', () => {
    const level = levelOf([voice(53, 0, 1000, [0.2, 0.4, 0.6]), voice(57, 1000, 2000, [0.5, 0.5])]);
    const [cut] = within(level, { from: 0, to: 720 }).voice;
    assert.equal(cut.msEnd, 720);
    assert.equal(cut.effort.length, 2);
    assert.equal(cut.effort[0], 0.2);
    assert.ok(Math.abs(cut.effort[1] - 0.488) < 1e-9);
    // a note that ends within it stays as it is
    assert.equal(within(level, { from: 0, to: 1440 }).voice[0], level.voice[0]);
  });
});

describe('how hard the voice sings', () => {
  it('is the pressure it takes for the dynamics, wholly where all of it is heard and none where none is', () => {
    assert.equal(effortOf(45, 1), 1);
    assert.ok(effortOf(60, 1) > 1 && effortOf(30, 1) < 1);
    assert.equal(effortOf(45, 0), 0);
    assert.ok(effortOf(45, 0.5) > 0 && effortOf(45, 0.5) < 0.5);
  });
});

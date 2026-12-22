import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Clock } from '../src/hummer/clock.ts';
import { performScore, readPerformance, repaired, volumeOf, type Note } from '../src/shared/performance.ts';
import { scoreNotes } from '../src/shared/score.ts';
import { withSubNoteDynamics } from '../src/worker/levels.ts';
import { loadScore } from '../tools/node-support.ts';

const note = (id: string, date: number, onMs: number, endMs: number, duration = 720): Note => ({
  id,
  pitch: 60,
  date,
  duration,
  velocity: 64,
  ornamented: false,
  onMs,
  endMs,
});

describe('repaired', () => {
  it('puts a note timed at its tick value back at the head of its chord', () => {
    const chord = [
      note('a', 50040, 50040, 94535),
      note('b', 50040, 93387, 94535),
      note('c', 50040, 93558, 94535),
    ];
    const [first, ...others] = repaired(chord);
    assert.deepEqual(first, { ...chord[0], onMs: 93387 - (93558 - 93387) });
    assert.deepEqual(others, chord.slice(1));
  });
  it('gives a note that ends before it starts a length', () => {
    const [mended] = repaired([note('a', 0, 1000, 900)]);
    assert.equal(mended.onMs, 1000);
    assert.ok(mended.endMs > mended.onMs);
  });
  it('leaves a sane performance alone', () => {
    const notes = [note('a', 0, 0, 500), note('b', 0, 30, 500), note('c', 720, 600, 1100)];
    assert.deepEqual(repaired(notes), notes);
  });
});

describe('Clock', () => {
  const notes = [note('a', 0, 0, 500), note('b', 720, 600, 1100), note('c', 1440, 1300, 2600, 1440)];
  const clock = new Clock(notes, []);
  it('maps onsets to their times and back', () => {
    assert.equal(clock.toMs(720), 600);
    assert.equal(clock.toTicks(600), 720);
    assert.equal(clock.toMs(360), 300);
  });
  it('takes the first note of a rolled chord only where nothing else is within a beat', () => {
    const roll = (date: number, onMs: number): Note => ({
      ...note('r', date, onMs, onMs + 500),
      ornamented: true,
    });
    // near the chord at 720; and alone at 2880, struck by its earliest note
    const rolled = new Clock([...notes.slice(0, 2), roll(1080, 700), roll(2880, 2500), roll(2880, 2400)], []);
    assert.deepEqual(rolled.ticks, [0, 720, 2880, 3600]);
    assert.equal(rolled.toMs(2880), 2400);
  });
  it('goes on from a point struck after the one after it', () => {
    const late = new Clock(
      [note('a', 0, 0, 500), note('b', 720, 900, 1000)],
      [{ date: 750, ms: 800, value: 0 }],
    );
    assert.deepEqual(late.ticks, [0, 720, 1440]);
  });
  it('runs through the last chord to its written end', () => {
    assert.equal(clock.toMs(1440 + 1440), 2600);
  });
});

describe('a performance', () => {
  const performed = performScore(loadScore());
  const { notes, sustain, soft } = readPerformance(performed);

  it('has every note of the score and those its ornaments make, and the pedals’ moves in order', () => {
    const ids = new Set(notes.map(({ id }) => id));
    for (const { id } of scoreNotes(loadScore().msm)) assert.ok(ids.has(id), id);
    for (const moves of [sustain, soft]) {
      assert.ok(moves.length > 0);
      moves.slice(1).forEach(({ ms }, i) => {
        assert.ok(ms >= moves[i].ms);
      });
    }
  });
  it('has the volume’s moves only with the dynamics rendered within notes', () => {
    const { msm, mpm } = loadScore();
    assert.ok(
      volumeOf(performScore({ msm, mpm: withSubNoteDynamics(mpm) })).length > volumeOf(performed).length,
    );
  });
});

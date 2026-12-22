// Flightiness strikes the notes less exactly: the same way every time, a chord together, legato
// legato, the voice with the piano, and not at all at the top.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { performScore, readPerformance, repaired, type Note } from '../src/shared/performance.ts';
import { groupBy } from '../src/shared/math.ts';
import { imprecise } from '../src/worker/imprecision.ts';
import { IMPRECISION, shapeAt, type Shape } from '../src/shared/shape.ts';
import { performPiano, pianoMpm } from '../src/worker/piano.ts';
import { loadPianoScore, loadReductions } from '../tools/node-support.ts';

const score = loadPianoScore().piece;
/** As flighty and as exaggerated as anything gets: twice as fast, ×2, 100 ms off. */
const RAW: Shape = {
  tempo: 2,
  inexactMs: 100,
  pianoExaggeration: 2,
  voiceExaggeration: 2,
  approximateness: 1,
  presence: 0.6,
};
const performed = (shape: Shape): readonly Note[] =>
  readPerformance(performScore({ msm: score.msm, mpm: pianoMpm(score.mpm, shape) })).notes;

describe('imprecision', () => {
  const raw = performed(RAW);
  const plain = repaired(raw);
  const struck = imprecise(raw, RAW);
  const pairs = plain.map((n, i) => [n, struck[i]] as const);
  const shift = (i: number): number => pairs[i][1].onMs - pairs[i][0].onMs;

  it('leaves the performance as it is at the top', () => {
    const top = performed(shapeAt(1));
    assert.deepEqual(imprecise(top, shapeAt(1)), top);
  });

  it('is the same every time', () => {
    assert.deepEqual(imprecise(raw, RAW), struck);
  });

  it('moves a date by about as much as it should, the same wherever it is struck or let go', () => {
    const byDate = new Map<number, number>();
    pairs.forEach(([before], i) => {
      const seen = byDate.get(before.date);
      if (seen === undefined) byDate.set(before.date, shift(i));
      else assert.ok(Math.abs(seen - shift(i)) < 1e-9);
    });
    const shifts = [...byDate.values()];
    const sd = Math.sqrt(shifts.reduce((sum, s) => sum + s * s, 0) / shifts.length);
    assert.ok(sd > 0.6 * IMPRECISION.timingMs && sd < 1.4 * IMPRECISION.timingMs, `${sd} ms`);
    // a key let go where another is struck moves with it, unless that would leave it less than half its length
    let checked = 0;
    for (const [before, after] of pairs) {
      const release = byDate.get(before.date + before.duration);
      if (release === undefined || before.onMs === 0) continue;
      const kept = after.onMs + 0.5 * (before.endMs - before.onMs);
      const end = after.endMs;
      assert.ok(Math.abs(end - (before.endMs + release)) < 1e-9 || Math.abs(end - kept) < 1e-9);
      checked++;
    }
    assert.ok(checked > pairs.length / 2, `${checked} of ${pairs.length}`);
  });

  it('keeps two notes legato legato', () => {
    const [before, after] = [plain, struck];
    const at = new Map(before.map((n, i) => [n.date, i]));
    let kept = 0;
    let legato = 0;
    before.forEach((n, i) => {
      const j = at.get(n.date + n.duration);
      if (j === undefined || n.endMs < before[j].onMs) return;
      legato++;
      if (after[i].endMs >= after[j].onMs) kept++;
    });
    assert.ok(legato > 100 && kept / legato > 0.95, `${kept} of ${legato}`);
  });

  it('strikes every note within a second of its chord’s others, however far the MPM is exaggerated', () => {
    for (const chord of groupBy(struck, ({ date }) => date).values()) {
      const onsets = chord.map(({ onMs }) => onMs).toSorted((a, b) => a - b);
      onsets.slice(1).forEach((onMs, i) => {
        assert.ok(onMs - onsets[i] < 1000, `${chord[0].date}: ${onMs - onsets[i]} ms`);
      });
    }
  });

  it('makes notes louder and softer, by about as much as it should', () => {
    // where the clamp at 1 does not reach: exaggerated twice, a few notes come out softer than nothing
    const ratios = pairs
      .filter(([before]) => before.velocity >= 5)
      .map(([before, after]) => after.velocity / before.velocity - 1);
    const sd = Math.sqrt(ratios.reduce((sum, r) => sum + r * r, 0) / ratios.length);
    assert.ok(sd > 0.6 * IMPRECISION.dynamics && sd < 1.4 * IMPRECISION.dynamics, String(sd));
  });

  it('strikes the harmonies in half notes and on every quarter alike where they share a chord', () => {
    const at = (name: 'halves' | 'halves on quarters') => {
      const harmonies = loadReductions().reduced(name);
      return performPiano({ ...loadPianoScore(0), harmonies }, shapeAt(0.2)).harmonies;
    };
    const halves = at('halves');
    const quarters = at('halves on quarters');
    const onsets = new Set(quarters.keys.map((k) => `${k.pitch}@${k.on.toFixed(6)}`));
    // a chord is struck where the quarters strike it first, but where they strike a held note with
    // it, which rolls with the rest
    const shared = halves.keys.filter((k) => onsets.has(`${k.pitch}@${k.on.toFixed(6)}`));
    assert.ok(shared.length > 0.9 * halves.keys.length, `${shared.length} of ${halves.keys.length}`);
  });
});

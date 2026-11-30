// How much of the music around a passage is played and shown with it.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { contextOf } from '../src/described/context.ts';

// Two bars of 4/4: a note on every eighth, and one more a sixteenth before the second bar.
const EIGHTH = 360;
const dates = [...Array.from({ length: 16 }, (_, i) => i * EIGHTH), 2880 - 180].sort((a, b) => a - b);

describe('the context of a passage', () => {
  it('is the chord before and the chord after', () => {
    // the second half of the first bar
    assert.deepEqual(contextOf(dates, { from: 1440, to: 2880 }), { from: 1440 - EIGHTH, to: 2880 });
    // a single eighth: the sixteenth after it is the next chord
    assert.deepEqual(contextOf(dates, { from: 2520, to: 2880 - 180 }), { from: 2160, to: 2880 - 180 });
  });
  it('stops at the piece’s ends', () => {
    assert.deepEqual(contextOf(dates, { from: 0, to: 720 }), { from: 0, to: 720 });
    const last = dates.at(-1) ?? 0;
    assert.deepEqual(contextOf(dates, { from: last - EIGHTH, to: last + 1 }), {
      from: last - 2 * EIGHTH,
      to: last,
    });
  });
  it('of a passage without notes is the chords around where it begins', () => {
    assert.deepEqual(contextOf(dates, { from: 100, to: 200 }), { from: 0, to: EIGHTH });
  });
});

// How much of the music around a passage is played and shown with it.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { contextOf } from '../src/described/context.ts';

// Two bars of 4/4: a note on every eighth, and one more a sixteenth before the second bar.
const EIGHTH = 360;
const dates = [...Array.from({ length: 16 }, (_, i) => i * EIGHTH), 2880 - 180].sort((a, b) => a - b);

describe('the context of a passage', () => {
  it('is the passage alone: nothing before it, nothing after', () => {
    // the second half of the first bar
    assert.deepEqual(contextOf(dates, { from: 1440, to: 2880 }, false), { from: 1440, to: 2880 - 180 });
    // a passage that begins between chords begins with the first it has
    assert.deepEqual(contextOf(dates, { from: 1400, to: 2160 }, false), { from: 1440, to: 1800 });
  });
  it('is the passage with the chord after it, where that is to be heard', () => {
    assert.deepEqual(contextOf(dates, { from: 1440, to: 2880 }, true), { from: 1440, to: 2880 });
    // a single eighth: the sixteenth after it is the next chord
    assert.deepEqual(contextOf(dates, { from: 2520, to: 2880 - 180 }, true), {
      from: 2520,
      to: 2880 - 180,
    });
  });
  it('stops at the piece’s end', () => {
    const last = dates.at(-1) ?? 0;
    assert.deepEqual(contextOf(dates, { from: last - EIGHTH, to: last + 1 }, true), {
      from: last - EIGHTH,
      to: last,
    });
  });
  it('of a passage without notes is the chord sounding where it begins', () => {
    assert.deepEqual(contextOf(dates, { from: 100, to: 200 }, false), { from: 0, to: 0 });
    assert.deepEqual(contextOf(dates, { from: 100, to: 200 }, true), { from: 0, to: EIGHTH });
  });
});

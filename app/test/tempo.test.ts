// The MPM's tempo map (shared/tempo.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { startsOf, tempoAt, temposOf } from '../src/shared/tempo.ts';
import { mpmOf } from './mpm.ts';

const two = mpmOf(
  '<tempoMap><tempo date="0" bpm="60" beatLength="0.25"/><tempo date="1440" bpm="120" beatLength="0.25"/></tempoMap>',
);

describe('the tempo map', () => {
  it('is its tempos, each up to where the next begins', () => {
    assert.deepEqual(
      temposOf(two).map(({ startDate, bpm }) => [startDate, bpm]),
      [
        [0, 60],
        [1440, 120],
      ],
    );
    assert.equal(temposOf(two)[0].endDate, 1440);
    assert.deepEqual(temposOf(mpmOf('')), []);
  });
  it('starts each tempo when those before it are over', () => {
    assert.deepEqual(startsOf(temposOf(two), 720), [0, 2000]);
    assert.deepEqual(startsOf([], 720), []);
  });
  it('tells when a date comes, at espressivo’s own tempo without one', () => {
    const at = tempoAt(two);
    assert.deepEqual([0, 720, 1440, 2160].map(at), [0, 1000, 2000, 2500]);
    assert.equal(tempoAt(mpmOf(''))(720), 600);
  });
});

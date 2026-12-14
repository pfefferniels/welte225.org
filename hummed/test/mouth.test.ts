// Where the mouth opens: stretches of loud dynamics, each closed again after its peak.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MOUTH, openings } from '../src/hummer/vocal-map.ts';

describe('the mouth', () => {
  const loud = (): number => MOUTH.from + MOUTH.span;

  it('closes after an opening that lasts to the end of the line, wherever the line ends', () => {
    // 6 s lies on the 50 ms steps the dynamics are read at, 6.34 s between them
    for (const end of [6, 6.34, 3.15, 12.3]) {
      const [o, ...more] = openings(loud, end, null);
      assert.ok(o, `no opening for a line ending at ${end} s`);
      assert.equal(more.length, 0);
      assert.ok(o.close > o.from && o.close <= end * 1000, `${end} s: closes at ${o.close} ms`);
    }
  });

  it('opens nowhere where the dynamics stay below its threshold', () => {
    assert.deepEqual(
      openings(() => MOUTH.from - 1, 6, null),
      [],
    );
  });
});

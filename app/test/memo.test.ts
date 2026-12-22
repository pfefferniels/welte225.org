// Values made once (shared/memo.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lazy, memo } from '../src/shared/memo.ts';

describe('a value made once', () => {
  it('is made for each key when first asked for, and kept, undefined too', () => {
    const asked: string[] = [];
    const lengthOf = memo((key: string) => {
      asked.push(key);
      return key === '' ? undefined : key.length;
    });
    assert.deepEqual([], asked);
    assert.deepEqual(['ab', '', 'ab', ''].map(lengthOf), [2, undefined, 2, undefined]);
    assert.deepEqual(asked, ['ab', '']);
  });
  it('is asked for again where making it failed', () => {
    let tries = 0;
    const second = lazy(() => {
      if (++tries === 1) throw new Error('not yet');
      return tries;
    });
    assert.throws(second);
    assert.deepEqual([second(), second()], [2, 2]);
  });
});

// What is in sight of the roll's notes around the line while the piece plays from it, where the
// level it is played at takes their place (described/notes.ts: `lightOf`): the level around the
// line, the roll's own notes in the passage of a remark that is lit.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lightOf, type Lit } from '../src/described/notes.ts';
import type { RollNote } from '../src/described/types.ts';

/** A note of the roll as far as what is in sight of it goes: its id and where the MPM renders it. */
const note = (id: string, ms: number): RollNote =>
  ({ id, mpm: { ms, msEnd: ms + 200, velocity: 60 } }) as unknown as RollNote;

describe('the notes around the line', () => {
  const head = 10_000;
  const near = note('near', head + 100);
  const far = note('far', head + 20_000);
  const held = note('held', head + 600);
  // a remark that is lit, its passage from just after the line on
  const lit: Lit = {
    own: [held],
    around: [],
    lit: 1,
    from: head + 500,
    to: head + 900,
    heard: [head + 400, head + 1000],
  };

  it('are the roll’s own where the piece is played as Grünfeld plays it', () => {
    const light = lightOf([], 0, 1, head, 1);
    assert.equal(light.note(near), 1);
    assert.equal(light.note(far), 0);
    assert.equal(light.level(head + 100, head + 300), 1);
    assert.equal(light.stretches.length, 1);
  });

  it('give way to the level the piece is played at, as far as it has taken their place', () => {
    const light = lightOf([], 0, 1, head, 1, 1);
    assert.equal(light.note(near), 0);
    assert.equal(light.level(near.mpm.ms, near.mpm.msEnd), 1);
    // its pedals stand where the roll's own stood
    assert.deepEqual(light.stretches, []);
    assert.ok(light.levelStretch && light.levelStretch.alpha === 1);
    const half = lightOf([], 0, 1, head, 1, 0.5);
    assert.equal(half.note(near), 0.5);
  });

  it('stay the roll’s own in the passage of a remark that is lit, which the level leaves to it', () => {
    const light = lightOf([lit], 0, 1, head, 1, 1);
    assert.equal(light.note(held), 1);
    assert.equal(light.level(head + 600, head + 800), 0);
    assert.equal(light.level(head + 100, head + 300), 1);
    // a remark about the whole piece holds all of it
    const whole = lightOf([], 1, 1, head, 1, 1);
    assert.equal(whole.level(head + 100, head + 300), 0);
    assert.equal(whole.note(near), 1);
  });

  it('are none of them there when the piece does not play from the line, or after the ideas', () => {
    assert.equal(lightOf([], 0, 0, head, 1, 1).level(head, head + 200), 0);
    assert.equal(lightOf([], 0, 0, head, 1, 1).levelStretch, null);
    assert.equal(lightOf([], 0, 1, head, 0, 1).level(head, head + 200), 0);
  });
});

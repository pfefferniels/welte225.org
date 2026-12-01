// The notes visible around the line while the piece plays from it (described/notes.ts `lightOf`),
// where the level it is played at replaces the roll's own notes except in a lit remark's passage.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lightOf, type Lit } from '../src/described/notes.ts';
import type { RollNote } from '../src/described/types.ts';

/** A roll note as far as `lightOf` reads it. */
const note = (id: string, ms: number): RollNote =>
  ({ id, mpm: { ms, msEnd: ms + 200, velocity: 60 } }) as unknown as RollNote;

describe('the notes around the line', () => {
  const head = 10_000;
  const near = note('near', head + 100);
  const far = note('far', head + 20_000);
  const held = note('held', head + 600);
  // a lit remark whose passage starts just after the line
  const lit: Lit = {
    own: [held],
    around: [],
    lit: 1,
    from: head + 500,
    to: head + 900,
    heard: [head + 400, head + 1000],
  };

  it('are the roll’s own at Grünfeld’s playing', () => {
    const light = lightOf([], 0, 1, head, 1);
    assert.equal(light.note(near), 1);
    assert.equal(light.note(far), 0);
    assert.equal(light.level(head + 100, head + 300), 1);
    assert.equal(light.stretches.length, 1);
  });

  it('give way to the level the piece is played at, as far as it has replaced them', () => {
    const light = lightOf([], 0, 1, head, 1, 1);
    assert.equal(light.note(near), 0);
    assert.equal(light.level(near.mpm.ms, near.mpm.msEnd), 1);
    // its pedals replace the roll's own
    assert.deepEqual(light.stretches, []);
    assert.equal(light.levelStretch?.alpha, 1);
    const half = lightOf([], 0, 1, head, 1, 0.5);
    assert.equal(half.note(near), 0.5);
  });

  it('stay the roll’s own in a lit remark’s passage', () => {
    const light = lightOf([lit], 0, 1, head, 1, 1);
    assert.equal(light.note(held), 1);
    assert.equal(light.level(head + 600, head + 800), 0);
    assert.equal(light.level(head + 100, head + 300), 1);
    const whole = lightOf([], 1, 1, head, 1, 1);
    assert.equal(whole.level(head + 100, head + 300), 0);
    assert.equal(whole.note(near), 1);
  });

  it('are none when the piece does not play from the line, or past the ideas', () => {
    assert.equal(lightOf([], 0, 0, head, 1, 1).level(head, head + 200), 0);
    assert.equal(lightOf([], 0, 0, head, 1, 1).levelStretch, null);
    assert.equal(lightOf([], 0, 1, head, 0, 1).level(head, head + 200), 0);
  });
});

describe('the roll’s notes unlit, on the way from the ideas', () => {
  const head = 10_000;
  const near = note('near', head + 100);
  const far = note('far', head + 20_000);
  const held = note('held', head + 600);
  const chosen = (lit: number, kept: number): Lit => ({
    own: [held],
    around: [],
    lit: lit * kept,
    from: head + 500,
    to: head + 900,
    heard: [head + 400, head + 1000],
    kept,
  });

  it('show everywhere as much as the fader has them, the lit ones over them', () => {
    const light = lightOf([chosen(1, 1)], 0, 0, head, 0.8, 0, 0.5);
    assert.equal(light.note(far), 0.4);
    assert.equal(light.at(head + 20_000), 0.4);
    assert.ok(Math.abs(light.note(held) - 0.8) < 1e-12);
    // not their pedals: those come with the corrections
    assert.equal(light.rest, 0);
    assert.equal(lightOf([], 0, 0, head, 1).note(far), 0);
  });

  it('stay as they are, for the notes a stop keeps, whatever share of them the fader shows', () => {
    for (const share of [1, 0.4, 0]) {
      const light = lightOf([chosen(1, 1)], 0, 0, head, share, 0, 0.5);
      assert.deepEqual([light.unfaded(far), light.unfaded(held)], [0.5, 1]);
      assert.equal(light.note(far), share * 0.5);
    }
  });

  it('give way to a level where it takes their place: around the line, and in the chosen idea’s passage', () => {
    const playing = lightOf([], 0, 1, head, 1, 1, 0.5);
    assert.equal(playing.note(near), 0);
    assert.equal(playing.note(far), 0.5);
    const shown = lightOf([chosen(1, 0)], 0, 0, head, 1, 0, 0.5);
    assert.equal(shown.note(held), 0);
    assert.equal(shown.at(head + 450), 0);
    assert.equal(shown.note(far), 0.5);
    // half way there, half of them
    assert.equal(lightOf([chosen(1, 0.5)], 0, 0, head, 1, 0, 0.5).note(note('beside', head + 450)), 0.25);
  });
});

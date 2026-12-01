// A shift heard (described/audition.ts): its stretch's two versions as the sampled grand plays them.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { versionsOf } from '../src/described/audition.ts';
import type { Struck } from '../src/described/base.ts';
import type { Press } from '../src/described/piece.ts';
import type { HeldNote } from '../src/shared/piano.ts';

/** Three notes, the first and the last shifted by −6: struck 1 s, 1.5 s and 2 s into the roll. */
const struck: Struck[] = [
  { pitch: 60, ms: 1000, msEnd: 1500, before: 30, after: 24 },
  { pitch: 64, ms: 1500, msEnd: 1600, before: 28, after: 28 },
  { pitch: 67, ms: 2000, msEnd: 2500, before: 30, after: 24 },
];
const round = (notes: readonly HeldNote[]): number[][] =>
  notes.map(({ on, duration, pitch, velocity }) => [
    Math.round(on * 1000),
    Math.round(duration * 1000),
    pitch,
    velocity,
  ]);
const sustain = (ms: number, msEnd: number): Press => ({ kind: 'sustain', ms, msEnd });

describe('a shift heard', () => {
  it('plays its stretch from its first note, as long as each was held, without the shift and with it', () => {
    const { before, after, length } = versionsOf(struck, []);
    // the shortest a sampled note sounds is 0.3 s
    assert.deepEqual(round(before), [
      [0, 500, 60, 30],
      [500, 300, 64, 28],
      [1000, 500, 67, 30],
    ]);
    assert.deepEqual(round(after), [
      [0, 500, 60, 24],
      [500, 300, 64, 28],
      [1000, 500, 67, 24],
    ]);
    assert.equal(Math.round(length * 1000), 1500);
  });
  it('holds a note let go under the sustain pedal until the pedal lifts', () => {
    const { before, after, length } = versionsOf(struck, [sustain(1200, 1800)]);
    assert.deepEqual(
      round(before).map(([on, duration]) => [on, duration]),
      [
        [0, 800],
        [500, 300],
        [1000, 500],
      ],
    );
    assert.deepEqual(
      round(after).map(([on, duration]) => [on, duration]),
      round(before).map(([on, duration]) => [on, duration]),
    );
    assert.equal(Math.round(length * 1000), 1500);
  });
  it('holds from the start a pedal pressed before the stretch, and rings on past it one still down', () => {
    const { before, length } = versionsOf(struck, [sustain(500, 4000)]);
    // to the last release and 0.6 s beyond
    assert.deepEqual(
      round(before).map(([on, duration]) => [on, duration]),
      [
        [0, 2100],
        [500, 1600],
        [1000, 1100],
      ],
    );
    assert.equal(Math.round(length * 1000), 2100);
  });
  it('leaves out a pedal pressed after the stretch, and the soft pedal, which the sampled grand has not', () => {
    const plain = round(versionsOf(struck, []).before);
    assert.deepEqual(round(versionsOf(struck, [sustain(3000, 3500)]).before), plain);
    assert.deepEqual(round(versionsOf(struck, [{ kind: 'soft', ms: 0, msEnd: 5000 }]).before), plain);
  });
});

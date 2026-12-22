// The MPM at a shape (worker/levels.ts). Another tempo is in mix.test.ts, the exaggeration in emphasis.test.ts.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  exaggerated,
  factorsOf,
  governedBy,
  pianoFactors,
  voiceFactors,
  withSubNoteDynamics,
} from '../src/worker/levels.ts';
import { loadScore } from '../tools/node-support.ts';
import { ofKind } from './mpm.ts';

const { mpm } = loadScore();

describe('the factors of an exaggeration', () => {
  it('leave out the dimensions left as they are', () => {
    assert.deepEqual(
      factorsOf((dimension) => (dimension === 'tempo' ? 2 : 1)),
      { tempo: 2 },
    );
    assert.deepEqual(pianoFactors(1), {});
    assert.deepEqual(voiceFactors(1, 1), {});
  });
  it('take the voice in time with the piano, and otherwise as far as it is told', () => {
    const { tempo, rubato, dynamics } = voiceFactors(1.5, 1.2);
    assert.deepEqual([tempo, rubato, dynamics], [1.5, 1.5, 1.2]);
  });
});

describe('the MPM at a shape', () => {
  it('is itself without a factor', () => {
    assert.equal(exaggerated(mpm, {}), mpm);
  });
  it('has its dynamics within notes, and nothing else changed', () => {
    const made = withSubNoteDynamics(mpm);
    assert.ok(ofKind(made, 'dynamics').every(({ subNoteDynamics }) => subNoteDynamics === true));
    assert.deepEqual(ofKind(made, 'tempo'), ofKind(mpm, 'tempo'));
  });
  it('is governed by an instruction in its dimensions, by a definition’s part in none', () => {
    assert.deepEqual(governedBy(mpm, ['tempo_2160']), ['tempo', 'tempoShape']);
    assert.equal(governedBy(mpm, ['accentuation_new-pattern_0']), null);
  });
});

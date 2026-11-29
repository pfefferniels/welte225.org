// Where a pitch sits among the staff positions, and the key read off the notes.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { nameOf, signatureOf, spell, stepOf, type Spelled } from '../src/described/staff.ts';

const note = (letter: Spelled['letter'], pitch: number, alter = 0): Spelled => ({ letter, alter, pitch });

describe('a staff position', () => {
  it('is 28 for middle C, and even on every line', () => {
    assert.equal(stepOf(note('c', 60)), 28);
    // the treble staff's lines: E4 G4 B4 D5 F5
    assert.deepEqual(
      [note('e', 64), note('g', 67), note('b', 71), note('d', 74), note('f', 77)].map(stepOf),
      [30, 32, 34, 36, 38],
    );
    // the bass staff's: G2 B2 D3 F3 A3
    assert.deepEqual(
      [note('g', 43), note('b', 47), note('d', 50), note('f', 53), note('a', 57)].map(stepOf),
      [18, 20, 22, 24, 26],
    );
  });
  it('goes on through the octaves without a break: seven positions to each', () => {
    for (let pitch = 24; pitch <= 96; pitch += 12) {
      assert.equal(stepOf(note('c', pitch + 12)) - stepOf(note('c', pitch)), 7);
      assert.equal(stepOf(note('c', pitch + 12)) - stepOf(note('b', pitch + 11)), 1);
    }
    // the B under middle C and the D over it are its neighbours, as any two letters are
    assert.deepEqual([note('b', 59), note('c', 60), note('d', 62)].map(stepOf), [27, 28, 29]);
  });
  it('goes by the letter, not the key: an altered note stays on its letter’s place', () => {
    assert.equal(stepOf(note('b', 70, -1)), stepOf(note('b', 71)));
    assert.equal(stepOf(note('c', 61, 1)), 28);
    // C flat is the key of B, written a step above it; B sharp the key of C, a step below
    assert.equal(stepOf(note('c', 59, -1)), 28);
    assert.equal(stepOf(note('b', 60, 1)), 27);
    assert.equal(stepOf(note('f', 66, 1)) - stepOf(note('g', 66, -1)), -1);
  });
});

describe('the key signature', () => {
  it('is read off the notes: the accidental most notes of a letter carry', () => {
    const f = signatureOf([
      note('b', 70, -1),
      note('b', 58, -1),
      note('b', 71),
      note('f', 65),
      note('c', 61, 1),
      note('c', 60),
      note('c', 72),
    ]);
    assert.deepEqual([...f], [['b', -1]]);
    assert.equal(signatureOf([note('b', 70, -1), note('b', 71), note('b', 71)]).size, 0);
  });
  it('spells a key the score does not: flat in a flat key, sharp in a sharp one', () => {
    assert.deepEqual(spell(70, new Map([['b', -1]] as const)), { letter: 'b', alter: -1, pitch: 70 });
    assert.deepEqual(spell(70, new Map([['f', 1]] as const)), { letter: 'a', alter: 1, pitch: 70 });
    assert.deepEqual(spell(65, new Map([['b', -1]] as const)), { letter: 'f', alter: 0, pitch: 65 });
  });
});

describe('a pitch’s name', () => {
  it('has its octave from the letter', () => {
    assert.equal(nameOf(note('c', 60)), 'C4');
    assert.equal(nameOf(note('b', 70, -1)), 'B♭4');
    assert.equal(nameOf(note('c', 59, -1)), 'C♭4');
    assert.equal(nameOf(note('f', 54, 1)), 'F♯3');
  });
});

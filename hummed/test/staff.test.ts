// Staff positions, spelling and the key signature (page/staff.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { nameOf, signatureOf, spell, spellerOf, stepOf, writes, type Spelled } from '../src/page/staff.ts';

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
  it('runs through the octaves without a break, seven to each', () => {
    for (let pitch = 24; pitch <= 96; pitch += 12) {
      assert.equal(stepOf(note('c', pitch + 12)) - stepOf(note('c', pitch)), 7);
      assert.equal(stepOf(note('c', pitch + 12)) - stepOf(note('b', pitch + 11)), 1);
    }
    assert.deepEqual([note('b', 59), note('c', 60), note('d', 62)].map(stepOf), [27, 28, 29]);
  });
  it('follows the letter, not the key', () => {
    assert.equal(stepOf(note('b', 70, -1)), stepOf(note('b', 71)));
    assert.equal(stepOf(note('c', 61, 1)), 28);
    // C flat sounds B but is written a step above it; B sharp sounds C, a step below
    assert.equal(stepOf(note('c', 59, -1)), 28);
    assert.equal(stepOf(note('b', 60, 1)), 27);
    assert.equal(stepOf(note('f', 66, 1)) - stepOf(note('g', 66, -1)), -1);
  });
});

describe('the key signature', () => {
  it('is read off the notes: the one that leaves the fewest of them to be marked', () => {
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
  it('is one a score could have, though a minor key’s leading note is the commonest of its letter', () => {
    // D minor, its C sharps outnumbering its Cs: still one flat, and every C sharp marked
    const d = signatureOf([
      note('b', 70, -1),
      note('b', 58, -1),
      note('c', 61, 1),
      note('c', 73, 1),
      note('c', 49, 1),
      note('c', 60),
      note('d', 62),
    ]);
    assert.deepEqual([...d], [['b', -1]]);
    // E flats alone, no B at all: the flats come in their order, B flat first
    assert.deepEqual(
      [...signatureOf([note('e', 63, -1), note('e', 75, -1)])],
      [
        ['b', -1],
        ['e', -1],
      ],
    );
    // three sharps of an A major: F, C and G
    assert.deepEqual(
      [...signatureOf([note('f', 66, 1), note('c', 61, 1), note('g', 68, 1), note('a', 69)])],
      [
        ['f', 1],
        ['c', 1],
        ['g', 1],
      ],
    );
  });
  it('spells a black key flat in a flat key, sharp in a sharp one', () => {
    assert.deepEqual(spell(70, new Map([['b', -1]] as const)), { letter: 'b', alter: -1, pitch: 70 });
    assert.deepEqual(spell(70, new Map([['f', 1]] as const)), { letter: 'a', alter: 1, pitch: 70 });
    assert.deepEqual(spell(65, new Map([['b', -1]] as const)), { letter: 'f', alter: 0, pitch: 65 });
  });
});

describe('a key the score does not spell', () => {
  const f = new Map([['b', -1]] as const);
  const spelled = spellerOf(
    [
      { ...note('c', 61, 1), ms: 10_000 },
      { ...note('b', 70, -1), ms: 10_500 },
      // a spelling that sounds another key is not taken
      { ...note('g', 68, 2), ms: 10_000 },
      { ...note('a', 69), ms: 10_000 },
    ],
    f,
  );
  it('is written as the score writes that key nearest it, in any octave', () => {
    assert.deepEqual(spelled(61, 11_000), note('c', 61, 1));
    assert.deepEqual(spelled(49, 9_000), note('c', 49, 1));
    assert.deepEqual(spelled(58, 10_400), note('b', 58, -1));
  });
  it('and in the key where the score has it nowhere near', () => {
    assert.deepEqual(spelled(61, 20_000), note('d', 61, -1));
    assert.deepEqual(spelled(56, 10_000), note('a', 56, -1));
  });
  it('a spelling writes a key only where its letter and alteration sound it', () => {
    assert.ok(writes(note('c', 61, 1)));
    assert.ok(writes(note('b', 60, 1)));
    assert.ok(writes(note('c', 59, -1)));
    assert.ok(!writes(note('g', 68, 2)));
    assert.ok(!writes(note('c', 61)));
  });
});

describe('a pitch name', () => {
  it('takes its octave from the letter', () => {
    assert.equal(nameOf(note('c', 60)), 'C4');
    assert.equal(nameOf(note('b', 70, -1)), 'B♭4');
    assert.equal(nameOf(note('c', 59, -1)), 'C♭4');
    assert.equal(nameOf(note('f', 54, 1)), 'F♯3');
  });
});

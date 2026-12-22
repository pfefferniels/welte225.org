// What a score says, and scores made of it (shared/score.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { MsmRecord } from 'espressivo';
import { msmFrom } from '../src/shared/documents.ts';
import { restruck, scoreNotes, timeSignaturesOf, withNotes } from '../src/shared/score.ts';

const msmOf = (score: string, globalMaps = '', partMaps = ''): MsmRecord =>
  msmFrom(
    `<msm title="t" pulsesPerQuarter="720"><global><header/><dated>${globalMaps}</dated></global>
       <part name="p" number="1" midi.channel="0" midi.port="0"><header/><dated>${partMaps}<score>${score}</score></dated></part></msm>`,
  );
const small = msmOf(
  `<note date="0" duration="720" midi.pitch="70" pitchname="b" accidentals="-1" xml:id="a"/>
   <rest date="720" duration="720"/>
   <note date="1440" duration="360" midi.pitch="60"/>
   <note date="1440" midi.pitch="64" xml:id="lengthless"/>`,
);

describe('a score’s notes', () => {
  it('are its notes with a date, a length and a pitch, spelled where it says how', () => {
    assert.deepEqual(scoreNotes(small), [
      { id: 'a', date: 0, duration: 720, pitch: 70, spelling: { letter: 'b', alter: -1 } },
      { id: '', date: 1440, duration: 360, pitch: 60, spelling: null },
    ]);
  });
  it('can be left out, its rests staying', () => {
    const left = withNotes(small, ({ id }) => id !== 'a');
    assert.deepEqual(
      scoreNotes(left).map(({ date }) => date),
      [1440],
    );
    const entries = left.parts[0].dated?.maps.flatMap((map) => map.entries) ?? [];
    assert.ok(entries.some(({ localName }) => localName === 'rest'));
  });
  it('can be struck again, by date and from the lowest up', () => {
    const struck = restruck(small, (note) =>
      note.id === 'a'
        ? [
            { ...note, duration: 360 },
            { ...note, id: 'b', date: 1440, pitch: 50 },
          ]
        : [note],
    );
    assert.deepEqual(
      scoreNotes(struck).map(({ id, date, duration, pitch }) => [id, date, duration, pitch]),
      [
        ['a', 0, 360, 70],
        ['b', 1440, 720, 50],
        ['', 1440, 360, 60],
      ],
    );
    assert.equal(scoreNotes(small).length, 2);
  });
});

describe('a score’s time signatures', () => {
  const map = (...signatures: readonly (readonly [number, number, number])[]): string =>
    `<timeSignatureMap>${signatures
      .map(([date, n, d]) => `<timeSignature date="${date}" numerator="${n}" denominator="${d}"/>`)
      .join('')}</timeSignatureMap>`;

  it('are the global ones, else a part’s, by date', () => {
    const waltz = { date: 0, numerator: 3, denominator: 4 };
    assert.deepEqual(timeSignaturesOf(msmOf('', map([0, 3, 4]), map([0, 4, 4]))), [waltz]);
    assert.deepEqual(timeSignaturesOf(msmOf('', '', map([0, 3, 4]))), [waltz]);
    assert.deepEqual(
      timeSignaturesOf(msmOf('', map([0, 1, 4], [720, 4, 4]))).map(({ date }) => date),
      [0, 720],
    );
  });
  it('are none where it says none, or nonsense', () => {
    assert.deepEqual(timeSignaturesOf(small), []);
    assert.deepEqual(timeSignaturesOf(msmOf('', map([0, 4, 0]))), []);
  });
});

// The transcription read as a roll (../src/shared/transcription.ts), as the front page reads it, with
// the reconstruction's choices of take and its velocity corrections.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  chooserOf,
  readChosen,
  readRoll,
  wholeTake,
  withCorrections,
  type Correction,
  type Roll,
} from '../src/shared/transcription.ts';
import { loadScore, ROOT } from '../tools/node-support.ts';

const file = (name: string): string => readFileSync(join(ROOT, '../mpm', name), 'utf8');
const mei = file('transcription.mei');
const { msm } = loadScore();
const work = JSON.parse(file('work.json')) as { provenance: Correction[] };

describe('roll', () => {
  // the take the whole piece is read from, R4
  const roll = readRoll(mei, msm, `#${wholeTake(work.provenance) ?? ''}`);
  const chosen = readChosen(mei, msm, work.provenance);

  it('aligns the recorded notes with the score', () => {
    assert.equal(roll.notes.length, 450);
    assert.equal(roll.notes[0].onset, 0);
    assert.equal(roll.notes[0].date, 0);
    assert.ok(roll.notes.every((n) => n.end > n.onset && n.velocity > 0));
  });

  it('has an upbeat and 32 bars', () => {
    assert.equal(roll.bars[0].number, 0);
    assert.equal(roll.bars[0].length, 720);
    assert.equal(roll.bars.at(-1)?.number, 32);
    assert.equal(roll.bars.find((b) => b.number === 2)?.date, 3600);
  });

  it('takes a note’s velocity or its timing from another take where a choice of it does', () => {
    assert.equal(wholeTake(work.provenance), 'take-c9050e75-97a8-4862-9533-0f4b1439802b');
    const of = (r: Roll, id: string) => r.notes.find((n) => n.id === id);
    // R1.1's velocity of a named note, and of the notes of a stretch
    assert.deepEqual([of(roll, 'n1nv0ztz')?.velocity, of(chosen, 'n1nv0ztz')?.velocity], [41, 53]);
    assert.deepEqual([of(roll, 'n162mama')?.velocity, of(chosen, 'n162mama')?.velocity], [42, 75]);
    // R1.1's onset and length of a note, R4's velocity
    const [own, taken] = [of(roll, 'n1w4q0p7'), of(chosen, 'n1w4q0p7')];
    assert.deepEqual([own?.onset, own?.velocity], [90.397, 35]);
    assert.deepEqual([taken?.onset, taken?.end, taken?.velocity], [90.514, 91.098, 35]);
    // the other notes stay as R4 reads them
    assert.equal(chosen.notes.length, roll.notes.length);
    assert.equal(chosen.notes.filter((n) => JSON.stringify(n) !== JSON.stringify(of(roll, n.id))).length, 48);
  });

  it('lets the narrowest choice decide each aspect, the first of them where several reach a note', () => {
    const [a, b] = ['take-a', 'take-b'];
    const choose = chooserOf([
      { name: 'MakeChoice', options: { prefer: `#${a}` } },
      { name: 'MakeChoice', options: { scope: 'global', from: 0, to: 100, prefer: `#${b}` } },
      {
        name: 'MakeChoice',
        options: { scope: 'global', noteIDs: ['x'], prefer: `#${a}`, aspect: 'velocity' },
      },
      {
        name: 'MakeChoice',
        options: { scope: 'global', noteIDs: ['x', 'y'], prefer: `#${b}`, aspect: 'velocity' },
      },
    ]);
    const both = (): boolean => true;
    assert.deepEqual(choose({ id: 'x', date: 50 }, both), { velocity: a, timing: b });
    assert.deepEqual(choose({ id: 'y', date: 50 }, both), { velocity: b, timing: b });
    assert.deepEqual(choose({ id: 'z', date: 50 }, both), { velocity: b, timing: b });
    assert.deepEqual(choose({ id: 'z', date: 101 }, both), { velocity: a, timing: a });
    // a take that does not play the note is passed over
    assert.deepEqual(
      choose({ id: 'z', date: 50 }, (take) => take === a),
      { velocity: a, timing: a },
    );
    // a grace note, which the score gives no date, by the choice of the whole piece alone
    assert.deepEqual(choose({ id: 'g', date: null }, both), { velocity: a, timing: a });
    // a choice of the timing alone leaves the velocity to the choice of the whole piece
    const timing = chooserOf([
      { name: 'MakeChoice', options: { prefer: `#${a}` } },
      { name: 'MakeChoice', options: { scope: 'global', noteIDs: ['x'], prefer: `#${b}`, aspect: 'timing' } },
    ]);
    assert.deepEqual(timing({ id: 'x', date: 0 }, both), { velocity: a, timing: b });
    // and where no choice says, the note is as loud as the take of its timing has it
    assert.deepEqual(chooserOf([])({ id: 'x', date: 0 }, both), { velocity: null, timing: null });
  });

  it("applies the reconstruction's velocity corrections", () => {
    const corrected = withCorrections(chosen, work.provenance);
    const at = (r: Roll, date: number): number => r.chords.find((c) => c.date === date)?.velocity ?? NaN;
    // the published MPM's dynamics begin at these values (mpm/performance.mpm)
    assert.equal(at(corrected, 0), 41);
    assert.equal(at(corrected, 2520), 36);
    // a spread chord counts as its loudest note: 41, 35 and 75 as R1.1 reads them
    assert.equal(at(roll, 4320), 42);
    assert.equal(at(corrected, 4320), 75);
    // the four notes at 1440 taken down by five steps
    assert.equal(at(corrected, 1440), 30);
    for (const [date, volume] of [
      [0, 41],
      [2520, 36],
      [4320, 75],
    ])
      assert.ok(file('performance.mpm').includes(`<dynamics date="${date}" volume="${volume}"`));
  });

  it('maps before it shifts, whatever the order of the calls', () => {
    const points: [number, number][] = [
      [35, 20],
      [54, 46],
    ];
    const first = roll.notes[0];
    const shift: Correction = {
      name: 'Modify',
      options: { scope: 'global', aspect: 'velocity', change: -6, noteIDs: [first.id] },
    };
    const expansion: Correction = {
      name: 'Modify',
      options: { scope: 'global', aspect: 'velocity', points },
    };
    const velocityOf = (calls: Correction[]): number => withCorrections(roll, calls).notes[0].velocity;
    const mapped = 20 + ((first.velocity - 35) * 26) / 19;

    assert.ok(Math.abs(velocityOf([expansion, shift]) - (mapped - 6)) < 1e-9);
    assert.ok(Math.abs(velocityOf([shift, expansion]) - (mapped - 6)) < 1e-9);
  });

  it('shifts every note without a selection, and none for pedal corrections', () => {
    const all: Correction = {
      name: 'Modify',
      options: { scope: 'global', aspect: 'velocity', change: -2 },
    };
    const presses: Correction = {
      name: 'Modify',
      options: { scope: 'global', aspect: 'velocity', change: -2, pedalIDs: ['p'] },
    };
    const recorded = roll.notes.map((n) => n.velocity);

    assert.deepEqual(
      withCorrections(roll, [all]).notes.map((n) => n.velocity),
      recorded.map((v) => v - 2),
    );
    assert.deepEqual(
      withCorrections(roll, [presses]).notes.map((n) => n.velocity),
      recorded,
    );
  });
});

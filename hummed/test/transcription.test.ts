// The transcription read as a roll (../src/shared/transcription.ts), as the front page reads it, with
// the reconstruction's velocity corrections.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { readRoll, withCorrections, type Correction, type Roll } from '../src/shared/transcription.ts';
import { ROOT } from '../tools/node-support.ts';

function loadRoll(): Roll {
  const file = (name: string): string => readFileSync(join(ROOT, '../mpm', name), 'utf8');
  const work = JSON.parse(file('work.json')) as {
    provenance: { name: string; options: { prefer?: string; aspect?: string } }[];
  };
  // the take the notes are read from: not one only the velocity or the pedalling is taken from
  const prefer = work.provenance.find(
    (p) => p.name === 'MakeChoice' && p.options.aspect !== 'velocity' && p.options.aspect !== 'pedalling',
  )?.options.prefer;
  return readRoll(file('transcription.mei'), file('score.msm'), prefer);
}

describe('roll', () => {
  const roll = loadRoll();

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

  it("applies the reconstruction's velocity corrections", () => {
    const work = JSON.parse(readFileSync(join(ROOT, '../mpm/work.json'), 'utf8')) as {
      provenance: Correction[];
    };
    const corrected = withCorrections(roll, work.provenance);
    const at = (r: Roll, date: number): number => r.chords.find((c) => c.date === date)?.velocity ?? NaN;
    // the published MPM's dynamics begin at these values (mpm/performance.mpm)
    assert.equal(at(roll, 0), 41);
    assert.ok(Math.abs(at(corrected, 0) - 28.2105) < 1e-3);
    assert.ok(Math.abs(at(corrected, 2520) - 21.3684) < 1e-3);
    // a spread chord counts as its loudest note: 35, 35 and 42 as recorded
    assert.ok(Math.abs(at(corrected, 4320) - 29.5789) < 1e-3);
    // the four notes at 1440, mapped and then taken down by six steps
    assert.ok(Math.abs(at(corrected, 1440) - 14) < 1e-9);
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

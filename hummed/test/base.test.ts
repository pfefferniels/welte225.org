// The described page's two stops after the piece: what the roll gave as the reconstruction
// corrects it, and the takes' readings of each note, made of the page's roll and the layers under
// it (src/described/base.ts); and what the page says there (base-said.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { assemble } from '../src/described/assemble.ts';
import {
  correctedNote,
  correctionsIdle,
  named,
  readingsIdle,
  readNote,
  symbolIri,
  takeNames,
} from '../src/described/base-said.ts';
import { baseOf, correctionsSaid, readingsSaid } from '../src/described/base.ts';
import { mapped } from '../src/described/layers/corrections.ts';
import { layersOf } from '../src/described/layers/layers.ts';
import { rollsFrom } from '../src/described/layers/read.ts';
import type { LayerNote } from '../src/described/layers/types.ts';
import type { DescribeStep } from '../src/described/remarks.ts';
import { ROOT } from '../tools/node-support.ts';

const file = (path: string): string => readFileSync(join(ROOT, '..', path), 'utf8');
const msm = file('mpm/score.msm');
const mei = file('mpm/transcription.mei');
const work = JSON.parse(file('mpm/work.json')) as { provenance: { id: string; name: string }[] };
const described = assemble({
  msm,
  mei,
  mpm: file('mpm/performance.mpm'),
  work,
  remarks: JSON.parse(file('described/remarks.json')) as { provenance: DescribeStep[] },
});
const { roll } = described;
const layers = layersOf({ msm, mei, work });
const base = baseOf(roll, layers, described.laid.dateAt);
const layerOf = new Map(layers.notes.map((note) => [note.id, note]));
const layerAt = (id: string): LayerNote => {
  const found = layerOf.get(id);
  assert.ok(found);
  return found;
};
const preferred = layers.takes.findIndex((take) => take.preferred);
const names = takeNames(layers, rollsFrom(JSON.parse(file('described/rolls.json'))));

describe('what the roll gave, corrected', () => {
  it('is every note of the roll where the page has it played, as long and as loud', () => {
    const { notes } = base.corrected.level;
    assert.equal(notes.length, roll.notes.length);
    const byId = new Map(roll.notes.map((note) => [note.id, note]));
    for (const laid of notes) {
      const note = byId.get(laid.key);
      assert.ok(note);
      assert.equal(laid.sounded, note.played);
      assert.equal(laid.hand, note.part === 1 ? 1 : 2);
      assert.equal(laid.staff, note.staff);
    }
    for (let i = 1; i < notes.length; i++)
      assert.ok(notes[i].sounded.velocity <= notes[i - 1].sounded.velocity);
  });
  it('is the preferred take’s reading on the page’s clock, at the loudness the corrections leave', () => {
    const zero = layers.takes[preferred].zero;
    for (const note of roll.notes) {
      const layer = layerOf.get(note.id);
      const reading = layer?.readings[preferred];
      assert.ok(layer?.velocity && reading);
      assert.ok(Math.abs(reading.ms - zero - note.played.ms) < 1e-6);
      assert.ok(Math.abs(reading.ms + reading.duration - zero - note.played.msEnd) < 1e-6);
      assert.ok(Math.abs(layer.velocity.corrected - note.played.velocity) < 1e-3);
    }
  });
  it('marks a note that a shift changed with the loudness it was read at, on the mapping’s scale', () => {
    const { read } = base.corrected;
    assert.equal(read.size, correctionsSaid(layers).shifted);
    assert.ok(read.size > 0 && read.size < roll.notes.length);
    const [mapping] = layers.corrections.mappings;
    for (const [id, was] of read) {
      const layer = layerOf.get(id);
      assert.ok(layer?.velocity);
      assert.ok(Math.abs(was - mapped(mapping.points, layer.velocity.read)) < 1e-3);
      assert.ok(Math.abs(was - layer.velocity.corrected) > 1e-6);
      assert.ok(layers.corrections.shifts.some(({ call }) => layer.calls.includes(call)));
    }
  });
  it('has the grace notes as the take plays them, on the scale of the others', () => {
    const { graces } = base.corrected;
    assert.equal(graces.length, roll.graces.length);
    const [mapping] = layers.corrections.mappings;
    for (const { grace, date, sounded } of graces) {
      const reading = layerOf.get(grace.id)?.readings[preferred];
      assert.ok(reading);
      assert.ok(Math.abs(sounded.ms - grace.ms) < 1e-6);
      assert.ok(Math.abs(sounded.msEnd - sounded.ms - reading.duration) < 1e-6);
      assert.ok(Math.abs(sounded.velocity - mapped(mapping.points, reading.velocity)) < 1e-9);
      // its place in the score is where the roll's clock has the time it is played at
      assert.ok(Math.abs(roll.msAt(date) - grace.ms) < 200);
    }
  });
  it('has the pedals as the preferred take presses them', () => {
    const { presses } = base.corrected;
    assert.equal(presses, base.readings.presses[preferred]);
    assert.equal(presses.length, layers.takes[preferred].presses.length);
    for (const press of presses) assert.ok(press.msEnd > press.ms && press.ms > -5000);
  });
});

describe('the takes’ readings', () => {
  it('has every note a take plays once, with a reading for each take, and the rest as not played', () => {
    const { notes, unplayed, takes } = base.readings;
    const said = readingsSaid(layers);
    assert.equal(notes.length, said.played);
    assert.equal(unplayed.length, said.unplayed);
    assert.equal(notes.length + unplayed.length, layers.notes.length);
    assert.equal(new Set(notes.map(({ id }) => id)).size, notes.length);
    assert.deepEqual(
      takes.map((take) => take.preferred),
      layers.takes.map((take) => take.preferred),
    );
    for (const note of notes) {
      assert.equal(note.readings.length, takes.length);
      assert.ok(note.readings[note.base]);
    }
    assert.equal(notes.filter(({ note }) => note).length, roll.notes.length);
    assert.equal(notes.filter(({ note }) => !note).length, roll.graces.length);
    assert.equal(unplayed.filter(({ double }) => double !== null).length, said.doubles);
  });
  it('puts each take’s reading on the page’s clock, which begins with the take’s first note', () => {
    for (const note of base.readings.notes) {
      const layer = layerOf.get(note.id);
      assert.ok(layer);
      note.readings.forEach((read, take) => {
        const reading = layer.readings[take];
        assert.equal(read === null, reading === null);
        if (!read || !reading) return;
        assert.equal(read.ms, reading.ms - layers.takes[take].zero);
        assert.equal(read.msEnd - read.ms, reading.duration);
        assert.equal(read.velocity, reading.velocity);
      });
      // the reading taken is where the roll's own note is drawn
      const taken = note.readings[note.base];
      assert.ok(taken && Math.abs(taken.ms - note.gave.ms) < 1e-6);
      assert.ok(Math.abs(taken.msEnd - note.gave.msEnd) < 1e-6);
    }
    // the takes read the same paper: nowhere are two readings of a note far apart
    const apart = base.readings.notes.flatMap(({ readings: [a, b] }) =>
      a && b ? [Math.abs(a.ms - b.ms)] : [],
    );
    assert.ok(apart.length > 400 && Math.max(...apart) < 400);
  });
  it('writes a note no take plays where the score has it, on the staff of its double', () => {
    for (const { written, date, ms, double } of base.readings.unplayed) {
      assert.equal(ms, roll.msAt(date));
      if (double === null) continue;
      const twin = roll.notes.find((note) => note.id === double);
      assert.ok(twin);
      assert.equal(written.pitch, twin.pitch);
      assert.equal(written.staff, twin.staff);
    }
  });
});

describe('what is said at the two stops', () => {
  const bars = described.roll.bars;
  it('counts the corrections and the readings as the layers have them', () => {
    assert.deepEqual(correctionsSaid(layers), {
      mappings: [
        {
          call: layers.corrections.mappings[0].call,
          points: [
            [35, 20],
            [54, 46],
          ],
        },
      ],
      shifts: 33,
      shifted: 83,
    });
    assert.deepEqual(readingsSaid(layers), {
      played: 463,
      agree: 175,
      differ: 288,
      in: { hole: 2, onset: 2, duration: 2, velocity: 287 },
      unplayed: 26,
      doubles: 18,
    });
  });
  it('names the takes by the versions they emulate, or by which is preferred', () => {
    assert.deepEqual(names, ['R4', 'r1']);
    assert.deepEqual(takeNames(layers, null), ['the preferred take', 'the other take']);
  });
  it('says what the corrections come to, with the mapping and the choice to open', () => {
    const said = correctionsIdle(layers);
    assert.match(said.where, /every loudness mapped \(35 → 20, 54 → 46\), 83 notes shifted in 33 places/);
    assert.deepEqual(
      said.buttons.map(({ label, href }) => [label, href]),
      [
        ['The mapping', `https://mpmdesk.welte225.org/#${layers.corrections.mappings[0].call}`],
        ['The choice of take', `https://mpmdesk.welte225.org/#${layers.corrections.choice?.call}`],
      ],
    );
  });
  it('says of a note what was done to it, each call to open', () => {
    const shifted = roll.notes.find((note) => base.corrected.read.has(note.id));
    const plain = roll.notes.find((note) => !base.corrected.read.has(note.id));
    assert.ok(shifted && plain);
    for (const note of [shifted, plain]) {
      const layer = layerOf.get(note.id);
      assert.ok(layer?.velocity);
      const said = correctedNote(named(note, bars), layer, layers, bars);
      assert.match(said.where, /^bar \d+.*, (right|left) hand: read at velocity \d+, mapped to [\d.]+, /);
      assert.equal(said.buttons.length, layer.calls.length);
      for (const { under, href, title } of said.buttons) {
        assert.equal(under, 'Corrections');
        assert.match(href, /^https:\/\/mpmdesk\.welte225\.org\/#[0-9a-f-]{36}$/);
        assert.match(title, /^https:\/\/welte225\.org\/mpm\/[0-9a-f]{8}: open in MPM Desk/);
      }
      assert.equal(said.buttons[0].label, 'Mapping 35 → 20, 54 → 46');
      assert.equal(said.tip.length, 3);
    }
    const layer = layerOf.get(shifted.id);
    assert.ok(layer?.velocity);
    const said = correctedNote(named(shifted, bars), layer, layers, bars);
    assert.match(said.where, /shifted by [−+][\d.]+ to [\d.]+\.$/);
    // a shift is named as the front page names it where the page has read the call, else alike
    assert.match(said.buttons[1].label, /^Velocity [−+]\d+$/);
    assert.match(said.buttons[1].title, /: open in MPM Desk · (bar \d+|the whole piece|\d+ notes? named)/);
    const asRead = correctedNote(named(shifted, bars), layer, layers, bars, () => 'Velocity −6');
    assert.equal(asRead.buttons[1].label, 'Velocity −6');
    assert.match(correctedNote(named(plain, bars), layerAt(plain.id), layers, bars).where, /not shifted\.$/);
  });
  it('says how far the takes agree, and of a note how each reads it, its hole to open', () => {
    const idle = readingsIdle(layers, names);
    assert.equal(
      idle.where,
      'R4 and r1 read 463 notes: 175 alike, 288 otherwise (loudness 287, hole 2, onset 2, length 2); 26 the roll does not play.',
    );
    assert.match(
      readingsIdle(layers, takeNames(layers, null)).where,
      /^The preferred take and the other take read /,
    );
    const differing = roll.notes.find((note) => layerOf.get(note.id)?.differs.includes('velocity'));
    const alike = roll.notes.find((note) => layerOf.get(note.id)?.choice === 'agree');
    const twoHoles = roll.notes.find((note) => layerOf.get(note.id)?.differs.includes('hole'));
    assert.ok(differing && alike && twoHoles);
    const said = readNote(named(differing, bars), layerAt(differing.id), names);
    assert.match(
      said.where,
      /R4 reads velocity \d+ \(taken\), r1 reads velocity \d+ \(set aside\)\. They differ in how loud/,
    );
    assert.deepEqual(
      said.tip.map(([name]) => name),
      ['R4', 'r1'],
    );
    const same = readNote(named(alike, bars), layerAt(alike.id), names);
    assert.match(same.where, /: R4 and r1 read it alike, velocity \d+, \d+ ms long\.$/);
    assert.deepEqual(same.tip[1], ['r1', 'the same']);
    assert.equal(readNote(named(alike, bars), layerAt(alike.id), names).buttons.length, 1);
    const holes = readNote(named(twoHoles, bars), layerAt(twoHoles.id), names).buttons;
    assert.deepEqual(
      holes.map(({ label }) => label),
      ['The hole R4 reads', 'The hole r1 reads'],
    );
    for (const { href } of holes) assert.match(href, /^https:\/\/welte225\.org\/symbol_[0-9a-f]{8}$/);
  });
  it('names a symbol as the site does: by the first eight of its id', () => {
    assert.equal(
      symbolIri('symbol_0d980541-1111-2222-3333-444444444444'),
      'https://welte225.org/symbol_0d980541',
    );
  });
});

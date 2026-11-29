// The stops after the ideas: the corrected roll and the takes' readings (described/base.ts), and
// their captions (base-said.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { assemble } from '../src/described/assemble.ts';
import {
  correctedNote,
  correctedShift,
  correctionsIdle,
  listed,
  named,
  readingsIdle,
  readNote,
  symbolIri,
  takeNames,
} from '../src/described/base-said.ts';
import {
  baseOf,
  correctionsSaid,
  hulledOf,
  innermost,
  readingsSaid,
  shiftedNotes,
  type Hulled,
} from '../src/described/base.ts';
import { mapped } from '../src/described/layers/corrections.ts';
import { layersOf } from '../src/described/layers/layers.ts';
import { rollsFrom } from '../src/described/layers/read.ts';
import type { LayerNote, Shift } from '../src/described/layers/types.ts';
import type { LevelNote } from '../src/described/levels.ts';
import type { DescribeStep } from '../src/described/remarks.ts';
import { nameOf } from '../src/described/staff.ts';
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
  remarks: JSON.parse(file('hummed/data/remarks.json')) as { provenance: DescribeStep[] },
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
const names = takeNames(layers, rollsFrom(JSON.parse(file('hummed/data/rolls.json'))));

describe('the corrected roll', () => {
  it('has every roll note as played, loudest first', () => {
    const { notes } = base.corrected.level;
    assert.equal(notes.length, roll.notes.length);
    const byId = new Map(roll.notes.map((note) => [note.id, note]));
    for (const laid of notes) {
      const note = byId.get(laid.key);
      assert.ok(note);
      assert.equal(laid.sounded, note.played);
      assert.equal(laid.hand, note.part === 1 ? 1 : 2);
      assert.equal(laid.step, note.step);
    }
    for (let i = 1; i < notes.length; i++)
      assert.ok(notes[i].sounded.velocity <= notes[i - 1].sounded.velocity);
  });
  it('is the preferred take’s reading on the page’s clock, at the corrected loudness', () => {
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
  it('keeps the mapped read loudness of each shifted note', () => {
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
  it('has a hull for each shift, round the notes it reaches', () => {
    const { shifts } = base.corrected;
    assert.equal(shifts.length, layers.corrections.shifts.length);
    const played = new Set(roll.notes.map((note) => note.id));
    for (const { shift, notes } of shifts) {
      assert.ok(layers.corrections.shifts.includes(shift));
      assert.deepEqual(
        notes.map((note) => note.key),
        shift.notes.filter((id) => played.has(id)),
      );
      assert.ok(notes.every((note) => base.corrected.level.notes.includes(note)));
    }
    // together they hold every note a shift changed, and nothing else
    assert.deepEqual(
      new Set(shifts.flatMap(({ notes }) => notes.map((note) => note.key))),
      new Set(base.corrected.read.keys()),
    );
  });
  it('leaves out a shift that reaches none of the notes drawn', () => {
    const note = (key: string): LevelNote => ({
      key,
      id: key,
      date: 0,
      letter: 'c',
      alter: 0,
      pitch: 60,
      step: 28,
      hand: 1,
      sounded: { ms: 0, msEnd: 100, velocity: 40 },
    });
    const laid = new Map(['a', 'b', 'c'].map((key) => [key, note(key)]));
    const shift = (call: string, notes: string[]): Shift => ({
      call,
      change: -2,
      reach: { kind: 'named', ids: notes },
      notes,
    });
    const hulls = hulledOf([shift('one', ['c', 'x', 'a']), shift('none', ['x', 'y'])], laid);
    assert.deepEqual(
      hulls.map(({ shift: { call }, notes }) => [call, notes.map(({ key }) => key)]),
      [['one', ['c', 'a']]],
    );
  });
  it('speaks of a note in several hulls with the innermost', () => {
    const { shifts } = base.corrected;
    const within = shifts.find(({ notes }, k) =>
      shifts.some((other, j) => j !== k && notes.every((note) => other.notes.includes(note))),
    );
    assert.ok(within);
    const around = shifts.filter(({ notes }) => notes.includes(within.notes[0]));
    assert.ok(around.length > 1);
    assert.equal(innermost(shifts, within.notes[0].key), within);
    const unshifted = roll.notes.find((note) => !base.corrected.read.has(note.id));
    assert.ok(unshifted);
    assert.equal(innermost(shifts, unshifted.id), null);
  });
  it('gives each note of a hull its velocity as read, mapped and corrected', () => {
    const { shifts } = base.corrected;
    const all = layers.corrections.shifts;
    let besides = 0;
    for (const hull of shifts) {
      const numbers = shiftedNotes(hull, layerOf, all);
      assert.equal(numbers.length, hull.notes.length);
      for (const { note, read, mapped: was, corrected, besides: more } of numbers) {
        const layer = layerAt(note.key);
        assert.deepEqual(
          [read, was, corrected],
          [layer.velocity?.read, layer.velocity?.mapped, layer.velocity?.corrected],
        );
        assert.ok(Math.abs(corrected - note.sounded.velocity) < 1e-3);
        assert.ok(Math.abs(corrected - Math.max(0, was + hull.shift.change + more)) < 1e-6);
        const others = all.filter(({ call, notes }) => call !== hull.shift.call && notes.includes(note.key));
        assert.equal(
          more,
          others.reduce((sum, { change }) => sum + change, 0),
        );
        if (more !== 0) besides++;
      }
    }
    assert.ok(besides > 0);
  });
  it('has the grace notes as the preferred take plays them, mapped like the others', () => {
    const { graces } = base.corrected;
    assert.equal(graces.length, roll.graces.length);
    const [mapping] = layers.corrections.mappings;
    for (const { grace, date, sounded } of graces) {
      const reading = layerOf.get(grace.id)?.readings[preferred];
      assert.ok(reading);
      assert.ok(Math.abs(sounded.ms - grace.ms) < 1e-6);
      assert.ok(Math.abs(sounded.msEnd - sounded.ms - reading.duration) < 1e-6);
      assert.ok(Math.abs(sounded.velocity - mapped(mapping.points, reading.velocity)) < 1e-9);
      assert.ok(Math.abs(roll.msAt(date) - grace.ms) < 200);
    }
  });
  it('has the preferred take’s pedal presses', () => {
    const { presses } = base.corrected;
    assert.equal(presses, base.readings.presses[preferred]);
    assert.equal(presses.length, layers.takes[preferred].presses.length);
    for (const press of presses) assert.ok(press.msEnd > press.ms && press.ms > -5000);
  });
});

describe('the takes’ readings', () => {
  it('has each played note once with a reading per take, and the rest as unplayed', () => {
    const { notes, unplayed, takes, preferred: first } = base.readings;
    const said = readingsSaid(layers);
    assert.equal(notes.length, said.played);
    assert.equal(unplayed.length, said.unplayed);
    assert.equal(notes.length + unplayed.length, layers.notes.length);
    assert.equal(new Set(notes.map(({ id }) => id)).size, notes.length);
    assert.equal(takes, layers.takes.length);
    assert.equal(first, preferred);
    for (const note of notes) {
      assert.equal(note.readings.length, takes);
      assert.ok(note.readings[note.base]);
    }
    assert.equal(notes.filter(({ note }) => note).length, roll.notes.length);
    assert.equal(notes.filter(({ note }) => !note).length, roll.graces.length);
    assert.equal(unplayed.filter(({ double }) => double !== null).length, said.doubles);
  });
  it('puts each reading on the page’s clock, from the take’s first note', () => {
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
      // the reading taken is where the roll's note is drawn
      const taken = note.readings[note.base];
      assert.ok(taken && Math.abs(taken.ms - note.gave.ms) < 1e-6);
      assert.ok(Math.abs(taken.msEnd - note.gave.msEnd) < 1e-6);
    }
    // the takes read the same paper: no two readings of a note are far apart
    const apart = base.readings.notes.flatMap(({ readings: [a, b] }) =>
      a && b ? [Math.abs(a.ms - b.ms)] : [],
    );
    assert.ok(apart.length > 400 && Math.max(...apart) < 400);
  });
  it('writes an unplayed note at its score date, spelled as its double', () => {
    for (const { written, date, ms, double } of base.readings.unplayed) {
      assert.equal(ms, roll.msAt(date));
      if (double === null) continue;
      const twin = roll.notes.find((note) => note.id === double);
      assert.ok(twin);
      assert.equal(written.pitch, twin.pitch);
      assert.equal(written.step, twin.step);
    }
  });
});

describe('the captions', () => {
  const bars = described.roll.bars;
  it('count the corrections and the readings', () => {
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
  it('name the takes by the versions they emulate, or by preference', () => {
    assert.deepEqual(names, ['R4', 'r1']);
    assert.deepEqual(takeNames(layers, null), ['the preferred take', 'the other take']);
  });
  it('sum up the corrections, linking the mapping and the choice of take', () => {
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
  it('say what was done to a note, linking each call', () => {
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
    // a shift is named as its instruction is where the call was read, else alike
    assert.match(said.buttons[1].label, /^Velocity [−+]\d+$/);
    assert.match(said.buttons[1].title, /: open in MPM Desk · (bar \d+|the whole piece|\d+ notes? named)/);
    const asRead = correctedNote(named(shifted, bars), layer, layers, bars, () => 'Velocity −6');
    assert.equal(asRead.buttons[1].label, 'Velocity −6');
    assert.match(correctedNote(named(plain, bars), layerAt(plain.id), layers, bars).where, /not shifted\.$/);
  });
  it('say what a shift did, linking its call, and list its notes around the one pointed at', () => {
    const hullOf = (which: (hull: Hulled) => boolean): Hulled => {
      const hull = base.corrected.shifts.find(which);
      assert.ok(hull);
      return hull;
    };
    const alone = ({ shift, notes }: Hulled): boolean =>
      notes.length === 1 && layerAt(notes[0].key).calls.filter((call) => call !== shift.call).length === 1;
    const one = hullOf(alone);
    const single = correctedShift(one.shift, shiftedNotes(one, layerOf, layers.corrections.shifts), bars);
    assert.match(single.said, /^Velocity −\d+$/);
    assert.match(single.at ?? '', /^1 note · bar \d+(, beat [\d.]+)?$/);
    assert.match(single.where, /^1 note at bar \d+(, beat [\d.]+)?: shifted by −\d+ after the mapping\.$/);
    assert.deepEqual(
      single.buttons.map(({ under, label, href }) => [under, label, href]),
      [['Corrections', single.said, `https://mpmdesk.welte225.org/#${one.shift.call}`]],
    );
    const [note] = one.notes;
    const layer = layerAt(note.key);
    assert.deepEqual(single.tip, [
      ['velocity', 'read → mapped → corrected'],
      [
        nameOf(note),
        `${layer.velocity?.read} → ${Math.round((layer.velocity?.mapped ?? 0) * 10) / 10} → ${Math.round((layer.velocity?.corrected ?? 0) * 10) / 10}`,
      ],
    ]);

    // the most notes: listed around the one pointed at, the rest counted
    const many = hullOf(({ notes }) => notes.length > 12);
    const numbers = shiftedNotes(many, layerOf, layers.corrections.shifts);
    const middle = many.notes[10];
    const twice = hullOf((hull) => hull.notes.length === 1 && !alone(hull));
    assert.match(
      correctedShift(twice.shift, shiftedNotes(twice, layerOf, layers.corrections.shifts), bars).where,
      /: shifted by −\d+ after the mapping and by another shift\.$/,
    );
    const said = correctedShift(many.shift, numbers, bars, () => 'As read', middle.key);
    assert.equal(said.said, 'As read');
    assert.match(
      said.where,
      new RegExp(`^${many.notes.length} notes from bar \\d+.* to bar \\d+.*: shifted by`),
    );
    assert.match(said.where, /, 1 of them by another shift too\.$/);
    const { from, to } = listed(many.notes.length, 10);
    assert.deepEqual(said.tip.at(1), ['', `… ${from} before`]);
    assert.deepEqual(said.tip.at(-1), ['', `… ${many.notes.length - to} more`]);
    assert.equal(said.tip.length, 1 + 1 + (to - from) + 1);
    const marked = said.tip.filter(([, text]) => text.endsWith('◂'));
    assert.equal(marked.length, 1);
    assert.equal(marked[0][0], nameOf(middle));
  });
  it('list at most so many rows, around the one pointed at', () => {
    assert.deepEqual(listed(5, 3, 8), { from: 0, to: 5 });
    assert.deepEqual(listed(19, -1, 8), { from: 0, to: 8 });
    assert.deepEqual(listed(19, 10, 8), { from: 6, to: 14 });
    assert.deepEqual(listed(19, 1, 8), { from: 0, to: 8 });
    assert.deepEqual(listed(19, 18, 8), { from: 11, to: 19 });
  });
  it('say how far the takes agree, and how each reads a note, linking its hole', () => {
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
  it('name a symbol by the first eight characters of its id', () => {
    assert.equal(
      symbolIri('symbol_0d980541-1111-2222-3333-444444444444'),
      'https://welte225.org/symbol_0d980541',
    );
  });
});

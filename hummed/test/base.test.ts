// The stops after the ideas: the dynamics and the takes' readings (described/base.ts), what is heard
// of a shift, and their captions (base-said.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { assemble } from '../src/described/assemble.ts';
import {
  correctedNote,
  correctedShift,
  correctionsIdle,
  hearing,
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
  heardOf,
  hulledOf,
  innermost,
  readingsSaid,
  shiftedNotes,
  ticksOf,
  windowsOf,
  type Hulled,
} from '../src/described/base.ts';
import { velocityScale } from '../src/described/geometry.ts';
import { mapped, unmapped } from '../src/described/layers/corrections.ts';
import { layersOf } from '../src/described/layers/layers.ts';
import { rollsFrom } from '../src/described/layers/read.ts';
import type { LayerNote, Shift } from '../src/described/layers/types.ts';
import type { LevelNote } from '../src/described/levels.ts';
import { readRemarks, type DescribeStep, type Remark } from '../src/described/remarks.ts';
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
  corrections: JSON.parse(file('hummed/data/corrections.json')) as { provenance: DescribeStep[] },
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
/** A note for made-up cases: middle C, in the left hand where its key says so, struck at its date. */
const levelNote = (key: string, date: number): LevelNote => ({
  key,
  id: key,
  date,
  letter: 'c',
  alter: 0,
  pitch: 60,
  step: 28,
  hand: key.startsWith('l') ? 2 : 1,
  sounded: { ms: date, msEnd: date + 100, velocity: 40 },
});
const shift = (call: string, notes: string[]): Shift => ({
  call,
  change: -2,
  reach: { kind: 'named', ids: notes },
  notes,
});

describe('the dynamics', () => {
  const { dynamics } = base;
  const shown = [...dynamics.notes.values()];
  const shifted = shown.filter((plotted) => plotted.shifted);

  it('draw the roll’s notes as the preferred take plays them, on the page’s clock, at the corrected loudness', () => {
    const zero = layers.takes[preferred].zero;
    for (const note of roll.notes) {
      const layer = layerOf.get(note.id);
      const reading = layer?.readings[preferred];
      assert.ok(layer?.velocity && reading);
      assert.ok(Math.abs(reading.ms - zero - note.played.ms) < 1e-6);
      assert.ok(Math.abs(reading.ms + reading.duration - zero - note.played.msEnd) < 1e-6);
      assert.ok(Math.abs(layer.velocity.corrected - note.played.velocity) < 1e-3);
    }
    const byId = new Map(roll.notes.map((note) => [note.id, note]));
    for (const { note: laid, mapped: was } of shown) {
      const note = byId.get(laid.key);
      assert.ok(note);
      assert.equal(laid.sounded, note.played);
      assert.equal(laid.hand, note.part === 1 ? 1 : 2);
      assert.equal(laid.step, note.step);
      assert.equal(was, layerAt(laid.key).velocity?.mapped);
    }
  });
  it('show every note a shift changed, where the mapping had it and where the shift put it', () => {
    const moved = shifted.filter(({ note, mapped: was }) => Math.abs(was - note.sounded.velocity) > 1e-6);
    assert.equal(moved.length, correctionsSaid(layers).shifted);
    assert.equal(shifted.length, moved.length);
    const [mapping] = layers.corrections.mappings;
    for (const { note, mapped: was } of shifted) {
      const layer = layerAt(note.key);
      assert.ok(layer.velocity);
      assert.ok(Math.abs(was - mapped(mapping.points, layer.velocity.read)) < 1e-3);
      assert.ok(layers.corrections.shifts.some(({ call }) => layer.calls.includes(call)));
    }
  });
  it('show around each shift the notes struck in its stretch and the chords just before and after it, and nothing else', () => {
    const dates = [...new Set(roll.notes.map(({ date }) => date))].sort((a, b) => a - b);
    const keys = new Set(dynamics.notes.keys());
    for (const { notes } of dynamics.shifts) {
      const [first, last] = [Math.min(...notes.map((n) => n.date)), Math.max(...notes.map((n) => n.date))];
      const [before, after] = [
        dates.findLast((d) => d < first) ?? first,
        dates.find((d) => d > last) ?? last,
      ];
      const around = roll.notes.filter(({ date }) => date >= before && date <= after);
      assert.ok(around.every(({ id }) => keys.has(id)));
      // a shift's notes and those around them are drawn together
      const window = dynamics.windows.find((one) => one.some(({ note }) => note.key === notes[0].key));
      assert.ok(window);
      for (const { id } of around) assert.ok(window.some(({ note }) => note.key === id));
    }
    // far fewer than all, each once, the shifted ones among them
    assert.ok(shown.length > shifted.length && shown.length < roll.notes.length / 2);
    assert.equal(dynamics.windows.flat().length, dynamics.notes.size);
    for (const window of dynamics.windows)
      for (let k = 1; k < window.length; k++)
        assert.ok(window[k].note.sounded.ms >= window[k - 1].note.sounded.ms);
  });
  it('draw them on a scale of velocity that holds them, ticked as mapped and as read', () => {
    const { lo, hi, ticks } = dynamics.scale;
    const velocities = shown.flatMap(({ note, mapped: was }) => [note.sounded.velocity, was]);
    assert.deepEqual([lo, hi], [0, 50]);
    assert.ok(Math.min(...velocities) >= lo && Math.max(...velocities) <= hi);
    assert.deepEqual(
      ticks.map(({ velocity }) => velocity),
      [0, 10, 20, 30, 40, 50],
    );
    // what was read as each: the mapping (35 → 20, 54 → 46) undone
    assert.deepEqual(
      ticks.map(({ read }) => Math.round(read)),
      [20, 28, 35, 42, 50, 57],
    );
    const [mapping] = layers.corrections.mappings;
    for (const { velocity, read } of ticks)
      assert.ok(Math.abs(mapped(mapping.points, read) - velocity) < 1e-9);
  });
  it('have a hull for each shift, round the notes it reaches', () => {
    const { shifts } = dynamics;
    assert.equal(shifts.length, layers.corrections.shifts.length);
    const played = new Set(roll.notes.map((note) => note.id));
    for (const { shift, notes } of shifts) {
      assert.ok(layers.corrections.shifts.includes(shift));
      assert.deepEqual(
        notes.map((note) => note.key),
        shift.notes.filter((id) => played.has(id)),
      );
      assert.ok(notes.every((note) => dynamics.notes.get(note.key)?.note === note));
    }
    // together they hold every note a shift changed, and nothing else
    assert.deepEqual(
      new Set(shifts.flatMap(({ notes }) => notes.map((note) => note.key))),
      new Set(shifted.map(({ note }) => note.key)),
    );
  });
  it('leave out a shift that reaches none of the notes drawn', () => {
    const laid = new Map(['a', 'b', 'c'].map((key) => [key, levelNote(key, 0)]));
    const hulls = hulledOf([shift('one', ['c', 'x', 'a']), shift('none', ['x', 'y'])], laid);
    assert.deepEqual(
      hulls.map(({ shift: { call }, notes }) => [call, notes.map(({ key }) => key)]),
      [['one', ['c', 'a']]],
    );
  });
  it('draw a shift with the chords before and after it, and shifts that overlap as one', () => {
    // chords on every beat, two notes each; one shift on the third beat, two on the seventh and ninth
    const notes = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].flatMap((beat) =>
      ['l', 'r'].map((hand) => levelNote(`${hand}${beat}`, beat * 720)),
    );
    const laid = new Map(notes.map((note) => [note.key, note]));
    const hulls = hulledOf([shift('one', ['r3']), shift('two', ['r7']), shift('three', ['l9', 'r8'])], laid);
    assert.deepEqual(
      windowsOf(notes, hulls).map((window) => window.map(({ key }) => key)),
      [
        ['l2', 'r2', 'l3', 'r3', 'l4', 'r4'],
        ['l6', 'r6', 'l7', 'r7', 'l8', 'r8', 'l9', 'r9', 'l10', 'r10'],
      ],
    );
    // at the ends there is nothing before or after to draw
    assert.deepEqual(
      windowsOf(notes, hulledOf([shift('first', ['l0'])], laid)).map((window) =>
        window.map(({ key }) => key),
      ),
      [['l0', 'r0', 'l1', 'r1']],
    );
    assert.deepEqual(windowsOf(notes, []), []);
  });
  it('keep each shift’s own stretch: its notes and those from the chord before it to the chord after', () => {
    const dates = [...new Set(roll.notes.map(({ date }) => date))].sort((a, b) => a - b);
    assert.equal(dynamics.around.size, dynamics.shifts.length);
    for (const { shift, notes } of dynamics.shifts) {
      const around = dynamics.around.get(shift.call);
      assert.ok(around);
      const [first, last] = [Math.min(...notes.map((n) => n.date)), Math.max(...notes.map((n) => n.date))];
      const [before, after] = [
        dates.findLast((d) => d < first) ?? first,
        dates.find((d) => d > last) ?? last,
      ];
      assert.deepEqual(
        new Set(around.map(({ note }) => note.key)),
        new Set(roll.notes.filter(({ date }) => date >= before && date <= after).map(({ id }) => id)),
      );
      for (const one of around) assert.equal(dynamics.notes.get(one.note.key), one);
      for (let k = 1; k < around.length; k++)
        assert.ok(around[k].note.sounded.ms >= around[k - 1].note.sounded.ms);
    }
  });
  it('hear a shift’s stretch as the roll played it, its notes without the shift and with it', () => {
    const all = layers.corrections.shifts;
    for (const { shift } of dynamics.shifts) {
      const around = dynamics.around.get(shift.call) ?? [];
      const heard = heardOf(shift, around, layerOf, all);
      assert.equal(heard.length, around.length);
      heard.forEach((struck, k) => {
        const { note } = around[k];
        assert.deepEqual(
          [struck.pitch, struck.ms, struck.msEnd, struck.after],
          [note.pitch, note.sounded.ms, note.sounded.msEnd, note.sounded.velocity],
        );
        const layer = layerAt(note.key);
        if (!shift.notes.includes(note.key)) assert.equal(struck.before, struck.after);
        else {
          // as mapped, then every other shift that reaches it, in their order
          const others = all.filter(({ call }) => call !== shift.call && layer.calls.includes(call));
          const before = others.reduce(
            (velocity, { change }) => velocity + change,
            layer.velocity?.mapped ?? 0,
          );
          assert.ok(Math.abs(struck.before - before) < 1e-9);
          assert.ok(Math.abs(struck.after - Math.max(0, struck.before + shift.change)) < 1e-3);
        }
      });
    }
  });
  it('hear a note without one shift as the others still leave it, never below nothing', () => {
    const notes = [levelNote('r0', 0), levelNote('r1', 720)];
    const one = { ...shift('one', ['r0', 'r1']), change: -6 };
    const two = { ...shift('two', ['r1']), change: -40 };
    const layered = new Map(
      notes.map((note): [string, LayerNote] => [
        note.key,
        {
          ...layerAt(roll.notes[0].id),
          id: note.key,
          velocity: { read: 50, mapped: 34, corrected: note.key === 'r1' ? 0 : 28 },
          calls: note.key === 'r1' ? ['one', 'two'] : ['one'],
        },
      ]),
    );
    const plotted = notes.map((note) => ({ note, mapped: 34, shifted: true }));
    assert.deepEqual(
      heardOf(one, plotted, layered, [one, two]).map(({ before }) => before),
      [34, 0],
    );
    assert.deepEqual(
      heardOf(two, plotted, layered, [one, two]).map(({ before }) => before),
      [40, 28],
    );
  });
  it('speak of a note in several hulls with the innermost', () => {
    const { shifts } = dynamics;
    const within = shifts.find(({ notes }, k) =>
      shifts.some((other, j) => j !== k && notes.every((note) => other.notes.includes(note))),
    );
    assert.ok(within);
    const around = shifts.filter(({ notes }) => notes.includes(within.notes[0]));
    assert.ok(around.length > 1);
    assert.equal(innermost(shifts, within.notes[0].key), within);
    const unshifted = shown.find((plotted) => !plotted.shifted);
    assert.ok(unshifted);
    assert.equal(innermost(shifts, unshifted.note.key), null);
  });
  it('give each note of a hull its velocity as read, mapped and corrected', () => {
    const { shifts } = dynamics;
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
});

describe('a scale of velocity', () => {
  it('reaches from the tick below the softest to the tick above the loudest, in as fine steps as leave a few ticks', () => {
    assert.deepEqual(velocityScale([8, 46]), { lo: 0, hi: 50, ticks: [0, 10, 20, 30, 40, 50] });
    assert.deepEqual(velocityScale([22, 38]), { lo: 20, hi: 40, ticks: [20, 25, 30, 35, 40] });
    assert.deepEqual(velocityScale([30, 30]), { lo: 30, hi: 35, ticks: [30, 35] });
    assert.deepEqual(velocityScale([3, 127]).ticks, [0, 50, 100, 150]);
    assert.deepEqual(velocityScale([]).ticks, [0, 50, 100, 150]);
  });
  it('gives each tick the velocity read that the mappings take there', () => {
    const points = [
      [35, 20],
      [54, 46],
    ] as const;
    for (const value of [20, 35, 46, 54])
      assert.ok(Math.abs(mapped(points, unmapped(points, value)) - value) < 1e-9);
    assert.equal(unmapped(points, 20), 35);
    assert.equal(unmapped(points, 46), 54);
    assert.deepEqual(ticksOf([20, 46], [{ points }]), [
      { velocity: 20, read: 35 },
      { velocity: 46, read: 54 },
    ]);
    // two mappings undone the last first; none leaves the scale as it is
    const doubled = [
      [0, 0],
      [10, 20],
    ] as const;
    assert.deepEqual(ticksOf([40], [{ points: doubled }, { points }]), [
      { velocity: 40, read: unmapped(doubled, unmapped(points, 40)) },
    ]);
    assert.deepEqual(ticksOf([10], []), [{ velocity: 10, read: 10 }]);
  });
});

describe('the takes’ readings', () => {
  it('has the grace notes as the preferred take plays them, mapped like the others', () => {
    const graces = base.readings.notes.filter(({ note }) => !note);
    assert.equal(graces.length, roll.graces.length);
    const [mapping] = layers.corrections.mappings;
    for (const { id, date, gave } of graces) {
      const grace = roll.graces.find((one) => one.id === id);
      const reading = layerOf.get(id)?.readings[preferred];
      assert.ok(grace && reading);
      assert.ok(Math.abs(gave.ms - grace.ms) < 1e-6);
      assert.ok(Math.abs(gave.msEnd - gave.ms - reading.duration) < 1e-6);
      assert.ok(Math.abs(gave.velocity - mapped(mapping.points, reading.velocity)) < 1e-9);
      assert.ok(Math.abs(roll.msAt(date) - grace.ms) < 200);
    }
  });
  it('has each take’s pedal presses', () => {
    const { presses } = base.readings;
    assert.equal(presses.length, layers.takes.length);
    presses.forEach((pressed, take) => {
      assert.equal(pressed.length, layers.takes[take].presses.length);
      for (const press of pressed) assert.ok(press.msEnd > press.ms && press.ms > -5000);
    });
  });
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
  it('sum up the corrections, linking the mapping; the choice of take goes with the takes’ readings', () => {
    const said = correctionsIdle(layers);
    assert.match(said.where, /every loudness mapped \(35 → 20, 54 → 46\), 83 notes shifted in 33 places/);
    assert.deepEqual(
      said.buttons.map(({ label, href }) => [label, href]),
      [['The mapping', `https://mpmdesk.welte225.org/#${layers.corrections.mappings[0].call}`]],
    );
    assert.deepEqual(
      readingsIdle(layers, names).buttons.map(({ label, href }) => [label, href]),
      [['The choice of take', `https://mpmdesk.welte225.org/#${layers.corrections.choice?.call}`]],
    );
  });
  it('say what was done to a note, linking each call', () => {
    const shifted = roll.notes.find((note) => base.dynamics.notes.get(note.id)?.shifted);
    const plain = roll.notes.find((note) => base.dynamics.notes.get(note.id)?.shifted === false);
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
      const hull = base.dynamics.shifts.find(which);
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
    const said = correctedShift(many.shift, numbers, bars, { labelOf: () => 'As read', pointed: middle.key });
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
  it('head what is said of a correction with its text, a draft marked, the tip under the call’s label', () => {
    const { mappings, choice } = layers.corrections;
    const hull = base.dynamics.shifts[0];
    const step = (text: string, call: string, draft?: boolean): unknown => ({
      id: `t-${call}`,
      name: 'Describe',
      options: {
        text,
        about: { kind: 'piece', from: 0, to: 0, notes: [] },
        model: null,
        date: null,
        steps: [],
        calls: [call],
        ...(draft === undefined ? {} : { draft }),
      },
    });
    const texts = new Map<string, Remark>(
      readRemarks({
        provenance: [
          step('Neuskalierung: Erweiterung unterhalb der pp-Schwelle', mappings[0].call, true),
          step('R4 als letzte, dynamisch differenziertere Fassung', choice?.call ?? ''),
          step('Differenzierung unterhalb der pp-Schwelle', hull.shift.call, true),
        ],
      }).map((remark) => [remark.calls[0], remark]),
    );
    const textOf = (call: string): Remark | undefined => texts.get(call);

    const idle = correctionsIdle(layers, textOf);
    assert.deepEqual(
      [idle.said, idle.draft, idle.where],
      ['Neuskalierung: Erweiterung unterhalb der pp-Schwelle', true, correctionsIdle(layers).where],
    );
    assert.deepEqual([correctionsIdle(layers).said, correctionsIdle(layers).draft], ['', false]);
    const takes = readingsIdle(layers, names, textOf);
    assert.deepEqual([takes.said, takes.draft], ['R4 als letzte, dynamisch differenziertere Fassung', false]);

    const numbers = shiftedNotes(hull, layerOf, layers.corrections.shifts);
    const plain = correctedShift(hull.shift, numbers, bars);
    const told = correctedShift(hull.shift, numbers, bars, { textOf });
    assert.deepEqual([plain.said, plain.draft], [plain.head?.name, false]);
    assert.deepEqual(
      [told.said, told.draft, told.head, told.where, told.tip, told.buttons],
      ['Differenzierung unterhalb der pp-Schwelle', true, plain.head, plain.where, plain.tip, plain.buttons],
    );
    assert.match(told.head?.name ?? '', /^Velocity −\d+$/);
    // the corrections' texts the page reads: the mapping's, a draft
    assert.equal(described.corrections.get(mappings[0].call)?.draft, true);
  });
  it('say which version of a shift’s stretch is heard, in the tip and the panel', () => {
    const hull = base.dynamics.shifts[0];
    const said = correctedShift(hull.shift, shiftedNotes(hull, layerOf, layers.corrections.shifts), bars);
    const before = hearing(said, 'before');
    const after = hearing(said, 'after');
    assert.deepEqual(before.tip, [['playing', 'before: without the shift'], ...said.tip]);
    assert.deepEqual(after.tip[0], ['playing', 'after: with the shift']);
    assert.equal(before.where, `${said.where} Playing before: without the shift.`);
    assert.deepEqual([after.said, after.buttons], [said.said, said.buttons]);
  });
  it('name a symbol by the first eight characters of its id', () => {
    assert.equal(
      symbolIri('symbol_0d980541-1111-2222-3333-444444444444'),
      'https://welte225.org/symbol_0d980541',
    );
  });
});

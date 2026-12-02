// The stops after the ideas: the corrections and the takes' readings (page/base.ts), what is heard
// of a shift, and their captions (base-said.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { assemble } from '../src/page/assemble.ts';
import {
  baseIdle,
  correctedNote,
  correctedShift,
  correctionIdle,
  hearing,
  listed,
  named,
  readingsIdle,
  readNote,
  symbolIri,
  takeNames,
} from '../src/page/base-said.ts';
import {
  baseOf,
  basedPresses,
  callsOfSteps,
  correctionSaid,
  heardOf,
  hulledOf,
  innermost,
  readingsSaid,
  shiftedNotes,
  type BasedPress,
  type Hulled,
} from '../src/page/base.ts';
import { STEPS } from '../src/page/fader.ts';
import { mapped } from '../src/page/layers/corrections.ts';
import { layersOf } from '../src/page/layers/layers.ts';
import { rollsFrom } from '../src/page/layers/read.ts';
import type { LayerNote, Shift } from '../src/page/layers/types.ts';
import type { LevelNote } from '../src/page/levels.ts';
import { readRemarks, type DescribeStep, type Remark } from '../src/page/remarks.ts';
import { nameOf } from '../src/page/staff.ts';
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
const steps = callsOfSteps(STEPS, described.corrections);
const base = baseOf(roll, layers, described.laid.dateAt, steps);
const ALL = layers.corrections.shifts.map(({ call }) => call);
const layerOf = new Map(layers.notes.map((note) => [note.id, note]));
const layerAt = (id: string): LayerNote => {
  const found = layerOf.get(id);
  assert.ok(found);
  return found;
};
const preferred = layers.takes.findIndex((take) => take.preferred);
const names = takeNames(layers, rollsFrom(JSON.parse(file('hummed/data/rolls.json'))));
/** A note for made-up cases: middle C, struck at its date. */
const levelNote = (key: string, date: number): LevelNote => ({
  key,
  id: key,
  date,
  letter: 'c',
  alter: 0,
  pitch: 60,
  step: 28,
  harmonies: false,
  sounded: { ms: date, msEnd: date + 100, velocity: 40 },
});
const shift = (call: string, notes: string[]): Shift => ({
  call,
  change: -2,
  reach: { kind: 'named', ids: notes },
  notes,
});

describe('the corrections', () => {
  const { corrected } = base;
  const reached = new Set(corrected.shifts.flatMap(({ notes }) => notes.map(({ key }) => key)));

  it('are drawn on the roll’s notes as the preferred take plays them, on the page’s clock, at the corrected loudness', () => {
    const zero = layers.takes[preferred].zero;
    for (const note of roll.notes) {
      const layer = layerOf.get(note.id);
      const reading = layer?.readings[preferred];
      assert.ok(layer?.velocity && reading);
      assert.ok(Math.abs(reading.ms - zero - note.played.ms) < 1e-6);
      assert.ok(Math.abs(reading.ms + reading.duration - zero - note.played.msEnd) < 1e-6);
      assert.ok(Math.abs(layer.velocity.corrected - note.played.velocity) < 1e-3);
    }
    for (const read of base.readings.notes) {
      if (!read.note) continue;
      assert.equal(read.gave, read.note.played);
      assert.equal(read.readings[read.base]?.velocity, layerAt(read.id).velocity?.read);
    }
  });
  it('give each note its loudness as mapped, before any shift: the shifts’ notes’ louder than they are', () => {
    const [mapping] = layers.corrections.mappings;
    let shifted = 0;
    for (const read of base.readings.notes) {
      const taken = read.readings[read.base];
      assert.ok(taken);
      if (!read.note) {
        // a grace note no shift reaches: as loud as the mapping leaves it
        assert.equal(read.mapped, read.gave.velocity);
        continue;
      }
      const layer = layerAt(read.id);
      assert.equal(read.mapped, layer.velocity?.mapped);
      assert.ok(Math.abs(read.mapped - mapped(mapping.points, taken.velocity)) < 1e-3);
      const apart = Math.abs(read.mapped - read.gave.velocity) > 0.01;
      assert.equal(apart, reached.has(read.id), read.id);
      if (apart) {
        assert.ok(read.mapped > read.gave.velocity);
        shifted++;
      }
    }
    assert.equal(shifted, correctionSaid(layers, ALL).shifted);
  });
  it('are each made at a stop of its own: the mapping at the last, the shifts in groups, each as its text names them', () => {
    const { steps: made } = corrected;
    assert.equal(made.length, STEPS.length);
    // every mapping and every shift at one stop, as its step names it
    const at = (call: string): number[] =>
      steps.flatMap((calls, step) => (calls.includes(call) ? [step] : []));
    for (const { call } of [...layers.corrections.mappings, ...layers.corrections.shifts])
      assert.equal(at(call).length, 1, call);
    assert.deepEqual(
      made.map(({ mappings, shifts }) => [mappings.length, shifts.length]),
      [
        [0, 2],
        [0, 1],
        [0, 30],
        [1, 0],
      ],
    );
    made.forEach(({ shifts }, step) => {
      for (const { shift } of shifts) assert.ok(steps[step].includes(shift.call));
    });
    // each note's changes, each with its stop; made one after the other, they come to its loudness
    for (const read of base.readings.notes) {
      const its = corrected.changes.get(read.id) ?? [];
      for (const { call, step } of its) assert.deepEqual(at(call), [step]);
      const sum = its.reduce((total, { change }) => total + change, read.mapped);
      assert.ok(Math.abs(sum - read.gave.velocity) < 1e-3, read.id);
    }
  });
  it('name the mappings that reach every note', () => {
    assert.deepEqual(
      corrected.mappings,
      layers.corrections.mappings.filter(({ reach }) => reach.kind === 'piece'),
    );
    assert.equal(corrected.mappings.length, 1);
  });
  it('have a hull for each shift, round the notes it reaches', () => {
    const { shifts } = corrected;
    assert.equal(shifts.length, layers.corrections.shifts.length);
    const played = new Map(roll.notes.map((note) => [note.id, note]));
    for (const { shift, notes } of shifts) {
      assert.ok(layers.corrections.shifts.includes(shift));
      assert.deepEqual(
        notes.map((note) => note.key),
        shift.notes.filter((id) => played.has(id)),
      );
      for (const note of notes) assert.equal(note.sounded, played.get(note.key)?.played);
    }
  });
  it('leave out a shift that reaches none of the notes drawn', () => {
    const laid = new Map(['a', 'b', 'c'].map((key) => [key, levelNote(key, 0)]));
    const hulls = hulledOf([shift('one', ['c', 'x', 'a']), shift('none', ['x', 'y'])], laid);
    assert.deepEqual(
      hulls.map(({ shift: { call }, notes }) => [call, notes.map(({ key }) => key)]),
      [['one', ['c', 'a']]],
    );
  });
  it('keep each shift’s own stretch: its notes and those from the chord before it to the chord after', () => {
    const dates = [...new Set(roll.notes.map(({ date }) => date))].sort((a, b) => a - b);
    assert.equal(corrected.around.size, corrected.shifts.length);
    for (const { shift, notes } of corrected.shifts) {
      const around = corrected.around.get(shift.call);
      assert.ok(around);
      const [first, last] = [Math.min(...notes.map((n) => n.date)), Math.max(...notes.map((n) => n.date))];
      const [before, after] = [
        dates.findLast((d) => d < first) ?? first,
        dates.find((d) => d > last) ?? last,
      ];
      assert.deepEqual(
        new Set(around.map(({ key }) => key)),
        new Set(roll.notes.filter(({ date }) => date >= before && date <= after).map(({ id }) => id)),
      );
      for (let k = 1; k < around.length; k++) assert.ok(around[k].sounded.ms >= around[k - 1].sounded.ms);
    }
  });
  it('know how loud each note of a shift would be without it, as it is heard before the shift', () => {
    const all = layers.corrections.shifts;
    for (const { shift, notes } of corrected.shifts) {
      const without = corrected.without.get(shift.call);
      assert.ok(without);
      assert.deepEqual(
        [...without.keys()],
        notes.map(({ key }) => key),
      );
      const heard = heardOf(shift, corrected.around.get(shift.call) ?? [], layerOf, all);
      const around = corrected.around.get(shift.call) ?? [];
      heard.forEach((struck, k) => {
        if (without.has(around[k].key)) assert.equal(without.get(around[k].key), struck.before);
      });
      // each of its notes is heard
      for (const { key } of notes) assert.ok(around.some((note) => note.key === key));
    }
  });
  it('hear a shift’s stretch as the roll played it, its notes without the shift and with it', () => {
    const all = layers.corrections.shifts;
    for (const { shift } of corrected.shifts) {
      const around = corrected.around.get(shift.call) ?? [];
      const heard = heardOf(shift, around, layerOf, all);
      assert.equal(heard.length, around.length);
      heard.forEach((struck, k) => {
        const note = around[k];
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
    assert.deepEqual(
      heardOf(one, notes, layered, [one, two]).map(({ before }) => before),
      [34, 0],
    );
    assert.deepEqual(
      heardOf(two, notes, layered, [one, two]).map(({ before }) => before),
      [40, 28],
    );
  });
  it('speak of a note in several hulls with the innermost', () => {
    const { shifts } = corrected;
    const within = shifts.find(({ notes }, k) =>
      shifts.some((other, j) => j !== k && notes.every((note) => other.notes.includes(note))),
    );
    assert.ok(within);
    const around = shifts.filter(({ notes }) => notes.includes(within.notes[0]));
    assert.ok(around.length > 1);
    assert.equal(innermost(shifts, within.notes[0].key), within);
    const unshifted = roll.notes.find(({ id }) => !reached.has(id));
    assert.ok(unshifted);
    assert.equal(innermost(shifts, unshifted.id), null);
  });
  it('give each note of a hull its velocity as read, mapped and corrected', () => {
    const { shifts } = corrected;
    const all = layers.corrections.shifts;
    let besides = 0;
    for (const hull of shifts) {
      const numbers = shiftedNotes(hull, layerOf, all);
      assert.equal(numbers.length, hull.notes.length);
      for (const { note, read, mapped: was, corrected: now, besides: more } of numbers) {
        const layer = layerAt(note.key);
        assert.deepEqual(
          [read, was, now],
          [layer.velocity?.read, layer.velocity?.mapped, layer.velocity?.corrected],
        );
        assert.ok(Math.abs(now - note.sounded.velocity) < 1e-3);
        assert.ok(Math.abs(now - Math.max(0, was + hull.shift.change + more)) < 1e-6);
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
  it('has the base text’s pedals: R4’s, but for the una corda of bars 9 to 12, which is R1.1’s, its quick changes read as one lift', () => {
    const { presses, based, preferred } = base.readings;
    const other = 1 - preferred;
    const [choice] = layers.corrections.pedalling;
    assert.deepEqual([choice.from, choice.to, choice.pedals], [46800, 57960, ['soft']]);
    assert.equal(choice.take, layers.takes[other].id);
    assert.deepEqual(
      layers.corrections.pedals.map(({ pedal, kind }) => `${kind} ${pedal}`),
      ['redrawn soft-0', 'removed soft-48960', 'removed soft-49680'],
    );
    const of = (all: readonly BasedPress[], kind: string): BasedPress[] => all.filter((p) => p.kind === kind);
    // every sustain press as the preferred take reads it
    assert.deepEqual(of(based, 'sustain'), of(presses[preferred], 'sustain'));
    // the una corda: R1.1's, from the start to bar 12; let go at bar 9 and pressed twice more, which
    // is one lift, down until the e′ and up by the c″; then again from bar 10 on. None of R4's.
    const soft = of(based, 'soft');
    const [r4, r11] = [of(presses[preferred], 'soft'), of(presses[other], 'soft')];
    const [lift, again] = soft;
    assert.deepEqual(again, r11[3]);
    assert.ok(r4.every((press) => !soft.includes(press)));
    assert.equal(lift.ms, r11[0].ms);
    const travel = lift.travel ?? [];
    assert.deepEqual(
      travel.map(({ ms, position }) => [Math.round(ms), position]),
      [
        [Math.round(r11[0].ms), 1],
        [Math.round(r11[0].msEnd), 1],
        [Math.round(r11[1].ms), 0.67],
        [Math.round(r11[2].ms), 0.33],
        [Math.round(r11[2].msEnd), 0],
      ],
    );
    assert.equal(lift.msEnd, travel.at(-1)?.ms);
    assert.ok(!soft.includes(r11[1]) && !soft.includes(r11[2]));
    assert.equal(soft.filter(({ ms }) => ms < r11[4].ms).length, 2);
  });
  it('corrects a press by the name MPM Desk gives it: the first note any take strikes from where it goes down', () => {
    const reading = (ms: number) => ({ ms, duration: 100, velocity: 50, symbol: '' });
    const fixture = {
      takes: [
        { id: 'a', zero: 1000 },
        { id: 'b', zero: 1200 },
      ],
      // take b strikes the note of date 1440 at 1950 on its clock, before take a strikes 720
      notes: [
        { date: 0, readings: [reading(1000), reading(1200)] },
        { date: 720, readings: [reading(2000), reading(1700)] },
        { date: 1440, readings: [reading(3000), reading(1950)] },
      ],
      corrections: {
        pedalling: [],
        pedals: [
          { call: 'x', pedal: 'sustain-1440', kind: 'removed' },
          {
            call: 'y',
            pedal: 'soft-0',
            kind: 'redrawn',
            travel: [
              { ms: 0, position: 1 },
              { ms: 500, position: 0 },
            ],
          },
          {
            call: 'z',
            pedal: 'pedal-new',
            kind: 'added',
            type: 'sustain',
            onset: 3500,
            take: 'b',
            travel: [
              { ms: 0, position: 0.5 },
              { ms: 300, position: 0 },
            ],
          },
        ],
      },
    } as unknown as Parameters<typeof basedPresses>[0];
    const presses = [
      [
        // goes down at 1920 on take a's clock, before take a strikes 720 and take b 1440
        { kind: 'sustain' as const, ms: 920, msEnd: 1500 },
        { kind: 'soft' as const, ms: -100, msEnd: 2000 },
      ],
      [],
    ];
    assert.deepEqual(basedPresses(fixture, presses, 0), [
      {
        kind: 'soft',
        ms: -100,
        msEnd: 400,
        travel: [
          { ms: -100, position: 1 },
          { ms: 400, position: 0 },
        ],
      },
      {
        kind: 'sustain',
        ms: 2300,
        msEnd: 2600,
        travel: [
          { ms: 2300, position: 0.5 },
          { ms: 2600, position: 0 },
        ],
      },
    ]);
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
  it('count each correction and the readings', () => {
    assert.deepEqual(correctionSaid(layers, steps[3]), {
      mappings: [
        {
          call: layers.corrections.mappings[0].call,
          points: [
            [35, 20],
            [54, 46],
          ],
        },
      ],
      shifts: 0,
      shifted: 0,
      changes: [],
      from: null,
      to: null,
    });
    const [recording, parallel, belowPp] = steps.map((calls) => correctionSaid(layers, calls));
    assert.deepEqual(
      [recording, parallel, belowPp].map(({ shifts, shifted, changes }) => [shifts, shifted, changes]),
      [
        [2, 8, [-6]],
        [1, 1, [-4]],
        [30, 74, [-10, -6, -4, -2]],
      ],
    );
    assert.equal(correctionSaid(layers, ALL).shifted, 83);
    assert.deepEqual(readingsSaid(layers), {
      played: 463,
      agree: 174,
      differ: 289,
      in: { hole: 2, onset: 2, duration: 2, velocity: 288 },
      unplayed: 26,
      doubles: 18,
    });
  });
  it('name the takes by the versions they emulate, or by preference', () => {
    assert.deepEqual(names, ['R4', 'R1.1']);
    assert.deepEqual(takeNames(layers, null), ['the preferred take', 'the other take']);
  });
  it('sum up each correction, linking the mapping and a few shifts; the choice of take goes with the base text and the emulation', () => {
    const said = steps.map((calls, step) => correctionIdle(layers, calls, { bars, first: step === 0 }));
    assert.deepEqual(
      said.map(({ where }) => where),
      [
        '8 notes shifted in 2 places after the mapping, by −6 (bar 6, beat 3.5 to bar 7, beat 1.5). With it every modification is made: the roll as the performance is fitted to it.',
        '1 note shifted after the mapping, by −4 (bar 28, beat 3.5).',
        '74 notes shifted in 30 places after the mapping, by −2 to −10.',
        'Every loudness mapped (35 → 20, 54 → 46), before any shift.',
      ],
    );
    const link = (call: string): string => `https://mpmdesk.welte225.org/#${call}`;
    assert.deepEqual(
      said.map(({ buttons }) => buttons.map(({ label, href }) => [label, href])),
      [
        steps[0].map((call) => ['Velocity −6', link(call)]),
        steps[1].map((call) => ['Velocity −4', link(call)]),
        [],
        [['The mapping', link(layers.corrections.mappings[0].call)]],
      ],
    );
    const choice = [
      ['The choice of take', `https://mpmdesk.welte225.org/#${layers.corrections.choice?.call}`],
    ];
    for (const idle of [baseIdle, readingsIdle])
      assert.deepEqual(
        idle(layers, names).buttons.map(({ label, href }) => [label, href]),
        choice,
      );
  });
  it('say what the base text is: the roll as read, each note as the preferred take reads it', () => {
    assert.equal(
      baseIdle(layers, names).where,
      'The roll as it was read, before any modification: 463 notes as R4 reads them.',
    );
    assert.match(
      readingsIdle(layers, names).where,
      /^As emulated, R4 and R1\.1 read 463 notes: 174 alike, 289 otherwise /,
    );
  });
  it('say what was done to a note, linking each call', () => {
    const reached = new Set(base.corrected.shifts.flatMap(({ notes }) => notes.map(({ key }) => key)));
    const shifted = roll.notes.find((note) => reached.has(note.id));
    const plain = roll.notes.find((note) => !reached.has(note.id));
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
      'As emulated, R4 and R1.1 read 463 notes: 174 alike, 289 otherwise (loudness 288, hole 2, onset 2, length 2); 26 the roll does not play.',
    );
    assert.match(
      readingsIdle(layers, takeNames(layers, null)).where,
      /^As emulated, the preferred take and the other take read /,
    );
    const differing = roll.notes.find((note) => layerOf.get(note.id)?.differs.includes('velocity'));
    const alike = roll.notes.find((note) => layerOf.get(note.id)?.choice === 'agree');
    const twoHoles = roll.notes.find((note) => layerOf.get(note.id)?.differs.includes('hole'));
    assert.ok(differing && alike && twoHoles);
    const said = readNote(named(differing, bars), layerAt(differing.id), names);
    assert.match(
      said.where,
      /R4 reads velocity \d+ \(taken\), R1\.1 reads velocity \d+ \(set aside\)\. They differ in how loud/,
    );
    assert.deepEqual(
      said.tip.map(([name]) => name),
      ['R4', 'R1.1'],
    );
    const same = readNote(named(alike, bars), layerAt(alike.id), names);
    assert.match(same.where, /: R4 and R1\.1 read it alike, velocity \d+, \d+ ms long\.$/);
    assert.deepEqual(same.tip[1], ['R1.1', 'the same']);
    assert.equal(readNote(named(alike, bars), layerAt(alike.id), names).buttons.length, 1);
    const holes = readNote(named(twoHoles, bars), layerAt(twoHoles.id), names).buttons;
    assert.deepEqual(
      holes.map(({ label }) => label),
      ['The hole R4 reads', 'The hole R1.1 reads'],
    );
    for (const { href } of holes) assert.match(href, /^https:\/\/welte225\.org\/symbol_[0-9a-f]{8}$/);
  });
  it('head what is said of a correction with its text, a draft marked, the tip under the call’s label', () => {
    const { mappings, choice } = layers.corrections;
    const hull = base.corrected.shifts[0];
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

    const idle = correctionIdle(layers, steps[3], { textOf });
    assert.deepEqual(
      [idle.said, idle.draft, idle.where],
      ['Neuskalierung: Erweiterung unterhalb der pp-Schwelle', true, correctionIdle(layers, steps[3]).where],
    );
    assert.deepEqual(
      [correctionIdle(layers, steps[3]).said, correctionIdle(layers, steps[3]).draft],
      ['', false],
    );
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
    const hull = base.corrected.shifts[0];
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

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { DOMParser } from '@xmldom/xmldom';
import { CORRECTIONS, INSTRUCTION_KINDS, mpmDeskUrl, readInstructions } from '../src/shared/instructions.ts';
import { mpmElements } from '../src/shared/mpm.ts';
import { ROOT } from '../tools/node-support.ts';

const work = {
  provenance: [
    { id: 'choice', name: 'MakeChoice', options: { prefer: 'x' } },
    {
      id: 'tempo',
      name: 'InsertTempo',
      options: { bpm: 48.15, transitionTo: 61.15, beatLength: 0.25 },
      elements: ['tempo_720'],
      range: { from: 720, to: 1440 },
    },
    {
      id: 'up',
      name: 'InsertPedal',
      options: { pedal: 'sustain-0', direction: 'up', depth: 1 },
      range: { from: 2000, to: 2300 },
    },
    {
      id: 'down',
      name: 'InsertPedal',
      options: { pedal: 'sustain-0', direction: 'down', depth: 0.9 },
      range: { from: 100, to: 300 },
    },
    {
      id: 'spread',
      name: 'InsertTemporalSpread',
      options: { placement: 'before-beat', date: 720 },
      elements: ['ornament_720'],
      range: { from: 720, to: null },
    },
    {
      id: 'softer',
      name: 'Modify',
      options: { aspect: 'velocity', change: -6 },
      range: { from: 720, to: 720 },
    },
    {
      id: 'curve',
      name: 'InsertDynamics',
      options: {},
      elements: ['dynamics_0', 'dynamics_720'],
      range: { from: 0, to: 720 },
    },
  ],
};
const mpm = new DOMParser().parseFromString(
  `<mpm xmlns="http://www.cemfi.de/mpm/ns/1.0"><dynamicsMap>
     <dynamics date="0" volume="28.2" transition.to="26.8" xml:id="dynamics_0"/>
     <dynamics date="720" volume="26.8" transition.to="21.4" xml:id="dynamics_720"/>
   </dynamicsMap></mpm>`,
  'application/xml',
);

describe('the reconstruction’s instructions', () => {
  const elements = mpmElements(mpm);
  const list = readInstructions(work, (id) => elements.get(id));
  const of = (id: string) => {
    const found = list.find((instruction) => instruction.id === id);
    assert.ok(found, `${id} is listed`);
    return found;
  };

  it('are the calls that hold over a stretch of the score, in its order', () => {
    assert.deepEqual(
      list.map((instruction) => instruction.id),
      ['curve', 'down', 'tempo', 'spread', 'softer', 'up'],
    );
  });
  it('say what they wrote', () => {
    assert.deepEqual(
      [of('tempo'), of('curve'), of('softer'), of('spread'), of('down'), of('up')].map((i) => [
        i.kind,
        i.label,
      ]),
      [
        ['tempo', '48 → 61 bpm'],
        // to where its own curve arrives, not the next one, which starts where it ends
        ['dynamics', '28 → 27'],
        ['correction', 'Velocity −6'],
        ['spread', 'Spread before the beat'],
        ['pedal', 'Sustain down to 0.9'],
        ['pedal', 'Sustain up'],
      ],
    );
  });
  it('hold a pedal’s press for as long as the pedal is down', () => {
    assert.deepEqual([of('down').from, of('down').to], [100, 2000]);
    assert.deepEqual([of('up').from, of('up').to], [2000, 2300]);
  });
  it('are named by their options alone without the MPM', () => {
    assert.equal(readInstructions(work).find((i) => i.id === 'curve')?.label, 'Dynamics');
  });
  it('read nothing from what is no work file', () => {
    assert.deepEqual(readInstructions(null), []);
    assert.deepEqual(
      readInstructions({ provenance: [3, { id: 'x' }, { id: 'y', name: 'InsertTempo' }] }),
      [],
    );
  });
  it('open in MPM Desk at the call', () => {
    assert.equal(mpmDeskUrl('2aac2b1a-7be2'), 'https://mpmdesk.welte225.org/#2aac2b1a-7be2');
  });
  it('list the corrections of the source apart', () => {
    assert.ok(!INSTRUCTION_KINDS.map(([kind]) => kind as string).includes(CORRECTIONS[0]));
  });
});

describe('a press traced along its line', () => {
  const line = new DOMParser().parseFromString(
    `<mpm xmlns="http://www.cemfi.de/mpm/ns/1.0"><movementMap>
       <movement date="100" position="0" transition.to="0.85" controller="sustain" xml:id="sustain-0_down"/>
       <movement date="300" position="0.85" controller="sustain" xml:id="sustain-0_held"/>
       <movement date="2000" position="0.85" transition.to="0" controller="sustain" xml:id="sustain-0_up"/>
       <movement date="2300" position="0" controller="sustain" xml:id="sustain-0_rest"/>
     </movementMap></mpm>`,
    'application/xml',
  );
  const elements = mpmElements(line);
  const press = { from: 100, to: 2300 };
  const list = readInstructions(
    {
      provenance: [
        {
          id: 'redrawn',
          name: 'CorrectPedal',
          options: { pedal: 'sustain-0', travel: [] },
          range: press,
        },
        {
          id: 'added',
          name: 'CorrectPedal',
          options: { pedal: 'pedal-1', type: 'soft', onsetMs: 0, travel: [] },
          range: press,
        },
        {
          id: 'traced',
          name: 'InsertPedal',
          options: { pedal: 'sustain-0' },
          elements: ['sustain-0_down', 'sustain-0_held', 'sustain-0_up', 'sustain-0_rest'],
          range: press,
        },
      ],
    },
    (id) => elements.get(id),
  );
  const of = (id: string) => list.find((instruction) => instruction.id === id);

  it('holds over the whole press, as deep as the line goes', () => {
    assert.deepEqual([of('traced')?.kind, of('traced')?.label], ['pedal', 'Sustain down to 0.85']);
    assert.deepEqual([of('traced')?.from, of('traced')?.to], [100, 2300]);
  });
  it('is drawn by a correction of the source, a press redrawn or added', () => {
    assert.deepEqual(
      [of('redrawn'), of('added')].map((i) => [i?.kind, i?.label]),
      [
        ['correction', 'Sustain redrawn'],
        ['correction', 'Soft added'],
      ],
    );
  });
});

describe('a choice over a stretch', () => {
  const stretch = { from: 46800, to: 57960 };
  const label = (options: Record<string, unknown>) =>
    readInstructions({
      provenance: [{ id: 'choice', name: 'MakeChoice', options: { ...stretch, ...options }, range: stretch }],
    })[0]?.label;

  it('of one pedal’s pedalling, names the pedal', () => {
    assert.equal(label({ prefer: '#a', aspect: 'pedalling', pedals: ['soft'] }), 'Soft pedalling chosen');
    assert.equal(
      label({ timing: '#b', velocity: '#b', pedalling: '#a', pedals: ['soft'] }),
      'Soft pedalling chosen',
    );
  });
  it('of one aspect, names it', () => {
    assert.equal(label({ prefer: '#a', aspect: 'velocity' }), 'Velocity chosen');
    assert.equal(label({ prefer: '#a', aspect: 'timing' }), 'Timing chosen');
    assert.equal(
      label({ prefer: '#a', aspect: 'pedalling', pedals: ['sustain', 'soft'] }),
      'Pedalling chosen',
    );
  });
  it('of the reading, says so', () => {
    assert.equal(label({ prefer: '#a' }), 'Reading chosen');
  });
  it('of some notes, is one too; the choice of the whole piece is about no place', () => {
    const of = (options: Record<string, unknown>) =>
      readInstructions({
        provenance: [{ id: 'choice', name: 'MakeChoice', options, range: { from: 5760, to: 6120 } }],
      }).map(({ label }) => label);
    assert.deepEqual(of({ noteIDs: ['n1nv0ztz', 'n105patq'], prefer: '#a', aspect: 'velocity' }), [
      'Velocity chosen',
    ]);
    assert.deepEqual(of({ prefer: '#a' }), []);
  });
});

describe('the instructions of which one holds at a time', () => {
  const tempo = (id: string, from: number, to: number, bpm: number) => ({
    id,
    name: 'InsertTempo',
    options: { bpm },
    elements: [`tempo_${from}`],
    range: { from, to },
  });
  const rubato = (id: string, from: number) => ({
    id,
    name: 'InsertRubato',
    options: {},
    elements: [`rubato_${from}`],
    range: { from, to: from + 720 },
  });
  const list = readInstructions({
    provenance: [
      tempo('first', 0, 1440, 60),
      // fitted again: the MPM's tempo at 1440 is what the later call wrote
      tempo('fitted', 1440, 2880, 50),
      // reaching past where the next begins
      tempo('long', 2880, 5040, 70),
      tempo('next', 4320, 5760, 66),
      tempo('refitted', 1440, 2880, 55),
      rubato('beat 1', 0),
      rubato('beat 2', 720),
      {
        id: 'twice',
        name: 'InsertTempo',
        options: { bpm: 1 },
        elements: ['x'],
        range: { from: 5760, to: 6480 },
      },
      {
        id: 'again',
        name: 'InsertTempo',
        options: { bpm: 2 },
        elements: ['y'],
        range: { from: 5760, to: 6480 },
      },
    ],
  });
  const of = (id: string) => list.find((instruction) => instruction.id === id);

  it('leave out a call fitted again later, which the MPM no longer has', () => {
    assert.equal(of('fitted'), undefined);
    assert.equal(of('refitted')?.label, '55 bpm');
  });
  it('hold up to where the next begins', () => {
    assert.deepEqual([of('long')?.from, of('long')?.to], [2880, 4320]);
    assert.deepEqual([of('next')?.from, of('next')?.to], [4320, 5760]);
  });
  it('leave out a call where a later one begins at the same place', () => {
    assert.equal(of('twice'), undefined);
    assert.ok(of('again'));
  });
});

describe('the published reconstruction’s instructions', () => {
  const published = JSON.parse(readFileSync(join(ROOT, '../mpm/work.json'), 'utf8')) as {
    provenance: { id: string; name: string; range?: unknown; elements?: string[] }[];
  };
  const elements = mpmElements(
    new DOMParser().parseFromString(
      readFileSync(join(ROOT, '../mpm/performance.mpm'), 'utf8'),
      'application/xml',
    ),
  );
  const list = readInstructions(published, (id) => elements.get(id));

  it('are all of its calls that have a range, but those fitted again later and the remarks', () => {
    // a remark has the range of its place, and writes nothing
    const ranged = published.provenance.filter(
      (call) => call.range !== undefined && call.name !== 'Describe',
    );
    assert.ok(ranged.length > 400);
    // the last of a name to write an element is the one the MPM has it from
    const writer = new Map<string, number>();
    published.provenance.forEach((call, i) => {
      for (const id of call.elements ?? []) writer.set(`${call.name} ${id}`, i);
    });
    const refitted = published.provenance.filter(
      (call, i) =>
        call.range !== undefined &&
        (call.elements ?? []).length > 0 &&
        (call.elements ?? []).every((id) => writer.get(`${call.name} ${id}`) !== i),
    );
    assert.deepEqual(new Set(refitted.map((call) => call.name)), new Set(['InsertTempo', 'InsertDynamics']));
    const left = new Set(refitted.map((call) => call.id));
    assert.deepEqual(
      new Set(list.map((i) => i.id)),
      new Set(ranged.filter((call) => !left.has(call.id)).map((call) => call.id)),
    );
  });
  it('hold one tempo, dynamics curve, rubato and accentuation pattern at a time', () => {
    const names = new Map(published.provenance.map((call) => [call.id, call.name]));
    for (const name of ['InsertTempo', 'InsertDynamics', 'InsertRubato', 'InsertMetricalAccentuation']) {
      const own = list.filter((i) => names.get(i.id) === name).sort((a, b) => a.from - b.from);
      assert.ok(own.length > 0, name);
      own.forEach((i, k) => {
        if (k > 0) assert.ok(own[k - 1].to <= i.from, `${name} ${own[k - 1].id} reaches past ${i.id}`);
      });
    }
  });
  it('are of every dimension the page lists, each with something to say', () => {
    assert.deepEqual(
      new Set(list.map((i) => i.kind)),
      new Set([...INSTRUCTION_KINDS.map(([kind]) => kind), CORRECTIONS[0]]),
    );
    for (const instruction of list) {
      assert.ok(
        instruction.label.length > 0 && !/NaN|undefined|null/.test(instruction.label),
        instruction.label,
      );
      assert.ok(instruction.to >= instruction.from);
    }
  });
  it('are corrections where they are of the source, a note’s velocity, a pedal’s line or the reading of a stretch', () => {
    const corrections = published.provenance
      .filter(
        (call) =>
          call.name === 'Modify' ||
          call.name === 'CorrectPedal' ||
          (call.name === 'MakeChoice' && call.range),
      )
      .map((call) => call.id);
    assert.ok(corrections.length > 0);
    for (const instruction of list)
      assert.equal(instruction.kind === 'correction', corrections.includes(instruction.id), instruction.id);
  });
  it('find in the MPM what the calls wrote', () => {
    for (const call of published.provenance)
      if (call.range !== undefined)
        for (const id of call.elements ?? []) assert.ok(elements.has(id), `${call.name} wrote ${id}`);
  });
});

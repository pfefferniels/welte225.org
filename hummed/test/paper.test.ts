// The described page's stops on the paper (src/described/paper.ts): the versions of the roll the
// fader names, their texts and the edits between them over the published rolls, every hole on the
// page's clock; how a hole is there and marked along a way; where a scan's tiles lie on the canvas
// (scans.ts); what the page says at those stops (paper-said.ts); and what the pointer finds right
// of the piece that is no note of the roll (pointer.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { assemble } from '../src/described/assemble.ts';
import { correctedNote, namedGrace, symbolIri, unplayedNote } from '../src/described/base-said.ts';
import { PAPER_FROM, PAPER_STOPS, stageAt, STOPS } from '../src/described/fader.ts';
import { layersOf } from '../src/described/layers/layers.ts';
import { rollsFrom, textAt } from '../src/described/layers/read.ts';
import { axisAtRow, rowAt } from '../src/described/layers/scan.ts';
import { holeSaid, paperHint, paperIdle } from '../src/described/paper-said.ts';
import { comeIn, EDITS_OVER, paperOf, presenceOf } from '../src/described/paper.ts';
import { hitAt, noTargets } from '../src/described/pointer.ts';
import type { DescribeStep } from '../src/described/remarks.ts';
import { creditOf, stripsOf } from '../src/described/scans.ts';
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
const layers = layersOf({ msm, mei, work });
const rolls = rollsFrom(JSON.parse(file('described/rolls.json')));
const made = paperOf(rolls, layers, PAPER_STOPS, described.laid.dateAt);
assert.ok(made);
const paper = made;
const { bars } = described.piece;
const median = (values: number[]): number => [...values].sort((a, b) => a - b)[values.length >> 1];

describe('the fader on the paper', () => {
  it('goes on from the base text to three stops: the first version, then each later one over its copy', () => {
    assert.deepEqual(
      STOPS.slice(PAPER_FROM).map(({ label, key, group }) => [label, key, group]),
      [
        ['r1', 'r1', 'The paper rolls'],
        ['R2 · St1', 'r2-st1', 'The paper rolls'],
        ['R4 · St2', 'r4-st2', 'The paper rolls'],
      ],
    );
    assert.equal(STOPS[PAPER_FROM - 1].shows.the, 'readings');
    assert.deepEqual(PAPER_STOPS, [
      { the: 'paper', version: 'r1', copy: null },
      { the: 'paper', version: 'R2', copy: 'St1' },
      { the: 'paper', version: 'R4', copy: 'St2' },
    ]);
  });
  it('is as far along a way to a stop on the paper as the thumb is, evenly', () => {
    for (const gone of [0.1, 0.25, 0.5, 0.9])
      for (let stop = PAPER_FROM - 1; stop < STOPS.length - 1; stop++) {
        const stage = stageAt(stop + gone);
        assert.ok(Math.abs(stage.move - gone) < 1e-12);
        assert.ok(Math.abs(stage.left.amount + stage.right.amount - 1) < 1e-12);
      }
    // between two levels the same quarter of the way is eased
    assert.ok(stageAt(2.25).move < 0.2);
  });
});

describe('the paper at the stops', () => {
  it('has the versions the fader names, each with the copy that shows it and its scan', () => {
    assert.deepEqual(
      paper.stops.map(({ version, copy }) => [version.siglum, copy?.siglum ?? null]),
      [
        ['r1', null],
        ['R2', 'St1'],
        ['R4', 'St2'],
      ],
    );
    for (const { version, copy } of paper.stops.slice(1)) {
      assert.ok(copy);
      assert.equal(copy.shows?.version, version.id);
      assert.match(copy.scan.service, /^https:\/\/stacks\.stanford\.edu\/image\/iiif\//);
    }
    assert.equal(paperOf(rolls, layers, [{ version: 'Z9', copy: null }], described.laid.dateAt), null);
  });
  it('has each stop’s text as the rolls give it', () => {
    paper.stops.forEach(({ version, notes, expression }, stop) => {
      const text = textAt(rolls, version.id);
      const there = paper.holes.filter((hole) => hole.in[stop]);
      assert.deepEqual(new Set(there.map(({ symbol }) => symbol.id)), new Set(text.map(({ id }) => id)));
      assert.equal(notes + expression, version.size);
      assert.equal(notes, text.filter(({ kind }) => kind === 'note').length);
    });
    assert.deepEqual(
      paper.stops.map(({ notes, expression }) => [notes, expression]),
      [
        [463, 253],
        [463, 366],
        [463, 490],
      ],
    );
  });
  it('has the edits between the stops: R2’s, then r3’s and R4’s after them', () => {
    assert.deepEqual(
      paper.ways.map(({ versions }) => versions.map(({ version, edits }) => [version.siglum, edits])),
      [
        [['R2', 133]],
        [
          ['r3', 9],
          ['R4', 73],
        ],
      ],
    );
    assert.deepEqual(
      paper.ways.map(({ come, gone }) => [come, gone]),
      [
        [172, 59],
        [139, 15],
      ],
    );
    paper.ways.forEach(({ steps }, way) => {
      const whens = steps.map(({ when }) => when);
      assert.equal(new Set(whens).size, steps.length);
      for (const step of steps) {
        assert.equal(step.way, way);
        assert.ok(step.when > EDITS_OVER[0] && step.when < EDITS_OVER[1]);
      }
    });
    const [r3, r4] = ['r3', 'R4'].map((siglum) =>
      paper.ways[1].steps.filter(({ version }) => version.siglum === siglum).map(({ when }) => when),
    );
    assert.ok(Math.max(...r3) < Math.min(...r4));
  });
  it('lets the edits of a way come in spread over the roll, not from one end of it to the other', () => {
    const { steps } = paper.ways[0];
    const placed = new Map(rolls.edits.map((edit) => [edit.id, edit]));
    const symbols = new Map(rolls.symbols.map((symbol) => [symbol.id, symbol]));
    const at = (id: string): number => {
      const edit = placed.get(id);
      const first = edit ? symbols.get([...edit.inserts, ...edit.deletes][0]) : undefined;
      assert.ok(first);
      return first.from;
    };
    const [lo, hi] = [
      Math.min(...steps.map(({ edit }) => at(edit.id))),
      Math.max(...steps.map(({ edit }) => at(edit.id))),
    ];
    // half way, about half of the edits of every quarter of the roll are in
    for (let quarter = 0; quarter < 4; quarter++) {
      const within = steps.filter(({ edit }) => {
        const share = (at(edit.id) - lo) / (hi - lo);
        return share >= quarter / 4 && (share < (quarter + 1) / 4 || quarter === 3);
      });
      const early = within.filter(({ when }) => when < 0.5).length / within.length;
      assert.ok(within.length > 10 && early > 0.3 && early < 0.7, `quarter ${quarter}: ${early}`);
    }
  });
  it('puts every hole on the page’s clock, where the note it sounds is', () => {
    const preferred = layers.takes.findIndex((take) => take.preferred);
    const zero = layers.takes[preferred].zero;
    for (const mm of [1500, 4000, 9000]) assert.ok(Math.abs(paper.mmAt(paper.msAt(mm)) - mm) < 1e-6);
    layers.takes.forEach((_, take) => {
      const read = paper.readFrom[take];
      assert.equal(read.size, 463);
      const apart: number[] = [];
      for (const note of layers.notes) {
        const reading = note.readings[take];
        const hole = read.get(note.id);
        assert.equal(Boolean(reading), Boolean(hole));
        if (!reading || !hole) continue;
        assert.ok(hole.key);
        assert.equal(hole.pitch, note.pitch);
        assert.equal(hole.track, note.pitch - 13);
        apart.push(Math.abs(hole.at[0].ms - (reading.ms - zero)));
      }
      assert.ok(median(apart) < 10 && Math.max(...apart) < 60);
    });
    // the expression's holes lie at the two edges, outside the keys
    for (const hole of paper.holes) if (!hole.key) assert.ok(hole.track < 11 || hole.track > 90);
  });
  it('lays a hole where the stop’s copy has it, and else where the edition places it', () => {
    for (const hole of paper.holes) {
      const { symbol } = hole;
      assert.deepEqual(hole.mm[0], [symbol.from, symbol.to]);
      assert.deepEqual(hole.mm[1], symbol.holes['St1'] ?? [symbol.from, symbol.to]);
      assert.deepEqual(hole.mm[2], symbol.holes['St2'] ?? [symbol.from, symbol.to]);
      hole.at.forEach(({ ms, msEnd }, stop) => {
        assert.equal(ms, paper.msAt(hole.mm[stop][0]));
        assert.ok(msEnd > ms);
      });
    }
  });
});

describe('a hole along the ways', () => {
  const at = (way: number, gone: number) => paper.holes.map((hole) => presenceOf(hole, way, gone, paper));
  it('is there at a stop if the stop’s text has it, marked if it came since the stop before, a trace if it went', () => {
    // to the first stop and at it: its text, nothing marked
    for (const [way, gone] of [
      [-1, 0.5],
      [0, 0],
    ] as const)
      at(way, gone).forEach(({ there, come, trace }, k) => {
        assert.equal(there, paper.holes[k].in[0] ? 1 : 0);
        assert.equal(come + trace, 0);
      });
    // the second stop, come to and left; and the last
    for (const [way, gone, stop] of [
      [0, 1, 1],
      [1, 0, 1],
      [1, 1, 2],
    ] as const)
      at(way, gone).forEach(({ there, come, trace }, k) => {
        const hole = paper.holes[k];
        assert.equal(there, hole.in[stop] ? 1 : 0, hole.symbol.id);
        assert.equal(come, hole.in[stop] && !hole.in[stop - 1] ? 1 : 0, hole.symbol.id);
        assert.equal(trace, !hole.in[stop] && hole.in[stop - 1] ? 1 : 0, hole.symbol.id);
      });
  });
  it('has half of a way’s edits in when the way is half gone', () => {
    paper.ways.forEach(({ steps }, way) => {
      const inAt = (gone: number): number =>
        steps.reduce((sum, step) => sum + comeIn(step, way, gone, steps.length), 0) / steps.length;
      assert.equal(inAt(0), 0);
      assert.equal(inAt(1), 1);
      assert.ok(Math.abs(inAt(0.5) - 0.5) < 0.03);
      assert.ok(inAt(0.25) > 0.15 && inAt(0.25) < 0.3);
    });
    // on the way to the last stop the nine edits of r3 are in before the first of R4
    const { steps } = paper.ways[1];
    const r3 = steps.filter(({ version }) => version.siglum === 'r3');
    const r4 = steps.filter(({ version }) => version.siglum === 'R4');
    const gone = Math.max(...r3.map(({ when }) => when)) + 0.005;
    assert.ok(r3.every((step) => comeIn(step, 1, gone, steps.length) > 0.5));
    assert.ok(r4.filter((step) => comeIn(step, 1, gone, steps.length) > 0.5).length <= 1);
  });
  it('changes nowhere by a leap', () => {
    for (const way of [0, 1])
      for (let gone = 0; gone < 1; gone += 0.004) {
        const [a, b] = [at(way, gone), at(way, Math.min(1, gone + 0.004))];
        a.forEach((one, k) => {
          for (const what of ['there', 'come', 'trace'] as const)
            assert.ok(Math.abs(b[k][what] - one[what]) < 0.3, `${way} ${gone.toFixed(3)} ${what}`);
        });
      }
  });
});

describe('a scan under the holes', () => {
  const [, st1, st2] = paper.stops.map(({ copy }) => copy);
  it('credits who keeps it, as far as its address tells', () => {
    assert.ok(st1 && st2);
    assert.deepEqual(creditOf(st1.scan), {
      holder: 'Stanford University Libraries',
      href: 'https://purl.stanford.edu/mf320jq4997',
    });
    assert.equal(creditOf(st2.scan)?.href, 'https://purl.stanford.edu/wv912mm2332');
    assert.equal(creditOf({ service: 'https://rolldesk.welte225.org/facsimiles/WR0225_02' }), null);
  });
  it('lies turned: a row at its time of the page’s clock, the bass edge at the bottom, strip by strip', () => {
    assert.ok(st2);
    const x = (ms: number): number => 100 + ms * 0.05;
    const y = (track: number): number => 600 - track * 5;
    // a tile of the whole roll's length: many strips, each a few seconds long
    const piece = { rows: [0, 65536], columns: [0, 4096] } as const;
    const strips = stripsOf(st2, piece, paper, x, y);
    assert.ok(strips.length > 20);
    strips.forEach(({ rows, xa, xb, ya, yb }, k) => {
      assert.ok(xb > xa && ya > yb);
      assert.ok(xb - xa <= 4000 * 0.05 + 1e-6);
      assert.equal(rows[0], k === 0 ? 0 : strips[k - 1].rows[1]);
      assert.ok(Math.abs(xa - x(paper.msAt(axisAtRow(st2, rows[0])))) < 1e-9);
      // the width of the scan is some hundred and eight tracks
      assert.ok(Math.abs((ya - yb) / 5 - 4096 / st2.scan.separation) < 1e-6);
    });
    assert.equal(strips.at(-1)?.rows[1], 65536);
    // a hole of the text lies in the strip that holds its rows, at its track
    const hole = paper.holes.find((one) => one.key && one.in[2] && one.at[2].ms > 20000);
    assert.ok(hole);
    const row = rowAt(st2, hole.mm[2][0]);
    const strip = strips.find(({ rows }) => row >= rows[0] && row < rows[1]);
    assert.ok(strip);
    const along =
      strip.xa + ((row - strip.rows[0]) / (strip.rows[1] - strip.rows[0])) * (strip.xb - strip.xa);
    assert.ok(Math.abs(along - x(hole.at[2].ms)) < 0.2);
  });
});

describe('what is said on the paper', () => {
  it('says of each stop what its text is, what changed, and whose paper it is', () => {
    assert.equal(
      paperIdle(paper, 0, false).where,
      'r1, the first version: 716 holes, 463 of them notes. No copy shows it at first hand; R2 and R1.1 are based on it.',
    );
    assert.equal(
      paperIdle(paper, 1, false).where,
      'R2 as St1 shows it (Stanford, punched 18 January 1909): 829 holes; since r1, 172 come and 59 gone, in 133 edits.',
    );
    assert.equal(
      paperIdle(paper, 2, false).where,
      'R4 as St2 shows it (Stanford, punched 14 January 1914, possibly): 953 holes; since R2, 139 come and 15 gone, in 82 edits (9 of r3, 73 of R4).',
    );
    assert.match(
      paperIdle(paper, 1, true).where,
      /Its scan could not be fetched: the holes are drawn without their paper\.$/,
    );
    assert.deepEqual(
      paperIdle(paper, 1, false).links.map(({ label, href }) => [label, href]),
      [
        ['Scan: Stanford University Libraries', 'https://purl.stanford.edu/mf320jq4997'],
        ['St1 in Roll Desk', 'https://welte225.org/d229954b'],
      ],
    );
    assert.match(paperHint(paper, 0, false), /^Dark: the holes of the notes/);
    assert.equal(
      paperHint(paper, 2, false),
      'Over St2’s scan, R4’s holes: marked, what came since R2; dashed, what went. Point at a hole.',
    );
    assert.match(paperHint(paper, 2, true), /^R4’s holes, without their paper: marked/);
  });
  it('says of a hole what it is, whose text it came into and went out of, and why', () => {
    const { signature } = described.roll;
    const first = paper.holes.find((hole) => hole.key && hole.in.every(Boolean));
    const came = paper.holes.find(({ comes }) => (comes?.edit.motivation ?? '') in paper.motivations);
    const went = paper.holes.find((hole) => !hole.key && hole.in[0] && hole.goes);
    assert.ok(first && came?.comes && went?.goes);
    const of = holeSaid(first, paper, bars, signature);
    assert.match(of.said, /^[A-G][♯♭]?\d$/);
    assert.match(of.where, /^track \d+, bar \d+.*: of r1’s text from the first\.$/);
    assert.deepEqual(
      of.links.map(({ label, href }) => [label, href]),
      [['Its symbol', symbolIri(first.symbol.id)]],
    );
    const inserted = holeSaid(came, paper, bars, signature);
    const words = paper.motivations[came.comes.edit.motivation ?? ''];
    assert.ok(inserted.where.includes(`inserted in ${came.comes.version.siglum} (motivation: ‘${words}’)`));
    assert.equal(inserted.links[1].label, `The edit of ${came.comes.version.siglum}`);
    assert.equal(inserted.links[1].href, `https://welte225.org/${came.comes.edit.id.slice(0, 8)}`);
    const deleted = holeSaid(went, paper, bars, signature);
    assert.match(deleted.said, /^[A-Z][a-z]+( [a-z]+)* \((bass|treble)\)$/);
    assert.ok(deleted.where.includes(`of r1’s text from the first, deleted in ${went.goes.version.siglum}`));
    assert.ok(deleted.tip.some(([label]) => label === 'deleted'));
    // a change the edition only calls musical or technical is said by that word
    const plain = paper.holes.find((hole) => hole.comes?.edit.motivation?.endsWith('motivation/musical'));
    assert.ok(plain);
    assert.match(holeSaid(plain, paper, bars, signature).where, /\(motivation: musical\)/);
  });
  it('names a symbol by the first eight of its id, whether the id begins with the word or not', () => {
    assert.equal(
      symbolIri('symbol_4fccd1e2-bd21-4e11-8b6d-cd1e50964da7'),
      'https://welte225.org/symbol_4fccd1e2',
    );
    assert.equal(symbolIri('24c172e5-bbed-44ac-9676-c1814a202f61'), 'https://welte225.org/24c172e5');
  });
  it('says of a grace note that no correction names it, and of a note no take plays, why', () => {
    const grace = layers.notes.find((note) => note.date === null);
    const [written] = described.roll.graces;
    assert.equal(grace?.calls.length, 0);
    assert.ok(grace);
    const said = correctedNote(namedGrace(written, 2880, bars), grace, layers, bars);
    assert.match(said.where, /, a grace note: read at velocity \d+\. No correction names it/);
    assert.deepEqual(said.links, []);
    const twin = { name: 'C4', place: 'bar 4, beat 4, right hand' };
    assert.match(
      unplayedNote({ name: 'C4', place: 'bar 4, beat 4' }, twin).where,
      /^bar 4, beat 4: no take plays it\. The score writes this key twice here.*\(bar 4, beat 4, right hand\)\.$/,
    );
    assert.match(
      unplayedNote({ name: 'C4', place: 'bar 4, beat 4' }, null).where,
      /no hole that is read as it\.$/,
    );
  });
});

describe('the pointer right of the piece', () => {
  const [note] = described.roll.notes;
  const targets = {
    ...noTargets(),
    rects: [{ note, x: 100, y: 100, w: 80, h: 12, ink: 1 }],
    things: [
      { thing: { kind: 'unplayed', id: 'u' } as const, x: 120, y: 96, w: 17, h: 20 },
      { thing: { kind: 'grace', id: 'g' } as const, x: 300, y: 100, w: 40, h: 10 },
      { thing: { kind: 'hole', id: 'wide' } as const, x: 400, y: 100, w: 90, h: 10 },
      { thing: { kind: 'hole', id: 'small' } as const, x: 440, y: 100, w: 8, h: 10 },
    ],
  };
  it('finds a note first, but within the place of a note no take plays, that', () => {
    assert.equal(hitAt(targets, 105, 105, 40, 30).note, note);
    assert.equal(hitAt(targets, 105, 105, 40, 30).thing, null);
    const on = hitAt(targets, 125, 105, 40, 30);
    assert.equal(on.note, null);
    assert.deepEqual(on.thing, { kind: 'unplayed', id: 'u' });
  });
  it('finds what else is drawn where no note is: of several, the smallest', () => {
    assert.deepEqual(hitAt(targets, 310, 104, 40, 30).thing, { kind: 'grace', id: 'g' });
    assert.deepEqual(hitAt(targets, 410, 104, 40, 30).thing, { kind: 'hole', id: 'wide' });
    assert.deepEqual(hitAt(targets, 444, 104, 40, 30).thing, { kind: 'hole', id: 'small' });
    assert.equal(hitAt(targets, 600, 300, 40, 30).thing, null);
    // nothing above the ruler or in the gutter
    assert.equal(hitAt(targets, 310, 20, 40, 30).thing, null);
    assert.equal(hitAt(targets, 20, 104, 40, 30).thing, null);
  });
});

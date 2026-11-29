// Where the staves stand on the described page's roll: only where notes stand on them; where the
// other ideas' words go when one is opened; and what the focus line says of an idea: its words,
// and a button for each instruction it wrote.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { DOMParser } from '@xmldom/xmldom';
import { assemble } from '../src/described/assemble.ts';
import type { DescribeStep } from '../src/described/remarks.ts';
import { aside, within } from '../src/described/aside.ts';
import { remarkSaid, rendered } from '../src/described/said.ts';
import { bothReaches, mixReach, profile, reachOf, soft, spansOf } from '../src/described/spans.ts';
import { INSTRUCTION_KINDS, readInstructions } from '../src/shared/instructions.ts';
import { mpmElements } from '../src/shared/mpm.ts';
import { ROOT } from '../tools/node-support.ts';

describe('what notes take of the roll', () => {
  const right = { staff: 'treble', ms: 1000, msEnd: 1400 } as const;
  const left = { staff: 'bass', ms: 900, msEnd: 2100, weight: 0.38 } as const;
  it('is from the first to sound to the last to end, on the staves they are written on', () => {
    assert.equal(reachOf([]), null);
    assert.deepEqual(reachOf([right]), { from: 1000, to: 1400, on: { treble: 1, bass: 0 } });
    // a staff with none of an idea's own notes, only of those around, is there as much as they are
    assert.deepEqual(reachOf([right, left]), { from: 900, to: 2100, on: { treble: 1, bass: 0.38 } });
    assert.equal(reachOf([left, { ...left, weight: 1 }])?.on.bass, 1);
  });
  it('brings a span for each staff it is on, and none for the other', () => {
    assert.deepEqual(
      spansOf(reachOf([right]), 0.5).map(({ staff, from, to, alpha }) => [staff, from, to, alpha]),
      [['treble', 1000, 1400, 0.5]],
    );
    assert.deepEqual(
      spansOf(reachOf([right, left]), 1).map(({ staff, alpha }) => [staff, alpha]),
      [
        ['treble', 1],
        ['bass', 0.38],
      ],
    );
    assert.deepEqual(spansOf(null, 1), []);
    assert.deepEqual(spansOf(reachOf([right]), 0), []);
  });
  it('goes over into another: its stretch moves there, a staff only one of them has comes or goes', () => {
    const a = reachOf([right]);
    const b = reachOf([{ staff: 'bass', ms: 1200, msEnd: 2000 }]);
    assert.deepEqual(mixReach(a, b, 0), a);
    assert.deepEqual(mixReach(a, b, 1), b);
    assert.deepEqual(mixReach(a, b, 0.25), { from: 1050, to: 1550, on: { treble: 0.75, bass: 0.25 } });
    assert.deepEqual(mixReach(a, null, 0.25)?.on, { treble: 0.75, bass: 0 });
    // two together: from the earlier beginning to the later end, a staff as much as it is in either
    assert.deepEqual(bothReaches(a, b), { from: 1000, to: 2000, on: { treble: 1, bass: 1 } });
    assert.equal(bothReaches(a, null), a);
    assert.equal(bothReaches(null, null), null);
    assert.deepEqual(mixReach(null, b, 0.25)?.on, { treble: 0, bass: 0.25 });
    assert.equal(mixReach(null, null, 0.5), null);
  });
});

describe('a staff’s lines along the roll', () => {
  const at = (stops: readonly { x: number; alpha: number }[], x: number): number | undefined =>
    stops.find((stop) => stop.x === x)?.alpha;
  it('are nowhere at rest', () => {
    assert.deepEqual(profile([], 0, 100, 900), [
      { x: 100, alpha: 0 },
      { x: 900, alpha: 0 },
    ]);
  });
  it('come softly at a stretch’s beginning and go softly at its end', () => {
    const stops = profile([soft(300, 600, 20, 20, 1)], 0, 100, 900);
    assert.deepEqual(
      stops.map(({ x }) => x),
      [100, 300, 320, 580, 600, 900],
    );
    assert.deepEqual(
      stops.map(({ alpha }) => alpha),
      [0, 0, 1, 1, 0, 0],
    );
  });
  it('are as strong as the strongest of the stretches that lie over each other, never the stronger for two', () => {
    const stops = profile([soft(300, 600, 20, 20, 1), soft(400, 800, 20, 20, 0.4)], 0, 100, 900);
    assert.equal(at(stops, 420), 1);
    assert.equal(at(stops, 580), 1);
    assert.equal(at(stops, 600), 0.4);
    assert.equal(at(stops, 780), 0.4);
    assert.equal(Math.max(...stops.map(({ alpha }) => alpha)), 1);
  });
  it('are everywhere as much as the stop has them, the stretches over that', () => {
    const stops = profile([soft(300, 600, 20, 20, 0.8)], 0.5, 100, 900);
    assert.deepEqual(
      stops.map(({ alpha }) => alpha),
      [0.5, 0.5, 0.8, 0.8, 0.5, 0.5],
    );
  });
  it('keep to what is seen, and a stretch too short for its two ends has them meet', () => {
    const stops = profile([soft(0, 2000, 20, 20, 1)], 0, 100, 900);
    assert.deepEqual(stops, [
      { x: 100, alpha: 1 },
      { x: 900, alpha: 1 },
    ]);
    const short = soft(300, 320, 20, 20, 1);
    assert.equal(short.comes + short.goes, 20);
    assert.equal(at(profile([short], 0, 100, 900), 310), 1);
  });
});

describe('the words that stand in an opened idea’s place', () => {
  // the place: its stretch, from above the upper staff to below the lower
  const place = { x: 200, y: 200, w: 400, h: 240 };
  const room = { top: 40, bottom: 560, left: 80, right: 1300 };
  const words = (x: number, y: number, w = 150) => ({ x, y, w, h: 20 });
  it('stay where they stand clear of it', () => {
    assert.deepEqual(aside(words(700, 300), [place], [], room), { dx: 0, dy: 0 });
    assert.deepEqual(aside(words(300, 150), [place], [], room), { dx: 0, dy: 0 });
    assert.equal(within(words(300, 150), [place]), false);
    assert.equal(within(words(300, 190), [place]), true);
  });
  it('go the shortest way out: up or down out of the band, or sideways past its end', () => {
    assert.deepEqual(aside(words(300, 230), [place], [], room), { dx: 0, dy: -56 });
    assert.deepEqual(aside(words(300, 400), [place], [], room), { dx: 0, dy: 46 });
    assert.deepEqual(aside(words(540, 320), [place], [], room), { dx: 66, dy: 0 });
    assert.deepEqual(aside(words(190, 320, 60), [place], [], room), { dx: -56, dy: 0 });
  });
  it('keep clear of the words that are there, by whole lines', () => {
    const above = words(280, 174);
    assert.deepEqual(aside(words(300, 230), [place], [above], room), { dx: 0, dy: -78 });
    // and of one another: what has gone aside is in the way of what follows
    const first = aside(words(300, 230), [place], [], room);
    assert.ok(first);
    const second = aside(words(310, 232), [place], [words(300, 230 + first.dy)], room);
    assert.deepEqual(second, { dx: 0, dy: -80 });
  });
  it('go out of every place that is taken, not from one into another', () => {
    const over = { x: 200, y: 100, w: 400, h: 94 };
    const to = aside(words(300, 230), [place, over], [], room);
    assert.ok(to);
    assert.equal(within({ ...words(300, 230), x: 300 + to.dx, y: 230 + to.dy }, [place, over]), false);
  });
  it('stay in the room there is, enough of them in sight; and where there is none, have nowhere to go', () => {
    // no room above: down, though it is further
    assert.deepEqual(aside(words(300, 210), [place], [], { ...room, top: 190 }), { dx: 0, dy: 236 });
    // sideways only as far as they can still be read
    const narrow = { top: 190, bottom: 450, left: 150, right: 660 };
    assert.equal(aside(words(300, 300, 300), [place], [], narrow), null);
    assert.deepEqual(aside(words(480, 300, 40), [place], [], narrow), { dx: 126, dy: 0 });
  });
});

describe('what the focus line says of an idea', () => {
  const file = (path: string): string => readFileSync(join(ROOT, '..', path), 'utf8');
  const mpm = file('mpm/performance.mpm');
  const work = JSON.parse(file('mpm/work.json')) as { provenance: unknown[] };
  const described = assemble({
    msm: file('mpm/score.msm'),
    mei: file('mpm/transcription.mei'),
    mpm,
    work,
    remarks: JSON.parse(file('described/remarks.json')) as { provenance: DescribeStep[] },
  });
  const elements = mpmElements(new DOMParser().parseFromString(mpm, 'application/xml'));
  // as the page reads them: each call by itself
  const instructions = new Map(
    work.provenance
      .flatMap((call) => readInstructions({ provenance: [call] }, (id) => elements.get(id)))
      .map((instruction) => [instruction.id, instruction]),
  );
  const { bars } = described.piece;

  it('is its words and a button for each instruction it wrote, with no place spelled out', () => {
    for (const marked of described.marked) {
      const said = remarkSaid(marked, bars, instructions);
      assert.equal(said.said, marked.remark.text);
      assert.equal(said.where, '');
      assert.ok(said.at);
      assert.equal(said.buttons.length, marked.remark.calls.length, marked.remark.text);
      assert.deepEqual(
        said.buttons.map(({ href }) => href.replace('https://mpmdesk.welte225.org/#', '')).sort(),
        [...marked.remark.calls].sort(),
      );
    }
  });
  it('says of a note pointed at there what the MPM renders, and nothing of how it was played', () => {
    const note = described.roll.notes.find((one) => Math.abs(one.played.velocity - one.mpm.velocity) > 2);
    assert.ok(note);
    const lines = rendered(note);
    assert.deepEqual(lines, [
      [
        'the MPM',
        `velocity ${Math.round(note.mpm.velocity)}, ${Math.round(note.mpm.msEnd - note.mpm.ms)} ms long`,
      ],
    ]);
    assert.doesNotMatch(JSON.stringify(lines), /played|early|late|too/);
  });
  it('names each as the front page does: by what the call wrote, under its dimension, in the page’s order', () => {
    const rows: string[] = INSTRUCTION_KINDS.map(([, name]) => name);
    for (const marked of described.marked) {
      const { buttons } = remarkSaid(marked, bars, instructions);
      const order = buttons.map(({ under }) => rows.indexOf(under));
      assert.ok(!order.includes(-1), marked.remark.text);
      assert.deepEqual(
        order,
        [...order].sort((a, b) => a - b),
      );
      for (const { label, href, title } of buttons) {
        const id = href.slice(href.indexOf('#') + 1);
        assert.equal(label, instructions.get(id)?.label);
        assert.equal(title, `https://welte225.org/mpm/${id.slice(0, 8)}: open in MPM Desk`);
      }
    }
    const first = described.marked.find(({ remark }) => remark.text.startsWith('der Harmonie'));
    assert.ok(first);
    assert.deepEqual(
      remarkSaid(first, bars, instructions).buttons.map(({ under, label }) => `${under}: ${label}`),
      ['Tempo: 76 → 48 bpm', 'Dynamics: 27 → 32', 'Accents: new-pattern × 8.3', 'Pedal: Sustain down'],
    );
  });
});

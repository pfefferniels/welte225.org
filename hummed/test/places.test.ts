// The time an idea's notes span (described/reach.ts), where other words move when an idea is lit
// (aside.ts), where the chosen idea's panel stands (places.ts), how large the words are drawn
// (words-text.ts), and the panel's line (said.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { DOMParser } from '@xmldom/xmldom';
import { assemble } from '../src/described/assemble.ts';
import type { DescribeStep } from '../src/described/remarks.ts';
import { aside, within } from '../src/described/aside.ts';
import { panelBeside } from '../src/described/places.ts';
import { remarkSaid, rendered } from '../src/described/said.ts';
import { bothReaches, mixReach, reachOf } from '../src/described/reach.ts';
import type { Marked } from '../src/described/types.ts';
import type { Place } from '../src/described/words.ts';
import { SWELL, swellAt, WORDS } from '../src/described/words-text.ts';
import { INSTRUCTION_KINDS, readInstructions } from '../src/shared/instructions.ts';
import { mpmElements } from '../src/shared/mpm.ts';
import { ROOT } from '../tools/node-support.ts';

describe('a reach', () => {
  const right = { ms: 1000, msEnd: 1400 };
  const left = { ms: 900, msEnd: 2100 };
  it('spans from the first onset to the last release', () => {
    assert.equal(reachOf([]), null);
    assert.deepEqual(reachOf([right]), { from: 1000, to: 1400 });
    assert.deepEqual(reachOf([right, left]), { from: 900, to: 2100 });
    assert.deepEqual(reachOf([left, right]), { from: 900, to: 2100 });
  });
  it('blends into another, or is the one there is', () => {
    const a = reachOf([right]);
    const b = reachOf([{ ms: 1200, msEnd: 2000 }]);
    assert.deepEqual(mixReach(a, b, 0), a);
    assert.deepEqual(mixReach(a, b, 1), b);
    assert.deepEqual(mixReach(a, b, 0.25), { from: 1050, to: 1550 });
    assert.deepEqual(mixReach(a, null, 0.25), a);
    assert.deepEqual(mixReach(null, b, 0.25), b);
    assert.deepEqual(bothReaches(a, b), { from: 1000, to: 2000 });
    assert.equal(bothReaches(a, null), a);
    assert.equal(bothReaches(null, null), null);
    assert.equal(mixReach(null, null, 0.5), null);
  });
});

describe('words in a lit idea’s place', () => {
  const place = { x: 200, y: 200, w: 400, h: 240 };
  const room = { top: 40, bottom: 560, left: 80, right: 1300 };
  const words = (x: number, y: number, w = 150) => ({ x, y, w, h: 20 });
  it('stay where they are clear of it', () => {
    assert.deepEqual(aside(words(700, 300), [place], [], room), { dx: 0, dy: 0 });
    assert.deepEqual(aside(words(300, 150), [place], [], room), { dx: 0, dy: 0 });
    assert.equal(within(words(300, 150), [place]), false);
    assert.equal(within(words(300, 190), [place]), true);
  });
  it('take the shortest way out: up, down, or sideways past its end', () => {
    assert.deepEqual(aside(words(300, 230), [place], [], room), { dx: 0, dy: -56 });
    assert.deepEqual(aside(words(300, 400), [place], [], room), { dx: 0, dy: 46 });
    assert.deepEqual(aside(words(540, 320), [place], [], room), { dx: 66, dy: 0 });
    assert.deepEqual(aside(words(190, 320, 60), [place], [], room), { dx: -56, dy: 0 });
  });
  it('keep clear of other words by whole lines', () => {
    const above = words(280, 174);
    assert.deepEqual(aside(words(300, 230), [place], [above], room), { dx: 0, dy: -78 });
    // including words that have already moved aside
    const first = aside(words(300, 230), [place], [], room);
    assert.ok(first);
    const second = aside(words(310, 232), [place], [words(300, 230 + first.dy)], room);
    assert.deepEqual(second, { dx: 0, dy: -80 });
  });
  it('leave every place, not one for another', () => {
    const over = { x: 200, y: 100, w: 400, h: 94 };
    const to = aside(words(300, 230), [place, over], [], room);
    assert.ok(to);
    assert.equal(within({ ...words(300, 230), x: 300 + to.dx, y: 230 + to.dy }, [place, over]), false);
  });
  it('stay within the room and in view, or have nowhere to go', () => {
    // no room above: down, though further
    assert.deepEqual(aside(words(300, 210), [place], [], { ...room, top: 190 }), { dx: 0, dy: 236 });
    // sideways only as far as they stay readable
    const narrow = { top: 190, bottom: 450, left: 150, right: 660 };
    assert.equal(aside(words(300, 300, 300), [place], [], narrow), null);
    assert.deepEqual(aside(words(480, 300, 40), [place], [], narrow), { dx: 126, dy: 0 });
  });
});

describe('the chosen idea’s buttons', () => {
  // the roll from under the ruler to over the pedals
  const sheet = { top: 70, floor: 650, width: 1280, gutter: 16 } as const;
  const size = { w: 300, h: 22 };
  const place = (top: number, bottom: number): Place => ({
    marked: {} as Marked,
    xa: 400,
    xb: 800,
    top,
    bottom,
  });
  const words = (x: number, y: number) => ({ x, y, w: 200, h: 20 });
  const panel = (x: number, y: number) => ({ x, y, ...size });
  // the frame round both: 6 + 20 + 4 + 22 + 6 tall, 10 wider either side than the wider of the two
  const frame = (x: number, y: number, w = 320) => ({ x, y, w, h: 58 });

  it('stand between the idea’s words and its place, centred on the words, framed with them', () => {
    assert.deepEqual(panelBeside(sheet, place(300, 400), words(500, 270), size), {
      panel: panel(450, 268),
      words: words(500, 244),
      frame: frame(440, 238),
    });
    assert.equal(panelBeside(sheet, place(300, 400), words(20, 270), size)?.panel.x, 24);
    assert.equal(panelBeside(sheet, place(300, 400), words(1100, 270), size)?.panel.x, 964);
    assert.equal(panelBeside(sheet, place(300, 400), null, size), null);
  });
  it('take the words up over what of the place reaches above them, and stay right under words higher up', () => {
    assert.deepEqual(panelBeside(sheet, place(260, 400), words(500, 270), size), {
      panel: panel(450, 228),
      words: words(500, 204),
      frame: frame(440, 198),
    });
    assert.deepEqual(panelBeside(sheet, place(300, 400), words(500, 150), size), {
      panel: panel(450, 174),
      words: words(500, 150),
      frame: frame(440, 144),
    });
  });
  it('go below the place near the ruler, with the words under them', () => {
    assert.deepEqual(panelBeside(sheet, place(110, 400), words(500, 86), size), {
      panel: panel(450, 410),
      words: words(500, 436),
      frame: frame(440, 404),
    });
  });
  it('else go to the top or bottom, whichever hides less, the words still the farther from the place', () => {
    assert.deepEqual(panelBeside(sheet, place(110, 620), words(500, 86), size), {
      panel: panel(450, 104),
      words: words(500, 80),
      frame: frame(440, 74),
    });
    assert.deepEqual(panelBeside(sheet, place(90, 605), words(500, 74), size), {
      panel: panel(450, 594),
      words: words(500, 620),
      frame: frame(440, 588),
    });
  });
  it('keep their place as the words are drawn smaller, the frame closing round them', () => {
    // laid out at their largest, 400 wide, and drawn as written
    const laid = { x: 400, y: 270, w: 400, h: 20 };
    const { scale } = swellAt(0);
    const drawn = { ...laid, x: laid.x + (laid.w * (1 - scale)) / 2, w: laid.w * scale };
    const large = panelBeside(sheet, place(300, 400), laid, size);
    const small = panelBeside(sheet, place(300, 400), drawn, size);
    assert.ok(large && small);
    assert.deepEqual(small.panel, large.panel);
    assert.ok(small.frame.w < large.frame.w);
    assert.ok(Math.abs(small.frame.x + small.frame.w / 2 - (laid.x + laid.w / 2)) < 1e-9);
  });
});

describe('the ideas’ words as the piece is played exaggerated', () => {
  it('are drawn as written at ×1 and at their largest, as laid out, at the most, heavier the more', () => {
    assert.equal(swellAt(1).scale, 1);
    assert.ok(Math.abs(swellAt(0).scale * SWELL - 1) < 1e-12);
    assert.equal(swellAt(0).stroke, 0);
    let before = swellAt(0);
    for (let k = 1; k <= 10; k++) {
      const now = swellAt(k / 10);
      assert.ok(now.scale > before.scale && now.stroke > before.stroke);
      before = now;
    }
    // not so much larger that the largest words, 16px as written, outgrow their line
    assert.ok(SWELL * 16 < WORDS);
    assert.deepEqual(swellAt(2), swellAt(1));
    assert.deepEqual(swellAt(-1), swellAt(0));
  });
});

describe('the chosen idea’s panel line', () => {
  const file = (path: string): string => readFileSync(join(ROOT, '..', path), 'utf8');
  const mpm = file('mpm/performance.mpm');
  const work = JSON.parse(file('mpm/work.json')) as { provenance: unknown[] };
  const described = assemble({
    msm: file('mpm/score.msm'),
    mei: file('mpm/transcription.mei'),
    mpm,
    work,
    remarks: JSON.parse(file('hummed/data/remarks.json')) as { provenance: DescribeStep[] },
    corrections: null,
  });
  const elements = mpmElements(new DOMParser().parseFromString(mpm, 'application/xml'));
  // each call read by itself, as main.ts does
  const instructions = new Map(
    work.provenance
      .flatMap((call) => readInstructions({ provenance: [call] }, (id) => elements.get(id)))
      .map((instruction) => [instruction.id, instruction]),
  );
  const { bars } = described.piece;

  it('is the idea’s words and a button per instruction it wrote', () => {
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
  it('says of a note what the MPM renders, not how it was played', () => {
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
  it('labels each button by its instruction, under its dimension, in order', () => {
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

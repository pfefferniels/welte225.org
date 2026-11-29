// The copies of the roll at the ends of the fader's branches, from the files the site publishes:
// what each copy's paper shows and what is marked on it, what the page says there, and whose the
// scans are.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { assemble } from '../src/described/assemble.ts';
import { COPIES } from '../src/described/fader.ts';
import { bandOf, KEYS, MIDDLE, TRACKS } from '../src/described/holes.ts';
import { layersOf } from '../src/described/layers/layers.ts';
import { isIn, lineTo, rollsFrom } from '../src/described/layers/read.ts';
import { copyIdle, holeSaid } from '../src/described/paper-said.ts';
import { paperOf } from '../src/described/paper.ts';
import type { DescribeStep } from '../src/described/remarks.ts';
import { creditOf } from '../src/described/scans.ts';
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
const layers = layersOf({ msm, mei, work });
const rolls = rollsFrom(JSON.parse(file('hummed/data/rolls.json')));
const made = paperOf(rolls, layers, COPIES, described.laid.dateAt);
assert.ok(made);
const paper = made;
const [st2, wi1] = paper.copies;
const lineOf = (siglum: string): string[] => {
  const version = rolls.versions.find((one) => one.siglum === siglum);
  assert.ok(version);
  return lineTo(rolls, version.id);
};

describe('the copies at the ends of the branches', () => {
  it('are St2, which shows R4 itself, and Wi1, the nearest paper to r1', () => {
    assert.deepEqual(
      paper.copies.map(({ copy, shows, for: stands, against }) => [
        copy.siglum,
        shows.siglum,
        stands.siglum,
        against?.siglum,
      ]),
      [
        ['St2', 'R4', 'R4', 'r1'],
        ['Wi1', 'R1.1', 'r1', 'R4'],
      ],
    );
    assert.deepEqual(st2.counts, {
      holes: 953,
      carried: 953,
      of: 953,
      came: 303,
      went: 0,
      lacking: 0,
      edits: 0,
    });
    // Wi1 shows R1.1: nine edits from r1, 712 of its 716 holes, twelve that are not r1's
    assert.deepEqual(wi1.counts, {
      holes: 724,
      carried: 712,
      of: 716,
      came: 12,
      went: 66,
      lacking: 4,
      edits: 9,
    });
  });
  it('stand each for the version a take emulates: the preferred take’s on the upper branch', () => {
    assert.deepEqual(
      paper.copies.map(({ take }) => layers.takes[take].preferred),
      [true, false],
    );
    for (const copy of paper.copies) assert.equal(layers.takes[copy.take].version, copy.for.id);
  });
  it('mark on St2 what R4 has that r1 had not, and on Wi1 what is not r1’s and what of r1 is gone by R4', () => {
    const [r1, r4] = [lineOf('r1'), lineOf('R4')];
    for (const hole of st2.holes) {
      assert.ok(isIn(hole.symbol, r4) && !hole.lacking);
      assert.equal(hole.mark, isIn(hole.symbol, r1) ? null : 'came');
    }
    for (const hole of wi1.holes.filter((one) => !one.lacking)) {
      const [mine, later] = [isIn(hole.symbol, r1), isIn(hole.symbol, r4)];
      assert.equal(hole.mark, !mine ? 'came' : later ? null : 'went');
    }
    // what Wi1 lacks of r1 is kept as places: holes the paper does not have
    const lacking = wi1.holes.filter((hole) => hole.lacking);
    assert.deepEqual(
      lacking.map(({ symbol }) => symbol.type),
      ['SlowCrescendoOff', 'SoftPedalOff', 'SustainPedalOff', 'SoftPedalOn'],
    );
    for (const hole of lacking) assert.ok(isIn(hole.symbol, r1) && hole.mark === null);
    // Wi1 is the only paper with the 59 holes R2 deleted
    const r2 = lineOf('R2');
    assert.equal(wi1.holes.filter((hole) => isIn(hole.symbol, r1) && !isIn(hole.symbol, r2)).length, 59);
  });
  it('have every hole where the copy itself has it, on the page’s clock, the bass at the low tracks', () => {
    for (const copy of paper.copies)
      for (const hole of copy.holes) {
        const own = hole.symbol.holes[copy.copy.siglum];
        if (!hole.lacking) assert.deepEqual(hole.mm, own);
        assert.ok(hole.msEnd > hole.ms);
        assert.ok(Math.abs(paper.mmAt(hole.ms) - hole.mm[0]) < 1e-6);
        assert.ok(hole.track >= 3 && hole.track <= 98);
        if (hole.key) assert.equal(hole.track, hole.pitch - 13);
      }
    // some 50 mm of paper go by in a second
    assert.ok(paper.speed > 0.045 && paper.speed < 0.055);
  });
  it('know for the take followed the hole each note is read from', () => {
    for (const copy of paper.copies) {
      assert.ok(copy.readFrom.size > 440, `${copy.copy.siglum}: ${copy.readFrom.size}`);
      for (const [note, hole] of copy.readFrom) {
        assert.equal(hole.note !== null, true);
        assert.ok(layers.notes.some((one) => one.id === note));
        assert.ok(hole.key);
      }
    }
  });
});

describe('where a copy’s paper lies on the sheet', () => {
  const sheet = { height: 750, top: 70, ppt: 0.06, down: 0 };
  const room = sheet.height - 4 - (sheet.top + 2);
  it('takes the sheet’s whole height under the ruler, the bass at the bottom, every track of the bar in it', () => {
    const fit = bandOf({ ...sheet, down: room / 2 }, st2, paper);
    assert.equal(fit.tall, false);
    assert.equal(fit.rest, room / 2);
    assert.ok(Math.abs(fit.top - (sheet.top + 2)) < 1e-9 && Math.abs(fit.bottom - (sheet.height - 4)) < 1e-9);
    assert.ok(fit.rowH > 6 && fit.rowH < 7);
    for (const track of [...TRACKS, ...KEYS, MIDDLE]) {
      assert.ok(fit.y(track) > fit.top && fit.y(track) < fit.bottom);
      assert.ok(Math.abs(fit.trackAt(fit.y(track)) - track) < 1e-9);
    }
    assert.ok(fit.y(KEYS[0]) > fit.y(KEYS[1]));
  });
  it('can be drawn up and down until its edge is at the sheet’s middle, clear of what lies over the roll', () => {
    const middle = sheet.top + 2 + room / 2;
    const [up, down] = [bandOf(sheet, st2, paper), bandOf({ ...sheet, down: 1e6 }, st2, paper)];
    assert.equal(up.over, room);
    assert.ok(Math.abs(up.top - middle) < 1e-9);
    assert.ok(Math.abs(down.bottom - middle) < 1e-9);
  });
  it('keeps the paper’s shape when gone into: as tall as the tracks are wide on the paper, and scrolled down', () => {
    for (const copy of paper.copies) {
      const near = bandOf({ ...sheet, ppt: 0.2 }, copy, paper);
      assert.equal(near.tall, true);
      // a track's width in pixels is its width in millimetres at the scale along the roll
      const mm = copy.copy.scan.separation / copy.copy.scan.pxPerMm;
      assert.ok(Math.abs(near.rowH - (0.2 / paper.speed) * mm) < 1e-9);
      assert.ok(mm > 3.1 && mm < 3.3, `${copy.copy.siglum}: ${mm} mm a track`);
      assert.ok(near.over > 2 * near.rest);
    }
  });
});

describe('what the page says at a copy', () => {
  const { bars } = described.piece;
  const { signature } = described.roll;
  it('says plainly what paper it is, what is marked on it, and whose its scan is', () => {
    const upper = copyIdle(st2, false);
    assert.equal(upper.said, 'R4 · St2');
    assert.equal(upper.where, 'St2 shows R4: 953 holes. Yellow: the 303 that r1 had not.');
    assert.deepEqual(
      upper.buttons.map(({ label, href }) => [label, href]),
      [['Scan: Stanford University Libraries', 'https://purl.stanford.edu/wv912mm2332']],
    );
    const lower = copyIdle(wi1, false);
    assert.equal(lower.said, 'r1 · Wi1');
    assert.equal(
      lower.where,
      'No copy shows r1 itself: Wi1 shows R1.1, 9 edits on, with 712 of r1’s 716 holes. Yellow: 12 that are not r1’s. Blue: 66 that are gone by R4. Dashed: the 4 it lacks (slow crescendo off, soft pedal off, sustain pedal off, soft pedal on).',
    );
    assert.match(lower.buttons[0].label, /^Scan: Collection Marc Widuch, via Roll Desk$/);
    assert.match(lower.buttons[0].href, /^https:\/\/welte225\.org\/[0-9a-f]{8}$/);
    assert.match(copyIdle(st2, true).where, /Its scan could not be fetched/);
  });
  it('says of a hole in one sentence whose text it came into and went out of, its symbol and its edits to open', () => {
    const came = st2.holes.find((hole) => hole.mark === 'came' && hole.key);
    assert.ok(came);
    const said = holeSaid(came, st2, paper, bars, signature);
    assert.match(said.where, /^track \d+, bar \d+.*: inserted in (R2|r3|R4)( \(.+\))?\.$/);
    assert.deepEqual(
      said.buttons.map(({ label }) => label.replace(/R2|r3|R4/, 'X')),
      ['Its symbol', 'The edit of X', 'Scan: Stanford University Libraries'],
    );
    assert.match(said.buttons[0].href, /^https:\/\/welte225\.org\/symbol_[0-9a-f]{8}$/);
    assert.match(said.buttons[1].href, /^https:\/\/welte225\.org\/[0-9a-f]{8}$/);
    // one of the first version's, gone by R4: on Wi1 it says which version deleted it
    const went = wi1.holes.find((hole) => hole.mark === 'went');
    assert.ok(went);
    const gone = holeSaid(went, wi1, paper, bars, signature);
    assert.match(gone.where, /: of r1’s text from the first, deleted in (R2|r3|R4)( \(.+\))?\.$/);
    // beside a hole's own buttons the scan is credited to its keeper alone
    assert.equal(gone.buttons.at(-1)?.label, 'Scan: Collection Marc Widuch');
    assert.match(gone.buttons.at(-1)?.title ?? '', /^Collection Marc Widuch, via Roll Desk\. /);
    // and of a hole Wi1 lacks, that the paper has none
    const lacking = wi1.holes.find((hole) => hole.lacking);
    assert.ok(lacking);
    assert.match(
      holeSaid(lacking, wi1, paper, bars, signature).where,
      /deleted in R1\.1.*; Wi1 has no such hole\.$/,
    );
  });
  it('gives an edit’s motivation in the edition’s own words where it has them', () => {
    const worded = wi1.holes
      .map((hole) => holeSaid(hole, wi1, paper, bars, signature).where)
      .filter((sentence) => sentence.includes('‘'));
    assert.ok(worded.length > 0);
    assert.ok(worded.some((sentence) => /\(‘[^’]+’\)/.test(sentence)));
  });
  it('credits a scan to its keeper: Stanford’s by the object its image service names', () => {
    assert.deepEqual(creditOf(st2.copy), {
      holder: 'Stanford University Libraries',
      href: 'https://purl.stanford.edu/wv912mm2332',
    });
    assert.equal(creditOf(wi1.copy).holder, 'Collection Marc Widuch, via Roll Desk');
  });
});

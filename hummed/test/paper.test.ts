// The copies at the ends of the fader's branches (page/paper.ts), where their paper lies on
// the sheet (holes.ts), their captions (paper-said.ts), and the scans' credits (scans.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { assemble } from '../src/page/assemble.ts';
import { COPIES } from '../src/page/fader.ts';
import { bandOf, KEYS, MIDDLE, TRACKS } from '../src/page/holes.ts';
import { layersOf } from '../src/page/layers/layers.ts';
import { isIn, lineTo, rollsFrom } from '../src/page/layers/read.ts';
import { copyIdle, holeSaid } from '../src/page/paper-said.ts';
import { paperOf } from '../src/page/paper.ts';
import type { DescribeStep } from '../src/page/remarks.ts';
import { creditOf } from '../src/page/scans.ts';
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
  corrections: null,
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

describe('the copies', () => {
  it('are St2, showing R4, and Wi1, showing R1.1, each held against the other from r1 on', () => {
    assert.deepEqual(
      paper.copies.map(({ copy, shows, for: stands, against, since }) => [
        copy.siglum,
        shows.siglum,
        stands.siglum,
        against?.siglum,
        since?.siglum,
      ]),
      [
        ['St2', 'R4', 'R4', 'R1.1', 'r1'],
        ['Wi1', 'R1.1', 'R1.1', 'R4', 'r1'],
      ],
    );
    // St2: what came since r1, and four holes of r1’s that R1.1 deleted (two of them the una corda’s)
    assert.deepEqual(st2.counts, {
      holes: 953,
      carried: 953,
      of: 953,
      came: 303,
      went: 4,
      lacking: 0,
      edits: 0,
    });
    // Wi1: R1.1’s twelve, and the 66 of r1’s that R4 has not
    assert.deepEqual(wi1.counts, {
      holes: 724,
      carried: 724,
      of: 724,
      came: 12,
      went: 66,
      lacking: 0,
      edits: 0,
    });
  });
  it('each stand for a take’s version, the preferred take’s on the upper branch', () => {
    assert.deepEqual(
      paper.copies.map(({ take }) => layers.takes[take].preferred),
      [true, false],
    );
    for (const copy of paper.copies) assert.equal(layers.takes[copy.take].version, copy.for.id);
  });
  it('mark came and went against the other copy’s version: since their common version, or of it', () => {
    const [r1, r11, r4] = [lineOf('r1'), lineOf('R1.1'), lineOf('R4')];
    for (const [copy, mine, theirs] of [
      [st2, r4, r11],
      [wi1, r11, r4],
    ] as const)
      for (const hole of copy.holes) {
        assert.ok(isIn(hole.symbol, mine) && !hole.lacking);
        const mark = isIn(hole.symbol, theirs) ? null : isIn(hole.symbol, r1) ? 'went' : 'came';
        assert.equal(hole.mark, mark, hole.symbol.id);
      }
    // Wi1 is the only paper with the 59 holes R2 deleted
    const r2 = lineOf('R2');
    assert.equal(wi1.holes.filter((hole) => isIn(hole.symbol, r1) && !isIn(hole.symbol, r2)).length, 59);
  });
  it('have every hole where the copy has it, on the page’s clock, the bass on low tracks', () => {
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
  it('know the hole each note is read from by the copy’s take', () => {
    for (const copy of paper.copies) {
      assert.ok(copy.readFrom.size > 440, `${copy.copy.siglum}: ${copy.readFrom.size}`);
      for (const [note, hole] of copy.readFrom) {
        assert.ok(layers.notes.some((one) => one.id === note));
        assert.ok(hole.key);
      }
    }
  });
  it('know how much longer the copy’s take sounds a key than its hole is: about the tracker bar’s width', () => {
    for (const copy of paper.copies) {
      assert.ok(copy.longer, copy.copy.siglum);
      const { ms, mm } = copy.longer;
      // some 30 ms, a millimetre and a half of paper going by at some 50 mm a second
      assert.ok(ms > 25 && ms < 36, `${copy.copy.siglum}: ${ms}`);
      assert.ok(mm > 1.2 && mm < 1.8, `${copy.copy.siglum}: ${mm}`);
      assert.ok(Math.abs(mm - ms * paper.speed) < 0.15);
    }
  });
});

describe('a copy’s band on the sheet', () => {
  const sheet = { height: 750, top: 70, ppt: 0.06, down: 0 };
  const room = sheet.height - 4 - (sheet.top + 2);
  it('fills the height under the ruler, bass at the bottom, with every track', () => {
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
  it('scrolls until either edge reaches the sheet’s middle', () => {
    const middle = sheet.top + 2 + room / 2;
    const [up, down] = [bandOf(sheet, st2, paper), bandOf({ ...sheet, down: 1e6 }, st2, paper)];
    assert.equal(up.over, room);
    assert.ok(Math.abs(up.top - middle) < 1e-9);
    assert.ok(Math.abs(down.bottom - middle) < 1e-9);
  });
  it('keeps the paper’s proportions when zoomed in, and scrolls', () => {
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

describe('a copy’s captions', () => {
  const { bars } = described.piece;
  const { spelledAt } = described.roll;
  it('say what paper it is, what is marked on it, and whose the scan is', () => {
    const upper = copyIdle(st2, false);
    assert.equal(upper.said, 'R4 · St2');
    assert.equal(
      upper.where,
      'St2 shows R4: 953 holes. Yellow: the 303 that came since r1, which R1.1 has not. Blue: the 4 of r1’s that R1.1 has not.',
    );
    assert.deepEqual(
      upper.buttons.map(({ label, href }) => [label, href]),
      [['Scan: Stanford University Libraries', 'https://purl.stanford.edu/wv912mm2332']],
    );
    const lower = copyIdle(wi1, false);
    assert.equal(lower.said, 'R1.1 · Wi1');
    assert.equal(
      lower.where,
      'Wi1 shows R1.1: 724 holes. Yellow: the 12 that came since r1, which R4 has not. Blue: the 66 of r1’s that R4 has not.',
    );
    assert.match(lower.buttons[0].label, /^Scan: Collection Marc Widuch, via Roll Desk$/);
    assert.match(lower.buttons[0].href, /^https:\/\/welte225\.org\/[0-9a-f]{8}$/);
    assert.match(copyIdle(st2, true).where, /Its scan could not be fetched/);
  });
  it('say of a hole which versions inserted and deleted it, linking its symbol and edits', () => {
    const came = st2.holes.find((hole) => hole.mark === 'came' && hole.key);
    assert.ok(came);
    const said = holeSaid(came, st2, paper, bars, spelledAt);
    assert.match(said.where, /^track \d+, bar \d+.*: inserted in (R2|r3|R4)( \(.+\))?\.$/);
    assert.deepEqual(
      said.buttons.map(({ label }) => label.replace(/R2|r3|R4/, 'X')),
      ['Its symbol', 'The edit of X', 'Scan: Stanford University Libraries'],
    );
    assert.match(said.buttons[0].href, /^https:\/\/welte225\.org\/symbol_[0-9a-f]{8}$/);
    assert.match(said.buttons[1].href, /^https:\/\/welte225\.org\/[0-9a-f]{8}$/);
    // one of r1's, gone by R4: on Wi1 it names the version that deleted it
    const went = wi1.holes.find((hole) => hole.mark === 'went');
    assert.ok(went);
    const gone = holeSaid(went, wi1, paper, bars, spelledAt);
    assert.match(gone.where, /: of r1’s text from the first, deleted in (R2|r3|R4)( \(.+\))?\.$/);
    // beside a hole's own links the scan is credited to its keeper alone
    assert.equal(gone.buttons.at(-1)?.label, 'Scan: Collection Marc Widuch');
    assert.match(gone.buttons.at(-1)?.title ?? '', /^Collection Marc Widuch, via Roll Desk\. /);
    // and of one of r1’s that R1.1 deleted, on St2, that R1.1 deleted it
    const dropped = st2.holes.find((hole) => hole.mark === 'went');
    assert.ok(dropped);
    assert.match(holeSaid(dropped, st2, paper, bars, spelledAt).where, /deleted in R1\.1/);
  });
  it('quote an edit’s motivation in the edition’s words where it has them', () => {
    const worded = wi1.holes
      .map((hole) => holeSaid(hole, wi1, paper, bars, spelledAt).where)
      .filter((sentence) => sentence.includes('‘'));
    assert.ok(worded.length > 0);
    assert.ok(worded.some((sentence) => /\(‘[^’]+’\)/.test(sentence)));
  });
  it('name a hole’s key as the score spells it there: the sharps of an F major piece are no flats', () => {
    const names = new Set(
      [st2, wi1].flatMap((copy) =>
        copy.holes
          .filter((hole) => hole.key)
          .map((hole) => holeSaid(hole, copy, paper, bars, spelledAt).said.replace(/\d+$/, '')),
      ),
    );
    assert.deepEqual([...names].filter((name) => name.length > 1).sort(), ['A♭', 'B♭', 'C♯', 'E♭', 'F♯']);
  });
  it('credit a scan to its keeper, Stanford’s by the object its image service names', () => {
    assert.deepEqual(creditOf(st2.copy), {
      holder: 'Stanford University Libraries',
      href: 'https://purl.stanford.edu/wv912mm2332',
    });
    assert.equal(creditOf(wi1.copy).holder, 'Collection Marc Widuch, via Roll Desk');
  });
});

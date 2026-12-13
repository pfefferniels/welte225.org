// The versions of the roll on the fader's line after the emulation (page/versions.ts): their holes
// on the page's clock and what changed from each to the next; where the roll lies on the sheet and
// how a moved hole's arrows are drawn (holes.ts); and what is said of them (versions-said.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { assemble } from '../src/page/assemble.ts';
import { VERSIONS } from '../src/page/fader.ts';
import { bandOf, COME, GO, KEYS, MIDDLE, MOVE, presenceOf, TRACKS } from '../src/page/holes.ts';
import { layersOf } from '../src/page/layers/layers.ts';
import { isIn, lineTo, rollsFrom } from '../src/page/layers/read.ts';
import { changeSaid, entityIri, motivationOf, versionIdle } from '../src/page/versions-said.ts';
import { movesOf, spanOf, takesAlong, timelineOf, type Change, type Hole } from '../src/page/versions.ts';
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
});
const layers = layersOf({ msm, mei, work });
const rolls = rollsFrom(JSON.parse(file('hummed/data/rolls.json')));
const made = timelineOf(rolls, layers, VERSIONS, described.laid.dateAt);
assert.ok(made);
const timeline = made;
const [r11, r2, r3, r4] = timeline.versions;
const lineOf = (siglum: string): string[] => {
  const version = rolls.versions.find((one) => one.siglum === siglum);
  assert.ok(version);
  return lineTo(rolls, version.id);
};
const ids = (holes: readonly Hole[]): string[] => holes.map(({ symbol }) => symbol.id).sort();

describe('the line of versions', () => {
  it('goes on in time from R1.1 by R2 and r3 to R4, each held against the one before it, the takes’ versions knowing their takes', () => {
    assert.deepEqual(
      timeline.versions.map(({ version, place, take, size, since }) => [
        version.siglum,
        place,
        take,
        size,
        since?.siglum,
      ]),
      [
        ['R1.1', 0, 1, 724, undefined],
        ['R2', 1, null, 829, 'R1.1'],
        ['r3', 2, null, 844, 'R2'],
        ['R4', 3, 0, 953, 'r3'],
      ],
    );
    for (const { take, version } of timeline.versions)
      if (take !== null) assert.equal(layers.takes[take].version, version.id);
    // the earliest changed nothing since an earlier one here
    assert.deepEqual([r11.changes, r11.moved], [[], []]);
  });
  it('has every hole of a version on it, and knows which versions have it', () => {
    const lines = VERSIONS.map(lineOf);
    for (const hole of timeline.holes) {
      assert.deepEqual(
        hole.in,
        lines.map((line) => isIn(hole.symbol, line)),
      );
      assert.ok(hole.in.some(Boolean));
    }
    const all = new Set(timeline.holes.map(({ symbol }) => symbol.id));
    for (const symbol of rolls.symbols)
      assert.equal(
        all.has(symbol.id),
        lines.some((line) => isIn(symbol, line)),
        symbol.id,
      );
  });
  it('has every difference from one version to the next as a change, each hole in one of them', () => {
    for (const version of timeline.versions.slice(1)) {
      const { place, changes } = version;
      const later = timeline.holes.filter((hole) => hole.in[place] && !hole.in[place - 1]);
      const earlier = timeline.holes.filter((hole) => !hole.in[place] && hole.in[place - 1]);
      const added = changes.flatMap((change) => change.added);
      const removed = changes.flatMap((change) => change.removed);
      assert.deepEqual(ids(added), ids(later), version.version.siglum);
      assert.deepEqual(ids(removed), ids(earlier), version.version.siglum);
      // in order along the roll
      const starts = changes.map((change) => spanOf(change).from);
      assert.deepEqual(
        starts,
        [...starts].sort((a, b) => a - b),
      );
    }
    assert.deepEqual(
      timeline.versions.map(({ changes }) => changes.length),
      [0, 142, 9, 73],
    );
  });
  it('has the later version’s edits make the changes, and the earlier one’s own undone where the later does not descend from it', () => {
    for (const { version, place, since, changes } of timeline.versions.slice(1)) {
      assert.ok(since);
      const [later, earlier] = [lineOf(version.siglum), lineOf(since.siglum)];
      for (const change of changes) {
        const edit = rolls.edits.find(({ id }) => id === change.edit.id);
        assert.ok(edit);
        assert.equal(change.edit.siglum, timeline.siglumOf(edit.version));
        if (change.undone) {
          assert.ok(earlier.includes(edit.version) && !later.includes(edit.version));
          // what it inserted is taken away, what it deleted comes back
          for (const hole of change.removed) assert.ok(edit.inserts.includes(hole.symbol.id));
          for (const hole of change.added) assert.ok(edit.deletes.includes(hole.symbol.id));
        } else {
          assert.ok(later.includes(edit.version) && !earlier.includes(edit.version));
          for (const hole of change.added) assert.ok(edit.inserts.includes(hole.symbol.id));
          for (const hole of change.removed) assert.ok(edit.deletes.includes(hole.symbol.id));
        }
        for (const hole of change.added) assert.ok(hole.in[place] && !hole.in[place - 1]);
        for (const hole of change.removed) assert.ok(!hole.in[place] && hole.in[place - 1]);
      }
    }
    // only R2 is held against a version it does not descend from: R1.1, whose nine edits it lacks
    assert.deepEqual(
      timeline.versions.map(({ changes }) => changes.filter((change) => change.undone).length),
      [0, 9, 0, 0],
    );
    assert.ok(r2.changes.filter((change) => change.undone).every((change) => change.edit.siglum === 'R1.1'));
  });
  it('has every hole on the page’s clock, the bass on low tracks, at the tracker bar’s pitch of R4’s copy', () => {
    for (const hole of timeline.holes) {
      assert.ok(hole.msEnd > hole.ms);
      assert.ok(Math.abs(timeline.mmAt(hole.ms) - hole.symbol.from) < 1e-6);
      assert.ok(Math.abs(timeline.msAt(hole.symbol.from) - hole.ms) < 1e-9);
      assert.ok(hole.track >= 3 && hole.track <= 98);
      assert.equal(hole.key, hole.symbol.kind === 'note');
      if (hole.key) assert.equal(hole.track, hole.pitch - 13);
    }
    // some 50 mm of paper go by in a second, and a track is a little over 3 mm wide
    assert.ok(timeline.speed > 0.045 && timeline.speed < 0.055);
    assert.ok(timeline.pitch > 3.1 && timeline.pitch < 3.3);
  });
  it('knows the hole of R1.1 its take reads each note from, whose readings turn into its holes', () => {
    assert.equal(layers.takes[timeline.take].version, r11.version.id);
    assert.equal(layers.takes[timeline.take].preferred, false);
    assert.ok(timeline.readFrom.size > 440, `${timeline.readFrom.size}`);
    for (const [note, hole] of timeline.readFrom) {
      assert.ok(layers.notes.some((one) => one.id === note));
      assert.ok(hole.key && hole.in[0]);
    }
  });
});

describe('a change', () => {
  const hole = (track: number, ms: number, msEnd = ms + 100): Hole => ({
    symbol: { id: `${track}-${ms}` } as Hole['symbol'],
    key: true,
    track,
    ms,
    msEnd,
    date: 0,
    pitch: track + 13,
    in: [],
  });
  it('lies from its first hole’s start to its last one’s end', () => {
    assert.deepEqual(spanOf({ added: [hole(40, 500)], removed: [hole(30, 200, 250), hole(50, 900, 950)] }), {
      from: 200,
      to: 950,
    });
  });
  it('moved a hole it took away where it added one on the same track, in order along the roll', () => {
    const [a, b, c, d, e] = [hole(40, 100), hole(40, 300), hole(41, 500), hole(40, 120), hole(40, 320)];
    const { moved, added, removed } = movesOf({ added: [d, e, hole(60, 0)], removed: [a, b, c] });
    assert.deepEqual(
      moved.map(([was, now]) => [was.ms, now.ms]),
      [
        [100, 120],
        [300, 320],
      ],
    );
    assert.deepEqual([added.map(({ track }) => track), removed.map(({ track }) => track)], [[60], [41]]);
  });
  it('is said to have added, taken away and moved as many holes as the version’s changes did', () => {
    const counts = timeline.versions.map(({ changes }) => {
      const all = changes.map(movesOf);
      return ['added', 'removed', 'moved'].map((kind) =>
        all.reduce((sum, one) => sum + one[kind as 'added' | 'removed' | 'moved'].length, 0),
      );
    });
    assert.deepEqual(counts, [
      [0, 0, 0],
      [134, 29, 42],
      [16, 1, 0],
      [116, 7, 9],
    ]);
    // the holes each version moved, from where they were to where it has them
    assert.deepEqual(
      timeline.versions.map(({ moved }) => moved.length),
      counts.map(([, , moved]) => moved),
    );
    for (const { place, moved } of timeline.versions)
      for (const [was, now] of moved) {
        assert.equal(was.track, now.track);
        assert.ok(was.in[place - 1] && !was.in[place] && now.in[place] && !now.in[place - 1]);
      }
  });
});

describe('the notes’ colour along the line', () => {
  it('is the colour of the copy whose take emulates the version, as at the emulation: R4’s St2’s, R1.1’s Wi1’s', () => {
    assert.deepEqual(takesAlong(timeline.versions, 0), { from: 1, to: 1, t: 0 });
    assert.deepEqual(takesAlong(timeline.versions, 3), { from: 0, to: 0, t: 0 });
  });
  it('goes from one to the other along the line, the versions between, which no take emulates, on the way', () => {
    assert.deepEqual(takesAlong(timeline.versions, 1), { from: 1, to: 0, t: 1 / 3 });
    assert.deepEqual(takesAlong(timeline.versions, 2.25), { from: 1, to: 0, t: 0.75 });
    // one take's version alone has its colour all along; with none, the notes have none
    const lone = [
      { place: 0, take: null },
      { place: 1, take: 1 },
      { place: 2, take: null },
    ];
    assert.deepEqual(takesAlong(lone, 0), { from: 1, to: 1, t: 0 });
    assert.deepEqual(takesAlong(lone, 2), { from: 1, to: 1, t: 0 });
    assert.equal(takesAlong([{ place: 0, take: null }], 0), null);
  });
});

describe('the roll’s band on the sheet', () => {
  const sheet = { height: 750, top: 70, ppt: 0.06, down: 0, under: 100 };
  /** The room under the ruler: clear of the stop's panel above and the controls below. */
  const [top, bottom] = [sheet.top + 120, sheet.height - sheet.under - 8];
  const room = bottom - top;
  it('fills the room under the stop’s panel and over the controls, bass at the bottom, with every track', () => {
    const fit = bandOf({ ...sheet, down: room / 2 }, timeline);
    assert.equal(fit.tall, false);
    assert.equal(fit.rest, room / 2);
    assert.ok(Math.abs(fit.top - top) < 1e-9 && Math.abs(fit.bottom - bottom) < 1e-9);
    assert.ok(fit.rowH > 4 && fit.rowH < 5);
    for (const track of [...TRACKS, ...KEYS, MIDDLE]) {
      assert.ok(fit.y(track) > fit.top && fit.y(track) < fit.bottom);
      assert.ok(Math.abs(fit.trackAt(fit.y(track)) - track) < 1e-9);
    }
    assert.ok(fit.y(KEYS[0]) > fit.y(KEYS[1]));
    // on a sheet too short for it, less is kept clear
    const short = { ...sheet, height: 400 };
    const low = bandOf({ ...short, down: bandOf(short, timeline).rest }, timeline);
    assert.ok(low.top > sheet.top && low.top < sheet.top + 120);
  });
  it('scrolls until either edge reaches the room’s middle', () => {
    const middle = top + room / 2;
    const [up, down] = [bandOf(sheet, timeline), bandOf({ ...sheet, down: 1e6 }, timeline)];
    assert.equal(up.over, room);
    assert.ok(Math.abs(up.top - middle) < 1e-9);
    assert.ok(Math.abs(down.bottom - middle) < 1e-9);
  });
  it('keeps the roll’s proportions when zoomed in, and scrolls', () => {
    const near = bandOf({ ...sheet, ppt: 0.2 }, timeline);
    assert.equal(near.tall, true);
    // a track's width in pixels is its width in millimetres at the scale along the roll
    assert.ok(Math.abs(near.rowH - (0.2 / timeline.speed) * timeline.pitch) < 1e-9);
    assert.ok(near.over > 2 * near.rest);
  });
});

describe('a change as it is made', () => {
  it('takes away, then moves, then adds: each in turn, a little overlapping', () => {
    assert.ok(GO[0] === 0 && COME[1] === 1);
    assert.ok(
      GO[0] < MOVE[0] && MOVE[0] < GO[1] && GO[1] < COME[0] && COME[0] < MOVE[1] && MOVE[1] < COME[1],
    );
  });
  it('fades out a hole the later version took away, fades in one it added, and keeps the rest', () => {
    for (const t of [0, 0.3, 0.5, 0.8, 1]) {
      assert.equal(presenceOf(true, true, t), 1);
      assert.equal(presenceOf(false, false, t), 0);
    }
    assert.deepEqual(
      [0, GO[1], 1].map((t) => presenceOf(true, false, t)),
      [1, 0, 0],
    );
    assert.deepEqual(
      [0, COME[0], 1].map((t) => presenceOf(false, true, t)),
      [0, 0, 1],
    );
    // what is taken away is gone before what is added comes
    assert.ok(presenceOf(true, false, 0.5) === 0 && presenceOf(false, true, 0.5) === 0);
  });
});

describe('what is said at the versions', () => {
  const { bars } = described.piece;
  it('says of a version how each one’s changes come from the earliest on, and links it in the edition', () => {
    const latest = versionIdle(r4, timeline);
    assert.equal(latest.said, 'R4');
    assert.equal(
      latest.where,
      'Of 953 holes. From R1.1 on, each version’s changes come in turn, 142 changes of R2, 9 of r3 and 73 of R4: the holes it took away fade out, those it moved go along their tracks, those it added fade in.',
    );
    assert.deepEqual(
      latest.buttons.map(({ label, href }) => [label, href]),
      [['R4 in the edition', entityIri(r4.version.id)]],
    );
    assert.match(latest.buttons[0].href, /^https:\/\/welte225\.org\/[0-9a-f]{8}$/);
    assert.equal(
      versionIdle(r3, timeline).where,
      'Of 844 holes. From R1.1 on, each version’s changes come in turn, 142 changes of R2 and 9 of r3: the holes it took away fade out, those it moved go along their tracks, those it added fade in.',
    );
    assert.equal(
      versionIdle(r2, timeline).where,
      'Of 829 holes. From R1.1 on, each version’s changes come in turn, 142 changes of R2: the holes it took away fade out, those it moved go along their tracks, those it added fade in.',
    );
    assert.equal(
      versionIdle(r11, timeline).where,
      'The earliest version here, of 724 holes: r1, the first, with 9 edits of its own.',
    );
  });
  it('says of a change why it was made, in the edition’s words where it has them, where it is and what it did', () => {
    const worded = r4.changes.find((change) =>
      Object.hasOwn(timeline.motivations, change.edit.motivation ?? ''),
    );
    assert.ok(worded);
    const said = changeSaid(worded, timeline, bars);
    assert.equal(said.said, motivationOf(worded, timeline));
    assert.equal(said.said, timeline.motivations[worded.edit.motivation ?? '']);
    assert.match(said.where, /^bar \d+.*: \d+ holes? (added|taken away|moved).* \(.+\), by an edit of R4\.$/);
    assert.deepEqual(
      said.buttons.map(({ label, href }) => [label, href]),
      [['The edit of R4', entityIri(worded.edit.id)]],
    );
    assert.deepEqual(said.tip[0], ['edit', 'R4']);
    // one said only to be technical
    const technical = r4.changes.find((change) => change.edit.motivation?.endsWith('/technical'));
    assert.ok(technical);
    assert.equal(changeSaid(technical, timeline, bars).said, 'A technical change');
  });
  it('says of a change undone that it was the earlier version’s own', () => {
    const undone = r2.changes.find((change) => change.undone);
    assert.ok(undone);
    const said = changeSaid(undone, timeline, bars);
    assert.match(said.where, /by an edit of R1\.1’s own, which the later version lacks\.$/);
    assert.deepEqual(said.tip[0], ['edit', 'R1.1’s, undone']);
  });
  it('names what an expression hole does in words', () => {
    const expression = (change: Change): boolean =>
      [...change.added, ...change.removed].some((hole) => !hole.key && hole.symbol.type !== undefined);
    const change = r4.changes.find(expression);
    assert.ok(change);
    assert.match(changeSaid(change, timeline, bars).where, /\((.+, )?[a-z]+( [a-z]+)+(, .+)?\)/);
  });
});

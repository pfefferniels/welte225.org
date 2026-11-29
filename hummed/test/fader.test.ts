// The described page's fader: its table of stops and of the ways between them, and the levels of
// elaboration as they are laid on the roll, from the pictures the player makes of them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { assemble } from '../src/described/assemble.ts';
import {
  levelAt,
  LEVELS,
  nearest,
  PIECE,
  placesOf,
  stageAt,
  STOPS,
  voicedAt,
  WAYS,
} from '../src/described/fader.ts';
import {
  broughtOut,
  layLevel,
  nextAt,
  pair,
  remarksAt,
  standingTo,
  type Ground,
} from '../src/described/levels.ts';
import type { DescribeStep } from '../src/described/remarks.ts';
import type { Picture } from '../src/shared/played.ts';
import { pictureOf, pictureTexts } from '../src/worker/played.ts';
import { loadReduction, ROOT } from '../tools/node-support.ts';

const file = (path: string): string => readFileSync(join(ROOT, '..', path), 'utf8');
const here = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const msm = file('mpm/score.msm');
const mpm = file('mpm/performance.mpm');
const described = assemble({
  msm,
  mei: file('mpm/transcription.mei'),
  mpm,
  work: JSON.parse(file('mpm/work.json')) as { provenance: { id: string; name: string }[] },
  remarks: JSON.parse(file('described/remarks.json')) as { provenance: DescribeStep[] },
});
const ground: Ground = {
  msAt: described.laid.msAt,
  notes: described.roll.notes,
  signature: described.roll.signature,
};
const texts = pictureTexts(
  {
    msm,
    mpm,
    halves: here('reduction/halves.mei'),
    quarters: here('reduction/quarters.mei'),
    accompaniment: here('reduction/harmonies.mei'),
    melody: JSON.parse(here('data/melody.json')) as string[],
  },
  loadReduction(),
);
const made = new Map<number, Picture>();
const pictureAt = (level: number): Picture => {
  const picture = made.get(level) ?? pictureOf(texts, LEVELS[level].elaboration);
  made.set(level, picture);
  return picture;
};
const median = (values: number[]): number => [...values].sort((a, b) => a - b)[values.length >> 1];

describe('the fader’s table', () => {
  it('begins at the ideas, goes through the seven levels by their names to the piece, and on to what it rests on', () => {
    assert.deepEqual(
      STOPS.map(({ label }) => label),
      [
        'Ideas',
        'halves',
        'accompaniment',
        'quarters',
        'quarters, at Grünfeld’s tempo',
        'piece on eighths',
        'piece on sixteenths',
        'piece',
        'Corrections',
        'Base Text',
        'r1',
        'R2 · St1',
        'R4 · St2',
      ],
    );
    assert.deepEqual(STOPS[0].shows, { the: 'ideas' });
    assert.deepEqual(
      STOPS.map((_, stop) => levelAt(stop)),
      [undefined, 0, 1, 2, 3, 4, 5, 6, undefined, undefined, undefined, undefined, undefined],
    );
    assert.equal(STOPS[PIECE + 1].label, 'piece');
    assert.equal(new Set(STOPS.map(({ key }) => key)).size, STOPS.length);
    for (const { key } of STOPS) assert.match(key, /^[a-z][a-z0-9-]*$/);
    assert.deepEqual(
      [...new Set(STOPS.map(({ group }) => group))],
      ['Ideas', 'The performance, reconstructed', 'What it rests on', 'The paper rolls'],
    );
    assert.deepEqual(
      STOPS.slice(PIECE + 2).map(({ shows }) => shows.the),
      ['corrected', 'readings', 'paper', 'paper', 'paper'],
    );
  });
  it('has a way from each stop to the next', () => {
    assert.equal(WAYS.length, STOPS.length - 1);
  });
  it('stands on the track from end to end, the groups a little apart, whatever is added on the right', () => {
    const places = placesOf(STOPS);
    assert.equal(places[0], 0);
    assert.ok(Math.abs(places[places.length - 1] - 1) < 1e-12);
    for (let i = 1; i < places.length; i++) assert.ok(places[i] > places[i - 1]);
    const [across, within] = [places[1] - places[0], places[2] - places[1]];
    assert.ok(across > within * 1.2);
    for (let i = 2; i < places.length; i++) {
      const way = STOPS[i].group === STOPS[i - 1].group ? within : across;
      assert.ok(Math.abs(places[i] - places[i - 1] - way) < 1e-12, `stop ${i}`);
    }
    // further groups to the right take their room from all alike
    const more = placesOf([...STOPS, { group: 'rolls' }, { group: 'rolls' }, { group: 'rolls' }]);
    assert.equal(more.length, STOPS.length + 3);
    assert.ok(Math.abs(more[more.length - 1] - 1) < 1e-12);
    for (let i = 1; i < more.length; i++) assert.ok(more[i] > more[i - 1]);
    assert.ok(Math.abs(more[2] / more[1] - places[2] / places[1]) < 1e-12);
  });
  it('knows the stop a place is nearest', () => {
    assert.equal(nearest(0), 0);
    assert.equal(nearest(0.49), 0);
    assert.equal(nearest(0.51), 1);
    assert.equal(nearest(6.7), 7);
    assert.equal(nearest(99), STOPS.length - 1);
    assert.equal(nearest(-3), 0);
  });
});

describe('what the roll shows along the fader', () => {
  it('is the page as it is at the ideas: the words and the roll’s own notes, no level', () => {
    const stage = stageAt(0);
    assert.equal(stage.words, 1);
    assert.equal(stage.roll, 1);
    assert.equal(stage.right.amount, 0);
    assert.equal(stage.left.stop, 0);
  });
  it('is one level at its stop, whole, from whichever side it is come to', () => {
    for (let stop = 1; stop < STOPS.length; stop++) {
      const stage = stageAt(stop);
      assert.equal(stage.words, 0, `words at ${stop}`);
      assert.equal(stage.roll, 0, `the roll’s notes at ${stop}`);
      const whole = [stage.left, stage.right].filter(({ amount }) => amount === 1);
      assert.deepEqual(
        whole.map((side) => side.stop),
        [stop],
        `stop ${stop}`,
      );
      // a hair to either side nothing has leapt
      for (const near of [stageAt(stop - 1e-6), stageAt(Math.min(stop + 1e-6, STOPS.length - 1))]) {
        const there = [near.left, near.right].find((side) => side.stop === stop);
        assert.ok(there && there.amount > 0.999, `beside stop ${stop}`);
        assert.ok(near.words < 1e-3 && near.roll < 1e-3);
      }
    }
  });
  it('lets the words go first on the way from the ideas, and the first level come in behind', () => {
    const [early, half, late] = [stageAt(0.2), stageAt(0.5), stageAt(0.8)];
    assert.ok(early.words > 0.5 && early.words < 1);
    assert.equal(early.right.amount, 0);
    assert.equal(half.words, 0);
    assert.ok(half.right.amount > 0 && half.right.amount < 0.5);
    assert.equal(late.roll, 0);
    assert.ok(late.right.amount > 0.5 && late.right.amount < 1);
  });
  it('passes from a level to the next continuously: one goes as the other comes, what both play moves', () => {
    for (let stop = 1; stop < STOPS.length - 1; stop++) {
      let before = stageAt(stop + 1e-9);
      for (let step = 1; step < 50; step++) {
        const stage = stageAt(stop + step / 50);
        assert.ok(Math.abs(stage.left.amount + stage.right.amount - 1) < 1e-12);
        assert.ok(stage.move >= before.move && stage.move - before.move < 0.04);
        assert.ok(stage.right.amount >= (step === 1 ? 0 : before.right.amount));
        before = stage;
      }
      assert.equal(stageAt(stop + 0.5).move, 0.5);
    }
  });
  it('changes nowhere by a leap, from one end to the other', () => {
    const amounts = (at: number): number[] => {
      const { words, roll, left, right } = stageAt(at);
      // what each stop shows of its own, whichever side of the place it is on
      const shown = STOPS.map((_, stop) =>
        left.stop === stop ? left.amount : right.stop === stop ? right.amount : 0,
      );
      return [words, roll, ...shown.slice(1)];
    };
    for (let at = 0; at < STOPS.length - 1; at += 0.004) {
      const [a, b] = [amounts(at), amounts(at + 0.004)];
      a.forEach((amount, k) => {
        assert.ok(Math.abs(b[k] - amount) < 0.03, `at ${at.toFixed(3)}, ${k}`);
      });
    }
  });
  it('has as much of the voice’s line as the levels have of the voice', () => {
    assert.ok(LEVELS[0].voiced > 0.8 && LEVELS[PIECE].voiced < 0.1);
    for (let level = 1; level < LEVELS.length; level++) assert.ok(LEVELS[level].voiced <= 1);
    assert.equal(voicedAt(stageAt(1)), LEVELS[0].voiced);
    assert.equal(voicedAt(stageAt(0.6)), LEVELS[0].voiced);
    assert.equal(voicedAt(stageAt(4.5)), (LEVELS[3].voiced + LEVELS[4].voiced) / 2);
  });
});

describe('a level laid on the roll', () => {
  it('puts a time of the performance where the roll has its place in the score', () => {
    // a performance at another tempo: a quarter a second, then half a second
    const picture: Picture = {
      elaboration: 0,
      piano: [
        { pitch: 60, date: 0, on: 0, off: 900, velocity: 60, part: 'harmonies' },
        { pitch: 64, date: 720, on: 1000, off: 1400, velocity: 80, part: 'harmonies' },
        // rolled: a tenth of a second after its beat, which lasts half a second there
        { pitch: 67, date: 720, on: 1100, off: 1500, velocity: 70, part: 'harmonies' },
      ],
      voice: [{ pitch: 48, date: 0, end: 1440, on: 0, off: 1500 }],
      clock: [
        [0, 0],
        [720, 1000],
        [1440, 1500],
      ],
      playhead: [
        [0, 0],
        [720, 1000],
        [1440, 1500],
      ],
    };
    const level = layLevel(picture, ground);
    const [loud, rolled, first] = level.notes;
    assert.deepEqual([loud.pitch, rolled.pitch, first.pitch], [64, 67, 60]);
    assert.ok(Math.abs(first.sounded.ms - ground.msAt(0)) < 1e-6);
    assert.ok(Math.abs(loud.sounded.ms - ground.msAt(720)) < 1e-6);
    // what it does between two points of its clock is kept, in proportion
    assert.ok(Math.abs(rolled.sounded.ms - ground.msAt(720 + 720 / 5)) < 1e-6);
    assert.ok(Math.abs(first.sounded.msEnd - ground.msAt(648)) < 1e-6);
    assert.ok(Math.abs(level.voice[0].msEnd - ground.msAt(1440)) < 1e-6);
    assert.ok(Math.abs(level.headAt(720) - ground.msAt(720)) < 1e-6);
    // a reduction's notes are the piano's own, spelled in the key, on the staff their pitch is on
    assert.deepEqual(
      level.notes.map(({ hand, staff, id }) => [hand, staff, id]),
      Array.from({ length: 3 }, () => [0, 'treble', null]),
    );
    assert.equal(level.voice[0].staff, 'bass');
    assert.equal(new Set([...level.notes, ...level.voice].map(({ key }) => key)).size, 4);
  });
  it('has the piece where the roll has it: every note of the score, on its staff, in its hand', () => {
    const level = layLevel(pictureAt(PIECE), ground);
    const byId = new Map(level.notes.flatMap((note) => (note.id === null ? [] : [[note.id, note] as const])));
    const apart: number[] = [];
    for (const note of described.roll.notes) {
      const laid = byId.get(note.id);
      assert.ok(laid, note.id);
      assert.deepEqual([laid.staff, laid.step, laid.hand], [note.staff, note.step, note.part], note.id);
      apart.push(Math.abs(laid.sounded.ms - note.mpm.ms));
    }
    // the level is the MPM a little exaggerated (×1.1): within some ms of the MPM as it is
    assert.ok(median(apart) < 8, `median ${median(apart)}`);
    assert.ok(apart.filter((ms) => ms < 40).length > 0.95 * apart.length);
    assert.equal(new Set(level.notes.map(({ key }) => key)).size, level.notes.length);
  });
  it('keeps the bars where they are, however fast a level goes', () => {
    for (const index of [0, 3]) {
      const picture = pictureAt(index);
      const level = layLevel(picture, ground);
      // its clock runs at another tempo, and its notes still stand by the roll's beats: each within
      // a quarter of where the roll has the place it is written on (a chord rolled, a note struck
      // inexactly, takes as much of the beat as it does in its own performance)
      const lasts = picture.clock[picture.clock.length - 1][1];
      assert.ok(index === 0 ? lasts < 0.6 * described.roll.total : lasts > 0.8 * described.roll.total);
      const near = level.notes.filter(
        ({ date, sounded }) => sounded.ms > ground.msAt(date - 720) && sounded.ms < ground.msAt(date + 720),
      );
      assert.ok(near.length > 0.98 * level.notes.length, `level ${index}`);
      const far = level.notes.map((note) => Math.abs(note.sounded.ms - ground.msAt(note.date)));
      assert.ok(median(far) < 150, `level ${index}: ${median(far)}`);
      assert.ok(level.notes.every(({ hand, id }) => hand === 0 && id === null));
      assert.ok(level.voice.length > 20);
      for (let k = 1; k < level.voice.length; k++) assert.ok(level.voice[k].ms >= level.voice[k - 1].ms);
    }
  });
  it('finds the same notes in two levels: the piece’s own stay, what is struck again comes and goes', () => {
    const eighths = layLevel(pictureAt(4), ground);
    const piece = layLevel(pictureAt(PIECE), ground);
    const { both, left, right } = pair(eighths.notes, piece.notes);
    const score = new Set(described.roll.notes.map(({ id }) => id));
    assert.ok(both.length >= score.size);
    for (const [a, b] of both) assert.equal(a.key, b.key);
    // what only the eighths have: the strikes again, and a few notes that are none of the score's
    assert.ok(left.length > 100);
    assert.ok(left.filter(({ key }) => !key.includes('+')).every(({ id }) => id === null));
    assert.ok(left.filter(({ id }) => id === null).length < 10 && right.length < 10);
    // a note of the score the roll does not play is still the same note from level to level
    const unplayed = both.filter(([a]) => a.id !== null && !score.has(a.id));
    assert.ok(unplayed.length > 0);
    // the quarters twice: the same notes, at another tempo
    const [slow, inTempo] = [layLevel(pictureAt(2), ground), layLevel(pictureAt(3), ground)];
    const quarters = pair(slow.notes, inTempo.notes);
    assert.equal(quarters.both.length, slow.notes.length);
    assert.deepEqual([quarters.left.length, quarters.right.length], [0, 0]);
    // a reduction and the piece share nothing
    assert.equal(pair(slow.notes, piece.notes).both.length, 0);
  });
});

describe('an idea at a level', () => {
  const marked = described.marked.find(({ remark }) => remark.text === 'Spannung aufbauen');
  assert.ok(marked);
  const { heard } = marked;
  assert.ok(heard);
  const { about } = marked.remark;

  it('has its own notes, what is played around them, and the rest', () => {
    const standing = standingTo(marked);
    const of = ({ id, date, pitch }: { id: string; date: number; pitch: number }): string =>
      standing({ id, date, pitch });
    assert.equal(of(marked.own[0]), 'own');
    assert.equal(of(marked.around[0]), 'around');
    const elsewhere = described.roll.notes[described.roll.notes.length - 1];
    assert.equal(of(elsewhere), 'beside');
    // what a level plays in its passage that is no note of the score: a reduction's chord, a strike again
    assert.equal(standing({ id: null, date: about.from, pitch: 50 }), 'own');
    assert.equal(standing({ id: null, date: about.to, pitch: 50 }), 'around');
    assert.equal(standing({ id: null, date: heard.to, pitch: 50 }), 'beside');
    assert.equal(standing({ id: null, date: heard.from - 1, pitch: 50 }), 'beside');
  });
  it('is drawn where the picture with it brought out has its passage, the rest as the level is', () => {
    const picture = pictureAt(3);
    const plain = layLevel(picture, ground);
    const emphasis = {
      ids: described.written.get(marked.remark.id)?.ids ?? [],
      factor: 1.9,
      attenuation: 0.35,
    };
    assert.ok(emphasis.ids.length > 0);
    const out = pictureOf(texts, LEVELS[3].elaboration, emphasis);
    const level = broughtOut(plain, layLevel(out, ground, picture.clock, heard.from), heard);
    assert.equal(level.notes.length, plain.notes.length);
    const before = new Map(plain.notes.map((note) => [note.key, note]));
    let moved = 0;
    for (const note of level.notes) {
      const was = before.get(note.key);
      assert.ok(was, note.key);
      const within = note.date >= heard.from && note.date < heard.to;
      if (!within) assert.equal(note, was);
      else if (
        Math.abs(note.sounded.ms - was.sounded.ms) > 5 ||
        note.sounded.velocity !== was.sounded.velocity
      )
        moved++;
    }
    assert.ok(moved > 0);
    // set together where the passage begins: the line starts where the level has that place
    assert.ok(Math.abs(level.headAt(heard.from) - plain.headAt(heard.from)) < 60);
    assert.equal(level.headAt(heard.to + 720), plain.headAt(heard.to + 720));
  });
  it('is found by a click on its place: the most local remark first, then the next larger', () => {
    const date = about.from + 10;
    const there = remarksAt(described.marked, date);
    assert.ok(there.length > 1);
    assert.ok(there.includes(marked));
    for (const { remark } of there) assert.ok(remark.about.from <= date && date < remark.about.to);
    for (let k = 1; k < there.length; k++) {
      const length = (one: (typeof there)[number]): number => one.remark.about.to - one.remark.about.from;
      assert.ok(length(there[k]) >= length(there[k - 1]));
    }
    assert.equal(nextAt(described.marked, date, null), there[0]);
    assert.equal(nextAt(described.marked, date, there[0]), there[1]);
    // after the largest, the most local again; from a remark of another place, the most local here
    assert.equal(nextAt(described.marked, date, there[there.length - 1]), there[0]);
    const other = described.marked.find((one) => !there.includes(one)) ?? null;
    assert.equal(nextAt(described.marked, date, other), there[0]);
    assert.equal(nextAt(described.marked, -5, null), null);
  });
});

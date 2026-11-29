// The described page's fader: its table of stops and of the ways between them; and a chosen idea's
// own slider: the table that ties how strongly it is brought out to what its passage is played
// as, and those settings as they are laid on the roll from the pictures the player makes of them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { assemble } from '../src/described/assemble.ts';
import {
  COPIES,
  END,
  endOf,
  FORK,
  GIVING_WAY,
  IDEAS,
  INNER,
  nearest,
  PIECE as PLAYED_PIECE,
  placeOf,
  placesOf,
  stageAt,
  STOPS,
  TURNS,
  WAYS,
} from '../src/described/fader.ts';
import {
  broughtOut,
  layLevel,
  pair,
  standingTo,
  voicedAt,
  within,
  type Ground,
} from '../src/described/levels.ts';
import {
  COARSE,
  elaborationOf,
  FINE,
  positionOf,
  settingAt,
  START,
  STRETCHES,
  WRITTEN,
  WRITTEN_STRENGTH,
} from '../src/described/local.ts';
import type { DescribeStep } from '../src/described/remarks.ts';
import type { Picture } from '../src/shared/played.ts';
import { pianoPlays, voiceDb } from '../src/shared/shape.ts';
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
/** The settings a chosen idea's slider goes through: the voice with the accompaniment, the piece, the piece in sixteenths. */
const [ACCOMPANIMENT, PIECE, SIXTEENTHS] = STRETCHES.map(elaborationOf);
const made = new Map<number, Picture>();
const pictureAt = (elaboration: number): Picture => {
  const picture = made.get(elaboration) ?? pictureOf(texts, elaboration);
  made.set(elaboration, picture);
  return picture;
};
const median = (values: number[]): number => [...values].sort((a, b) => a - b)[values.length >> 1];

describe('the fader’s table', () => {
  it('goes from the inner voice by the ideas to what the reconstruction rests on, and forks there to the copies of the roll', () => {
    assert.deepEqual(
      STOPS.map(({ label, key, group, shows, branch }) => [label, key, group, shows.the, branch]),
      [
        ['Inner voice', 'inner-voice', 'Inner voice', 'inner', undefined],
        ['Ideas', 'ideas', 'Ideas', 'ideas', undefined],
        ['Corrections', 'corrections', '', 'corrected', undefined],
        ['Base Text', 'base-text', '', 'readings', undefined],
        ['R4 · St2', 'st2', 'On paper', 'copy', 0],
        ['r1 · Wi1', 'wi1', 'On paper', 'copy', 1],
      ],
    );
    assert.equal(IDEAS, 1);
    assert.equal(new Set(STOPS.map(({ key }) => key)).size, STOPS.length);
    for (const { key } of STOPS) assert.match(key, /^[a-z][a-z0-9-]*$/);
  });
  it('keeps which copy stands on which branch as data: the version its paper shows, and the one it stands for', () => {
    assert.deepEqual(COPIES, [
      { copy: 'St2', shows: 'R4', for: 'R4' },
      { copy: 'Wi1', shows: 'R1.1', for: 'r1' },
    ]);
    assert.deepEqual([FORK, END], [3, 4]);
    assert.deepEqual([endOf(0), endOf(1)], [4, 5]);
    assert.deepEqual(placeOf(2), { at: 2, branch: null });
    assert.deepEqual(placeOf(4), { at: 4, branch: 0 });
    assert.deepEqual(placeOf(5), { at: 4, branch: 1 });
  });
  it('has a way from each stop to the next along the way taken, the same out of the fork along either branch', () => {
    assert.equal(WAYS.length, END);
    assert.equal(TURNS.length, END);
  });
  it('stands on the track from end to end, the way from the ideas widest, the groups a little apart, the branches’ ends one over the other', () => {
    const places = placesOf(STOPS);
    assert.equal(places.length, END + 1);
    assert.equal(places[0], 0);
    assert.ok(Math.abs(places[places.length - 1] - 1) < 1e-12);
    for (let i = 1; i < places.length; i++) assert.ok(places[i] > places[i - 1]);
    const [inner, ideas, within, across] = [1, 2, 3, 4].map((i) => places[i] - places[i - 1]);
    // the way along which the piece is played ever less exaggerated has a third of the track and more
    assert.ok(ideas > 1 / 3 && ideas > inner && ideas > across);
    assert.ok(across > within * 1.2);
  });
  it('knows the stop a place is nearest, on the branch taken', () => {
    assert.equal(nearest(0), 0);
    assert.equal(nearest(0.49), 0);
    assert.equal(nearest(0.51), 1);
    // on the way from the ideas, where their words are half gone
    assert.equal(nearest(1.51), 1);
    assert.equal(nearest(1 + TURNS[1] - 1e-3), 1);
    assert.equal(nearest(1 + TURNS[1] + 1e-3), 2);
    assert.equal(nearest(2.49), 2);
    assert.equal(nearest(2.51), 3);
    assert.equal(nearest(3.4, 1), 3);
    assert.equal(nearest(3.6, 0), 4);
    assert.equal(nearest(3.6, 1), 5);
    assert.equal(nearest(99, 1), 5);
    assert.equal(nearest(-3), 0);
  });
});

describe('what the roll shows along the fader, and what is played', () => {
  it('is the inner voice alone at the inner voice: its voice, no words, none of the roll’s notes, the melody sung over the accompaniment', () => {
    const stage = stageAt(0);
    assert.deepEqual([stage.words, stage.roll], [0, 0]);
    assert.deepEqual(stage.left, { stop: 0, amount: 1 });
    assert.deepEqual(stage.played, { elaboration: INNER, factor: 1, hum: null });
    assert.equal(pianoPlays(INNER), 'accompaniment');
  });
  it('lets the ideas come slowly on the way from the inner voice, and its voice go', () => {
    const [early, half, late] = [stageAt(0.2), stageAt(0.5), stageAt(0.8)];
    assert.equal(early.words, 0);
    assert.ok(early.left.amount > 0.5);
    assert.ok(half.words > 0 && half.words < 0.5 && half.left.amount > 0 && half.left.amount < 0.5);
    assert.ok(late.words > 0.5 && late.left.amount === 0);
    // what is played is the inner voice's up to half way, the ideas' from there
    assert.equal(stageAt(0.49).played.elaboration, INNER);
    assert.deepEqual(stageAt(0.5).played, stageAt(IDEAS).played);
  });
  it('is the page as it is at the ideas: the words and the roll’s own notes, the piece as exaggerated as it goes, hummed over as the inner voice sings', () => {
    const stage = stageAt(IDEAS);
    assert.deepEqual([stage.words, stage.roll, stage.right.amount], [1, 1, 0]);
    assert.equal(stage.left.stop, IDEAS);
    assert.equal(stage.played.elaboration, PLAYED_PIECE);
    // the same setting as an idea's slider has written
    assert.equal(PLAYED_PIECE, PIECE);
    assert.equal(pianoPlays(PLAYED_PIECE), 'piece');
    assert.equal(stage.played.factor, 1.9);
    assert.ok(Math.abs((stage.played.hum ?? 0) - 10 ** (voiceDb(INNER) / 20)) < 1e-3);
  });
  it('is what a stop shows, whole, at that stop, from whichever side it is come to', () => {
    for (let stop = IDEAS + 1; stop < STOPS.length; stop++) {
      const { at, branch } = placeOf(stop);
      const stage = stageAt(at, branch ?? 0);
      assert.equal(stage.words, 0, `words at ${stop}`);
      assert.equal(stage.roll, 0, `the roll’s notes at ${stop}`);
      const whole = [stage.left, stage.right].filter(({ amount }) => amount === 1);
      assert.deepEqual(
        whole.map((side) => side.stop),
        [stop],
        `stop ${stop}`,
      );
      // a hair to either side nothing has leapt
      for (const near of [stageAt(at - 1e-6, branch ?? 0), stageAt(Math.min(at + 1e-6, END), branch ?? 0)]) {
        const there = [near.left, near.right].find((side) => side.stop === stop);
        assert.ok(there && there.amount > 0.999, `beside stop ${stop}`);
        assert.ok(near.words < 1e-3 && near.roll < 1e-3);
      }
    }
  });
  it('leads out of the fork to the copy of the branch taken, the readings becoming its holes as far as the way is gone', () => {
    for (const branch of [0, 1]) {
      const half = stageAt(FORK + 0.5, branch);
      assert.equal(half.left.stop, FORK);
      assert.equal(half.right.stop, endOf(branch));
      assert.deepEqual([half.left.amount, half.right.amount, half.move], [0.5, 0.5, 0.5]);
      assert.equal(STOPS[half.right.stop].shows.the, 'copy');
    }
    // up to the fork the branch says nothing
    assert.deepEqual(stageAt(2.3, 0), stageAt(2.3, 1));
  });
  it('holds the ideas over the way from them, the piece ever less exaggerated and ever more quietly hummed over, until it is his', () => {
    let before = stageAt(IDEAS).played;
    for (const gone of [0.1, 0.3, 0.6, GIVING_WAY]) {
      const stage = stageAt(IDEAS + gone);
      assert.deepEqual([stage.words, stage.roll, stage.right.amount], [1, 1, 0], `at ${gone}`);
      assert.ok(stage.played.factor < before.factor, `at ${gone}`);
      assert.ok((stage.played.hum ?? 0) < (before.hum ?? 0), `at ${gone}`);
      before = stage.played;
    }
    // where the ideas give way the piece is played as Grünfeld plays it, and after them
    const his = { elaboration: PLAYED_PIECE, factor: 1, hum: null };
    for (const [at, branch] of [
      [IDEAS + GIVING_WAY, 0],
      [IDEAS + 0.95, 0],
      [2, 0],
      [2.5, 0],
      [END, 1],
    ])
      assert.deepEqual(stageAt(at, branch).played, his);
    // the factors are hundredths, from as much as there is to as it is
    assert.equal(stageAt(IDEAS + GIVING_WAY / 2).played.factor, 1.45);
    // the thumb is at the ideas until their words are half gone
    assert.ok(Math.abs(stageAt(IDEAS + TURNS[1]).words - 0.5) < 1e-9);
  });
  it('lets the words give way first past that point, and what the roll gave come in behind', () => {
    const past = (part: number): number => IDEAS + GIVING_WAY + (1 - GIVING_WAY) * part;
    const [early, half, late] = [stageAt(past(0.2)), stageAt(past(0.5)), stageAt(past(0.8))];
    assert.ok(early.words > 0.5 && early.words < 1);
    assert.equal(early.right.amount, 0);
    assert.equal(half.words, 0);
    assert.ok(half.right.amount > 0 && half.right.amount < 0.5);
    assert.equal(late.roll, 0);
    assert.ok(late.right.amount > 0.5 && late.right.amount < 1);
    assert.equal(STOPS[late.right.stop].shows.the, 'corrected');
  });
  it('passes from the corrections to the base text continuously: a note comes apart as far as the way is gone', () => {
    let before = stageAt(2 + 1e-9);
    for (let step = 1; step < 50; step++) {
      const stage = stageAt(2 + step / 50);
      assert.ok(Math.abs(stage.left.amount + stage.right.amount - 1) < 1e-12);
      assert.ok(stage.move >= before.move && stage.move - before.move < 0.04);
      assert.ok(stage.right.amount >= (step === 1 ? 0 : before.right.amount));
      before = stage;
    }
    assert.equal(stageAt(2.5).move, 0.5);
  });
  it('changes nowhere by a leap, from one end to the other', () => {
    const amounts = (at: number): number[] => {
      const { words, roll, left, right } = stageAt(at);
      // what each stop shows of its own, whichever side of the place it is on
      const shown = STOPS.map((_, stop) =>
        left.stop === stop ? left.amount : right.stop === stop ? right.amount : 0,
      );
      return [words, roll, ...shown];
    };
    for (let at = 0; at < END; at += 0.001) {
      const [a, b] = [amounts(at), amounts(at + 0.001)];
      a.forEach((amount, k) => {
        assert.ok(Math.abs(b[k] - amount) < 0.03, `at ${at.toFixed(3)}, ${k}`);
      });
    }
  });
});

describe('a chosen idea’s slider', () => {
  it('goes through three ways of playing its passage, by their names, the strength rising all the way', () => {
    assert.deepEqual(
      STRETCHES.map(({ name, plays }) => [name, plays]),
      [
        ['voice and accompaniment', 'accompaniment'],
        ['as written', 'piece'],
        ['as written, in sixteenths', 'piece on sixteenths'],
      ],
    );
    assert.equal(STRETCHES.at(-1)?.to, 1);
    STRETCHES.forEach(({ to, strength }, k) => {
      const before = k === 0 ? null : STRETCHES[k - 1];
      assert.ok(to > (before?.to ?? 0));
      assert.ok(strength[1] > strength[0]);
      // where one stretch ends the next begins, as strong
      if (before) assert.equal(strength[0], before.strength[1]);
    });
    assert.equal(STRETCHES[WRITTEN].plays, 'piece');
    const [, written] = STRETCHES;
    assert.ok(WRITTEN_STRENGTH >= written.strength[0] && WRITTEN_STRENGTH <= written.strength[1]);
  });
  it('starts in its middle, as written, from the voice with the accompaniment to its most in sixteenths', () => {
    assert.deepEqual(settingAt(START), { stretch: 1, strength: 1.6 });
    // as strongly as the fader exaggerates everything: where the strength is that, at the ends beyond them
    assert.deepEqual([positionOf(1.3), positionOf(1.9)], [0, 1]);
    assert.ok(Math.abs(positionOf(1.6) - 0.5) < 1e-12);
    assert.deepEqual([positionOf(1), positionOf(2.5)], [0, 1]);
    for (let k = 0; k <= 60; k++) {
      const strength = Math.round((1.3 + k / 100) * 100) / 100;
      assert.equal(settingAt(positionOf(strength)).strength, strength);
    }
    assert.deepEqual(settingAt(0), { stretch: 0, strength: 1.3 });
    assert.deepEqual(settingAt(1), { stretch: 2, strength: 1.9 });
    assert.deepEqual(settingAt(-1), settingAt(0));
    assert.deepEqual(settingAt(7), settingAt(1));
    // a place where two stretches meet is the beginning of the second
    assert.deepEqual(settingAt(1 / 3), { stretch: 1, strength: 1.5 });
    assert.deepEqual(settingAt(2 / 3), { stretch: 2, strength: 1.7 });
    assert.equal(settingAt(1 / 3 - 1e-6).stretch, 0);
    // it has no steps: along it the strength never falls, and rises by hundredths
    const along = Array.from({ length: 601 }, (_, k) => settingAt(k / 600));
    for (let k = 1; k < along.length; k++) {
      assert.ok(along[k].strength >= along[k - 1].strength);
      assert.ok(along[k].strength - along[k - 1].strength <= 0.011);
      assert.ok(along[k].stretch >= along[k - 1].stretch);
    }
    assert.equal(new Set(along.map(({ strength }) => strength)).size, 61);
    // the keys take it finely, and by a larger step
    assert.deepEqual([FINE, COARSE], [0.01, 0.1]);
  });
  it('names settings of the front page’s table, with as much of the voice’s line as they have of the voice', () => {
    assert.ok(ACCOMPANIMENT < SIXTEENTHS && SIXTEENTHS < PIECE);
    assert.ok(voicedAt(ACCOMPANIMENT) > 0.8);
    assert.ok(voicedAt(PIECE) < 0.1 && voicedAt(SIXTEENTHS) < 0.1);
    assert.ok(voicedAt(0) <= 1);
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
      // the pedals keep to the tempo: down on the second beat, up again halfway through it
      pedals: {
        sustain: [
          { date: 720, at: 1000, value: 127 },
          { date: 1080, at: 1250, value: 0 },
        ],
        soft: [{ date: 0, at: 0, value: 64 }],
      },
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
    // the pedals' moves stand where the roll has their places in the score, in the order of time
    assert.deepEqual(
      level.pedals.map(({ kind, date, value }) => [kind, date, value]),
      [
        ['soft', 0, 64],
        ['sustain', 720, 127],
        ['sustain', 1080, 0],
      ],
    );
    for (const move of level.pedals) assert.ok(Math.abs(move.ms - ground.msAt(move.date)) < 1e-6);
    // a reduction's notes are the piano's own, spelled in the key, each at its position: E4, G4
    // and middle C, and the voice's C3 an octave of seven positions under that
    assert.deepEqual(
      level.notes.map(({ hand, step, id }) => [hand, step, id]),
      [30, 32, 28].map((step) => [0, step, null]),
    );
    assert.equal(level.voice[0].step, 21);
    assert.equal(new Set([...level.notes, ...level.voice].map(({ key }) => key)).size, 4);
  });
  it('has the piece where the roll has it: every note of the score, at its position, in its hand', () => {
    const level = layLevel(pictureAt(PIECE), ground);
    const byId = new Map(level.notes.flatMap((note) => (note.id === null ? [] : [[note.id, note] as const])));
    const apart: number[] = [];
    for (const note of described.roll.notes) {
      const laid = byId.get(note.id);
      assert.ok(laid, note.id);
      assert.deepEqual([laid.step, laid.hand], [note.step, note.part], note.id);
      apart.push(Math.abs(laid.sounded.ms - note.mpm.ms));
    }
    // the level is the MPM a little exaggerated (×1.1): within some ms of the MPM as it is
    assert.ok(median(apart) < 8, `median ${median(apart)}`);
    assert.ok(apart.filter((ms) => ms < 40).length > 0.95 * apart.length);
    assert.equal(new Set(level.notes.map(({ key }) => key)).size, level.notes.length);
  });
  it('keeps the bars where they are, whatever tempo a setting goes at', () => {
    const picture = pictureAt(ACCOMPANIMENT);
    const level = layLevel(picture, ground);
    // its clock runs at another tempo, and its notes still stand by the roll's beats: each within
    // a quarter of where the roll has the place it is written on (a chord rolled, a note struck
    // inexactly, takes as much of the beat as it does in its own performance)
    const lasts = picture.clock[picture.clock.length - 1][1];
    assert.ok(Math.abs(lasts - described.roll.total) > 0.05 * described.roll.total);
    const near = level.notes.filter(
      ({ date, sounded }) => sounded.ms > ground.msAt(date - 720) && sounded.ms < ground.msAt(date + 720),
    );
    assert.ok(near.length > 0.98 * level.notes.length);
    const far = level.notes.map((note) => Math.abs(note.sounded.ms - ground.msAt(note.date)));
    assert.ok(median(far) < 150, `${median(far)}`);
    assert.ok(level.notes.every(({ hand, id }) => hand === 0 && id === null));
    assert.ok(level.voice.length > 20);
    for (let k = 1; k < level.voice.length; k++) assert.ok(level.voice[k].ms >= level.voice[k - 1].ms);
  });
  it('finds the same notes in two settings: the piece’s own stay, what is struck again comes and goes', () => {
    const sixteenths = layLevel(pictureAt(SIXTEENTHS), ground);
    const piece = layLevel(pictureAt(PIECE), ground);
    const { both, left, right } = pair(sixteenths.notes, piece.notes);
    const score = new Set(described.roll.notes.map(({ id }) => id));
    assert.ok(both.length >= score.size);
    for (const [a, b] of both) assert.equal(a.key, b.key);
    // what only the sixteenths have: the strikes again, and a few notes that are none of the score's
    assert.ok(left.length > 100);
    assert.ok(left.filter(({ key }) => !key.includes('+')).every(({ id }) => id === null));
    assert.ok(left.filter(({ id }) => id === null).length < 10 && right.length < 10);
    // a note of the score the roll does not play is still the same note from one to the other
    const unplayed = both.filter(([a]) => a.id !== null && !score.has(a.id));
    assert.ok(unplayed.length > 0);
    // the accompaniment and the piece share nothing
    assert.equal(pair(layLevel(pictureAt(ACCOMPANIMENT), ground).notes, piece.notes).both.length, 0);
  });
});

describe('an idea brought out', () => {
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
    const picture = pictureAt(ACCOMPANIMENT);
    const plain = layLevel(picture, ground);
    const emphasis = {
      ids: described.written.get(marked.remark.id)?.ids ?? [],
      factor: 1.9,
      attenuation: 0.35,
    };
    assert.ok(emphasis.ids.length > 0);
    const out = pictureOf(texts, ACCOMPANIMENT, emphasis);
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
    // the accompaniment is played without the pedals as it is, and with them where an idea is
    // brought out: over the idea's stretch they are the picture's, from where the stretch begins
    // as they are by then, and up again where it ends
    assert.deepEqual(plain.pedals, []);
    assert.ok(out.pedals.sustain.length > 0);
    for (const kind of ['sustain', 'soft'] as const) {
      const its = level.pedals.filter((move) => move.kind === kind);
      const given = out.pedals[kind];
      if (given.length === 0) continue;
      const kept: unknown[] = given.filter((move) => move.date >= heard.from && move.date < heard.to);
      assert.equal(its.length, kept.length + 2);
      for (const move of its) assert.ok(move.date >= heard.from && move.date <= heard.to);
      assert.equal(its[0].date, heard.from);
      assert.equal(its[0].value, given.findLast((move) => move.date < heard.from)?.value ?? 0);
      assert.deepEqual([its.at(-1)?.date, its.at(-1)?.value], [heard.to, 0]);
      for (let k = 1; k < its.length; k++) assert.ok(its[k].ms >= its[k - 1].ms);
    }
  });
  it('reaches no further than its passage and what is played around it: the rest of the roll stays as it is', () => {
    const plain = layLevel(pictureAt(ACCOMPANIMENT), ground);
    const cut = within(plain, heard);
    assert.ok(cut.notes.length > 0 && cut.notes.length < plain.notes.length);
    assert.ok(cut.voice.length > 0 && cut.voice.length < plain.voice.length);
    for (const note of [...cut.notes, ...cut.voice])
      assert.ok(note.date >= heard.from && note.date < heard.to);
    assert.equal(
      cut.notes.length,
      plain.notes.filter((note) => note.date >= heard.from && note.date < heard.to).length,
    );
    // none of it stands beside the idea, and the line goes as the level's does
    const standing = standingTo(marked);
    for (const note of cut.notes) assert.notEqual(standing(note), 'beside');
    assert.equal(cut.headAt(heard.from), plain.headAt(heard.from));
    // the pedals are left whole: one that is down when the stretch begins was pressed before it
    assert.equal(cut.pedals, plain.pedals);
  });
});

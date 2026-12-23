// The roll's fader: its table of stops and of the ways between them, and what is played along it;
// an idea's passage; and levels as they are laid on the roll from the player's pictures.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { assemble } from '../src/page/assemble.ts';
import {
  CORRECTED,
  EMULATION,
  FIRST_VERSION,
  GIVING_WAY,
  IDEAS,
  INNER,
  changedAt,
  LAST as END,
  nearest,
  pedalsOf,
  PIECE as PLAYED_PIECE,
  placesOf,
  QUIETER_AT_IDEAS,
  stageAt,
  STEPS,
  stepsOf,
  stopNamed,
  STOPS,
  TAKEN,
  TURNS,
  VERSIONS,
  versionShown,
  WAYS,
  type Stage,
} from '../src/page/fader.ts';
import {
  broughtOut,
  layLevel,
  pair,
  standingTo,
  VOICE_DRAWN_UP,
  voicedOf,
  within,
  type Ground,
} from '../src/page/levels.ts';
import { pitchRows } from '../src/page/level-voice.ts';
import { elaborationOf, heldBack, SIXTEENTHS } from '../src/page/local.ts';
import { readRemarks } from '../src/page/remarks.ts';
import { median } from '../src/shared/math.ts';
import type { Picture } from '../src/shared/played.ts';
import { ELABORATION, pianoPlays, STRUCK_AGAIN, voiceDb } from '../src/shared/shape.ts';
import { pictureOf, pictureTexts } from '../src/worker/played.ts';
import { loadReduction, loadScore, ROOT } from '../tools/node-support.ts';

const file = (path: string): string => readFileSync(join(ROOT, '..', path), 'utf8');
const here = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const { msm, mpm } = loadScore();
const described = assemble({
  msm,
  mei: file('mpm/transcription.mei'),
  mpm,
  work: JSON.parse(file('mpm/work.json')) as { provenance: { id: string; name: string }[] },
});
const ground: Ground = {
  msAt: described.laid.msAt,
  notes: described.roll.notes,
  signature: described.roll.signature,
  spelledAt: described.roll.spelledAt,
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
/** Settings of the elaboration table: the voice with the accompaniment, the piece; an idea is played in sixteenths. */
const [ACCOMPANIMENT, PIECE] = (['accompaniment', 'piece'] as const).map(elaborationOf);
const made = new Map<number, Picture>();
const pictureAt = (elaboration: number): Picture => {
  const picture = made.get(elaboration) ?? pictureOf(texts, elaboration);
  made.set(elaboration, picture);
  return picture;
};
/** A place on the track, from 0 to 1, as a place along the way. */
const alongTrack = (share: number): number => {
  const places = placesOf(STOPS);
  const first = Math.min(
    Math.max(
      0,
      places.findLastIndex((place) => place <= share),
    ),
    places.length - 2,
  );
  return first + (share - places[first]) / (places[first + 1] - places[first]);
};

describe('the fader’s table', () => {
  it('goes from the inner voice by the ideas to what the reconstruction rests on, and on back through the versions of the roll', () => {
    assert.deepEqual(
      STOPS.map(({ label, key, group, shows }) => [label, key, group, shows.the]),
      [
        ['Inner voice', 'inner-voice', 'Inner voice', 'inner'],
        ['Ideas', 'ideas', 'Ideas', 'ideas'],
        // a stop for each correction's text, named by its words, in the order of the work file
        [
          'Differenzierung unterhalb der pp-Schwelle',
          'differenzierung-unterhalb-der-pp-schwelle',
          'Editorial Modifications',
          'corrected',
        ],
        [
          'Differenzierung basierend auf akustischer Aufnahme (1913)',
          'differenzierung-basierend-auf-akustischer-aufnahme-1913',
          'Editorial Modifications',
          'corrected',
        ],
        [
          'Angleichung an die Parallelstelle',
          'angleichung-an-die-parallelstelle',
          'Editorial Modifications',
          'corrected',
        ],
        [
          'Differenzierung innerhalb des Akkords wie in R4',
          'differenzierung-innerhalb-des-akkords-wie-in-r4',
          'Editorial Modifications',
          'corrected',
        ],
        ['Base Text', 'base-text', 'Roll Text', 'base'],
        ['Emulation', 'emulation', 'Roll Text', 'emulated'],
        // each take's version on in the roll text, the earliest first; those between have no stop
        ['R1.1', 'r1-1', 'Roll Text', 'version'],
        ['R4', 'r4', 'Roll Text', 'version'],
      ],
    );
    assert.equal(IDEAS, 1);
    assert.equal(CORRECTED, 2);
    // every group is a region of the track, its stops places in it without a tick
    assert.ok(STOPS.every(({ region }) => region === true));
    assert.equal(new Set(STOPS.map(({ key }) => key)).size, STOPS.length);
    for (const { key } of STOPS) assert.match(key, /^[a-z][a-z0-9-]*$/);
    // the address names a stop by its key, or by the name it had while it stood, and the corrections
    // by their region's name, or the one it had: every one made
    assert.deepEqual(
      [
        'editorial-modifications',
        'modifications',
        'corrections',
        'angleichung-an-die-parallelstelle',
        'below-pp',
        'recording',
        'parallel',
        'rescaling',
        'base-text',
        'nowhere',
        'r4',
        'r3',
        // the copies' stops, while the track forked to them: their versions'
        'st2',
        'wi1',
      ].map(stopNamed),
      [
        CORRECTED,
        CORRECTED,
        CORRECTED,
        CORRECTED + 2,
        CORRECTED,
        CORRECTED + 1,
        CORRECTED + 2,
        -1,
        CORRECTED + STEPS.length,
        -1,
        END,
        -1,
        END,
        FIRST_VERSION,
      ],
    );
  });
  it('has a stop for each correction as the corrections’ texts group them, every correction of the work file at one', () => {
    const texts = readRemarks(JSON.parse(file('mpm/work.json')));
    const calls = STEPS.map(({ step }) => texts.find(({ id }) => id === step)?.calls ?? []);
    assert.ok(calls.every((one) => one.length > 0));
    const work = JSON.parse(file('mpm/work.json')) as {
      provenance: { id: string; name: string; options: Record<string, unknown> }[];
    };
    const corrections = work.provenance.filter(
      ({ name, options }) => name === 'Modify' && options['aspect'] === 'velocity',
    );
    assert.equal(corrections.length, 37);
    for (const { id } of corrections) assert.equal(calls.filter((one) => one.includes(id)).length, 1, id);
    assert.equal(calls.flat().length, corrections.length);
  });
  it('takes its corrections’ stops from a work file: a text each that names a change of the velocities, the mapping’s last', () => {
    const change = (id: string, options: Record<string, unknown>): unknown => ({
      id,
      name: 'Modify',
      options: { aspect: 'velocity', scope: 'global', ...options },
    });
    const text = (id: string, words: string, calls: string[]): unknown => ({
      id,
      name: 'Describe',
      options: { text: words, about: { kind: 'piece', from: 0, to: 0, notes: [] }, steps: [], calls },
    });
    const made = stepsOf({
      provenance: [
        change('m', {
          points: [
            [35, 20],
            [54, 46],
          ],
        }),
        change('a', { change: -2 }),
        change('b', { change: -1 }),
        { id: 'c', name: 'MakeChoice', options: { prefer: '#take' } },
        text('t-m', 'Neuskalierung', ['m']),
        text('t-a', ' Größer über Äste ', ['a']),
        text('t-c', 'R4', ['c']),
        text('t-b', 'Größer über Äste', ['b']),
        text('t-1913', '(1913)', ['a', 'b']),
      ],
    });
    // keys of its words, else of the text's id where they begin with no letter or are taken
    assert.deepEqual(
      made.map(({ key, label, step }) => [key, label, step]),
      [
        ['groesser-ueber-aeste', 'Größer über Äste', 't-a'],
        ['step-t-b', 'Größer über Äste', 't-b'],
        ['step-t-1913', '(1913)', 't-1913'],
        ['neuskalierung', 'Neuskalierung', 't-m'],
      ],
    );
  });
  it('keeps the line of versions as data: on in time from the other take’s version to the preferred take’s, a stop at either end', () => {
    assert.deepEqual(VERSIONS, ['R1.1', 'R2', 'r3', 'R4']);
    assert.deepEqual(TAKEN, ['R4', 'R1.1']);
    assert.deepEqual([TAKEN[0], TAKEN.at(-1)], [VERSIONS.at(-1), VERSIONS[0]]);
    assert.deepEqual([EMULATION, FIRST_VERSION, END], [7, 8, 9]);
    assert.equal(END, STOPS.length - 1);
    assert.deepEqual(STOPS[FIRST_VERSION].shows, { the: 'version', siglum: 'R1.1', place: 0 });
    assert.deepEqual(STOPS[END].shows, { the: 'version', siglum: 'R4', place: 3 });
  });
  it('has a way from each stop to the next, one line from end to end', () => {
    assert.equal(WAYS.length, END);
    assert.equal(TURNS.length, END);
  });
  it('stands on the track from end to end, the way from the ideas widest, the groups a little apart', () => {
    const places = placesOf(STOPS);
    assert.equal(places.length, END + 1);
    assert.equal(places[0], 0);
    assert.ok(Math.abs(places[places.length - 1] - 1) < 1e-12);
    for (let i = 1; i < places.length; i++) assert.ok(places[i] > places[i - 1]);
    const ways = places.slice(1).map((place, i) => place - places[i]);
    const [inner, ideas] = ways;
    const steps = ways.slice(CORRECTED, CORRECTED + STEPS.length - 1);
    const [toBase, base, across, onward] = ways.slice(CORRECTED + STEPS.length - 1);
    // the way along which the piece is played ever less exaggerated has a quarter of the track and more
    assert.ok(ideas > 1 / 4 && ideas > inner && ideas > across);
    // the corrections are one group, their stops closer together than the others: steps of one thing
    assert.ok(steps.every((one) => Math.abs(one - steps[0]) < 1e-12 && one < base));
    // the base text and the emulation are what the reconstruction rests on, a little apart from the
    // corrections, and the paper a little apart from them
    assert.ok(Math.abs(toBase - across) < 1e-12);
    assert.ok(across > base * 1.2);
    // the way on in time as wide as a way for each version's changes made on it
    assert.ok(Math.abs(onward / base - (VERSIONS.length - 1)) < 1e-9);
    // stops of one group stand closer together than stops of two
    const within = placesOf([
      { group: 'a', shows: { the: 'base' } },
      { group: 'a', shows: { the: 'base' } },
      { group: 'b', shows: { the: 'base' } },
    ]);
    assert.ok(within[2] - within[1] > (within[1] - within[0]) * 1.2);
  });
  it('knows the stop a place is nearest', () => {
    assert.equal(nearest(0), 0);
    assert.equal(nearest(0.49), 0);
    assert.equal(nearest(0.51), 1);
    // on the way from the ideas, where they are gone and the corrections begin to come
    assert.equal(nearest(1.51), 1);
    assert.equal(nearest(1 + TURNS[1] - 1e-3), 1);
    assert.equal(nearest(1 + TURNS[1] + 1e-3), 2);
    for (let stop = CORRECTED; stop < END; stop++) {
      if (stop === EMULATION) continue;
      assert.equal(nearest(stop + 0.49), stop);
      assert.equal(nearest(stop + 0.51), stop + 1);
    }
    // out of the emulation, where the preferred take stands alone
    assert.equal(nearest(EMULATION + TURNS[EMULATION] - 1e-3), EMULATION);
    assert.equal(nearest(EMULATION + TURNS[EMULATION] + 1e-3), FIRST_VERSION);
    assert.ok(stageAt(EMULATION + TURNS[EMULATION]).rests.alone === 1);
    assert.equal(nearest(END), END);
    assert.equal(nearest(99), END);
    assert.equal(nearest(-3), 0);
  });
});

/** Where the stops after the corrections stand. */
const [BASE, EMULATED] = (['base', 'emulated'] as const).map((the) =>
  STOPS.findIndex(({ shows }) => shows.the === the),
);
/** The corrections' stops; the last of them, the mapping's. */
const CORRECTIONS = STEPS.map((_, step) => CORRECTED + step);
const LAST = BASE - 1;
/**
 * What the stops after the ideas show at a stage, as a list: shown, each correction undone, apart,
 * alone, holes, the place on the line of versions; and the reasons of each correction and of the
 * choice.
 */
const restsAt = ({ rests: { shown, undone, apart, alone, holes, line, said } }: Stage): number[] => [
  shown,
  ...undone,
  apart,
  alone,
  holes,
  line,
  ...said.steps,
  said.choice,
];
/**
 * The same as it is at a stop: shown, the corrections up to `undone` undone, apart, alone, holes,
 * the place on the line; what is said, a correction's reason or the choice.
 */
const restsOf = ({
  undone = 0,
  apart = 0,
  alone = 0,
  holes = 0,
  line = 0,
  said = -1,
  choice = 0,
}: {
  undone?: number;
  apart?: number;
  alone?: number;
  holes?: number;
  line?: number;
  said?: number;
  choice?: number;
}): number[] => [
  1,
  ...STEPS.map((_, step) => (step < undone ? 1 : 0)),
  apart,
  alone,
  holes,
  line,
  ...STEPS.map((_, step) => (step === said ? 1 : 0)),
  choice,
];
/** A version's stop as it is there: every correction and the choice undone, its holes, nothing said. */
const versionAt = (place: number): number[] =>
  restsOf({ undone: STEPS.length, apart: 1, alone: 1, holes: 1, line: place });
const NOTHING = restsOf({}).map(() => 0);

describe('what the roll shows along the fader, and what is played', () => {
  it('is the inner voice alone at the inner voice: its voice, no words, none of the roll’s notes, the melody sung over the accompaniment', () => {
    const stage = stageAt(0);
    assert.deepEqual([stage.words, stage.roll, stage.notes, stage.voice], [0, 0, 0, 1]);
    assert.deepEqual(stage.played, { elaboration: INNER, factor: 1, hum: null });
    assert.equal(pianoPlays(INNER), 'accompaniment');
    assert.deepEqual(restsAt(stage), NOTHING);
  });
  it('lets the ideas come on the way from the inner voice while its voice is still there', () => {
    const [early, half, late] = [stageAt(0.2), stageAt(0.5), stageAt(0.8)];
    assert.ok(early.words > 0 && early.words < 0.1 && early.voice > 0.95);
    assert.ok(half.words > 0.4 && half.words < 0.7 && half.voice > 0.6 && half.voice < 0.9);
    assert.ok(late.words > 0.9 && late.voice > 0.4 && late.voice < 0.6);
    // what is played is the inner voice's up to half way, the ideas' from there
    assert.equal(stageAt(0.49).played.elaboration, INNER);
    assert.deepEqual(stageAt(0.5).played, stageAt(IDEAS).played);
    // the words come as exaggerated as they are at the ideas, and none of the roll's notes unlit
    for (const stage of [early, half, late]) assert.deepEqual([stage.exaggerated, stage.notes], [1, 0]);
  });
  it('is the page as it is at the ideas: the words and the roll’s own notes, the piece as exaggerated as it goes, hummed over a little quieter than the inner voice sings', () => {
    const stage = stageAt(IDEAS);
    assert.deepEqual([stage.words, stage.roll, stage.right.amount], [1, 1, 0]);
    // the words drawn as exaggerated as the piece is played; of the roll's notes only those lit
    assert.deepEqual([stage.exaggerated, stage.notes, stage.move], [1, 0, 0]);
    assert.equal(stage.left.stop, IDEAS);
    assert.equal(stage.played.elaboration, PLAYED_PIECE);
    assert.equal(PLAYED_PIECE, PIECE);
    assert.equal(pianoPlays(PLAYED_PIECE), 'piece');
    assert.equal(stage.played.factor, 1.9);
    assert.ok(Math.abs((stage.played.hum ?? 0) - 10 ** ((voiceDb(INNER) - QUIETER_AT_IDEAS) / 20)) < 1e-3);
    assert.deepEqual(restsAt(stage), NOTHING);
  });
  it('is what a stop shows, whole, at that stop, from whichever side it is come to', () => {
    for (let stop = IDEAS + 1; stop < STOPS.length; stop++) {
      const at = stop;
      const stage = stageAt(at);
      assert.equal(stage.words, 0, `words at ${stop}`);
      assert.equal(stage.roll, 0, `the roll’s notes at ${stop}`);
      assert.equal(stage.notes, 0, `the roll’s notes unlit at ${stop}`);
      assert.equal(stage.exaggerated, 0, `the words’ exaggeration at ${stop}`);
      assert.equal(stage.rests.shown, 1, `the stops’ notes at ${stop}`);
      const whole = [stage.left, stage.right].filter(({ amount }) => amount === 1);
      assert.deepEqual(
        whole.map((side) => side.stop),
        [stop],
        `stop ${stop}`,
      );
      // a hair to either side nothing has leapt
      for (const near of [stageAt(at - 1e-6), stageAt(Math.min(at + 1e-6, END))]) {
        const there = [near.left, near.right].find((side) => side.stop === stop);
        assert.ok(there && there.amount > 0.999, `beside stop ${stop}`);
        assert.ok(near.words < 1e-3 && near.roll < 1e-3 && near.exaggerated === 0);
        restsAt(near).forEach((amount, k) => {
          assert.ok(Math.abs(amount - restsAt(stage)[k]) < 1e-3, `beside stop ${stop}, ${k}`);
        });
      }
    }
  });
  it('has at each stop after the ideas the chain undone so far, and says only its own correction’s reason or the choice’s', () => {
    // at each correction's stop, those before it undone and its reason said
    for (const [step, stop] of CORRECTIONS.entries())
      assert.deepEqual(restsAt(stageAt(stop)), restsOf({ undone: step, said: step }), `stop ${stop}`);
    const all = STEPS.length;
    assert.deepEqual(restsAt(stageAt(BASE)), restsOf({ undone: all }));
    assert.deepEqual(restsAt(stageAt(EMULATED)), restsOf({ undone: all, apart: 1, choice: 1 }));
    assert.deepEqual(restsAt(stageAt(FIRST_VERSION)), versionAt(0));
    assert.deepEqual(restsAt(stageAt(END)), versionAt(VERSIONS.length - 1));
  });
  it('leads from the emulation to the earliest version, its take’s readings becoming the holes', () => {
    const half = stageAt(EMULATION + 0.5);
    assert.deepEqual([half.left.stop, half.right.stop], [EMULATION, FIRST_VERSION]);
    assert.deepEqual([half.left.amount, half.right.amount, half.move], [0.5, 0.5, 0.5]);
    assert.equal(STOPS[half.right.stop].shows.the, 'version');
    let before = stageAt(EMULATION);
    assert.equal(before.rests.holes, 0);
    for (let k = 1; k <= 100; k++) {
      const gone = k / 100;
      const { rests } = stageAt(EMULATION + gone - (k === 100 ? 1e-9 : 0));
      assert.ok(rests.holes >= before.rests.holes && rests.holes - before.rests.holes < 0.03, `at ${gone}`);
      // the holes come once the take stands alone, and are the earliest version's, which changed nothing here
      if (rests.holes > 0) assert.equal(rests.alone, 1, `at ${gone}`);
      assert.equal(rests.line, 0, `at ${gone}`);
      assert.equal(changedAt(rests), null, `at ${gone}`);
      before = stageAt(EMULATION + gone - (k === 100 ? 1e-9 : 0));
    }
    assert.ok(stageAt(EMULATION + 0.5).rests.holes > 0.3 && stageAt(EMULATION + 0.5).rests.holes < 0.7);
  });
  it('goes on in time to the preferred take’s version through those between, each one’s changes made in turn', () => {
    let before = stageAt(FIRST_VERSION);
    const made: number[] = [];
    /** How long the line rests at each version as it is. */
    const resting = VERSIONS.map(() => 0);
    for (let k = 1; k <= 1000; k++) {
      const gone = k / 1000;
      const stage = stageAt(FIRST_VERSION + gone - (k === 1000 ? 1e-9 : 0));
      const { line, holes, alone, said } = stage.rests;
      assert.deepEqual([holes, alone, said.choice], [1, 1, 0], `at ${gone}`);
      assert.ok(line >= before.rests.line && line - before.rests.line < 0.02, `at ${gone}`);
      // the version whose changes are made is the one the line is on its way to, or at
      const changed = changedAt(stage.rests);
      assert.equal(changed, line === 0 ? null : Math.ceil(line - 1e-6), `at ${gone}`);
      if (changed !== null && changed !== made.at(-1)) made.push(changed);
      if (Number.isInteger(line)) resting[line]++;
      before = stage;
    }
    assert.deepEqual(restsAt(before), versionAt(VERSIONS.length - 1));
    // every later version's changes in turn, the earliest first, and a stretch at each between where
    // it rests as it is: a tenth of the way and more
    assert.deepEqual(made, [1, 2, 3]);
    assert.ok(
      resting.slice(1, -1).every((stretch) => stretch > 100),
      resting.join(', '),
    );
    // back from the latest, each undone, the latest first
    assert.equal(changedAt(stageAt(END).rests), VERSIONS.length - 1);
    assert.equal(changedAt(stageAt(FIRST_VERSION).rests), null);
    // the stop nearest is the earlier version up to half way, then the later
    assert.equal(nearest(FIRST_VERSION + 0.49), FIRST_VERSION);
    assert.equal(nearest(FIRST_VERSION + 0.51), END);
  });
  it('names under the thumb the version the roll shows most, from R1.1 to R4 each in turn', () => {
    const named: string[] = [];
    for (let k = 0; k <= 1000; k++) {
      const shown = versionShown(stageAt(FIRST_VERSION + k / 1000 - (k === 1000 ? 1e-9 : 0)).rests);
      if (shown !== named.at(-1)) named.push(shown);
    }
    assert.deepEqual(named, [...VERSIONS]);
    assert.equal(versionShown(stageAt(FIRST_VERSION).rests), 'R1.1');
    assert.equal(versionShown(stageAt(END).rests), 'R4');
  });
  it('holds the ideas over the way from them, the piece ever less exaggerated and ever more quietly hummed over, until it is his', () => {
    let before = stageAt(IDEAS).played;
    for (const gone of [0.1, 0.3, 0.6, 0.75, GIVING_WAY]) {
      const stage = stageAt(IDEAS + gone);
      assert.equal(stage.right.amount, 0, `at ${gone}`);
      // the words and the roll's notes all there until a little before it
      if (gone < 0.76) assert.deepEqual([stage.words, stage.roll], [1, 1], `at ${gone}`);
      assert.ok(stage.played.factor < before.factor, `at ${gone}`);
      assert.ok((stage.played.hum ?? 0) < (before.hum ?? 0), `at ${gone}`);
      // the words are drawn as exaggerated as the piece is played
      assert.ok(Math.abs(1 + 0.9 * stage.exaggerated - stage.played.factor) < 0.006, `at ${gone}`);
      before = stage.played;
    }
    // where the ideas give way the piece is played as Grünfeld plays it, and after them
    const his = { elaboration: PLAYED_PIECE, factor: 1, hum: null };
    for (const at of [IDEAS + GIVING_WAY, IDEAS + 0.95, CORRECTED, CORRECTED + 0.5, BASE + 0.5, END])
      assert.deepEqual(stageAt(at).played, his);
    // the factors are hundredths, from as much as there is to as it is
    assert.equal(stageAt(IDEAS + GIVING_WAY / 2).played.factor, 1.45);
    // the thumb is at the ideas until they are gone and the corrections begin to come
    const turn = stageAt(IDEAS + TURNS[1]);
    assert.deepEqual([turn.words, turn.right.amount], [0, 0]);
    assert.ok(stageAt(IDEAS + TURNS[1] + 1e-3).right.amount > 0);
  });
  it('brings the roll’s notes in unlit as the piece is played less exaggerated, and moves them to where they were played', () => {
    const notes = (gone: number): number => stageAt(IDEAS + gone).notes;
    assert.ok(notes(0) === 0 && notes(0.65) < 1e-9);
    assert.ok(notes(0.78) > 0.15 && notes(0.78) < 0.35);
    assert.ok(Math.abs(notes(GIVING_WAY) - 0.5) < 1e-9);
    // they move as they come, and are where the corrections have them before those come
    for (let k = 0; k <= 100; k++) {
      const stage = stageAt(IDEAS + k / 100);
      assert.ok(Math.abs(stage.move - stage.notes / notes(GIVING_WAY)) < 1e-9, `at ${k / 100}`);
      if (stage.right.amount > 0) assert.equal(stage.move, 1, `at ${k / 100}`);
    }
  });
  it('keeps the inner voice’s sound at the ideas, and lets it go on the way from them as the humming goes', () => {
    const voice = (gone: number): number => stageAt(IDEAS + gone).voice;
    assert.ok(Math.abs(stageAt(IDEAS - 1e-9).voice - voice(0)) < 1e-6);
    assert.ok(voice(0) > 0.2 && voice(0) < 0.6);
    assert.ok(voice(0.3) > 0.25 && voice(0.3) < voice(0));
    // all but gone where the roll's notes begin to come, and gone wherever nothing is hummed
    assert.ok(voice(0.7) > 0 && voice(0.7) < 0.05);
    assert.ok(voice(GIVING_WAY) < 1e-9);
    for (const at of [2, 2.5, 3.5, END]) assert.equal(stageAt(at).voice, 0);
  });
  it('lets the words go slowly around that point, and the roll’s other notes with them, before the corrections come', () => {
    const words = (gone: number): number => stageAt(IDEAS + gone).words;
    assert.ok(words(0.8) > 0.6 && words(0.8) < 1);
    assert.ok(words(GIVING_WAY) > 0 && words(GIVING_WAY) < 0.3);
    const along = Array.from({ length: 1001 }, (_, k) => k / 1000);
    // the words go over a longer part of the way than the roll's notes do
    const over = (of: (stage: Stage) => number): number => {
      const going = along.filter((gone) => {
        const amount = of(stageAt(IDEAS + gone));
        return amount > 0 && amount < 1;
      });
      return Math.max(...going) - Math.min(...going);
    };
    assert.ok(over((stage) => stage.words) > 2 * over((stage) => stage.roll));
    // nothing of the corrections comes before the words and the roll's lit notes are gone
    const come = along.filter((gone) => stageAt(IDEAS + gone).rests.shown > 0);
    for (const gone of come)
      assert.deepEqual([stageAt(IDEAS + gone).words, stageAt(IDEAS + gone).roll], [0, 0]);
    assert.equal(STOPS[stageAt(IDEAS + come[0]).right.stop].shows.the, 'corrected');
    // they come close to their stop, over a short stretch: from a twentieth of the track before it,
    // whole within a fortieth, and the shifts' texts with them
    const places = placesOf(STOPS);
    const before = (gone: number): number => (1 - gone) * (places[IDEAS + 1] - places[IDEAS]);
    const whole = come.find((gone) => stageAt(IDEAS + gone).rests.shown === 1) ?? 1;
    assert.ok(before(come[0]) < 0.05 && before(come[0]) - before(whole) < 0.025);
    for (const gone of come) {
      const { rests } = stageAt(IDEAS + gone);
      assert.equal(rests.said.steps[0], rests.shown, `at ${gone}`);
    }
  });
  it('keeps the roll’s notes unlit as its lit ones go, and only then has the corrections draw them whole', () => {
    /** How much a note shows: as the roll's own unlit, turning into the corrections'. */
    const shown = (stage: Stage): number => 1 - (1 - stage.notes) * (1 - stage.rests.shown);
    let before = 0;
    for (let k = 0; k <= 1000; k++) {
      const stage = stageAt(IDEAS + k / 1000);
      const now = shown(stage);
      assert.ok(now >= before - 1e-12 && now - before < 0.03, `at ${k / 1000}`);
      // the corrections come once the lit notes are gone, and the notes are where they were played by then
      if (stage.roll > 0) assert.equal(stage.rests.shown, 0, `at ${k / 1000}`);
      else if (k < 1000) assert.equal(stage.move, 1, `at ${k / 1000}`);
      before = now;
    }
    assert.equal(shown(stageAt(IDEAS)), 0);
    assert.equal(before, 1);
    const there = stageAt(CORRECTED);
    assert.deepEqual([there.notes * there.roll, there.rests.shown], [0, 1]);
  });
  it('shows the corrections as they are for a while on either side of their stop: nothing of the ideas before it, nothing undone after', () => {
    const there = placesOf(STOPS)[CORRECTED];
    const his = { elaboration: PLAYED_PIECE, factor: 1, hum: null };
    const at = stageAt(CORRECTED);
    // two hundredths of the track before it, the first part of the way after it
    for (let k = -20; k <= 20; k++) {
      const place = k <= 0 ? alongTrack(there + k / 1000) : CORRECTED + (k / 20) * 0.059;
      const stage = stageAt(place);
      const { words, roll, notes, voice, exaggerated } = stage;
      assert.deepEqual(restsAt(stage), restsAt(at), `at ${place}`);
      assert.deepEqual([words, roll, notes * roll, voice, exaggerated], [0, 0, 0, 0, 0], `at ${place}`);
      assert.deepEqual(stage.played, his, `at ${place}`);
      // the thumb is at the corrections, and the page's address names them
      assert.equal(nearest(place), CORRECTED, `at ${place}`);
    }
    // a little further on either side, they are no longer as they are
    assert.ok(stageAt(alongTrack(there - 0.025)).rests.shown < 1);
    assert.ok(stageAt(CORRECTED + 0.1).rests.undone[0] > 0);
    // so is every correction's stop after it, and the base text's
    for (const stop of [...CORRECTIONS.slice(1), BASE])
      for (let k = -20; k <= 20; k++) {
        const place = stop + (k / 20) * 0.059;
        assert.deepEqual(restsAt(stageAt(place)), restsAt(stageAt(stop)), `at ${place}`);
      }
  });
  it('undoes the corrections one by one on the way to the base text, each under its reason, the next one’s coming once it is undone', () => {
    for (const [step, stop] of CORRECTIONS.entries()) {
      const last = stop === LAST;
      let before = stageAt(stop);
      for (let k = 1; k <= 100; k++) {
        const gone = k / 100;
        const stage = stageAt(stop + gone - (k === 100 ? 1e-9 : 0));
        const { undone, apart, said } = stage.rests;
        const was = before.rests.undone[step];
        assert.ok(undone[step] >= was && undone[step] - was < 0.06, `at ${stop + gone}`);
        // the others as they are: those before undone, those after made
        undone.forEach((amount, other) => {
          if (other !== step) assert.equal(amount, other < step ? 1 : 0, `at ${stop + gone}, ${other}`);
        });
        assert.equal(apart, 0, `at ${stop + gone}`);
        // undone under its reason; of the others, the next one's reason only, once it is undone
        if (undone[step] > 0 && undone[step] < 1) assert.equal(said.steps[step], 1, `at ${stop + gone}`);
        said.steps.forEach((amount, other) => {
          if (other !== step && other !== step + 1) assert.equal(amount, 0, `at ${stop + gone}, ${other}`);
        });
        if (!last && said.steps[step + 1] > 0) assert.equal(undone[step], 1, `at ${stop + gone}`);
        assert.equal(said.choice, 0, `at ${stop + gone}`);
        // narrowed to its places, handing over to the next one's once it is undone; to none at the
        // base text
        const { narrowed } = stage.rests;
        const narrowing = narrowed.reduce((sum, amount) => sum + amount, 0);
        if (last) assert.ok(Math.abs(narrowing - narrowed[step]) < 1e-12, `at ${stop + gone}`);
        else assert.ok(Math.abs(narrowing - 1) < 1e-9, `at ${stop + gone}`);
        if (undone[step] < 1) assert.equal(narrowed[step], 1, `at ${stop + gone}`);
        before = stage;
      }
      assert.deepEqual(
        restsAt(before),
        restsOf({ undone: step + 1, said: last ? -1 : step + 1 }),
        `at the end of the way from ${stop}`,
      );
      // half way, a shift is undone; the mapping is under way
      const half = stageAt(stop + 0.5).rests.undone[step];
      if (last) assert.ok(half > 0.2 && half < 0.8);
      else assert.ok(Math.abs(half - 1) < 1e-9);
    }
  });
  it('undoes the choice on the way to the emulation: the takes come apart in their copies’ colours, under the choice’s text', () => {
    let before = stageAt(BASE);
    for (let step = 1; step <= 100; step++) {
      const gone = step / 100;
      const stage = stageAt(BASE + gone - (step === 100 ? 1e-9 : 0));
      const { undone, apart, said } = stage.rests;
      assert.ok(
        undone.every((amount) => amount === 1),
        `at ${gone}`,
      );
      assert.ok(apart >= before.rests.apart && apart - before.rests.apart < 0.05, `at ${gone}`);
      if (apart > 0) assert.equal(said.choice, 1, `at ${gone}`);
      assert.equal(
        said.steps.reduce((sum, amount) => sum + amount, 0),
        0,
        `at ${gone}`,
      );
      before = stage;
    }
    // the choice's text is there before anything comes apart, and the takes are half apart past half way
    assert.equal(stageAt(BASE + 0.12).rests.said.choice, 1);
    assert.ok(stageAt(BASE + 0.5).rests.apart < 0.5 && stageAt(BASE + 0.6).rests.apart > 0.5);
  });
  it('has after the emulation the preferred take alone, the choice made only at the emulation, and undoes the emulation', () => {
    // nowhere up to the emulation does a take stand alone
    for (let at = 0; at <= EMULATION; at += 0.05) assert.equal(stageAt(at).rests.alone, 0, `at ${at}`);
    let before = stageAt(EMULATION);
    assert.deepEqual([before.rests.alone, before.rests.said.choice], [0, 1]);
    for (let step = 1; step <= 100; step++) {
      const gone = step / 100;
      const stage = stageAt(EMULATION + gone - (step === 100 ? 1e-9 : 0));
      const { apart, alone, said } = stage.rests;
      assert.ok(stage.move >= before.move && stage.move - before.move < 0.04, `at ${gone}`);
      assert.equal(apart, 1, `at ${gone}`);
      // the take comes to stand alone as the choice's text goes
      assert.ok(alone >= before.rests.alone && Math.abs(alone + said.choice - 1) < 1e-9, `at ${gone}`);
      before = stage;
    }
    // alone a little after the emulation, well before the readings have become the holes
    assert.equal(stageAt(EMULATION + 0.2).rests.alone, 1);
    assert.ok(stageAt(EMULATION + 0.2).move < 0.25);
    assert.ok(stageAt(EMULATION + 0.2).rests.holes < 0.25);
    // and alone all along the line
    for (let at = FIRST_VERSION; at <= END; at += 0.05) assert.equal(stageAt(at).rests.alone, 1, `at ${at}`);
  });
  it('shows the pedals as each take reads them from the corrections on, no pedal corrected, until they are holes', () => {
    assert.deepEqual(
      [IDEAS, CORRECTED, CORRECTED + 0.5, BASE, BASE + 0.5, EMULATION, FIRST_VERSION, END].map((at) =>
        pedalsOf(stageAt(at)),
      ),
      [0, 1, 1, 1, 1, 1, 0, 0],
    );
    // they go as the readings become the holes
    for (let k = 0; k <= 100; k++) {
      const stage = stageAt(EMULATION + k / 100);
      assert.equal(pedalsOf(stage), 1 - stage.rests.holes, `at ${k / 100}`);
    }
    // on the way from the ideas, as the corrections come
    for (let k = 0; k < 100; k++) {
      const stage = stageAt(IDEAS + k / 100);
      assert.equal(pedalsOf(stage), stage.right.amount, `at ${k / 100}`);
    }
  });
  it('changes nowhere by a leap, from one end to the other', () => {
    const amounts = (at: number): number[] => {
      const stage = stageAt(at);
      const { words, roll, notes, voice, exaggerated, left, right } = stage;
      // what each stop shows of its own, whichever side of the place it is on
      const shown = STOPS.map((_, stop) =>
        left.stop === stop ? left.amount : right.stop === stop ? right.amount : 0,
      );
      // the roll's notes unlit, which stay unlit as the rest go until the corrections draw them
      return [
        words,
        roll,
        notes * roll,
        notes * (1 - stage.rests.shown),
        voice,
        exaggerated,
        ...restsAt(stage),
        pedalsOf(stage),
        ...shown,
      ];
    };
    for (let at = 0; at < END; at += 0.001) {
      const [a, b] = [amounts(at), amounts(at + 0.001)];
      a.forEach((amount, k) => {
        assert.ok(Math.abs(b[k] - amount) < 0.03, `at ${at.toFixed(3)}, ${k}`);
      });
    }
  });
});

describe('an idea’s passage', () => {
  it('is played struck again in sixteenths', () => {
    assert.equal(pianoPlays(SIXTEENTHS), 'piece on sixteenths');
  });
  it('is brought out by contrast: the rest held back to nothing at the ideas, all of it left at ×1', () => {
    assert.equal(heldBack(stageAt(IDEAS).played.factor), 0);
    assert.equal(heldBack(1.45), 0.5);
    assert.equal(heldBack(1), 1);
    // less and less held back on the way from the ideas
    let before = -1;
    for (let gone = 0; gone <= GIVING_WAY; gone += 0.05) {
      const left = heldBack(stageAt(IDEAS + gone).played.factor);
      assert.ok(left >= before && left <= 1, `at ${gone}`);
      before = left;
    }
    assert.ok(before > 0.9);
  });
  it('has its voice’s line drawn as strongly as the fader has the voice hum', () => {
    assert.ok(ACCOMPANIMENT < SIXTEENTHS && SIXTEENTHS < PIECE);
    assert.ok(voicedOf(stageAt(IDEAS).played.hum ?? 0) > 0.8);
    assert.equal(voicedOf(0), 0);
    assert.equal(voicedOf(4), 1);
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
      voice: [{ pitch: 48, date: 0, end: 1440, on: 0, off: 1500, effort: [0.5, 0.5] }],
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
    // a reduction's notes are the piano's own, spelled as the score spells them (here no picture
    // spells its own, and these white keys are none the key alters), each at its position: E4, G4
    // and middle C; the voice's C3 is drawn two octaves up, where the piano has the melody: C5,
    // where its picture is too
    assert.deepEqual(
      level.notes.map(({ harmonies, step, id }) => [harmonies, step, id]),
      [30, 32, 28].map((step) => [true, step, null]),
    );
    assert.deepEqual([level.voice[0].pitch, level.voice[0].step], [48, 35]);
    assert.equal(pitchRows(ground.signature, VOICE_DRAWN_UP).rowOf(48), 35);
    assert.equal(new Set([...level.notes, ...level.voice].map(({ key }) => key)).size, 4);
  });
  it('has the piece where the roll has it: every note of the score, at its position', () => {
    const level = layLevel(pictureAt(PIECE), ground);
    const byId = new Map(level.notes.flatMap((note) => (note.id === null ? [] : [[note.id, note] as const])));
    const apart: number[] = [];
    for (const note of described.roll.notes) {
      const laid = byId.get(note.id);
      assert.ok(laid, note.id);
      assert.deepEqual([laid.step, laid.harmonies], [note.step, false], note.id);
      apart.push(Math.abs(laid.sounded.ms - note.mpm.ms));
    }
    // the level is the MPM a little exaggerated (×1.1): within some ms of the MPM as it is
    assert.ok(median(apart) < 8, `median ${median(apart)}`);
    assert.ok(apart.filter((ms) => ms < 40).length > 0.95 * apart.length);
    assert.equal(new Set(level.notes.map(({ key }) => key)).size, level.notes.length);
  });
  it('writes every note of every setting as a score spells it: F major’s sharps stay sharps', () => {
    for (const point of ELABORATION.points) {
      const level = layLevel(pictureAt(point), ground);
      for (const note of level.notes) {
        // every black key the piece plays is B♭, E♭ or A♭ by the key, or C♯ or F♯ as written
        if (![1, 3, 6, 8, 10].includes(note.pitch % 12)) continue;
        const name = `${note.letter}${note.alter}`;
        assert.ok(['b-1', 'e-1', 'a-1', 'c1', 'f1'].includes(name), `${point}: ${note.key} as ${name}`);
      }
    }
    // a grace note an ornament plays, which no score spells: the C sharp before bar 6, and again
    // at the repeat, as the transcription writes it beside the roll's own
    const ornaments = layLevel(pictureAt(PIECE), ground).notes.filter(
      (note) => note.id === null && !note.harmonies && note.pitch % 12 === 1,
    );
    assert.equal(ornaments.length, 2);
    for (const grace of ornaments) assert.deepEqual([grace.letter, grace.alter, grace.step], ['c', 1, 21]);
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
    assert.ok(level.notes.every(({ harmonies, id }) => harmonies && id === null));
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
    // (none struck again while the piano strikes none: STRUCK_AGAIN)
    assert.ok(STRUCK_AGAIN ? left.length > 100 : left.length < 10, `${left.length}`);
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
  // one that wrote articulations: played with the chord after its passage
  const marked = described.marked.find(({ remark }) => remark.text === 'Auftakt betonen');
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
      attenuation: 0.35,
      base: 1.9,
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

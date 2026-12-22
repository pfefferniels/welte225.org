// The picture of what is played at a setting (worker/played.ts), held against the plans of the voice
// rendered ahead and against what a worker prepares; and its tempo clock, against espressivo's own.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { TEMPO_MAP, type EnvironmentRecord, type MpmRead } from 'espressivo';
import { revised } from '../src/shared/documents.ts';
import { performScore, readPerformance } from '../src/shared/performance.ts';
import { scoreNotes } from '../src/shared/score.ts';
import { temposOf, tempoAt } from '../src/shared/tempo.ts';
import { mix, RENDERED, voiceElaboration } from '../src/shared/mix.ts';
import type { Emphasis } from '../src/shared/emphasis.ts';
import { interp } from '../src/shared/math.ts';
import type { Key } from '../src/shared/piano.ts';
import type { Picture, PictureClock, PictureNote } from '../src/shared/played.ts';
import type { PlanBody } from '../src/shared/protocol.ts';
import { settingName } from '../src/shared/recordings.ts';
import { ELABORATION, STRUCK_AGAIN } from '../src/shared/shape.ts';
import { PAD_MS } from '../src/shared/units.ts';
import { emphasised } from '../src/worker/emphasis.ts';
import { shapeOf } from '../src/shared/shape.ts';
import { performPiano, pianoMpm } from '../src/worker/piano.ts';
import { pictureOf, pictureTexts, tempoClock } from '../src/worker/played.ts';
import { hum, performDynamics, performNotes, voiceMpm } from '../src/worker/prepare.ts';
import { humAt, loadHumData, loadMaterials, loadReduction, loadScore, ROOT } from '../tools/node-support.ts';

const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8');
const texts = pictureTexts(
  {
    ...loadScore(),
    halves: read('reduction/halves.mei'),
    quarters: read('reduction/quarters.mei'),
    accompaniment: read('reduction/harmonies.mei'),
    melody: JSON.parse(read('data/melody.json')) as string[],
  },
  loadReduction(),
);
const planAt = (elaboration: number): PlanBody =>
  JSON.parse(read(`voice/${settingName(elaboration)}.json`)) as PlanBody;
const pairs = (clock: { readonly ticks: readonly number[]; readonly ms: readonly number[] }): number[][] =>
  clock.ticks.map((tick, k) => [tick, clock.ms[k]]);
const ascending = (clock: PictureClock): boolean =>
  clock.every(([date, ms], k) => k === 0 || (date > clock[k - 1][0] && ms > clock[k - 1][1]));
/** A clock's ms at a date, and back: straight between its points. */
const msAt = (clock: PictureClock, date: number): number =>
  interp(
    date,
    clock.map(([d]) => d),
    clock.map(([, ms]) => ms),
  );

/** That a picture's keys are a part's as the plan has them: struck and let go at the same times, as hard. */
function assertKeys(piano: readonly PictureNote[], keys: readonly Key[], what: string): void {
  assert.equal(piano.length, keys.length, what);
  piano.forEach((note, k) => {
    const key = keys[k];
    assert.equal(note.pitch, key.pitch, `${what}, key ${k}`);
    // the plan was computed on another machine, which may round the last bit otherwise
    assert.ok(Math.abs(note.velocity - key.velocity) < 1e-9, `${what}, key ${k} velocity`);
    // a plan's time is the performance's, in seconds, after the silence before the music
    assert.ok(Math.abs(note.on / 1000 + PAD_MS / 1000 - key.on) < 1e-9, `${what}, key ${k} on`);
    assert.ok(Math.abs(note.off / 1000 + PAD_MS / 1000 - key.off) < 1e-9, `${what}, key ${k} off`);
  });
}

describe('the picture of what is played', () => {
  const written = new Map(scoreNotes(loadScore().msm).map(({ id, date }) => [id, date]));
  const pictures = new Map<number, Picture>(
    ELABORATION.points.map((point) => [point, pictureOf(texts, point)]),
  );
  /** The plan a setting rendered ahead is played from (voice/); null for any other. */
  const planOf = (picture: Picture): PlanBody | null =>
    RENDERED.includes(picture.elaboration) ? planAt(picture.elaboration) : null;

  it('is of the setting play() plays at an elaboration: at the table’s points, seven settings', () => {
    assert.deepEqual(
      [...pictures.values()].map((picture) => picture.elaboration),
      [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9],
    );
    for (const [point, picture] of pictures) assert.equal(picture.elaboration, voiceElaboration(point));
  });

  it('has the keys of the piano’s part that sounds there, as the plan a passage is played from has them', () => {
    assert.equal([...pictures.values()].filter(planOf).length, RENDERED.length);
    for (const picture of pictures.values()) {
      const heard = mix(picture.elaboration);
      // one of the two parts sounds at each setting; the silent one is not in the picture
      const [part] = (['piece', 'harmonies'] as const).filter((name) => heard[name] > 0);
      assert.deepEqual([...new Set(picture.piano.map((note) => note.part))], [part]);
      const plan = planOf(picture);
      if (plan) assertKeys(picture.piano, plan[part].keys, `${picture.elaboration} ${part}`);
    }
  });

  it('names the score’s note wherever the piano plays the piece, and none in a reduction', () => {
    for (const picture of pictures.values()) {
      const named = picture.piano.filter((note) => note.id !== undefined);
      if (picture.piano[0]?.part === 'harmonies') {
        assert.equal(named.length, 0, `${picture.elaboration}`);
        continue;
      }
      // every note of the score is there, at its date; what is not named is the eight grace notes
      // the MPM's ornaments make
      const own = named.filter((note) => note.again === undefined);
      assert.equal(own.length, written.size);
      for (const note of own) assert.equal(note.date, written.get(note.id ?? ''), note.id);
      assert.equal(picture.piano.length - named.length, 8);
      // struck again on a grid, a note is there once for each strike, each later than the one before
      // (none while the piano strikes none: STRUCK_AGAIN)
      const again = named.filter((note) => note.again !== undefined);
      assert.equal(again.length > 0, STRUCK_AGAIN && picture.elaboration < 0.9, `${picture.elaboration}`);
      for (const note of again) {
        assert.ok(written.has(note.id ?? ''));
        assert.ok(note.date > (written.get(note.id ?? '') ?? Infinity));
      }
    }
    // every voice struck again on every eighth, but where an articulation lets a note sound no longer
    assert.equal(pictures.get(0.57)?.piano.length, STRUCK_AGAIN ? 1088 : 484);
    assert.equal(pictures.get(0.86)?.piano.length, 484);
  });

  it('has the line the voice hums there: each note where the hummer takes it up', () => {
    for (const picture of pictures.values()) {
      const voice = humAt(picture.elaboration);
      // what the voice's gestures are made of: a pitch for each sung note, with the note it follows
      const sung = voice.events.filter((event) => event.tag === 'pitch');
      assert.equal(picture.voice.length, sung.length, `${picture.elaboration}`);
      picture.voice.forEach((note, k) => {
        assert.equal(note.pitch, sung[k].pitch);
        assert.equal(note.on, sung[k].note.onMs);
        assert.ok(note.off > note.on && note.end > note.date);
        // legato, or let go of before the next
        if (k > 0) assert.ok(picture.voice[k - 1].off <= note.on + 1e-9);
      });
      assert.ok(picture.voice.length > 50);
    }
  });

  it('has how hard each note is sung, about every tenth of a second over it', () => {
    for (const picture of pictures.values()) {
      const efforts = picture.voice.flatMap(({ effort }) => effort);
      for (const { on, off, effort } of picture.voice) {
        assert.equal(effort.length, Math.max(1, Math.round((off - on) / 100)) + 1);
        assert.ok(effort.every((one) => Number.isFinite(one) && one >= 0));
      }
      // louder and softer, and quiet where little of the voice is heard
      assert.ok(Math.max(...efforts) > 0.4 && Math.min(...efforts) < 0.1, `${picture.elaboration}`);
    }
  });

  it('has how loud each key of the piece goes on, as the dynamics move after it is struck', () => {
    for (const picture of pictures.values()) {
      const moved: number[] = [];
      for (const { part, on, off, velocity, loudness } of picture.piano) {
        if (part === 'harmonies') {
          assert.equal(loudness, undefined);
          continue;
        }
        assert.ok(loudness);
        assert.equal(loudness.length, Math.max(1, Math.round((off - on) / 100)) + 1);
        assert.equal(loudness[0], velocity);
        assert.ok(loudness.every((one) => Number.isFinite(one) && one >= 1));
        moved.push(loudness[loudness.length - 1] - loudness[0]);
      }
      // louder over a crescendo, softer over a diminuendo
      if (moved.length > 0)
        assert.ok(Math.max(...moved) > 3 && Math.min(...moved) < -3, `${picture.elaboration}`);
    }
  });

  it('has the pedals as the part that sounds is played with them, move by move as the plan has them', () => {
    for (const picture of pictures.values()) {
      const plan = planOf(picture);
      const part = picture.piano[0].part;
      for (const pedal of ['sustain', 'soft'] as const) {
        const moves = picture.pedals[pedal];
        const steps = plan?.[part][pedal];
        if (steps) {
          assert.equal(moves.length, steps.length, `${picture.elaboration} ${part} ${pedal}`);
          moves.forEach((move, k) => {
            assert.equal(move.value, steps[k].value);
            assert.ok(Math.abs(move.at / 1000 + PAD_MS / 1000 - steps[k].at) < 1e-9, `${pedal} ${k}`);
          });
        }
        assert.ok(moves.every((move, k) => k === 0 || move.at >= moves[k - 1].at));
      }
      // where the piano plays the piece, the MPM's pedalling whole; under a reduction as it is, none
      assert.equal(picture.pedals.sustain.length, part === 'piece' ? 1835 : 0, `${picture.elaboration}`);
      // the una corda let up by degrees in bar 9 is many small moves
      assert.equal(picture.pedals.soft.length, part === 'piece' ? 63 : 0, `${picture.elaboration}`);
      // a move is where the tempo has its date: the pedals keep to the tempo clock
      const dates = picture.clock.map(([date]) => date);
      const times = picture.clock.map(([, ms]) => ms);
      const off = picture.pedals.sustain.map((move) => Math.abs(interp(move.date, dates, times) - move.at));
      off.sort((a, b) => a - b);
      if (off.length > 0) assert.ok(off[Math.floor(off.length * 0.95)] < 3, `${picture.elaboration}`);
    }
  });

  it('has the clock play() reckons the playhead by: the plan’s', () => {
    for (const picture of pictures.values()) {
      const plan = planOf(picture);
      if (plan) assert.deepEqual(picture.playhead, pairs(plan.clock), `${picture.elaboration}`);
      assert.ok(ascending(picture.playhead));
    }
  });

  it('is of the piano and the humming a worker prepares where instructions are brought out', () => {
    const emphasis: Emphasis = {
      ids: ['tempo_2160', 'tempo_2880', 'dynamics_2520'],
      attenuation: 0.35,
      base: 1.5,
    };
    for (const point of [0.14, 0.29, 0.86]) {
      const picture = pictureOf(texts, point, emphasis);
      const setting = { elaboration: picture.elaboration, emphasis };
      const shape = shapeOf(setting);
      // as worker.ts prepares the setting: the materials of the MPM brought out, performed and hummed
      const made = loadMaterials().withMpm(emphasised(loadScore().mpm, emphasis));
      const piano = performPiano(made.pianoScore(setting.elaboration).score, shape);
      const part = picture.piano[0].part;
      assert.equal(part, point < 0.5 ? 'harmonies' : 'piece');
      assertKeys(picture.piano, piano[part].keys, `${point} brought out`);
      // and the pedals that part is played with: under the accompaniment too, where instructions
      // are brought out; under the quarters none
      for (const pedal of ['sustain', 'soft'] as const)
        assert.deepEqual(
          picture.pedals[pedal].map((move) => [move.value, Math.round(move.at * 1e6)]),
          piano[part][pedal].map((step) => [step.value, Math.round((step.at * 1000 - PAD_MS) * 1e6)]),
          `${point} ${pedal}`,
        );
      assert.equal(picture.pedals.sustain.length > 0, point !== 0.29, `${point}`);
      const followed = made.voiceScore(setting.elaboration);
      const mpm = voiceMpm(followed, shape);
      const voice = hum(
        { performance: performNotes(followed, mpm, shape), dynamics: performDynamics(followed, mpm) },
        made.sung(setting.elaboration, loadReduction()),
        loadHumData(),
        shape,
      );
      assert.deepEqual(picture.playhead, pairs(voice.clock));
      const sung = voice.events.filter((event) => event.tag === 'pitch');
      assert.deepEqual(
        picture.voice.map((note) => [note.pitch, note.on]),
        sung.map((event) => [event.pitch, event.note.onMs]),
      );
      // and it is another performance than the plain one: held back toward one tempo but for the two
      // brought out, the piece takes less time
      const plain = pictures.get(point);
      assert.ok((picture.clock.at(-1)?.[1] ?? Infinity) < (plain?.clock.at(-1)?.[1] ?? 0) - 5000);
    }
  });

  it('takes an emphasis within its bounds, and none that changes nothing', () => {
    const beyond = pictureOf(texts, 0.86, { ids: ['tempo_2160'], attenuation: 0.35, base: 7 });
    const at = pictureOf(texts, 0.9, { ids: ['tempo_2160'], attenuation: 0.35, base: 1.9 });
    assert.deepEqual(beyond, at);
    assert.deepEqual(pictureOf(texts, 0.86, { ids: ['tempo_2160'], attenuation: 1 }), pictures.get(0.86));
  });
});

describe('the picture’s tempo clock', () => {
  const { msm, mpm } = loadScore();
  const END = 92880;
  /** An MPM with its tempo map and nothing else. */
  const tempoAlone = (whole: MpmRead): MpmRead => {
    const alone = <E extends EnvironmentRecord>(environment: E): E => ({
      ...environment,
      dated: environment.dated && {
        ...environment.dated,
        maps: environment.dated.maps.filter(({ localName }) => localName === TEMPO_MAP),
      },
    });
    return revised(whole, (record) => ({
      ...record,
      performances: record.performances.map((performance) => ({
        ...performance,
        global: performance.global && alone(performance.global),
        parts: performance.parts.map(alone),
      })),
    }));
  };

  it('is espressivo’s own reckoning of the tempo: a score performed with it alone lies on it', () => {
    for (const [elaboration, emphasis] of [
      [0.9, undefined],
      [0.3, undefined],
      [0.9, { ids: ['tempo_2160'], attenuation: 0.35, base: 1.9 }],
    ] as const) {
      const picture = pictureOf(texts, elaboration, emphasis);
      const performed = pianoMpm(emphasised(mpm, emphasis), shapeOf({ elaboration }));
      const { notes } = readPerformance(
        performScore({ msm, mpm: tempoAlone(performed) }, { expandOrnaments: false }),
      );
      assert.equal(notes.length, 476);
      const at = tempoAt(performed);
      for (const note of notes) assert.ok(Math.abs(note.onMs - at(note.date)) < 1e-6);
      // and the clock has a point on every date a note of the picture is written on
      const dates = new Set(picture.clock.map(([date]) => date));
      const missing = picture.piano.filter((note) => !dates.has(note.date));
      // (but for a few where espressivo's reckoning steps back, and the clock goes on)
      assert.ok(missing.length <= 12, `${missing.length} dates without a point`);
      for (const [date, ms] of picture.clock) assert.equal(ms, at(date));
    }
  });

  it('runs from the piece’s first date to its last, through every tempo, always on', () => {
    for (const picture of [pictureOf(texts, 0), pictureOf(texts, 0.86)]) {
      const { clock } = picture;
      assert.deepEqual(clock[0], [0, 0]);
      assert.equal(clock.at(-1)?.[0], END);
      assert.ok(ascending(clock));
      const dates = new Set(clock.map(([date]) => date));
      const tempi = temposOf(mpm).map(({ startDate }) => startDate);
      assert.equal(tempi.length, 59);
      assert.ok(tempi.filter((date) => !dates.has(date)).length <= 2);
      // as long as the piece is at the setting: the half notes gone through in 1:12, the piece in 2:44
      assert.ok(Math.abs((clock.at(-1)?.[1] ?? 0) / 1000 - (picture.elaboration === 0 ? 72.6 : 164.6)) < 0.1);
      assert.ok(clock.length > 1500 && clock.length < 2000, `${clock.length} points`);
    }
  });

  it('follows the tempo’s transitions: straight between two points it is within 2 ms of it, nearly everywhere', () => {
    for (const elaboration of [0.9, 0.3]) {
      const clock = pictureOf(texts, elaboration).clock;
      const at = tempoAt(pianoMpm(mpm, shapeOf({ elaboration })));
      const tempo = Array.from({ length: END + 1 }, (_, date) => at(date));
      const off = tempo.map((ms, date) => Math.abs(msAt(clock, date) - ms)).sort((a, b) => a - b);
      assert.ok(
        off[Math.floor(off.length * 0.99)] <= 2,
        `99 of 100 within ${off[Math.floor(off.length * 0.99)]}`,
      );
      // further only where espressivo's own reckoning leaps from one tick to the next (it reckons
      // a transition in steps of a sixteenth), and no further than it leaps
      const leap = Math.max(...tempo.slice(2).map((ms, k) => Math.abs(ms - 2 * tempo[k + 1] + tempo[k])));
      assert.ok(leap > 5 && leap < 30, `espressivo leaps by ${leap} ms`);
      assert.ok((off.at(-1) ?? Infinity) <= leap + 2, `at the most ${off.at(-1)}, a leap is ${leap}`);
    }
    // a point for each tempo alone would be too few: the clock has them every 60 ticks, and closer
    assert.ok(tempoClock(pianoMpm(mpm, shapeOf({ elaboration: 0.9 })), 0, END, []).length > 1500);
  });

  it('is not a line through the notes: what a note departs from it by is its rubato, its roll, its touch', () => {
    const picture = pictureOf(texts, 0.86);
    const off = picture.piano.map((note) => Math.abs(note.on - msAt(picture.clock, note.date)));
    // some notes nothing moves, most are moved, a rolled chord's by a good part of a second
    assert.ok(off.filter((ms) => ms < 0.01).length > 100);
    assert.ok(off.filter((ms) => ms > 10).length > picture.piano.length / 2);
    assert.ok(Math.max(...off) > 300);
    // the playhead's clock goes through onsets, and so is another: over the half notes, which take
    // no pedal, through the first note of every rolled chord
    const bare = pictureOf(texts, 0);
    const apart = bare.playhead.map(([date, ms]) => Math.abs(ms - msAt(bare.clock, date)));
    assert.ok(apart.filter((ms) => ms > 10).length > bare.playhead.length / 2);
  });
});

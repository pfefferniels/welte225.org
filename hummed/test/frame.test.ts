// Where the roll is framed at a stop of the fader (page/frame.ts): the places its text is about, what
// a stop is framed for, and the frame that shows them, at the reader's own zoom or zoomed out.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { assemble } from '../src/page/assemble.ts';
import { baseOf, callsOfSteps } from '../src/page/base.ts';
import { STEPS, STOPS, TAKEN } from '../src/page/fader.ts';
import { EDGE, frameKeyOf, frameOf, placesAt } from '../src/page/frame.ts';
import { FARTHEST } from '../src/page/geometry.ts';
import { layersOf } from '../src/page/layers/layers.ts';
import { ROOT } from '../tools/node-support.ts';

const file = (path: string): string => readFileSync(join(ROOT, '..', path), 'utf8');
const msm = file('mpm/score.msm');
const mei = file('mpm/transcription.mei');
const work = JSON.parse(file('mpm/work.json')) as { provenance: { id: string; name: string }[] };
const described = assemble({ msm, mei, mpm: file('mpm/performance.mpm'), work });
const layers = layersOf({ msm, mei, work });
const base = baseOf(
  described.roll,
  layers,
  described.laid.dateAt,
  callsOfSteps(STEPS, described.corrections),
);
const shown = (key: string): (typeof STOPS)[number]['shows'] => {
  const stop = STOPS.find((one) => one.key === key);
  assert.ok(stop);
  return stop.shows;
};
const extent = (places: readonly { from: number; to: number }[]): number =>
  Math.max(...places.map(({ to }) => to)) - Math.min(...places.map(({ from }) => from));

describe('the places a stop’s text is about', () => {
  it('are none at the inner voice and the ideas', () => {
    for (const key of ['inner-voice', 'ideas']) assert.deepEqual(placesAt(shown(key), base), []);
  });
  it('wait for what they are found in', () => {
    for (const { shows } of STOPS.filter(({ shows }) => !['inner', 'ideas'].includes(shows.the)))
      assert.equal(placesAt(shows, null), null);
  });
  it('are a correction’s shifts, every note they reach', () => {
    STEPS.forEach(({ key }, step) => {
      const { shifts, mappings } = base.corrected.steps[step];
      const places = placesAt(shown(key), base);
      assert.ok(places);
      if (mappings.length > 0) assert.equal(places.length, base.readings.notes.length);
      else assert.equal(places.length, shifts.flatMap(({ notes }) => notes).length, key);
    });
    // the softest notes' are spread along the whole piece
    const below = placesAt(shown('differenzierung-unterhalb-der-pp-schwelle'), base);
    assert.ok(below && extent(below) > 0.8 * described.roll.total);
  });
  it('are in the roll text the whole roll, from its first note to the end of its last, at every stop alike', () => {
    const notes = base.readings.notes.map(({ gave }) => gave);
    const whole = [
      { from: Math.min(...notes.map(({ ms }) => ms)), to: Math.max(...notes.map(({ msEnd }) => msEnd)) },
    ];
    for (const key of [
      'base-text',
      'emulation',
      ...TAKEN.map((siglum) => siglum.toLowerCase().replace('.', '-')),
    ])
      assert.deepEqual(placesAt(shown(key), base), whole, key);
    assert.ok(extent(whole) > 0.9 * described.roll.total);
  });
});

describe('what a stop is framed for', () => {
  it('is in the roll text one frame for all its stops, so that it is not framed again as the thumb goes on there', () => {
    const keys = STOPS.map((_, stop) => frameKeyOf(stop));
    const text = STOPS.flatMap(({ shows }, stop) =>
      ['base', 'emulated', 'version'].includes(shows.the) ? [keys[stop]] : [],
    );
    assert.equal(text.length, 2 + TAKEN.length);
    assert.equal(new Set(text).size, 1);
    // every other stop is framed for its own places
    const others = keys.filter((key) => !text.includes(key));
    assert.equal(new Set(others).size, others.length);
    assert.equal(others.length, STOPS.length - text.length);
  });
});

describe('the frame that shows them', () => {
  // 1000 pixels wide, at 0.05 pixels a ms: 20 s in view, about 10 s
  const home = { ppt: 0.05, middle: 10000 };
  const view = 1000;
  it('is the reader’s own where there are none, or they are all in view, clear of the edges', () => {
    assert.equal(frameOf([], home, view, FARTHEST), home);
    assert.equal(frameOf([{ from: 4000, to: 5000 }], home, view, FARTHEST), home);
    const edge = EDGE / home.ppt;
    assert.equal(frameOf([{ from: edge, to: 20000 - edge }], home, view, FARTHEST), home);
  });
  it('keeps the reader’s zoom and goes to them where they fit but are out of view, or too near an edge', () => {
    assert.deepEqual(frameOf([{ from: 40000, to: 42000 }], home, view, FARTHEST), {
      ppt: 0.05,
      middle: 41000,
    });
    assert.deepEqual(
      frameOf(
        [
          { from: 19000, to: 19500 },
          { from: 25000, to: 26000 },
        ],
        home,
        view,
        FARTHEST,
      ),
      { ppt: 0.05, middle: 22500 },
    );
  });
  it('zooms out until they all are in view, clear of the edges, but no further than the farthest zoom', () => {
    const wide = frameOf(
      [
        { from: 0, to: 1000 },
        { from: 99000, to: 100000 },
      ],
      home,
      view,
      FARTHEST,
    );
    assert.equal(wide.middle, 50000);
    assert.ok(Math.abs(wide.ppt - (view - 2 * EDGE) / 100000) < 1e-12);
    assert.equal(frameOf([{ from: 0, to: 1e9 }], home, view, FARTHEST).ppt, FARTHEST);
  });
});

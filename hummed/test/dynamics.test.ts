// The versions' dynamics: what the T-100's nuancing bellows make of each version's expression holes
// (dynamics.ts), and how they are drawn over the roll's tracks (holes.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { assemble } from '../src/page/assemble.ts';
import {
  Curves,
  dynamicsOf,
  LEVELS,
  paperOf,
  punchesOf,
  rowAtMm,
  velocityAt,
  velocityOf,
} from '../src/page/dynamics.ts';
import { VERSIONS } from '../src/page/fader.ts';
import { CURVE_TRACKS, curvesAt, KEYS } from '../src/page/holes.ts';
import { layersOf } from '../src/page/layers/layers.ts';
import { rollsFrom } from '../src/page/layers/read.ts';
import { timelineOf } from '../src/page/versions.ts';
import { ROOT } from '../tools/node-support.ts';

const file = (path: string): string => readFileSync(join(ROOT, '..', path), 'utf8');
const msm = file('mpm/score.msm');
const mei = file('mpm/transcription.mei');
const work = JSON.parse(file('mpm/work.json')) as { provenance: { id: string; name: string }[] };
const described = assemble({ msm, mei, mpm: file('mpm/performance.mpm'), work });
const layers = layersOf({ msm, mei, work });
const rolls = rollsFrom(JSON.parse(file('hummed/data/rolls.json')));
const made = timelineOf(rolls, layers, VERSIONS, described.laid.dateAt);
assert.ok(made);
const timeline = made;
const curves = new Curves(timeline);

describe('a version’s dynamics', () => {
  it('maps the bellows’ travel to velocity as linked-rolls does: piano at the bottom rail, mezzoforte at the hook, forte at the top', () => {
    assert.equal(velocityOf(0, 0.4), LEVELS.piano);
    assert.equal(velocityOf(0.4, 0.4), LEVELS.mezzoforte);
    assert.equal(velocityOf(1, 0.4), LEVELS.forte);
    assert.equal(velocityOf(-0.2, 0.4), LEVELS.piano);
    assert.equal(velocityOf(1.3, 0.4), LEVELS.forte);
    assert.equal(velocityOf(0.2, 0.4), (LEVELS.piano + LEVELS.mezzoforte) / 2);
  });
  it('reads the expression holes as punches of their half, latched on or off, and nothing else', () => {
    const paper = { origin: 0, rows: 1000 };
    const punches = punchesOf(
      [
        { kind: 'expression', type: 'SlowCrescendoOn', scope: 'treble', from: 10, to: 12 },
        { kind: 'expression', type: 'ForzandoOff', scope: 'bass', from: 20, to: 21 },
        { kind: 'expression', type: 'SustainPedalOn', scope: 'treble', from: 30, to: 31 },
        { kind: 'expression', type: 'Unknown', scope: 'bass', from: 40, to: 41 },
        { kind: 'note', from: 50, to: 60 },
      ],
      paper,
    );
    assert.deepEqual(
      punches.map(({ half, control, action }) => [half, control, action]),
      [
        ['treble', 'crescendo', 'on'],
        ['bass', 'sforzando', 'off'],
        ['treble', 'sustainPedal', 'on'],
      ],
    );
    assert.ok(punches[0].rowOn > 100 && punches[0].rowOff > punches[0].rowOn);
  });
  it('is piano throughout where nothing is punched', () => {
    const paper = { origin: 0, rows: 2000 };
    const { treble, bass } = dynamicsOf([], paper);
    assert.equal(treble.length, paper.rows);
    assert.ok([...treble, ...bass].every((velocity) => Math.abs(velocity - LEVELS.piano) < 1e-6));
  });
  it('runs on paper under every hole of the line, the same for every version', () => {
    const paper = paperOf(timeline.holes.map(({ symbol }) => symbol));
    assert.deepEqual(curves.paper, paper);
    const last = Math.max(...timeline.holes.map(({ symbol }) => symbol.to));
    assert.ok(paper.rows > (last - paper.origin) * 11);
  });
  it('stays between piano and forte, swells where the roll swells, and differs from R1.1 to R4', () => {
    const [first, latest] = [curves.at(0), curves.at(timeline.versions.length - 1)];
    for (const dynamics of [first, latest])
      for (const curve of [dynamics.treble, dynamics.bass]) {
        assert.equal(curve.length, curves.paper.rows);
        assert.ok(
          curve.every((velocity) => velocity >= LEVELS.piano - 1e-6 && velocity <= LEVELS.forte + 1e-6),
        );
        assert.ok(Math.max(...curve) > LEVELS.mezzoforte - 5);
      }
    const apart = (a: Float32Array, b: Float32Array): number =>
      a.reduce((most, velocity, row) => Math.max(most, Math.abs(velocity - b[row])), 0);
    assert.ok(apart(first.bass, latest.bass) > 5);
    assert.ok(apart(first.treble, latest.treble) > 5);
    // read at a place on the roll's axis
    const at = timeline.holes[0].symbol.from;
    assert.equal(
      velocityAt(first.treble, curves.paper, at),
      first.treble[Math.round(rowAtMm(curves.paper, at))],
    );
  });
  it('is worked out once for each version, when first asked for', () => {
    const fresh = new Curves(timeline);
    assert.equal(fresh.pending, 0);
    const latest = fresh.at(timeline.versions.length - 1);
    assert.equal(fresh.at(timeline.versions.length - 1), latest);
    assert.equal(fresh.pending, 0);
    for (const { place } of timeline.versions) fresh.at(place);
    assert.equal(fresh.pending, null);
  });
});

describe('the versions’ dynamics drawn', () => {
  it('lie inside the keys by each half’s expression tracks, where no note of the line is', () => {
    const keys = timeline.holes.filter(({ key }) => key).map(({ track }) => track);
    const [low, high] = [Math.min(...keys), Math.max(...keys)];
    const { treble, bass } = CURVE_TRACKS;
    assert.ok(bass[0] >= KEYS[0] && bass[1] < low);
    assert.ok(treble[0] > high && treble[1] <= KEYS[1]);
    assert.ok(Math.abs(treble[1] - treble[0] - (bass[1] - bass[0])) < 1e-9);
  });
  it('go from one version’s to the next one’s overlapping most of the way, so that both are seen together', () => {
    assert.deepEqual(curvesAt(0), [1, 0]);
    assert.deepEqual(curvesAt(1), [0, 1]);
    const [going, coming] = curvesAt(0.5);
    assert.ok(going > 0.8 && coming > 0.8);
    for (let k = 1; k <= 100; k++) {
      const [a, b] = [curvesAt((k - 1) / 100), curvesAt(k / 100)];
      assert.ok(b[0] <= a[0] && b[1] >= a[1]);
    }
  });
});

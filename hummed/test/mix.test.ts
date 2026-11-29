// The elaboration table (shared/shape.ts) and what is heard along it: what the piano plays and what
// the voice follows at each point, the values smooth between points and held across a step; and the
// settings rendered ahead, those the roll plays with nothing brought out.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { INNER, PIECE } from '../src/described/fader.ts';
import { SIXTEENTHS } from '../src/described/local.ts';
import { mix, RENDERED, voiceElaboration } from '../src/playback/mix.ts';
import {
  atTempo,
  ELABORATION,
  harmoniesStage,
  isPiece,
  pianoDb,
  pianoLevel,
  pianoPlays,
  pieceVersion,
  shapeAt,
  stepAt,
  tempoFactor,
  voiceDb,
  voiceFollows,
  voiceLevel,
} from '../src/worker/levels.ts';

const positions = Array.from({ length: 101 }, (_, i) => i / 100);
const close = (a: number, b: number, what = ''): void => {
  assert.ok(Math.abs(a - b) < 1e-9, `${what} ${a} ≠ ${b}`);
};

describe('elaboration', () => {
  const { points, steps, piano, voice } = ELABORATION;

  it('plays and follows at each point what the table has there', () => {
    points.forEach((p, i) => {
      assert.equal(pianoPlays(p), piano.plays[i]);
      assert.equal(voiceFollows(p), voice.follows[i]);
      // the part that sounds: the piece, or the harmonies where it plays a reduction
      const plays = piano.plays[i];
      assert.equal(mix(p).piece > 0, isPiece(plays), `the piece at ${p}`);
      assert.equal(mix(p).harmonies > 0, plays !== 'none' && !isPiece(plays), `the harmonies at ${p}`);
    });
    // the harmonies the piano has to hand: those it plays, beside the piece the last it played
    // before; the piece as it plays it, else as it is
    for (const e of positions) {
      const plays = pianoPlays(e);
      if (plays !== 'none' && !isPiece(plays)) assert.equal(harmoniesStage(e), plays);
      if (isPiece(plays)) assert.equal(harmoniesStage(e), 'quarters');
      assert.equal(pieceVersion(e), isPiece(plays) ? plays : 'piece');
    }
  });

  it('holds every value across a step, which is one setting', () => {
    points.forEach((from, k) => {
      if (!steps[k] || k === points.length - 1) return;
      const to = points[k + 1];
      for (const e of positions.filter((x) => x >= from && x < to - 1e-9)) {
        assert.equal(stepAt(e), from);
        assert.deepEqual(shapeAt(e), shapeAt(from));
        assert.deepEqual(mix(e), mix(from));
        assert.equal(voiceElaboration(e), from);
      }
    });
    for (const e of positions)
      if (stepAt(e) !== null) assert.ok(steps[(points as readonly number[]).indexOf(stepAt(e) ?? -1)]);
  });

  it('keeps to its points, and between two never goes beyond them', () => {
    points.forEach((p, i) => {
      const shape = shapeAt(p);
      close(shape.tempo, piano.tempo[i], `tempo at ${p}`);
      close(shape.inexactMs, piano.ms[i], `ms at ${p}`);
      close(pianoLevel(shape), piano.exaggeration[i], `piano at ${p}`);
      close(voiceLevel(shape), voice.exaggeration[i], `voice at ${p}`);
      close(shape.approximateness, voice.looseness[i], `looseness at ${p}`);
      close(voiceDb(p), voice.db[i], `voice dB at ${p}`);
      if (piano.plays[i] !== 'none') close(pianoDb(p), piano.db[i], `piano dB at ${p}`);
    });
    for (const e of positions) {
      const k = points.findLastIndex((p) => p <= e);
      if (k === points.length - 1) continue;
      for (const [value, ys] of [
        [tempoFactor(shapeAt(e)), piano.tempo],
        [pianoLevel(shapeAt(e)), piano.exaggeration],
        [voiceLevel(shapeAt(e)), voice.exaggeration],
        [voiceDb(e), voice.db],
      ] as const) {
        const lo = Math.min(ys[k], ys[k + 1]);
        const hi = Math.max(ys[k], ys[k + 1]);
        assert.ok(value >= lo - 1e-9 && value <= hi + 1e-9, `${value} at ${e}`);
      }
    }
  });

  it('plays Grünfeld’s performance at the top, at his tempo, exactly struck, the humming all but gone', () => {
    const top = shapeAt(1);
    assert.equal(pianoPlays(1), 'piece');
    assert.equal(tempoFactor(top), 1);
    assert.equal(top.inexactMs, 0);
    close(pianoLevel(top), piano.exaggeration.at(-1) ?? 0);
    assert.ok(mix(1).hum < mix(0).hum);
    assert.ok(mix(1).hum < mix(1).piece / 5);
  });

  it('sounds one of the piano’s parts at a time', () => {
    for (const e of positions) assert.ok(mix(e).harmonies === 0 || mix(e).piece === 0);
  });

  it('renders each setting on the near side of a border, and a step at its point', () => {
    assert.equal(voiceElaboration(-1), 0);
    assert.equal(voiceElaboration(2), 1);
    for (const e of positions) {
      assert.equal(pianoPlays(voiceElaboration(e)), pianoPlays(e), String(e));
      assert.equal(voiceFollows(voiceElaboration(e)), voiceFollows(e), String(e));
      // every 0.05, but within a step only its point
      const v = voiceElaboration(e);
      assert.ok(stepAt(v) === v || Math.abs(Math.round(v * 20) - v * 20) < 1e-9, String(e));
    }
  });

  it('renders ahead the settings the roll plays with nothing brought out', () => {
    // the inner voice, an idea's passage in sixteenths, and the piece as Grünfeld plays it
    assert.deepEqual(RENDERED, [INNER, SIXTEENTHS, PIECE].map(voiceElaboration));
    for (const e of RENDERED) assert.equal(voiceElaboration(e), e);
  });

  it('sets a tempo faster where it starts and where it arrives, and nothing else', () => {
    const mpm =
      '<tempoMap><tempo date="0" bpm="60" transition.to="48.5" meanTempoAt="0.5" beatLength="0.25" />' +
      '<tempo date="720" bpm="andante" beatLength="0.25" /></tempoMap>' +
      '<dynamics date="0" volume="60" transition.to="48.5" />';
    assert.equal(
      atTempo(mpm, 1.5),
      '<tempoMap><tempo date="0" bpm="90" transition.to="72.75" meanTempoAt="0.5" beatLength="0.25" />' +
        '<tempo date="720" bpm="andante" beatLength="0.25" /></tempoMap>' +
        '<dynamics date="0" volume="60" transition.to="48.5" />',
    );
    assert.equal(atTempo(mpm, 1), mpm);
  });
});

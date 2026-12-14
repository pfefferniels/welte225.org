// The whole voice at ×1 (the voice at ×1.3): its gestural scores and opening, against a fingerprint
// taken when the TypeScript port was shown to match the JavaScript it replaced byte for byte.
// After an intended change:  UPDATE_GOLDEN=1 npm test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  Clock,
  dynamicsRange,
  readDynamics,
  readPerformance,
  renderVoice,
  repair,
  sungLine,
  type Voice,
} from '../src/hummer/index.ts';
import { TONGUE_A, TONGUE_TIP_CLOSURE, VELUM_NASAL, VELUM_SHUT } from '../src/hummer/articulators.ts';
import { BREATHING, findBreaths, type MelodyNote } from '../src/hummer/melody.ts';
import {
  loadReduction,
  loadScore,
  loadStyle,
  voiceFingerprint,
  voicePerformance,
  voiceSource,
} from '../tools/node-support.ts';
import { ELABORATION } from '../src/shared/shape.ts';
import { assertGolden } from './golden.ts';

// no calibration: the fingerprint is the hummer's, not the latest calibration run's
const base = (elaboration?: number) => ({
  ...voicePerformance(elaboration),
  reduction: voiceSource(elaboration).reduction,
  style: loadStyle(),
});
const render = (): Voice => renderVoice({ ...base(), calibration: { gain: 1, notes: {} } });
const fingerprint = (v: Voice): string => voiceFingerprint(v);

describe('the voice', () => {
  const voice = render();

  it('is the same every time', () => {
    assert.equal(fingerprint(render()), fingerprint(voice));
  });

  it('matches its fingerprint', () => {
    assertGolden('voiceAt1', fingerprint(voice));
  });

  it('breathes and hums every sung note', () => {
    const count = (tag: string) => voice.events.filter((e) => e.tag === tag).length;
    assert.equal(count('pitch'), 122);
    assert.ok(count('breath') >= 22);
  });

  it('breathes at its rests, and in the line apart from other breaths and often enough', () => {
    const p = voicePerformance();
    const { notes, sustain } = readPerformance(p.performance);
    repair(notes);
    const { melody } = sungLine({
      reduction: loadReduction(),
      notes,
      sustain,
      clock: new Clock(notes, sustain),
      dynamics: readDynamics(p.dynamics),
      turns: p.turns,
      threshold: p.threshold,
    });
    const breaths = melody.filter((n, k) => k === 0 || n.breathBefore);
    assert.ok(breaths.filter((n) => n.breathTaken).length >= 5);
    breaths.slice(1).forEach((n, i) => {
      const before = breaths[i];
      const sung = (n.onsetMs - before.onsetMs) / 1000;
      if (n.breathTaken || before.breathTaken) assert.ok(sung >= BREATHING.everyS, n.id);
      // where it can: a stretch beyond `withinS` costs, it is not forbidden (8.03 s before h114)
      assert.ok(sung <= BREATHING.withinS + 0.1, `${n.id}: ${sung} s`);
    });
  });

  it('breathes where the MPM turns back up, if nothing else speaks for a breath', () => {
    const note = (k: number): MelodyNote => ({
      id: `n${k}`,
      note: {
        id: `p${k}`,
        pitch: 48,
        date: k * 720,
        duration: 720,
        velocity: 60,
        ornamented: false,
        onMs: k * 1000,
        endMs: (k + 1) * 1000,
      },
      pitch: 48,
      date: k * 720,
      onsetMs: k * 1000,
      keyOffMs: (k + 1) * 1000,
      velocity: 60,
      ornamented: false,
      breathBefore: k === 0,
      breathTaken: false,
    });
    // 21 s, which two breaths must part (no stretch beyond `withinS`), where the MPM turns back up
    const melody = Array.from({ length: 21 }, (_, k) => note(k));
    const cues = { sustain: [], turns: { dynamics: [7 * 720, 14 * 720], tempo: [] }, quiet: () => 0 };
    const breathed = findBreaths(melody, cues).flatMap((n, k) => (n.breathTaken ? [k] : []));
    assert.deepEqual(breathed, [7, 14]);
  });

  it('articulates as the piano does: a detached note with a d, a portato or repeated one with an n', () => {
    const consonants = voice.events.flatMap((e) => (e.tag === 'consonant' ? [e] : []));
    const stops = voice.events.filter(
      (e) => e.tag === 'articulation' && e.type === 'stop' && !e.breaks,
    ).length;
    // a pulse of breath with an 'n' as the note begins; one out of a chord rolled up to the note, as
    // the roll begins, alone
    const onsets = voice.events.flatMap((e) =>
      e.tag === 'pitch' && e.scoopSt === undefined ? [e.note.onMs] : [],
    );
    const pulses = voice.events.flatMap((e) =>
      e.tag === 'articulation' && e.type === 'pulse' ? [voice.clock.toMs(e.date) + e.durationMs] : [],
    );
    const withN = pulses.filter((t) => onsets.some((o) => Math.abs(t - o) < 1)).length;
    assert.equal(consonants.filter((c) => c.sound === 'd').length, stops);
    assert.equal(consonants.filter((c) => c.sound === 'n').length, withN);
    assert.ok(consonants.length >= 10);
    // the tongue tip alone, moved in the tract states: no consonant gesture moves the whole mouth
    // (beside them the tongue's way to the "a" where the mouth opens); with an 'n' the velum lowered
    // as the hum has it, over the tongue's closure, so that it sounds through the nose with the lips open
    const nasal = voice.moves.filter((m) => m.to === VELUM_NASAL);
    const ns = voice.moves.filter(
      (m, i) => m.to === TONGUE_TIP_CLOSURE && voice.moves[i + 1]?.to === VELUM_NASAL,
    );
    assert.equal(nasal.length, consonants.filter((c) => c.sound === 'n').length);
    assert.equal(ns.length, nasal.length);
    assert.ok(nasal.every((m, i) => m.from === ns[i].from && m.until === ns[i].until));
    const tips = voice.moves.filter((m) => m.to !== TONGUE_A && m.to !== VELUM_SHUT && m.to !== VELUM_NASAL);
    assert.equal(tips.length, consonants.length);
    assert.doesNotMatch(voice.closedScore, /tt-alveolar-closure/);
    assert.ok(tips.every((m) => Object.keys(m.to).every((p) => ['TTX', 'TTY', 'TS3'].includes(p))));
  });

  it('slides no further than a fourth: a wider step it breaks, silent before the note', () => {
    const pitches = voice.events.flatMap((e) => (e.tag === 'pitch' ? [e] : []));
    const breaks = voice.events.filter((e) => e.tag === 'articulation' && e.type === 'stop' && e.breaks);
    let wide = 0;
    pitches.slice(1).forEach((p, i) => {
      if (Math.abs(p.pitch - pitches[i].pitch) <= 5) {
        assert.equal(p.breakMs, undefined, p.id);
        return;
      }
      wide++;
      assert.ok(p.breakMs !== undefined && p.breakMs > 0, p.id);
      assert.ok(!p.portamento && p.glideMs === undefined, p.id);
    });
    // a detached step is silent already, behind its 'd'; any other the voice breaks
    const detached = pitches.filter((p) =>
      voice.events.some((e) => e.tag === 'consonant' && e.sound === 'd' && e.date === p.date && p.breakMs),
    );
    assert.ok(wide >= 9);
    assert.equal(breaks.length, wide - detached.length);
    // silent behind the velum, shut in the tract states as the tongue tip is
    assert.equal(voice.moves.filter((m) => m.to === VELUM_SHUT).length, breaks.length);
  });

  it('lets a phrase sag a little at its end, no more than a semitone', () => {
    const falls = voice.events.flatMap((e) =>
      e.tag === 'inflection' && e.type === 'fall' ? [e.depthSt] : [],
    );
    assert.ok(falls.length >= 25);
    assert.ok(falls.every((d) => d <= -0.3 && d >= -0.8));
  });

  it('reads loudness against the reconstruction’s own range of dynamics', () => {
    const range = dynamicsRange(loadScore().mpm);
    assert.ok(range.low < range.high);
    assert.ok(range.low > 0 && range.high < 127);
  });

  it('opens the lips only as far as the open score allows', () => {
    assert.ok(voice.weight.every((w) => w >= 0 && w <= 1));
    assert.equal(voice.weight.length, Math.ceil(voice.endMs));
  });

  // the f0 gestures of a score: target (semitones), slope, time constant (ms)
  const pitchTargets = (v: Voice): { st: number; slope: number; tauMs: number }[] => {
    const tier = v.closedScore.split('type="f0-gestures"')[1]?.split('</gesture_sequence>')[0] ?? '';
    return [
      ...tier.matchAll(/value="([-\d.]+)" slope="([-\d.]+)" duration_s="[\d.]+" time_constant_s="([\d.]+)"/g),
    ].map((m) => ({ st: Number(m[1]), slope: Number(m[2]), tauMs: Number(m[3]) * 1000 }));
  };

  it('holds every pitch target still but where it scoops up out of a roll: a sliding one would carry the pitch past the next', () => {
    const targets = pitchTargets(voice);
    assert.ok(targets.length > 500);
    // out of a roll one target slides up to the note, not so steep that the score would cut it short
    const scoops = voice.events.filter((e) => e.tag === 'pitch' && e.scoopSt !== undefined).length;
    const sliding = targets.filter((g) => g.slope !== 0);
    assert.equal(sliding.length, scoops);
    assert.ok(sliding.every((g) => g.slope > 0 && g.slope < 80));
  });

  it('scoops up into a note out of a chord rolled up to it from the same pitch or below, struck without an n', () => {
    const pitches = voice.events.flatMap((e) => (e.tag === 'pitch' ? [e] : []));
    const consonant = (sound: string): number[] =>
      voice.events.flatMap((e) => (e.tag === 'consonant' && e.sound === sound ? [e.date] : []));
    const [ns, ds] = [consonant('n'), consonant('d')];
    let scooped = 0;
    pitches.forEach((p, i) => {
      const up = i > 0 && p.pitch >= pitches[i - 1].pitch;
      if (p.scoopSt === undefined) {
        // but a detached note, which begins with a 'd'
        assert.ok(!(p.portamento && up) || ds.includes(p.date), p.id);
        return;
      }
      scooped++;
      // the longer the roll the further, as far as the deepest scoop after a breath at the most
      assert.ok(p.portamento && up, p.id);
      assert.ok(p.scoopSt > 0 && p.scoopSt <= 1.5, p.id);
      assert.ok(!ns.includes(p.date), p.id);
    });
    assert.ok(scooped >= 3);
  });

  it('keeps as loosely to the pitch as the elaboration has it: closer where the table has it closer', () => {
    // how far the targets lie from the nearest written pitch (equal temperament, A4 = 440 Hz)
    const looseness = (v: Voice): { off: number; tauMs: number } => {
      const targets = pitchTargets(v);
      const grid = 12 * Math.log2(440) - Math.floor(12 * Math.log2(440));
      const offs = targets.map((g) => Math.abs(g.st - grid - Math.round(g.st - grid))).sort((x, y) => x - y);
      return { off: offs[offs.length >> 1] ?? 0, tauMs: targets[0]?.tauMs ?? 0 };
    };
    // the loosest point of the table and the closest, both humming over the piece
    const { points, voice: table } = ELABORATION;
    const over = points.flatMap((_, i) => (table.follows[i] === 'piece' ? [i] : []));
    const byLooseness = over.sort((a, b) => table.looseness[a] - table.looseness[b]);
    const closest = points[byLooseness[0]];
    const loosest = points[byLooseness[byLooseness.length - 1]];
    const loose = looseness(renderVoice({ ...base(loosest), calibration: { gain: 1, notes: {} } }));
    const close = looseness(renderVoice({ ...base(closest), calibration: { gain: 1, notes: {} } }));
    // the wobble, set by ear, is the same everywhere, which narrows the difference
    assert.ok(loose.off > close.off, `${loose.off} against ${close.off}`);
    assert.ok(loose.tauMs > close.tauMs && loose.tauMs <= 40);
  });
});

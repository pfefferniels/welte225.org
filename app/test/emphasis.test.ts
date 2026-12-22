// An emphasis: its bounds and its key (shared/emphasis.ts), a setting with one (shared/protocol.ts),
// and the MPM espressivo makes of it (worker/emphasis.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DynamicsRecord, MpmRecord, OrnamentRecord, RubatoRecord, TempoRecord } from 'espressivo';
import { EMPHASIS, emphasisKey, emphasisOf, type Emphasis } from '../src/shared/emphasis.ts';
import { idsOf, instructionsOf } from '../src/shared/documents.ts';
import { number } from '../src/shared/parse.ts';
import { plain, sameSetting, settingKey } from '../src/shared/protocol.ts';
import { bringOut, emphasised, voiceEmphasised, voiceOwn, VOICE_SHARE } from '../src/worker/emphasis.ts';
import { loadScore } from '../tools/node-support.ts';
import { ofKind, ornamentDef } from './mpm.ts';

const TEMPI = ['tempo_2160', 'tempo_2880'];

describe('an emphasis', () => {
  it('is kept within its bounds, each instruction named once', () => {
    assert.deepEqual(EMPHASIS, { attenuation: [0, 1], base: [1, 1.9] });
    assert.deepEqual(emphasisOf({ ids: ['a', 'b', 'a'], attenuation: -1, base: 4 }), {
      ids: ['a', 'b'],
      attenuation: 0,
      base: 1.9,
    });
    assert.deepEqual(emphasisOf({ ids: ['a'], attenuation: 3, base: 1.5 }), {
      ids: ['a'],
      attenuation: 1,
      base: 1.5,
    });
    // what is no number leaves things as they are; none said where it is as it is
    assert.deepEqual(emphasisOf({ ids: ['a'], attenuation: NaN, base: 1.5 })?.attenuation, 1);
    assert.deepEqual(emphasisOf({ ids: ['a'], attenuation: 0.5, base: NaN }), {
      ids: ['a'],
      attenuation: 0.5,
    });
    assert.deepEqual(emphasisOf({ ids: ['a'], attenuation: 0.5, base: 0.5 }), {
      ids: ['a'],
      attenuation: 0.5,
    });
  });

  it('is none where it would change nothing', () => {
    assert.equal(emphasisOf(undefined), undefined);
    assert.equal(emphasisOf({ ids: [], attenuation: 0.3 }), undefined);
    assert.equal(emphasisOf({ ids: ['a'], attenuation: 1 }), undefined);
    assert.equal(emphasisOf({ ids: ['a'], attenuation: 3 }), undefined);
    assert.equal(emphasisOf({ ids: ['a'], attenuation: 1, base: 1 }), undefined);
    // everything exaggerated is something; with nothing named, nothing is held back
    assert.deepEqual(emphasisOf({ ids: [], attenuation: 0.3, base: 1.4 }), {
      ids: [],
      attenuation: 1,
      base: 1.4,
    });
    // and what is named exaggerated, with nothing held back, is something too
    assert.deepEqual(emphasisOf({ ids: ['a'], attenuation: 1, base: 1.4 }), {
      ids: ['a'],
      attenuation: 1,
      base: 1.4,
    });
  });

  it('is told from another by what it does, whatever the order of its ids', () => {
    const one: Emphasis = { ids: ['b', 'a'], attenuation: 0.3 };
    assert.equal(emphasisKey(one), emphasisKey({ ...one, ids: ['a', 'b', 'a'] }));
    assert.equal(emphasisKey({ ...one, attenuation: -2 }), emphasisKey({ ...one, attenuation: 0 }));
    assert.notEqual(emphasisKey(one), emphasisKey({ ...one, attenuation: 0.4 }));
    assert.notEqual(emphasisKey(one), emphasisKey({ ...one, ids: ['a'] }));
    assert.notEqual(emphasisKey(one), emphasisKey({ ...one, base: 1.4 }));
    assert.equal(emphasisKey(one), emphasisKey({ ...one, base: 1 }));
    assert.equal(emphasisKey({ ...one, base: 7 }), emphasisKey({ ...one, base: 1.9 }));
  });
});

describe('a setting with instructions brought out', () => {
  const emphasis: Emphasis = { ids: TEMPI, attenuation: 0.3, base: 1.8 };

  it('is keyed apart from the setting as it is', () => {
    assert.equal(settingKey({ elaboration: 0.65 }), '0.65');
    const key = settingKey({ elaboration: 0.65, emphasis });
    assert.ok(key.startsWith('0.65|'));
    assert.ok(!sameSetting({ elaboration: 0.65, emphasis }, { elaboration: 0.65 }));
    assert.ok(sameSetting({ elaboration: 1, emphasis }, { elaboration: 1, emphasis: { ...emphasis } }));
    assert.ok(
      !sameSetting({ elaboration: 1, emphasis }, { elaboration: 1, emphasis: { ...emphasis, base: 1.5 } }),
    );
    assert.ok(!sameSetting({ elaboration: 1, emphasis }, { elaboration: 0.95, emphasis }));
  });

  it('is not plain: no recording is of it', () => {
    assert.ok(plain({ elaboration: 1 }));
    assert.ok(!plain({ elaboration: 1, emphasis }));
  });
});

describe('the MPM with instructions brought out', () => {
  const { mpm } = loadScore();
  /** What an instruction says as a number; NaN where it does not. */
  const said = (value: unknown): number => number(value) ?? NaN;
  /** How far a dynamics instruction goes, from where it begins to where it arrives. */
  const swing = ({ volume, transitionTo }: DynamicsRecord): number =>
    transitionTo === null ? 0 : Math.abs(Math.log(said(transitionTo) / said(volume)));
  /** How far apart the values are, logarithmically. */
  const spreadOf = (values: readonly number[]): number => {
    const logs = values.map(Math.log);
    const mean = logs.reduce((sum, x) => sum + x, 0) / logs.length;
    return Math.sqrt(logs.reduce((sum, x) => sum + (x - mean) ** 2, 0) / logs.length);
  };
  /** How far apart the tempi are that the instructions begin at. */
  const spread = (of: MpmRecord): number => spreadOf(ofKind(of, 'tempo').map(({ bpm }) => said(bpm)));
  /** Every value the instructions begin and arrive at. */
  const tempiOf = (tempi: readonly TempoRecord[]): number[] =>
    tempi.flatMap(({ bpm, transitionTo }) => [said(bpm), said(transitionTo)]).filter(Number.isFinite);
  const loudnessesOf = (of: MpmRecord): number[] =>
    ofKind(of, 'dynamics')
      .flatMap(({ volume, transitionTo }) => [said(volume), said(transitionTo)])
      .filter(Number.isFinite);
  /** How far a rubato bends its beat. */
  const bend = ({ intensity }: RubatoRecord): number => Math.abs(Math.log(said(intensity)));
  /** Those of the instructions that are of the ids, or that are not. */
  const named = <T extends { readonly id: string | null }>(
    all: readonly T[],
    ids: readonly string[],
    are = true,
  ): T[] => all.filter(({ id }) => ids.includes(id ?? '') === are);
  /** The frame an ornament's notes are spread over, in ticks from its date. */
  const frame = (of: MpmRecord, id: string): { readonly offset: number; readonly length: number } => {
    const [ornament] = named(ofKind(of, 'ornament'), [id]);
    const spread = ornamentDef(of, ornament.nameRef)?.temporalSpreads.at(0);
    const ticks = (value: unknown): number =>
      typeof value === 'object' && value !== null && 'value' in value ? Number(value.value) : NaN;
    return { offset: ticks(spread?.frameOffset), length: ticks(spread?.frameLength) };
  };

  it('is the MPM itself where nothing is exaggerated and nothing held back', () => {
    assert.equal(emphasised(mpm, undefined), mpm);
    assert.equal(emphasised(mpm, { ids: TEMPI, attenuation: 1 }), mpm);
    assert.equal(emphasised(mpm, { ids: [], attenuation: 0.3 }), mpm);
    assert.deepEqual(bringOut(mpm, { ids: TEMPI, attenuation: 1 }).spared, []);
  });

  it('exaggerates the instructions named as far as everything, but for their shapes, and nothing else', () => {
    const out = bringOut(mpm, { ids: TEMPI, attenuation: 1, base: 1.8 });
    assert.deepEqual(out.present, TEMPI);
    assert.deepEqual(out.spared, ['tempo', 'tempoShape']);
    const before = ofKind(mpm, 'tempo');
    const after = ofKind(out.mpm, 'tempo');
    assert.equal(after.length, before.length);
    // each tempo they begin and arrive at as far again from one middle, the performance's own
    const brought = tempiOf(named(after, TEMPI));
    const middles = tempiOf(named(before, TEMPI)).map(
      (tempo, i) => (1.8 * Math.log(tempo) - Math.log(brought[i])) / 0.8,
    );
    assert.equal(middles.length, 4);
    for (const middle of middles) assert.ok(Math.abs(middle - middles[0]) < 0.01, middles.join(' '));
    before.forEach(({ date, meanTempoAt }, i) => {
      assert.deepEqual([after[i].date, after[i].meanTempoAt], [date, meanTempoAt]);
    });
    // and nothing else is exaggerated, the other tempi neither
    assert.deepEqual(named(after, TEMPI, false), named(before, TEMPI, false));
    assert.deepEqual(ofKind(out.mpm, 'dynamics'), ofKind(mpm, 'dynamics'));
    assert.deepEqual(ofKind(out.mpm, 'rubato'), ofKind(mpm, 'rubato'));
  });

  it('holds back everything else, toward one tempo and one loudness: the other tempi too', () => {
    const out = bringOut(mpm, { ids: TEMPI, attenuation: 0.35 });
    assert.deepEqual(named(ofKind(out.mpm, 'tempo'), TEMPI), named(ofKind(mpm, 'tempo'), TEMPI));
    const others = (of: MpmRecord): number[] => tempiOf(named(ofKind(of, 'tempo'), TEMPI, false));
    const tempi = spreadOf(others(out.mpm)) / spreadOf(others(mpm));
    assert.ok(Math.abs(tempi - 0.35) < 0.01, `${tempi}`);
    const before = ofKind(mpm, 'dynamics');
    const after = ofKind(out.mpm, 'dynamics');
    assert.ok(before.some((dynamics) => swing(dynamics) > 0));
    // each crescendo and diminuendo goes 0.35 as far, and the loudnesses are 0.35 as far apart
    before.forEach((dynamics, i) => {
      assert.ok(Math.abs(swing(after[i]) - 0.35 * swing(dynamics)) < 1e-6, String(dynamics.id));
    });
    const apart = spreadOf(loudnessesOf(out.mpm)) / spreadOf(loudnessesOf(mpm));
    assert.ok(Math.abs(apart - 0.35) < 0.01, `${apart}`);
    // and each rubato bends its beat 0.35 as far
    const rubati = ofKind(mpm, 'rubato');
    assert.ok(rubati.length > 0);
    ofKind(out.mpm, 'rubato').forEach((rubato, i) => {
      assert.ok(Math.abs(bend(rubato) - 0.35 * bend(rubati[i])) < 1e-3, String(rubato.id));
    });
  });

  it('holds back to nothing: an inégalité exaggerated on one tempo and one loudness, no other rubato', () => {
    const ids = ['rubato_28800', 'rubato_29520'];
    const out = bringOut(mpm, { ids, attenuation: 0, base: 1.9 });
    assert.deepEqual(out.present, ids);
    assert.deepEqual(out.spared, ['rubato']);
    // the two rubati as far again as everything is exaggerated, every other bending its beat not at all
    const rubati = ofKind(mpm, 'rubato');
    ofKind(out.mpm, 'rubato').forEach((rubato, i) => {
      const factor = ids.includes(rubato.id ?? '') ? 1.9 : 1e-3;
      assert.ok(Math.abs(bend(rubato) - factor * bend(rubati[i])) < 1e-3, String(rubato.id));
    });
    assert.ok(rubati.length > 10);
    // every tempo and every loudness within half a percent of one
    for (const [name, values] of [
      ['tempo', tempiOf(ofKind(out.mpm, 'tempo'))],
      ['dynamics', loudnessesOf(out.mpm)],
    ] as const) {
      assert.ok(values.length > 50);
      assert.ok(
        Math.max(...values) / Math.min(...values) < 1.005,
        `${name}: ${Math.min(...values)} to ${Math.max(...values)}`,
      );
    }
  });

  it('brings out an arpeggio of its own, not another that shares its definition', () => {
    const idOf = ({ id }: OrnamentRecord): string => id ?? '';
    const ornaments = ofKind(mpm, 'ornament');
    const shared = ornaments
      .map(({ nameRef }) => nameRef)
      .find((name, i, all) => name !== null && all.indexOf(name) !== i);
    assert.ok(shared, 'two arpeggios share a definition');
    const [one, other] = ornaments.filter(({ nameRef }) => nameRef === shared).map(idOf);
    const out = bringOut(mpm, { ids: [one], attenuation: 0, base: 1.9 }).mpm;
    const before = frame(mpm, one).length;
    assert.ok(before > 0);
    assert.ok(Math.abs(frame(out, one).length / before - 1.9) < 0.01);
    assert.ok(frame(out, other).length < 0.01 * frame(mpm, other).length);
  });

  it('brings out an arpeggio with the grace note on its date, the first note of its roll', () => {
    const out = bringOut(mpm, { ids: ['ornament_4320'], attenuation: 0, base: 1.9 });
    assert.deepEqual(out.present, ['ornament_4320', 'grace_pxnvdff']);
    /** How far before its date an ornament's frame begins, by the ornament's id. */
    const offset = (of: MpmRecord, id: string): number => -frame(of, id).offset;
    // the grace note as far again as the arpeggio, still before it
    for (const id of out.present) {
      assert.ok(offset(mpm, id) > 0, id);
      assert.ok(Math.abs(offset(out.mpm, id) / offset(mpm, id) - 1.9) < 0.01, id);
    }
    assert.ok(offset(out.mpm, 'grace_pxnvdff') > offset(out.mpm, 'ornament_4320'));
    // and one on another arpeggio's date held back with it, to nothing
    assert.ok(Math.abs(offset(out.mpm, 'grace_d1wfu74i')) < 0.01 * offset(mpm, 'grace_d1wfu74i'));
  });

  it('stays as it is where it has none of the instructions, or espressivo refuses one', () => {
    const asked = { attenuation: 0.3 };
    assert.equal(emphasised(mpm, { ...asked, ids: ['tempo_of_another_mpm'] }), mpm);
    // of those it has and those it has not, the ones it has are brought out
    const some = bringOut(mpm, { ...asked, ids: ['tempo_of_another_mpm', 'tempo_2160'] });
    assert.deepEqual(some.present, ['tempo_2160']);
    assert.deepEqual(some.mpm, emphasised(mpm, { ...asked, ids: ['tempo_2160'] }));
    assert.notEqual(some.mpm, mpm);
    // a pattern's definition governs no dimension: nothing is brought out, the tempo beside it neither
    assert.ok(idsOf(mpm).has('accentuation_new-pattern_0'));
    assert.ok(!instructionsOf(mpm).has('accentuation_new-pattern_0'));
    const refused = bringOut(mpm, { ...asked, ids: ['tempo_2160', 'accentuation_new-pattern_0'] });
    assert.equal(refused.mpm, mpm);
    assert.deepEqual(refused.present, []);
  });

  it('exaggerates everything by a base where nothing is named', () => {
    // the tempi as far apart again, each crescendo and diminuendo as far again
    const all = bringOut(mpm, { ids: [], attenuation: 1, base: 1.4 });
    assert.deepEqual(all.present, []);
    assert.ok(Math.abs(spread(all.mpm) / spread(mpm) - 1.4) < 0.05);
    const before = ofKind(mpm, 'dynamics');
    ofKind(all.mpm, 'dynamics').forEach((dynamics, i) => {
      assert.ok(Math.abs(swing(dynamics) - 1.4 * swing(before[i])) < 1e-6, String(dynamics.id));
    });
    // what espressivo refuses to bring out is left out, and everything is as exaggerated
    const refused = bringOut(mpm, { ids: ['accentuation_new-pattern_0'], attenuation: 0.2, base: 1.4 });
    assert.deepEqual(refused.mpm, all.mpm);
  });

  it('is the voice’s timed as the piano’s, but exaggerated far less in its own gestures', () => {
    const asked: Emphasis = { ids: [], attenuation: 1, base: 1.9 };
    const piano = emphasised(mpm, asked);
    const voice = voiceEmphasised(mpm, asked);
    assert.equal(VOICE_SHARE, 0.25);
    // the tempi and the rubati as the piano’s
    assert.deepEqual(ofKind(voice, 'tempo'), ofKind(piano, 'tempo'));
    assert.deepEqual(ofKind(voice, 'rubato'), ofKind(piano, 'rubato'));
    // each crescendo and diminuendo only 1.9 to the power of the share as far, the loudnesses as far apart
    const before = ofKind(mpm, 'dynamics');
    assert.ok(before.some((dynamics) => swing(dynamics) > 0));
    ofKind(voice, 'dynamics').forEach((dynamics, i) => {
      const as = 1.9 ** VOICE_SHARE * swing(before[i]);
      assert.ok(Math.abs(swing(dynamics) - as) < 1e-6, String(dynamics.id));
    });
    const apart = spreadOf(loudnessesOf(voice)) / spreadOf(loudnessesOf(mpm));
    assert.ok(Math.abs(apart - 1.9 ** VOICE_SHARE) < 0.01, `${apart}`);
    // the same of an idea brought out, what it does not govern held back as far as the piano’s
    const idea: Emphasis = { ids: ['rubato_28800', 'rubato_29520'], attenuation: 0, base: 1.9 };
    assert.deepEqual(ofKind(voiceEmphasised(mpm, idea), 'rubato'), ofKind(emphasised(mpm, idea), 'rubato'));
    assert.deepEqual(ofKind(voiceEmphasised(mpm, idea), 'tempo'), ofKind(emphasised(mpm, idea), 'tempo'));
    // where nothing is exaggerated, the voice holds back as the piano does
    assert.ok(voiceOwn(asked));
    const held: Emphasis = { ids: TEMPI, attenuation: 0.35 };
    assert.ok(!voiceOwn(held));
    assert.deepEqual(voiceEmphasised(mpm, held), emphasised(mpm, held));
    assert.equal(voiceEmphasised(mpm, undefined), mpm);
  });

  it('is the same beyond the bounds as at them', () => {
    const beyond = emphasised(mpm, { ids: TEMPI, attenuation: -1, base: 5 });
    assert.deepEqual(beyond, emphasised(mpm, { ids: TEMPI, attenuation: 0, base: 1.9 }));
    assert.notDeepEqual(beyond, emphasised(mpm, { ids: TEMPI, attenuation: 0.05, base: 1.9 }));
    assert.notDeepEqual(beyond, emphasised(mpm, { ids: TEMPI, attenuation: 0, base: 1.8 }));
  });
});

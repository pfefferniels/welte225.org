// An emphasis: its bounds and its key (shared/emphasis.ts), a setting with one (shared/protocol.ts),
// and the MPM espressivo makes of it (worker/emphasis.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canonicalMpm } from 'espressivo';
import { EMPHASIS, emphasisKey, emphasisOf, type Emphasis } from '../src/shared/emphasis.ts';
import { attribute } from '../src/shared/parse.ts';
import { plain, sameSetting, settingKey } from '../src/shared/protocol.ts';
import { bringOut, emphasised, voiceEmphasised, voiceOwn, VOICE_SHARE } from '../src/worker/emphasis.ts';
import { loadScore } from '../tools/node-support.ts';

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
  const tags = (text: string, name: string): string[] =>
    [...text.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'g'))].map((m) => m[0]);
  const number = (tag: string, name: string): number => Number(attribute(tag, name) ?? NaN);
  /** How far a dynamics instruction goes, from where it begins to where it arrives. */
  const swing = (tag: string): number =>
    /\stransition\.to=/.test(tag)
      ? Math.abs(Math.log(number(tag, 'transition.to') / number(tag, 'volume')))
      : 0;
  /** How far apart the values are, logarithmically. */
  const spreadOf = (values: readonly number[]): number => {
    const logs = values.map(Math.log);
    const mean = logs.reduce((sum, x) => sum + x, 0) / logs.length;
    return Math.sqrt(logs.reduce((sum, x) => sum + (x - mean) ** 2, 0) / logs.length);
  };
  /** How far apart the tempi are that the instructions begin at. */
  const spread = (tempi: readonly string[]): number => spreadOf(tempi.map((tag) => number(tag, 'bpm')));
  /** Every tempo the instructions begin and arrive at, and every loudness. */
  const levels = (text: string, name: string, level: string): number[] =>
    tags(text, name).flatMap((tag) =>
      [number(tag, level), number(tag, 'transition.to')].filter(Number.isFinite),
    );
  /** How far a rubato bends its beat. */
  const bend = (tag: string): number => Math.abs(Math.log(number(tag, 'intensity')));

  it('is the MPM itself where nothing is exaggerated and nothing held back', () => {
    assert.equal(emphasised(mpm, undefined), mpm);
    assert.equal(emphasised(mpm, { ids: TEMPI, attenuation: 1 }), mpm);
    assert.equal(emphasised(mpm, { ids: [], attenuation: 0.3 }), mpm);
    assert.deepEqual(bringOut(mpm, { ids: TEMPI, attenuation: 1 }).spared, []);
  });

  /** Those of the tags that are of the ids, or that are not. */
  const of = (all: readonly string[], ids: readonly string[], named = true): string[] =>
    all.filter((tag) => ids.includes(attribute(tag, 'xml:id') ?? '') === named);

  it('exaggerates the instructions named as far as everything, but for their shapes, and nothing else', () => {
    const out = bringOut(mpm, { ids: TEMPI, attenuation: 1, base: 1.8 });
    assert.deepEqual(out.present, TEMPI);
    assert.deepEqual(out.spared, ['tempo', 'tempoShape']);
    const before = tags(mpm, 'tempo');
    const after = tags(out.mpm, 'tempo');
    assert.equal(after.length, before.length);
    // each tempo they begin and arrive at as far again from one middle, the performance's own
    const middles = of(before, TEMPI).flatMap((tag) => {
      const brought = of(after, [attribute(tag, 'xml:id') ?? '']);
      return ['bpm', 'transition.to'].map(
        (name) => (1.8 * Math.log(number(tag, name)) - Math.log(number(brought[0], name))) / 0.8,
      );
    });
    assert.equal(middles.length, 4);
    for (const middle of middles) assert.ok(Math.abs(middle - middles[0]) < 0.01, middles.join(' '));
    before.forEach((tag, i) => {
      assert.equal(number(after[i], 'date'), number(tag, 'date'));
      assert.equal(number(after[i], 'meanTempoAt'), number(tag, 'meanTempoAt'));
    });
    // and nothing else is exaggerated, the other tempi neither
    assert.deepEqual(of(after, TEMPI, false), of(tags(canonicalMpm(mpm), 'tempo'), TEMPI, false));
    assert.deepEqual(tags(out.mpm, 'dynamics'), tags(canonicalMpm(mpm), 'dynamics'));
    assert.deepEqual(tags(out.mpm, 'rubato'), tags(canonicalMpm(mpm), 'rubato'));
  });

  it('holds back everything else, toward one tempo and one loudness: the other tempi too', () => {
    const out = bringOut(mpm, { ids: TEMPI, attenuation: 0.35 });
    assert.deepEqual(of(tags(out.mpm, 'tempo'), TEMPI), of(tags(canonicalMpm(mpm), 'tempo'), TEMPI));
    const others = (text: string): number[] =>
      of(tags(text, 'tempo'), TEMPI, false).flatMap((tag) =>
        [number(tag, 'bpm'), number(tag, 'transition.to')].filter(Number.isFinite),
      );
    const tempi = spreadOf(others(out.mpm)) / spreadOf(others(mpm));
    assert.ok(Math.abs(tempi - 0.35) < 0.01, `${tempi}`);
    const before = tags(mpm, 'dynamics');
    const after = tags(out.mpm, 'dynamics');
    assert.ok(before.some((tag) => swing(tag) > 0));
    // each crescendo and diminuendo goes 0.35 as far, and the loudnesses are 0.35 as far apart
    before.forEach((tag, i) => {
      assert.ok(Math.abs(swing(after[i]) - 0.35 * swing(tag)) < 1e-6, tag);
    });
    const apart =
      spreadOf(levels(out.mpm, 'dynamics', 'volume')) / spreadOf(levels(mpm, 'dynamics', 'volume'));
    assert.ok(Math.abs(apart - 0.35) < 0.01, `${apart}`);
    // and each rubato bends its beat 0.35 as far
    const rubati = tags(mpm, 'rubato');
    assert.ok(rubati.length > 0);
    tags(out.mpm, 'rubato').forEach((tag, i) => {
      assert.ok(Math.abs(bend(tag) - 0.35 * bend(rubati[i])) < 1e-3, tag);
    });
  });

  it('holds back to nothing: an inégalité exaggerated on one tempo and one loudness, no other rubato', () => {
    const ids = ['rubato_28800', 'rubato_29520'];
    const out = bringOut(mpm, { ids, attenuation: 0, base: 1.9 });
    assert.deepEqual(out.present, ids);
    assert.deepEqual(out.spared, ['rubato']);
    // the two rubati as far again as everything is exaggerated, every other bending its beat not at all
    const rubati = tags(mpm, 'rubato');
    tags(out.mpm, 'rubato').forEach((tag, i) => {
      const named = ids.includes(attribute(tag, 'xml:id') ?? '');
      assert.ok(Math.abs(bend(tag) - (named ? 1.9 : 1e-3) * bend(rubati[i])) < 1e-3, tag);
    });
    assert.ok(rubati.length > 10);
    // every tempo and every loudness within half a percent of one
    for (const [name, level] of [
      ['tempo', 'bpm'],
      ['dynamics', 'volume'],
    ]) {
      const values = levels(out.mpm, name, level);
      assert.ok(values.length > 50);
      assert.ok(
        Math.max(...values) / Math.min(...values) < 1.005,
        `${name}: ${Math.min(...values)} to ${Math.max(...values)}`,
      );
    }
  });

  it('brings out an arpeggio of its own, not another that shares its definition', () => {
    const ornaments = tags(mpm, 'ornament');
    const shared = ornaments
      .map((tag) => attribute(tag, 'name.ref'))
      .find((name, i, all) => name !== null && all.indexOf(name) !== i);
    assert.ok(shared, 'two arpeggios share a definition');
    const [one, other] = ornaments.filter((tag) => attribute(tag, 'name.ref') === shared);
    const id = attribute(one, 'xml:id') ?? '';
    const out = bringOut(mpm, { ids: [id], attenuation: 0, base: 1.9 }).mpm;
    const spreadOfTag = (text: string, tag: string): number => {
      const name = attribute(tag, 'name.ref') ?? '';
      const definition = text.slice(text.indexOf(`name="${name}"`));
      return Number.parseFloat(
        attribute(definition.slice(0, definition.indexOf('</ornamentDef>')), 'frameLength') ?? 'NaN',
      );
    };
    const find = (text: string, tag: string): string =>
      of(tags(text, 'ornament'), [attribute(tag, 'xml:id') ?? ''])[0];
    const before = spreadOfTag(mpm, one);
    assert.ok(before > 0);
    assert.ok(Math.abs(spreadOfTag(out, find(out, one)) / before - 1.9) < 0.01);
    assert.ok(spreadOfTag(out, find(out, other)) < 0.01 * spreadOfTag(mpm, other));
  });

  it('brings out an arpeggio with the grace note on its date, the first note of its roll', () => {
    const out = bringOut(mpm, { ids: ['ornament_4320'], attenuation: 0, base: 1.9 });
    assert.deepEqual(out.present, ['ornament_4320', 'grace_pxnvdff']);
    /** How far before its date an ornament's frame begins, by the ornament's id. */
    const offset = (text: string, id: string): number => {
      const name = attribute(of(tags(text, 'ornament'), [id])[0], 'name.ref') ?? '';
      const definition = text.slice(text.indexOf(`name="${name}"`));
      return -Number.parseFloat(
        attribute(definition.slice(0, definition.indexOf('</ornamentDef>')), 'frame.offset') ?? 'NaN',
      );
    };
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
    assert.equal(some.mpm, emphasised(mpm, { ...asked, ids: ['tempo_2160'] }));
    assert.notEqual(some.mpm, mpm);
    // a pattern's definition governs no dimension: nothing is brought out, the tempo beside it neither
    assert.ok(mpm.includes('xml:id="accentuation_new-pattern_0"'));
    const refused = bringOut(mpm, { ...asked, ids: ['tempo_2160', 'accentuation_new-pattern_0'] });
    assert.equal(refused.mpm, mpm);
    assert.deepEqual(refused.present, []);
  });

  it('exaggerates everything by a base where nothing is named', () => {
    // the tempi as far apart again, each crescendo and diminuendo as far again
    const all = bringOut(mpm, { ids: [], attenuation: 1, base: 1.4 });
    assert.deepEqual(all.present, []);
    assert.ok(Math.abs(spread(tags(all.mpm, 'tempo')) / spread(tags(mpm, 'tempo')) - 1.4) < 0.05);
    const before = tags(mpm, 'dynamics');
    tags(all.mpm, 'dynamics').forEach((tag, i) => {
      assert.ok(Math.abs(swing(tag) - 1.4 * swing(before[i])) < 1e-6, tag);
    });
    // what espressivo refuses to bring out is left out, and everything is as exaggerated
    const refused = bringOut(mpm, { ids: ['accentuation_new-pattern_0'], attenuation: 0.2, base: 1.4 });
    assert.equal(refused.mpm, all.mpm);
  });

  it('is the voice’s timed as the piano’s, but exaggerated far less in its own gestures', () => {
    const asked: Emphasis = { ids: [], attenuation: 1, base: 1.9 };
    const piano = emphasised(mpm, asked);
    const voice = voiceEmphasised(mpm, asked);
    assert.equal(VOICE_SHARE, 0.25);
    // the tempi and the rubati as the piano’s
    assert.deepEqual(tags(voice, 'tempo'), tags(piano, 'tempo'));
    assert.deepEqual(tags(voice, 'rubato'), tags(piano, 'rubato'));
    // each crescendo and diminuendo only 1.9 to the power of the share as far, the loudnesses as far apart
    const before = tags(mpm, 'dynamics');
    assert.ok(before.some((tag) => swing(tag) > 0));
    tags(voice, 'dynamics').forEach((tag, i) => {
      assert.ok(Math.abs(swing(tag) - 1.9 ** VOICE_SHARE * swing(before[i])) < 1e-6, tag);
    });
    const apart = spreadOf(levels(voice, 'dynamics', 'volume')) / spreadOf(levels(mpm, 'dynamics', 'volume'));
    assert.ok(Math.abs(apart - 1.9 ** VOICE_SHARE) < 0.01, `${apart}`);
    // the same of an idea brought out, what it does not govern held back as far as the piano’s
    const idea: Emphasis = { ids: ['rubato_28800', 'rubato_29520'], attenuation: 0, base: 1.9 };
    assert.deepEqual(tags(voiceEmphasised(mpm, idea), 'rubato'), tags(emphasised(mpm, idea), 'rubato'));
    assert.deepEqual(tags(voiceEmphasised(mpm, idea), 'tempo'), tags(emphasised(mpm, idea), 'tempo'));
    // where nothing is exaggerated, the voice holds back as the piano does
    assert.ok(voiceOwn(asked));
    const held: Emphasis = { ids: TEMPI, attenuation: 0.35 };
    assert.ok(!voiceOwn(held));
    assert.equal(voiceEmphasised(mpm, held), emphasised(mpm, held));
    assert.equal(voiceEmphasised(mpm, undefined), mpm);
  });

  it('is the same beyond the bounds as at them', () => {
    const beyond = emphasised(mpm, { ids: TEMPI, attenuation: -1, base: 5 });
    assert.equal(beyond, emphasised(mpm, { ids: TEMPI, attenuation: 0, base: 1.9 }));
    assert.notEqual(beyond, emphasised(mpm, { ids: TEMPI, attenuation: 0.05, base: 1.9 }));
    assert.notEqual(beyond, emphasised(mpm, { ids: TEMPI, attenuation: 0, base: 1.8 }));
  });
});

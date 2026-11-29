// The harmonic reductions: in half notes, evenly; in quarters, the whole harmony on every quarter,
// each strike rolled as the piece rolls its chord where it stands there; and the line the voice
// sings over them.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { performMsmToData } from 'espressivo';
import { readPerformance } from '../src/hummer/performance.ts';
import { heldNotes } from '../src/shared/piano.ts';
import { QUARTER } from '../src/shared/units.ts';
import { emphasised } from '../src/worker/emphasis.ts';
import { shapeOf } from '../src/shared/shape.ts';
import { PEDALLED } from '../src/worker/materials.ts';
import { performPiano } from '../src/worker/piano.ts';
import { chordsOf, reductionMpm, reductions } from '../src/worker/reductions.ts';
import { loadMaterials, loadReduction, loadReductions, loadScore } from '../tools/node-support.ts';

const r = loadReductions();
const halves = chordsOf(r.reduced('halves').msm);
const quarters = chordsOf(r.reduced('halves on quarters').msm);

describe('the harmonic reductions', () => {
  it('run evenly: the half notes on the half note, the quarters on every quarter they sound', () => {
    for (const c of halves) assert.equal((c.date - QUARTER) % (2 * QUARTER), 0, String(c.date));
    for (const c of quarters) assert.equal(c.date % QUARTER, 0, String(c.date));
    // every chord of the half notes is struck by the quarters, and again until the next
    for (const [i, c] of halves.entries()) {
      const next = halves.at(i + 1)?.date ?? c.date + 2 * QUARTER;
      for (let q = c.date; q < next; q += QUARTER)
        assert.ok(
          quarters.some((x) => x.date === q),
          String(q),
        );
    }
  });

  it('take the MPM’s tempo and dynamics alone', () => {
    for (const { mpm } of [r.reduced('halves'), r.reduced('halves on quarters')]) {
      assert.match(mpm, /<tempoMap\b/);
      assert.match(mpm, /<dynamicsMap\b/);
      assert.doesNotMatch(mpm, /<(rubato|articulation|metricalAccentuation|movement)Map\b/);
    }
  });

  it('keep the MPM’s pedalling only where they are played with it, and only the accompaniment', () => {
    const { mpm } = loadScore();
    const pedalling = /<movementMap\b[\s\S]*?<\/movementMap>/.exec(mpm)?.[0] ?? '';
    assert.ok(pedalling.includes('controller="sustain"') && pedalling.includes('controller="soft"'));
    // as it is, no reduction has the pedals' moves
    for (const name of ['halves', 'quarters', 'accompaniment'] as const)
      assert.doesNotMatch(r.reduced(name).mpm, /<movementMap\b/, name);
    // played with the pedalling, the accompaniment has the MPM's own map, whole; the others none
    const strikes = new Map(
      chordsOf(r.reduced('accompaniment').msm).map((chord) => [chord.date, chord.date]),
    );
    assert.ok(reductionMpm(mpm, strikes, true).mpm.includes(pedalling));
    assert.doesNotMatch(reductionMpm(mpm, strikes).mpm, /<movementMap\b/);
    const pedalled = reductions(
      {
        halves: r.reduced('halves').msm,
        quarters: r.reduced('quarters').msm,
        accompaniment: r.reduced('accompaniment').msm,
      },
      mpm,
      true,
    );
    assert.ok(pedalled.reduced('accompaniment').mpm.includes(pedalling));
    for (const name of ['halves', 'halves on quarters', 'quarters', 'quarters on eighths'] as const)
      assert.doesNotMatch(pedalled.reduced(name).mpm, /<movementMap\b/, name);
    // and nothing else of it is another's: its tempo, its dynamics and its rolls are as without
    assert.equal(
      pedalled.reduced('accompaniment').mpm.replace(pedalling, ''),
      r.reduced('accompaniment').mpm,
    );
    assert.deepEqual(pedalled.reduced('accompaniment').rolls, r.reduced('accompaniment').rolls);
  });

  it('are pedalled where instructions are brought out, the accompaniment as the piece is; as the table has them, not', () => {
    assert.deepEqual(PEDALLED, { asItIs: false, broughtOut: true });
    const { mpm } = loadScore();
    const materials = loadMaterials();
    // every setting the piano plays a reduction at, as it is: no pedal (what a plain passage plays)
    for (const elaboration of [0, 0.15, 0.3, 0.45]) {
      const { harmonies } = performPiano(materials.pianoScore(elaboration).score, shapeOf({ elaboration }));
      assert.deepEqual([harmonies.sustain.length, harmonies.soft.length], [0, 0], `${elaboration}`);
    }
    // with instructions brought out, whichever they are
    for (const ids of [
      ['tempo_2160', 'tempo_2880'],
      ['sustain-1440_down', 'sustain-1440_held'],
      ['soft-0_down'],
    ]) {
      const emphasis = { ids, factor: 1.5, attenuation: 0.35 };
      const made = materials.withMpm(emphasised(mpm, emphasis));
      for (const elaboration of [0.15, 0.25]) {
        const setting = { elaboration, emphasis };
        const score = made.pianoScore(elaboration).score;
        const { piece, harmonies } = performPiano(score, shapeOf(setting));
        // the accompaniment's pedals move as the piece's do in the same performance: both keep to the tempo
        assert.ok(
          harmonies.sustain.length > 1000 && harmonies.soft.length > 10,
          `${ids[0]} at ${elaboration}`,
        );
        assert.deepEqual(harmonies.sustain, piece.sustain);
        assert.deepEqual(harmonies.soft, piece.soft);
        assert.ok(
          harmonies.sustain.some((step) => step.value >= 64) &&
            harmonies.soft.some((step) => step.value >= 64),
        );
        // and its keys are the same keys: the pedal moves none of them
        const dry = readPerformance(
          performMsmToData(
            {
              msm: score.harmonies,
              mpm: score.harmoniesMpm.replace(/<movementMap\b[\s\S]*?<\/movementMap>/, ''),
            },
            { expandOrnaments: false },
          ),
        );
        const wet = readPerformance(
          performMsmToData({ msm: score.harmonies, mpm: score.harmoniesMpm }, { expandOrnaments: false }),
        );
        assert.deepEqual(wet.notes, dry.notes);
        // what the pedal does: chords ring on while it is down, as the piano that samples holds them
        const keys = [...harmonies.keys].sort((a, b) => a.on - b.on);
        const held = heldNotes(harmonies);
        const dryHeld = heldNotes({ ...harmonies, sustain: [] });
        const longer = held.filter((note, k) => note.duration > dryHeld[k].duration + 0.05).length;
        assert.equal(held.length, keys.length);
        assert.ok(longer >= 10, `${longer} keys held on by the pedal`);
        assert.ok(held.every((note, k) => note.duration >= dryHeld[k].duration - 1e-9));
      }
      // the half notes and the quarters keep none
      for (const elaboration of [0, 0.3, 0.45]) {
        const setting = { elaboration, emphasis };
        const { harmonies } = performPiano(made.pianoScore(elaboration).score, shapeOf(setting));
        assert.deepEqual([harmonies.sustain.length, harmonies.soft.length], [0, 0], `${elaboration}`);
      }
    }
  });

  it('strike a chord in half notes and first in quarters alike, rolled alike', () => {
    const performed = (s: { msm: string; mpm: string }) =>
      performMsmToData(s, { expandOrnaments: false }).parts.flatMap((p) => p.notes);
    const quartered = new Map(
      performed(r.reduced('halves on quarters')).map((n) => [n.id, n.milliseconds.date]),
    );
    const halved = performed(r.reduced('halves'));
    const same = halved.filter((n) => Math.abs((quartered.get(n.id) ?? NaN) - n.milliseconds.date) < 0.01);
    // all but where a quarter strikes a held note with the chord, which rolls with it
    assert.ok(same.length > 0.9 * halved.length, `${same.length} of ${halved.length}`);
  });

  it('roll a chord struck again on the quarter again, longer where the tempo slows', () => {
    const notes = performMsmToData(r.reduced('halves on quarters'), { expandOrnaments: false }).parts.flatMap(
      (p) => p.notes,
    );
    const spread = (date: number): number => {
      const ms = notes.filter((n) => n.date === date).map((n) => n.milliseconds.date);
      return Math.max(...ms) - Math.min(...ms);
    };
    const rolled = quarters.filter((c) => c.notes.length > 1 && spread(c.date) > 5).length;
    assert.ok(rolled > 0.85 * quarters.length, `${rolled} of ${quarters.length}`);
    // bar 5: the F major held over the bar, rolled on every quarter, as long as its ticks take there
    const bar5 = [0, 1, 2, 3].map((k) => spread(QUARTER + 4 * 4 * QUARTER + k * QUARTER));
    assert.ok(bar5.every((s) => s > 100));
    assert.ok(new Set(bar5.map((s) => Math.round(s))).size > 1, bar5.join(' '));
  });

  it('say where they roll a chord, and as which of the piece’s ornaments', () => {
    for (const { mpm, rolls } of [r.reduced('halves'), r.reduced('halves on quarters')]) {
      const moved = [...mpm.matchAll(/<ornament\b[^>]*\sxml:id="([^"]*)-at-(\d+)"/g)].map(
        ([, ornament, date]) => `${ornament} ${date}`,
      );
      assert.ok(rolls.length > 0);
      assert.deepEqual(
        rolls.map(({ ornament, date }) => `${ornament} ${date}`),
        moved,
      );
    }
    // the quarters roll a chord again on every quarter it is struck
    assert.ok(r.reduced('halves on quarters').rolls.length > 1.5 * r.reduced('halves').rolls.length);
    for (const { date } of r.reduced('halves on quarters').rolls)
      assert.equal(date % QUARTER, 0, String(date));
  });

  it('give the voice one held note for each chord of the half notes, from the melodic reduction', () => {
    const line = r.line('halves', loadReduction());
    const notes = line.events.filter((e) => e.kind === 'note');
    assert.ok(notes.length > 0.8 * halves.length && notes.length <= halves.length);
    // held from chord to chord, the voice never silent between
    notes.slice(1).forEach((n, i) => {
      assert.equal(n.start, notes[i].end, n.id);
    });
    const sung = new Set(loadReduction().events.flatMap((e) => (e.kind === 'note' ? [e.pitch] : [])));
    for (const n of notes) assert.ok(sung.has(n.pitch), n.id);
  });
});

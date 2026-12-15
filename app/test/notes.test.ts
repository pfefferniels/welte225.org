// The score's notes as espressivo performs the MPM (worker/notes.ts): every note, each struck before
// it is let go, and at other times with a tempo brought out.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emphasised } from '../src/worker/emphasis.ts';
import { performedNotes } from '../src/worker/notes.ts';
import { loadScore } from '../tools/node-support.ts';

describe('the piece performed note by note', () => {
  const score = loadScore();
  const written = [...score.msm.matchAll(/<note\b[^>]*?\sxml:id="([^"]+)"/g)].map((m) => m[1]);
  const sound = (notes: ReturnType<typeof performedNotes>): void => {
    for (const [id, { on, off, velocity }] of notes) {
      assert.ok(Number.isFinite(on) && Number.isFinite(off) && Number.isFinite(velocity), id);
      assert.ok(on >= 0 && on < off, `${id}: ${on} to ${off}`);
      assert.ok(velocity > 0, id);
    }
  };
  const plain = performedNotes(score);

  it('has every note of the score, by its id, struck before it is let go', () => {
    assert.equal(written.length, 476);
    assert.deepEqual(new Set(plain.map(([id]) => id)), new Set(written));
    assert.equal(plain.length, written.length);
    sound(plain);
    // at the piece's own tempo: 2:41, as the MPM has it (the table's last point takes 2:43)
    const end = Math.max(...plain.map(([, note]) => note.off));
    assert.ok(end > 160_000 && end < 163_000, `${end}`);
  });

  it('comes at other times with a tempo brought out, the same notes', () => {
    const mpm = emphasised(score.mpm, { ids: ['tempo_2160', 'tempo_2880'], attenuation: 0.35, base: 1.8 });
    const brought = new Map(performedNotes({ msm: score.msm, mpm }));
    assert.equal(brought.size, plain.length);
    sound([...brought]);
    const moved = plain.filter(([id, note]) => Math.abs((brought.get(id)?.on ?? NaN) - note.on) > 50);
    assert.ok(moved.length > plain.length / 2, `${moved.length} notes moved`);
    // the stretch of the tempo exaggerated slows down by more than it speeds up: it takes longer; the
    // rest, held back toward one tempo, goes as fast as the piece does on the whole: it takes less
    const dates = new Map(
      [...score.msm.matchAll(/<note\b[^>]*?\sxml:id="([^"]+)"[^>]*?\sdate="([^"]+)"/g)].map((m) => [
        m[1],
        Number(m[2]),
      ]),
    );
    const at = (notes: Iterable<readonly [string, { readonly on: number }]>, date: number): number =>
      Math.min(...[...notes].filter(([id]) => dates.get(id) === date).map(([, note]) => note.on));
    const end = (notes: Iterable<readonly [string, { readonly off: number }]>): number =>
      Math.max(...[...notes].map(([, note]) => note.off));
    assert.ok(at(brought, 4320) - at(brought, 2880) > at(plain, 4320) - at(plain, 2880) + 200);
    assert.ok(end(brought) < end(plain) - 5000);
  });

  it('keeps every note possible where much is brought out as far as it goes', () => {
    const ids = [
      'ornament_720',
      'ornament_4320',
      'tempo_2160',
      'dynamics_720',
      'rubato_2880',
      'articulation_1440',
    ];
    const notes = performedNotes({
      msm: score.msm,
      mpm: emphasised(score.mpm, { ids, attenuation: 0, base: 1.9 }),
    });
    assert.equal(notes.length, written.length);
    sound(notes);
  });

  it('plays an arpeggio brought out, the loudness held back, with every note of it heard', () => {
    // the chord of bar 2 rolls up a swell of 40 steps of velocity, from 35 to 75
    const chord = ['nh71je6', 'ntu78d0', 'n162mama'];
    const velocities = (mpm: string): number[] => {
      const notes = new Map(performedNotes({ msm: score.msm, mpm }));
      return chord.map((id) => notes.get(id)?.velocity ?? NaN);
    };
    assert.deepEqual(velocities(score.mpm).map(Math.round), [35, 55, 75]);
    // held back to one loudness, so is the swell: had it been exaggerated, the first notes were gone
    const held = velocities(emphasised(score.mpm, { ids: ['ornament_4320'], attenuation: 0, base: 1.9 }));
    assert.ok(Math.max(...held) - Math.min(...held) < 1, held.join(' '));
    assert.ok(Math.min(...held) > 30, held.join(' '));
  });
});

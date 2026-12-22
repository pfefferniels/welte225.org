// The piano's parts as the sampler holds them, as MIDI messages and as the MIDI file the Pianoteq
// recordings are rendered from; and as performed at an elaboration.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ORNAMENTATION_MAP, type MpmRecord } from 'espressivo';
import { fingerprint, heldNotes, midiEvents, type PianoPart } from '../src/shared/piano.ts';
import type { Note } from '../src/shared/performance.ts';
import { scoreNotes } from '../src/shared/score.ts';
import { withEntries } from '../src/shared/documents.ts';
import { shapeAt, voiceFollows } from '../src/shared/shape.ts';
import { midiFile, readMidiFile, TICK_SECONDS } from '../tools/smf.ts';

const part = (overrides: Partial<PianoPart> = {}): PianoPart => ({
  keys: [
    { on: 1, off: 1.5, pitch: 60, velocity: 40 },
    { on: 2, off: 2.2, pitch: 64, velocity: 50.6 },
  ],
  sustain: [
    { at: 0.6, value: 0 },
    { at: 2.1, value: 127 },
    { at: 3, value: 0 },
  ],
  soft: [],
  ...overrides,
});

describe('the notes the sampler holds', () => {
  it('holds a key released under the pedal until the pedal lifts, and others at least 0.3 s', () => {
    const [a, b] = heldNotes(part());
    assert.deepEqual([a.on, a.duration], [1, 0.5]);
    assert.deepEqual([b.on, b.duration], [2, 1]);
    const [short] = heldNotes(part({ keys: [{ on: 1, off: 1.05, pitch: 60, velocity: 40 }] }));
    assert.ok(Math.abs(short.duration - 0.3) < 1e-9);
  });
});

describe('the MIDI messages of a part', () => {
  it('sends keys and pedals in time order, rounded, offs before pedals before ons at one time', () => {
    const events = midiEvents(
      part({ keys: [{ on: 1, off: 2.1, pitch: 60, velocity: 40 }], soft: [{ at: 2.1, value: 63.6 }] }),
    );
    assert.deepEqual(
      events.map((e) => [e.at, ...e.data]),
      [
        [0.6, 0xb0, 64, 0],
        [1, 0x90, 60, 40],
        [2.1, 0x80, 60, 64],
        [2.1, 0xb0, 64, 127],
        [2.1, 0xb0, 67, 64],
        [3, 0xb0, 64, 0],
      ],
    );
  });

  it('lets a key up before it is pressed again, and makes two presses at one time one', () => {
    const events = midiEvents(
      part({
        keys: [
          { on: 1, off: 3, pitch: 60, velocity: 40 },
          { on: 2, off: 2.5, pitch: 60, velocity: 30 },
          { on: 2.0004, off: 2.8, pitch: 60, velocity: 45 },
        ],
        sustain: [],
      }),
    );
    assert.deepEqual(
      events.map((e) => [e.at, ...e.data]),
      [
        [1, 0x90, 60, 40],
        [2, 0x80, 60, 64],
        [2, 0x90, 60, 45],
        [2.8, 0x80, 60, 64],
      ],
    );
  });

  it('leaves out a pedal position that repeats the last', () => {
    const sustain = [0, 0.2, 100, 100.4, 127].map((value, i) => ({ at: i, value }));
    const values = midiEvents(part({ keys: [], sustain })).map((e) => e.data[2]);
    assert.deepEqual(values, [0, 100, 127]);
  });

  it('fingerprints the messages to the millisecond', () => {
    const events = midiEvents(part());
    const moved = events.map((e) => ({ ...e, at: e.at + 0.0002 }));
    assert.equal(fingerprint(moved), fingerprint(events));
    const later = events.map((e) => ({ ...e, at: e.at + 0.002 }));
    assert.notEqual(fingerprint(later), fingerprint(events));
  });
});

describe('the MIDI file', () => {
  it('keeps the messages, to half a millisecond', () => {
    const events = midiEvents(part());
    const back = readMidiFile(midiFile(events, 'test'));
    assert.equal(back.length, events.length);
    for (const [i, e] of events.entries()) {
      assert.deepEqual(back[i].data, e.data);
      assert.ok(Math.abs(back[i].at - e.at) <= TICK_SECONDS / 2 + 1e-12);
    }
  });

  it('is a format 0 file of one track', () => {
    const bytes = midiFile([], 'empty');
    assert.equal(new TextDecoder().decode(bytes.subarray(0, 4)), 'MThd');
    assert.deepEqual([...bytes.subarray(8, 14)], [0, 0, 0, 1, 0x03, 0xe8]);
  });
});

describe('the roll on an instrument', () => {
  it('strikes once a key the score doubles, and every other key', async () => {
    const { performPiano } = await import('../src/worker/piano.ts');
    const { loadPianoScore } = await import('../tools/node-support.ts');
    const score = loadPianoScore();
    const { piece } = performPiano(score, shapeAt(1));
    const struck = midiEvents(piece).filter((e) => e.data[0] === 0x90).length;
    const distinct = new Set(piece.keys.map((k) => `${k.pitch}@${Math.round(k.on * 1000)}`)).size;
    assert.equal(struck, distinct);
    // the notes the score doubles (a pitch again at its date), arpeggiated or not, are those struck once
    const keys = scoreNotes(score.piece.msm).map(({ pitch, date }) => `${pitch}@${date}`);
    assert.equal(piece.keys.length - struck, keys.length - new Set(keys).size);
  });
});

describe('the piano at an elaboration', async () => {
  const { performPiano, pianoMpm } = await import('../src/worker/piano.ts');
  const { performVoice } = await import('../src/worker/prepare.ts');
  const { loadPianoScore, loadScore } = await import('../tools/node-support.ts');
  const { PAD_MS } = await import('../src/shared/units.ts');
  const { voiceSource } = await import('../tools/node-support.ts');
  const lastStrike = (p: PianoPart): number => Math.max(...p.keys.map((k) => k.on));
  const steps = [0, 0.25, 0.5, 0.75, 1];
  const played = steps.map((e) => performPiano(loadPianoScore(e), shapeAt(e)));

  it('plays the reconstruction as it is at the top but for the exaggeration', () => {
    const { mpm } = loadScore();
    assert.equal(pianoMpm(mpm, { ...shapeAt(1), pianoExaggeration: 1 }), mpm);
  });

  it('goes through the piece as fast as the elaboration has it, the exaggeration slowing it a little', () => {
    const top = lastStrike(played[played.length - 1].piece);
    for (const [i, { piece }] of played.entries()) {
      // Grünfeld's length over the tempo, and longer by what the exaggeration slows (up to a fifth
      // over the quarters, exaggerated most); a little shorter where the last strike is the last
      // chord's, which a roll exaggerated further begins sooner
      const ratio = (lastStrike(piece) * shapeAt(steps[i]).tempo) / top;
      assert.ok(ratio > 0.995 && ratio < 1.25, `${steps[i]}: ${ratio.toFixed(3)}`);
    }
  });

  it('keeps the harmonies as long as the piece, and the voice on the strikes of what it follows', () => {
    for (const [i, { piece, harmonies }] of played.entries()) {
      // the piece and the harmonies keep the same tempo, the harmonies without the rubato
      assert.ok(Math.abs(lastStrike(harmonies) - lastStrike(piece)) < 6, `${steps[i]}`);
      // the voice follows the piece (as written, where the piano strikes it again), or a reduction,
      // struck as the piano strikes them
      const followed = voiceFollows(steps[i]);
      const follows =
        followed === 'piece' || followed === 'melody'
          ? performPiano({ ...loadPianoScore(steps[i]), piece: loadScore() }, shapeAt(steps[i])).piece
          : harmonies;
      const strikes = new Set(follows.keys.map((k) => `${k.pitch}@${Math.round(k.on * 1000)}`));
      const { notes } = performVoice(voiceSource(steps[i]).score, shapeAt(steps[i])).performance;
      for (const n of notes)
        assert.ok(strikes.has(`${n.pitch}@${Math.round(n.onMs + PAD_MS)}`), `${steps[i]} ${n.id}`);
    }
  });
});

describe('a note struck again', async () => {
  const { performedParts } = await import('../src/worker/piano.ts');
  const { loadMaterials, loadPianoScore } = await import('../tools/node-support.ts');
  const { ELABORATION, pianoPlays } = await import('../src/shared/shape.ts');

  it('divides what a roll leaves of it as it divides the whole note', () => {
    const at = ELABORATION.points.find((point) => pianoPlays(point) === 'piece on sixteenths') ?? 0;
    // struck again as the table has it, whether or not the piano strikes it so now (STRUCK_AGAIN)
    const harmonies = loadPianoScore(at).harmonies;
    const { msm, mpm: whole } = loadMaterials().piece('piece on sixteenths');
    // exaggerated as the ideas have it, where the rolls of bars 3 and 4 strike the melody late
    const shape = { ...shapeAt(at), pianoExaggeration: 1.9 };
    const strikes = (mpm: MpmRecord): Map<string, Note[]> => {
      const by = new Map<string, Note[]>();
      for (const note of performedParts({ piece: { msm, mpm }, harmonies }, shape).piece().notes) {
        const id = note.id.replace(/-r\d+$/, '');
        by.set(
          id,
          [...(by.get(id) ?? []), note].sort((a, b) => a.onMs - b.onMs),
        );
      }
      return by;
    };
    const rolled = strikes(whole);
    const unrolled = strikes(
      withEntries(whole, ORNAMENTATION_MAP, (entries) =>
        entries.filter(({ date }) => date !== 5760 && date !== 6120 && date !== 6480),
      ),
    );
    for (const id of ['n1nv0ztz', 'n105patq', 'n1i66osm']) {
      const [a, b] = rolled.get(id) ?? [];
      const [c, d] = unrolled.get(id) ?? [];
      assert.ok(a.onMs > c.onMs + 50, id);
      const share = (first: Note, second: Note): number =>
        (first.endMs - first.onMs) / (second.endMs - first.onMs);
      assert.ok(Math.abs(share(a, b) - share(c, d)) < 1e-9, `${id}: ${share(a, b)} ${share(c, d)}`);
    }
  });
});

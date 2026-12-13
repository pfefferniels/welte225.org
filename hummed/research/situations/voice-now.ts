// Renders every situation (situations.js) with the voice as it is now, as the front page's workers
// render it, so that the page in this directory can set the voice beside a hummed take: the
// situation performed by espressivo, its line hummed (two octaves down from the right hand, as the
// inner voice hums the melody), wholly heard, sung by VocalTractLab. Writes voice/<id>.wav (mono,
// 16 bit, 22050 Hz, the performance's time 0 at `padMs`) and voice/<id>.json (the voice's decisions
// in the performance's ms). Run from hummed/: node research/situations/voice-now.ts [ids…]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performMsmToData } from 'espressivo';
import { renderVoice } from '../../src/hummer/index.ts';
import { dynamicsRange, turningPoints } from '../../src/hummer/performance.ts';
import { DEFAULT_ELABORATION, shapeAt } from '../../src/shared/shape.ts';
import { PAD_MS, SAMPLE_RATE } from '../../src/shared/units.ts';
import { withSubNoteDynamics } from '../../src/worker/levels.ts';
import { makeLevel } from '../../src/worker/prepare.ts';
import { maxStatesOf, scoreStates } from '../../src/worker/voice-states.ts';
import { loadCalibration, loadEngine, loadStyle, renderLevel } from '../../tools/node-support.ts';
import { PPQ, SITUATIONS, msmOf, mpmOf, notesOf, quartersOf } from './situations.js';

const OUT = join(import.meta.dirname, 'voice');
const RATE = 22050;
mkdirSync(OUT, { recursive: true });

/** How far the line is moved to be hummed: by octaves, to lie around D3. */
export function shiftOf(line) {
  const pitches = line.map((n) => n.pitch).sort((a, b) => a - b);
  return -12 * Math.round((pitches[pitches.length >> 1] - 50) / 12);
}

/** The situation's line as a reduction: its notes, and a rest wherever the line is silent. */
function reductionOf(s, shift) {
  const line = notesOf(s).filter((n) => n.line);
  const events = [];
  let end = 0;
  for (const n of line) {
    const start = Math.round(n.beat * PPQ);
    if (start > end) events.push({ kind: 'rest', start: end, end: start });
    end = Math.round((n.beat + n.quarters) * PPQ);
    events.push({ kind: 'note', id: `v_${n.id}`, ref: n.id, pitch: n.pitch + shift, start, end, pedal: false });
  }
  const bars = [];
  for (let q = 0; q < quartersOf(s); q += 4) bars.push({ label: String(q / 4 + 1), tick: q * PPQ });
  return { events, bars };
}

/** 16-bit mono WAV. */
function wav(samples, rate) {
  const data = Buffer.alloc(44 + samples.length * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + samples.length * 2, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return data;
}

/** 44.1 kHz to 22.05 kHz: a short low-pass, then every other sample. */
function halve(x) {
  const y = new Float32Array(Math.floor(x.length / 2));
  for (let i = 0; i < y.length; i++) {
    const j = 2 * i;
    y[i] = 0.25 * (x[j - 1] ?? 0) + 0.5 * x[j] + 0.25 * (x[j + 1] ?? 0);
  }
  return y;
}

const engine = await loadEngine();
const style = loadStyle();
const calibration = { gain: loadCalibration().gain, notes: {} };
const shape = shapeAt(DEFAULT_ELABORATION);
const only = process.argv.slice(2);
if (SAMPLE_RATE !== 2 * RATE) throw new Error('the voice is no longer rendered at 44.1 kHz');

for (const s of SITUATIONS) {
  if (only.length && !only.includes(s.id)) continue;
  const t = performance.now();
  const msm = msmOf(s);
  const mpm = mpmOf(s);
  const shift = shiftOf(notesOf(s).filter((n) => n.line));
  const voice = renderVoice({
    performance: performMsmToData({ msm, mpm }),
    dynamics: performMsmToData({ msm, mpm: withSubNoteDynamics(mpm) }),
    reduction: reductionOf(s, shift),
    style,
    calibration,
    approximateness: shape.approximateness,
    range: dynamicsRange(mpm),
    turns: turningPoints(mpm),
    threshold: 0,
  });
  const maxStates = maxStatesOf(voice);
  const states = {
    closed: scoreStates(engine, voice.closedScore, maxStates, voice.moves),
    open: scoreStates(engine, voice.openScore, maxStates, voice.moves),
  };
  const none = { notes: [], sustain: [], soft: [] };
  const level = makeLevel({ elaboration: DEFAULT_ELABORATION }, voice, states, { piece: none, harmonies: none, rolls: [] }, {
    espressivo: 0,
    hummer: 0,
    gestures: 0,
  });
  const audio = halve(renderLevel(engine, level));
  writeFileSync(join(OUT, `${s.id}.wav`), wav(audio, RATE));
  const ms = (tick) => Math.round(voice.clock.toMs(tick) * 10) / 10;
  const events = voice.events.map(({ date, note, ...rest }) => ({ ms: ms(date), ...rest }));
  writeFileSync(
    join(OUT, `${s.id}.json`),
    JSON.stringify({ id: s.id, sampleRate: RATE, padMs: PAD_MS, shift, mpm, events }, null, 1) + '\n',
  );
  console.log(s.id, `${(audio.length / RATE).toFixed(1)} s`, `${Math.round(performance.now() - t)} ms`, `${events.length} decisions`);
}

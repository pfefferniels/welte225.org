// A demonstration of the voice exaggerated less than the piano: C major in eighths, up and down
// (scale.mei), with a crescendo and an accelerando to the top, a diminuendo and a ritardando from it,
// the eighths unequal throughout, überlegato up and staccato down (scale.mpm). Piano and voice sound
// together. The voice hums it an octave lower (hummed.mei) with the page's own chain
// (worker/prepare.ts: `performVoice`, `hum`; VocalTractLab), timed as the piano, its own gestures
// (the dynamics, the articulation) exaggerated ×0.6 as where the page hums, and for comparison ×1, as
// far as the piano's. The piano is the page's sampler (playback/piano.ts) done in Node, but it lets a
// key go when it is let go (no shortest note), so that the staccato is heard.
//
//   node research/scale/render.ts [--stems <dir>]   (from app/; needs ffmpeg)
//
// Writes scale-x060.mp3 and scale-x100.mp3 (piano and voice), and scale.json (what each played).
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DOMParser } from '@xmldom/xmldom';
import { convertMeiToMsm, performMsmToData } from 'espressivo';
import {
  dynamicsRange,
  readPerformance,
  repair,
  turningPoints,
  type Note,
} from '../../src/hummer/performance.ts';
import { readReduction, type XmlElement } from '../../src/reduction/mei.ts';
import type { Shape } from '../../src/shared/shape.ts';
import { PAD_MS, SAMPLE_RATE } from '../../src/shared/units.ts';
import { pianoMpm } from '../../src/worker/piano.ts';
import { hum, makeLevel, performVoice } from '../../src/worker/prepare.ts';
import { maxStatesOf, scoreStates } from '../../src/worker/voice-states.ts';
import { writeMp3 } from '../../tools/mp3.ts';
import { loadCalibration, loadEngine, loadStyle, renderLevel, ROOT } from '../../tools/node-support.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (file: string): string => readFileSync(join(HERE, file), 'utf8');

const mpm = read('scale.mpm');
const [movement] = convertMeiToMsm(read('scale.mei'), { sourceName: 'scale.mei' });
const score = { msm: movement.msm, mpm };
const reduction = readReduction(
  new DOMParser().parseFromString(read('hummed.mei'), 'application/xml')
    .documentElement as unknown as XmlElement,
);

/** Grünfeld's tempo, struck exactly, the voice wholly heard and as loose as where it follows the piece. */
const shape = (voiceExaggeration: number): Shape => ({
  tempo: 1,
  inexactMs: 0,
  pianoExaggeration: 1,
  voiceExaggeration,
  approximateness: 0.74,
  presence: 0,
});

// --- the piano: the page's sampler (playback/piano.ts), keys let go when they are let go ---
const BASES = [33, 36, 42, 45, 48, 51, 54, 57, 60, 63, 66, 69, 72, 75, 78, 81];
const LAYERS = [3, 5, 7, 9];
const SAMPLER_LEVEL = 1.4632;
const RELEASE = 0.12;
const nearest = (xs: readonly number[], x: number): number =>
  xs.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a));
const layerOf = (velocity: number): number =>
  nearest(LAYERS, Math.max(1, Math.min(16, Math.round((velocity / 127) * 15) + 1)));

const samples = new Map<string, Float32Array>();
function sample(base: number, layer: number): Float32Array {
  const key = `${base}:${layer}`;
  const known = samples.get(key);
  if (known) return known;
  const out = spawnSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      join(ROOT, `piano/p${base}v${layer}.mp3`),
      '-f',
      'f32le',
      '-ac',
      '1',
      '-ar',
      String(SAMPLE_RATE),
      '-',
    ],
    { maxBuffer: 1 << 28 },
  ).stdout;
  const decoded = new Float32Array(out.buffer, out.byteOffset, out.byteLength / 4).slice();
  samples.set(key, decoded);
  return decoded;
}

function pianoSound(notes: readonly Note[], length: number): Float32Array {
  const out = new Float32Array(length);
  for (const n of notes) {
    const base = nearest(BASES, n.pitch);
    const source = sample(base, layerOf(n.velocity));
    const rate = 2 ** ((n.pitch - base) / 12);
    const amp = (Math.max(1, n.velocity) / 127) * SAMPLER_LEVEL;
    const on = (n.onMs + PAD_MS) / 1000;
    const held = (n.endMs - n.onMs) / 1000;
    const start = Math.round(on * SAMPLE_RATE);
    const total = Math.round((held + RELEASE) * SAMPLE_RATE);
    for (let i = 0; i < total && start + i < length; i++) {
      const x = i * rate;
      const j = Math.floor(x);
      if (j + 1 >= source.length) break;
      const s = source[j] + (x - j) * (source[j + 1] - source[j]);
      const t = i / SAMPLE_RATE;
      const envelope = t <= held ? 1 : 1 - (t - held) / RELEASE;
      out[start + i] += amp * envelope * s;
    }
  }
  return out;
}

// --- the voice: as a voice worker prepares and renders a setting ---
const engine = await loadEngine();
const data = {
  range: dynamicsRange(mpm),
  turns: turningPoints(mpm),
  style: loadStyle(),
  calibration: loadCalibration(),
};
const empty = { keys: [], sustain: [], soft: [] };

function voiceAt(exaggeration: number): { sound: Float32Array; notes: readonly Note[] } {
  const s = shape(exaggeration);
  const performed = performVoice(score, s);
  const voice = hum(performed, reduction, data, s);
  const max = maxStatesOf(voice);
  const states = {
    closed: scoreStates(engine, voice.closedScore, max, voice.moves),
    open: scoreStates(engine, voice.openScore, max, voice.moves),
  };
  const level = makeLevel(
    { elaboration: 0.6 },
    voice,
    states,
    { piece: empty, harmonies: empty, rolls: [] },
    {
      espressivo: 0,
      hummer: 0,
      gestures: 0,
    },
  );
  const { notes } = readPerformance(performed.performance);
  repair(notes);
  return { sound: renderLevel(engine, level), notes };
}

const piano = readPerformance(performMsmToData({ msm: score.msm, mpm: pianoMpm(mpm, shape(1)) }));
repair(piano.notes);

const takes = [0.6, 1].map((x) => ({ x, ...voiceAt(x) }));
const length = Math.max(...takes.map((t) => t.sound.length)) + SAMPLE_RATE;
const pianoSamples = pianoSound(piano.notes, length);
const mixes = takes.map((t) => {
  const mix = pianoSamples.slice();
  t.sound.forEach((v, i) => (mix[i] += v));
  return mix;
});
// one gain for both, the louder to −1 dBFS
const peak = mixes.reduce((p, m) => m.reduce((q, v) => Math.max(q, Math.abs(v)), p), 0);
const gain = 10 ** (-1 / 20) / peak;
const rms = (x: Float32Array, a: number, b: number): number => {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, b - a));
};
const name = (x: number): string => `scale-x${String(Math.round(x * 100)).padStart(3, '0')}`;
takes.forEach((t, k) => {
  writeMp3(
    mixes[k].map((v) => v * gain),
    join(HERE, `${name(t.x)}.mp3`),
    2,
  );
});
// the piano and each voice alone, at the same gain, where asked
const { stems } = parseArgs({ options: { stems: { type: 'string' } } }).values;
if (stems) {
  writeMp3(
    pianoSamples.map((v) => v * gain),
    join(stems, 'piano.mp3'),
    2,
  );
  for (const t of takes)
    writeMp3(
      t.sound.map((v) => v * gain),
      join(stems, `voice-${name(t.x)}.mp3`),
      2,
    );
}

const keys = (notes: readonly Note[]) =>
  notes.map((n) => ({
    pitch: n.pitch,
    on: Math.round(n.onMs),
    off: Math.round(n.endMs),
    velocity: Math.round(n.velocity),
  }));
// the voice's loudness, every 10 ms, in dB
const envelope = (x: Float32Array): number[] => {
  const hop = SAMPLE_RATE / 100;
  const out: number[] = [];
  for (let i = 0; i + hop <= x.length; i += hop)
    out.push(Math.round(20 * Math.log10(1e-5 + rms(x, i, i + hop)) * 10) / 10);
  return out;
};
writeFileSync(
  join(HERE, 'scale.json'),
  JSON.stringify({
    padMs: PAD_MS,
    piano: keys(piano.notes),
    voices: takes.map((t) => ({
      exaggeration: t.x,
      file: `${name(t.x)}.mp3`,
      notes: keys(t.notes),
      db: envelope(t.sound),
    })),
  }),
);
const mean = (xs: readonly number[]): string => (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2);
/** How long each note is held against the time to the next: over 1 overlapping, under 1 detached. */
const held = (notes: readonly Note[]): number[] =>
  notes.slice(0, -1).map((n, i) => (n.endMs - n.onMs) / (notes[i + 1].onMs - n.onMs));
const report = (who: string, notes: readonly Note[]): void => {
  const v = notes.map((n) => Math.round(n.velocity));
  const h = held(notes);
  console.log(
    `${who}: velocity ${Math.min(...v)}–${Math.max(...v)}, held up ${mean(h.slice(0, 7))}, down ${mean(h.slice(8))}`,
  );
};
report('piano', piano.notes);
for (const t of takes) report(`voice ×${t.x}`, t.notes);

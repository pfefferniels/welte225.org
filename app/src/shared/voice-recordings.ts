// The voice rendered ahead (`npm run voices`): its manifest, voice/manifest.json, and finding a
// rendering's first sample in its decoded MP3. The contract between the tool that writes them and
// the page that plays them.
import { field, isNumber, isObject, isString, ManifestError, optional, type Json } from './parse.ts';
import type { PlanBody } from './protocol.ts';
import { ELABORATION } from './shape.ts';

/** Where they lie, beside the page. */
export const VOICE_DIRECTORY = 'voice/';

/** One setting's voice, as it was rendered. */
export interface RecordedVoice {
  readonly elaboration: number;
  /** The sound (MP3, mono, at `sampleRate`) and the plan (JSON: a `PlanBody`), beside the manifest. */
  readonly file: string;
  readonly plan: string;
  /** The rendering's length in samples: what the sound is, once aligned (`alignVoice`). */
  readonly samples: number;
  /** What `alignVoice` needs to find the rendering's first sample in the decoded sound (`voiceAlignment`). */
  readonly align: Json;
  /** The fingerprint of the voice's gestural scores and opening, as test/voice.test.ts takes it. */
  readonly fingerprint: string;
}

export interface VoiceManifest {
  readonly version: 1;
  /** The day it rendered, and the table of points it rendered (`tableKey`). */
  readonly rendered: string;
  readonly table: string;
  readonly sampleRate: number;
  /**
   * What the sound was made with beside the gestural scores, so that the tests can tell a stale
   * rendering: the output gain, the sha256 of data/hummer.speaker.xml, and VocalTractLab's
   * fingerprint as test/engine.test.ts takes it (`vtlAudio3to9s`).
   */
  readonly gain?: number;
  readonly speaker?: string;
  readonly engine?: string;
  readonly settings: readonly RecordedVoice[];
}

/**
 * The table of points as a short key: recordings of another table are of other settings. FNV-1a
 * over its JSON, so that the page needs no `crypto.subtle`.
 */
export function tableKey(table: unknown = ELABORATION): string {
  const text = JSON.stringify(table);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** The manifest as `npm run voices` writes it; null while it lists no settings. */
export function parseVoiceManifest(json: unknown): VoiceManifest | null {
  if (!isObject(json)) throw new ManifestError('the voice manifest is not an object');
  if (json['version'] !== 1) throw new ManifestError('the voice manifest is of another version');
  const settings = field(json, 'settings', Array.isArray, 'a list');
  if (settings.length === 0) return null;
  return {
    version: 1,
    rendered: field(json, 'rendered', isString, 'a string'),
    table: field(json, 'table', isString, 'a string'),
    sampleRate: field(json, 'sampleRate', isNumber, 'a number'),
    ...optional(json, 'gain', isNumber, 'a number'),
    ...optional(json, 'speaker', isString, 'a string'),
    ...optional(json, 'engine', isString, 'a string'),
    settings: settings.map((x: unknown): RecordedVoice => {
      if (!isObject(x)) throw new ManifestError('a setting is not an object');
      return {
        elaboration: field(x, 'elaboration', isNumber, 'a number'),
        file: field(x, 'file', isString, 'a string'),
        plan: field(x, 'plan', isString, 'a string'),
        samples: field(x, 'samples', isNumber, 'a number'),
        align: field(x, 'align', isObject, 'an object'),
        fingerprint: field(x, 'fingerprint', isString, 'a string'),
      };
    }),
  };
}

/** Whether the recordings are of the table the page has (else the voice is rendered live). */
export const ofThisTable = (manifest: VoiceManifest): boolean => manifest.table === tableKey();

// Finding the rendering in the decoded sound. The encoder's delay (LAME: 1105 samples) is written in
// the MP3's first frame; ffmpeg and Chromium remove it, but a decoder that ignores that frame hands
// the sound over late (by 529, 1105 or 2257 samples). So the manifest keeps a short reference
// stretch of the rendering, unlike anything else within `window` samples of it, and the decoded
// sound is searched for it: coarsely in sums of `COARSE` samples, then sample by sample.

/** The reference's length (samples), and the step of the coarse search. */
export const REFERENCE_LENGTH = 1024;
const COARSE = 8;
/** How far from the rendering's place the reference is looked for (samples), unless `align` says. */
const WINDOW = 4096;
/**
 * The normalized correlation the best match must reach for its lead to be taken: a decoded MP3
 * comes to 0.9999, and the reference matches its surroundings far less.
 */
const MATCH = 0.9;

interface Alignment {
  /** The lead taken where the reference is not found: what the tool measured in ffmpeg and Chromium. */
  readonly lead: number;
  /** The reference's first sample in the rendering, its samples, and how far either way it is searched for. */
  readonly at: number;
  readonly reference: Float32Array;
  readonly window: number;
}

/** What `align` holds; an empty reference where it has none. */
function readAlignment(align: Json): Alignment {
  const lead = isNumber(align['lead']) ? Math.round(align['lead']) : 0;
  const { at, reference, scale, window } = align;
  if (!isNumber(at) || !isString(reference) || !isNumber(scale))
    return { lead, at: 0, reference: new Float32Array(0), window: 0 };
  const bytes = atob(reference);
  const view = new DataView(new ArrayBuffer(bytes.length));
  for (let i = 0; i < bytes.length; i++) view.setUint8(i, bytes.charCodeAt(i));
  return {
    lead,
    at: Math.round(at),
    reference: Float32Array.from({ length: bytes.length >> 1 }, (_, i) => view.getInt16(2 * i, true) * scale),
    window: isNumber(window) ? Math.round(window) : WINDOW,
  };
}

/**
 * A reference for `align`: of the stretches of `REFERENCE_LENGTH` samples at least as loud as the
 * median, the one least like the sound within `window` samples of it, in the coarse search's steps
 * (`rival`: its best match there). Its samples are 16-bit (base64), `scale` each. The tool adds the
 * fallback lead once it has measured it.
 */
export function voiceAlignment(
  rendering: Float32Array,
  window = WINDOW,
): { at: number; reference: string; scale: number; window: number; rival: number } {
  const n = REFERENCE_LENGTH / COARSE;
  const w = Math.round(window / COARSE);
  const coarse = summed(rendering, 0, Math.floor(rendering.length / COARSE));
  const energy = new Float64Array(coarse.length + 1);
  for (let k = 0; k < coarse.length; k++) energy[k + 1] = energy[k] + coarse[k] * coarse[k];
  const power = (k: number): number => energy[k + n] - energy[k];
  // the median power of the stretches that sound at all
  const first = w;
  const last = coarse.length - n - w;
  const step = n / 4;
  const sounding: number[] = [];
  for (let k = first; k < last; k += step) if (power(k) > n * 1e-5) sounding.push(power(k));
  sounding.sort((a, b) => a - b);
  const loud = sounding[sounding.length >> 1] ?? Infinity;
  let best = { k: -1, rival: Infinity };
  for (let k = first; k < last; k += step) {
    if (power(k) < loud) continue;
    const rival = rivalOf(coarse, k, n, w, power, best.rival);
    if (rival < best.rival) best = { k, rival };
  }
  if (best.k < 0) throw new Error('the rendering has nothing loud enough to be found by');
  const at = best.k * COARSE;
  const stretch = rendering.subarray(at, at + REFERENCE_LENGTH);
  const peak = stretch.reduce((m, x) => Math.max(m, Math.abs(x)), 0) || 1;
  const scale = peak / 32767;
  const bytes = new Uint8Array(2 * REFERENCE_LENGTH);
  const view = new DataView(bytes.buffer);
  stretch.forEach((x, i) => {
    view.setInt16(2 * i, Math.round(x / scale), true);
  });
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return { at, reference: btoa(text), scale, window, rival: Number(best.rival.toFixed(4)) };
}

/** `length` sums of `COARSE` samples each, from `from` on. */
function summed(x: Float32Array, from: number, length: number): Float32Array {
  const out = new Float32Array(Math.max(0, length));
  for (let k = 0; k < out.length; k++) {
    let s = 0;
    for (let m = 0, i = from + k * COARSE; m < COARSE; m++, i++) s += x[i];
    out[k] = s;
  }
  return out;
}

/**
 * How well the stretch of `n` at `k` matches the sound within `w` of it, outside the lobe of positive
 * correlation about its own place; given up once it reaches `enough`.
 */
function rivalOf(
  x: Float32Array,
  k: number,
  n: number,
  w: number,
  power: (k: number) => number,
  enough: number,
): number {
  const own = power(k);
  const r = (lag: number): number => {
    let c = 0;
    for (let j = 0; j < n; j++) c += x[k + j] * x[k + lag + j];
    return c / Math.sqrt(own * power(k + lag) || 1);
  };
  let rival = -1;
  for (const side of [1, -1]) {
    let lag = side;
    while (lag * side <= w && r(lag) > 0) lag += side;
    for (; lag * side <= w; lag += side) {
      rival = Math.max(rival, r(lag));
      if (rival >= enough) return rival;
    }
  }
  return rival;
}

/** The normalized correlation of `reference` with `x` from `start`. */
function correlation(reference: Float32Array, x: Float32Array, start: number): number {
  let c = 0;
  let e = 0;
  let f = 0;
  for (let j = 0; j < reference.length; j++) {
    const a = reference[j];
    const b = x[start + j];
    c += a * b;
    e += a * a;
    f += b * b;
  }
  return c / Math.sqrt(e * f || 1);
}

/**
 * Where the rendering's first sample is in the decoded sound (its lead in samples, negative where the
 * decoder cut some of the silence before it), and how well the reference matched there; null where
 * it was not found within the window, or matched too little.
 */
export function findLead(
  decoded: Float32Array,
  recorded: Pick<RecordedVoice, 'align'>,
): { readonly lead: number; readonly match: number } | null {
  const a = readAlignment(recorded.align);
  const n = a.reference.length;
  if (n < COARSE) return null;
  // coarsely, in sums of COARSE samples
  const from = Math.max(0, a.at - a.window);
  const to = Math.min(decoded.length, a.at + a.window + n);
  const m = Math.floor(n / COARSE);
  const reference = summed(a.reference, 0, m);
  const sound = summed(decoded, from, Math.floor((to - from) / COARSE));
  // the sound's power under the reference, slid along
  let own = 0;
  for (const x of reference) own += x * x;
  let power = 0;
  for (let j = 0; j < m && j < sound.length; j++) power += sound[j] * sound[j];
  let coarse = { lag: 0, r: -Infinity };
  for (let k = 0; k + m <= sound.length; k++) {
    let c = 0;
    for (let j = 0; j < m; j++) c += reference[j] * sound[k + j];
    const r = c / Math.sqrt(own * power || 1);
    if (r > coarse.r) coarse = { lag: from + k * COARSE - a.at, r };
    if (k + m < sound.length) power += sound[k + m] * sound[k + m] - sound[k] * sound[k];
  }
  if (coarse.r === -Infinity) return null;
  // then sample by sample, two coarse steps either way
  let best = { lead: 0, match: -Infinity };
  for (let lag = coarse.lag - 2 * COARSE; lag <= coarse.lag + 2 * COARSE; lag++) {
    const start = a.at + lag;
    if (start < 0 || start + n > decoded.length || Math.abs(lag) > a.window) continue;
    const r = correlation(a.reference, decoded, start);
    if (r > best.match) best = { lead: lag, match: r };
  }
  return best.match >= MATCH ? best : null;
}

/**
 * The decoded sound (mono, at the manifest's rate) cut to the rendering: from its first sample,
 * `recorded.samples` long. The lead is `findLead`'s, else the one the tool measured; what the decoder
 * cut off is silence.
 */
export function alignVoice(decoded: Float32Array, recorded: RecordedVoice): Float32Array {
  const lead = findLead(decoded, recorded)?.lead ?? readAlignment(recorded.align).lead;
  const out = new Float32Array(recorded.samples);
  const skip = Math.max(0, -lead);
  out.set(
    decoded.subarray(skip + lead, Math.max(skip + lead, Math.min(decoded.length, lead + recorded.samples))),
    skip,
  );
  return out;
}

/** A setting's plan as the tool wrote it: a worker's plan without where it starts. */
export const parsePlan = (json: unknown): PlanBody => {
  if (!isObject(json) || json['type'] !== 'plan') throw new ManifestError('a voice plan is not a plan');
  return json as unknown as PlanBody;
};

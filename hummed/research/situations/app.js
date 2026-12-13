// The page: a situation performed (espressivo) and played on the Salamander grand, your takes
// hummed to it measured transition by transition against the voice as it is now (voice/<id>.wav,
// rendered by voice-now.ts), and kept with their MPM in the artifact's store.
import { SITUATIONS, GROUPS, msmOf, mpmOf, notesOf } from './situations.js';
import { performMsmToData } from './espressivo.js';

const $ = (id) => document.getElementById(id);
const KEY = 'hum-situations:';
const local = {
  get: (k) => {
    try {
      return localStorage.getItem(KEY + k);
    } catch {
      return null;
    }
  },
  set: (k, v) => {
    try {
      if (v === null) localStorage.removeItem(KEY + k);
      else localStorage.setItem(KEY + k, v);
    } catch {
      /* not kept */
    }
  },
};
const RATE = 22050;
const HOP = 0.005;
const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const nameOf = (p) => NAMES[((p % 12) + 12) % 12] + (Math.floor(p / 12) - 1);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const median = (a) => {
  if (!a.length) return NaN;
  const b = [...a].sort((x, y) => x - y);
  return b[b.length >> 1];
};
const quantile = (a, q) => {
  if (!a.length) return NaN;
  const b = [...a].sort((x, y) => x - y);
  return b[Math.min(b.length - 1, Math.floor(q * b.length))];
};
const tick = () => new Promise((r) => setTimeout(r, 0));

// ---------- the situation performed ----------

let cur = null;
let perf = null;

function perform(s, mpm) {
  const data = performMsmToData({ msm: msmOf(s), mpm }, { seed: 1 });
  const lineIds = new Set(notesOf(s).filter((n) => n.line).map((n) => n.id));
  const notes = data.parts
    .flatMap((p) => p.notes)
    .map((n) => ({
      id: n.id ?? '',
      pitch: n.pitch,
      vel: n.velocity,
      on: n.milliseconds.date / 1000,
      end: Math.max(n.milliseconds.end, n.milliseconds.date + 30) / 1000,
      line: lineIds.has(n.id ?? ''),
    }))
    .sort((a, b) => a.on - b.on || a.pitch - b.pitch);
  const cc = data.parts[0]?.controlChanges.find((c) => c.controller === 'sustain');
  const pedal = cc ? cc.points.map((p) => [p.milliseconds / 1000, p.value]) : [];
  const downAt = (t) => {
    let v = 0;
    for (const [pt, pv] of pedal) if (pt <= t) v = pv;
    return v >= 64;
  };
  for (const n of notes) {
    n.held = n.end;
    if (downAt(n.end)) {
      const up = pedal.find(([pt, pv]) => pt > n.end && pv < 64);
      n.held = up ? up[0] : n.end + 2;
    }
  }
  const line = notes.filter((n) => n.line);
  line.forEach((n, k) => {
    n.segEnd = k + 1 < line.length ? Math.max(n.on + 0.04, line[k + 1].on) : n.end;
  });
  const bpm = Number(/<tempo\b[^>]*\bbpm="([\d.]+)"/.exec(mpm)?.[1] ?? s.bpm);
  return {
    mpm,
    msm: msmOf(s),
    notes,
    line,
    pedal,
    bpm,
    beats: (s.meter ?? [4, 4])[0],
    dur: Math.max(...notes.map((n) => n.held)),
  };
}

// ---------- the Salamander grand ----------

const BASES = [33, 36, 42, 45, 48, 51, 54, 57, 60, 63, 66, 69, 72, 75, 78, 81];
const LAYERS = [3, 5, 7, 9];
const nearest = (list, v) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
const layerOf = (vel) => nearest(LAYERS, Math.max(1, Math.min(16, Math.round((vel / 127) * 15) + 1)));
const samples = new Map();
let sampling = null;

function loadPiano(c, say) {
  sampling ??= (async () => {
    let done = 0;
    await Promise.all(
      BASES.flatMap((b) =>
        LAYERS.map(async (l) => {
          const r = await fetch(`piano/p${b}v${l}.mp3`);
          if (!r.ok) throw new Error(`piano sample ${b}/${l}: ${r.status}`);
          samples.set(`${b}:${l}`, await c.decodeAudioData(await r.arrayBuffer()));
          say(`Loading the piano, ${++done} of 64`);
        }),
      ),
    );
    say('');
  })().catch((e) => {
    sampling = null;
    throw e;
  });
  return sampling;
}

function strike(c, out, n, when) {
  const base = nearest(BASES, n.pitch);
  const buf = samples.get(`${base}:${layerOf(n.vel)}`);
  if (!buf) return null;
  const src = c.createBufferSource();
  const env = c.createGain();
  src.buffer = buf;
  src.playbackRate.value = 2 ** ((n.pitch - base) / 12);
  const amp = (n.vel / 127) * 1.4632;
  const len = n.held - n.on;
  env.gain.setValueAtTime(amp, when);
  env.gain.setValueAtTime(amp, when + len);
  env.gain.linearRampToValueAtTime(0, when + len + 0.12);
  src.connect(env).connect(out);
  src.start(when);
  src.stop(when + len + 0.16);
  return src;
}

// ---------- listening to a hum: energy, bands, spectrogram, pitch ----------

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    const wr = Math.cos(a);
    const wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const p = i + k;
        const q = p + len / 2;
        const tr = re[q] * cr - im[q] * ci;
        const ti = re[q] * ci + im[q] * cr;
        re[q] = re[p] - tr;
        im[q] = im[p] - ti;
        re[p] += tr;
        im[p] += ti;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

const N_FFT = 512;
const BINS = 116; // to 5 kHz
const HANN = Float64Array.from({ length: N_FFT }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N_FFT));

/** A hum's frames every 5 ms: energy (dB), low and high bands (dB), a spectrogram, pitch (MIDI) and voicing. */
async function analyse(x, progress = () => {}) {
  const n = Math.floor(x.length / (RATE * HOP));
  const e = new Float32Array(n);
  const low = new Float32Array(n);
  const high = new Float32Array(n);
  const tone = new Float32Array(n);
  const specDb = new Float32Array(n * BINS);
  const re = new Float64Array(N_FFT);
  const im = new Float64Array(N_FFT);
  for (let i = 0; i < n; i++) {
    const c = Math.round(i * HOP * RATE);
    let sum = 0;
    for (let j = c - 220; j < c + 220; j++) {
      const v = x[j] ?? 0;
      sum += v * v;
    }
    e[i] = 10 * Math.log10(sum / 441 + 1e-12);
    for (let j = 0; j < N_FFT; j++) {
      re[j] = (x[c - 256 + j] ?? 0) * HANN[j];
      im[j] = 0;
    }
    fft(re, im);
    let lo = 0;
    let hi = 0;
    for (let k = 1; k < 187; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      if (k < BINS) specDb[i * BINS + k] = 10 * Math.log10(p + 1e-12);
      if (k >= 2 && k <= 11) lo += p;
      if (k >= 46) hi += p;
    }
    low[i] = 10 * Math.log10(lo + 1e-12);
    high[i] = 10 * Math.log10(hi + 1e-12);
    // the count-in's clicks (1320 and 1760 Hz) standing out of their neighbourhood
    const pw = (k) => re[k] * re[k] + im[k] * im[k];
    const stand = (a, b) => 10 * Math.log10((Math.max(pw(a), pw(b)) + 1e-12) / ((pw(a - 4) + pw(a - 3) + pw(b + 3) + pw(b + 4)) / 4 + 1e-12));
    tone[i] = Math.max(stand(30, 31), stand(40, 41));
    if (i % 800 === 0) {
      progress(i / n / 2);
      await tick();
    }
  }
  let top = -Infinity;
  for (const v of specDb) if (v > top) top = v;
  // a floor 45 dB under the loudest, so that digital silence and a room's hiss read alike
  const floorOf = (arr) => {
    let m = -Infinity;
    for (const v of arr) if (v > m) m = v;
    for (let i = 0; i < arr.length; i++) arr[i] = Math.max(arr[i], m - 45);
  };
  floorOf(e);
  floorOf(low);
  floorOf(high);
  const spec = new Uint8Array(n * BINS);
  for (let i = 0; i < spec.length; i++) spec[i] = Math.max(0, Math.min(255, ((specDb[i] - top + 75) / 75) * 255));

  // pitch: YIN on the signal at half the rate
  const sr = RATE / 2;
  const y = new Float32Array(Math.floor(x.length / 2));
  for (let i = 0; i < y.length; i++) y[i] = 0.5 * (x[2 * i] + x[2 * i + 1]);
  const W = 320;
  const tMin = Math.floor(sr / 1000);
  const tMax = Math.ceil(sr / 60);
  const d = new Float64Array(tMax + 2);
  const dp = new Float64Array(tMax + 2);
  const midi = new Float32Array(n).fill(NaN);
  const ap = new Float32Array(n).fill(1);
  let eTop = -Infinity;
  for (const v of e) if (v > eTop) eTop = v;
  const floor = eTop - 45;
  for (let i = 0; i < n; i++) {
    if (i % 800 === 0) {
      progress(0.5 + i / n / 2);
      await tick();
    }
    if (e[i] < floor) continue;
    const s0 = Math.round(i * HOP * sr - W / 2);
    if (s0 < 0 || s0 + W + tMax + 1 >= y.length) continue;
    let sum = 0;
    dp[0] = 1;
    for (let t = 1; t <= tMax + 1; t++) {
      let acc = 0;
      for (let j = 0; j < W; j++) {
        const v = y[s0 + j] - y[s0 + j + t];
        acc += v * v;
      }
      d[t] = acc;
      sum += acc;
      dp[t] = sum > 0 ? (acc * t) / sum : 1;
    }
    let best = -1;
    for (let t = tMin; t <= tMax; t++) {
      if (dp[t] < 0.15) {
        while (t + 1 <= tMax && dp[t + 1] < dp[t]) t++;
        best = t;
        break;
      }
    }
    if (best < 0) {
      let m = tMin;
      for (let t = tMin; t <= tMax; t++) if (dp[t] < dp[m]) m = t;
      if (dp[m] < 0.35) best = m;
    }
    if (best < 0) continue;
    const a = dp[best - 1];
    const b = dp[best];
    const c = dp[best + 1];
    const den = a - 2 * b + c;
    const tau = best + (den !== 0 ? (a - c) / (2 * den) : 0);
    midi[i] = 69 + 12 * Math.log2(sr / tau / 440);
    ap[i] = b;
  }
  // an octave slip for one or two frames is put back
  for (let i = 1; i + 2 < n; i++) {
    const p = midi[i - 1];
    if (Number.isNaN(p) || Number.isNaN(midi[i])) continue;
    const jump = midi[i] - p;
    if (Math.abs(Math.abs(jump) - 12) < 1) {
      const next = Number.isNaN(midi[i + 1]) ? midi[i + 2] : midi[i + 1];
      if (Math.abs(next - p) < 1.5 || Number.isNaN(next)) midi[i] -= 12 * Math.sign(jump);
    }
  }
  const voiced = new Uint8Array(n);
  for (let i = 0; i < n; i++) voiced[i] = !Number.isNaN(midi[i]) && ap[i] < 0.3 && e[i] > floor ? 1 : 0;
  progress(1);
  return { n, e, low, high, tone, spec, midi, voiced, length: x.length / RATE };
}

/**
 * Where the count-in's clicks are in a recording, if it caught them: the recording's time of the
 * situation's 0, found by the clicks' places, beat by beat; null where they are not all there.
 */
/** How long after a click starts it stands out most in the 5 ms frames (measured on the page's own clicks). */
const CLICK_PEAK = 0.015;
function clicksIn(track, P) {
  const beat = 60 / P.bpm;
  const lead = beat * P.beats;
  const { tone, n } = track;
  const at = (t) => Math.round(t / HOP);
  let best = null;
  for (let r = 0; r < n; r++) {
    if (tone[r] < 12) continue;
    // the first click's onset, then each beat's
    const firsts = [];
    let all = true;
    for (let k = 0; k < P.beats && all; k++) {
      const c = at(r * HOP + k * beat);
      let hit = -1;
      for (let j = c - 3; j <= c + 3; j++) if (j >= 0 && j < n && tone[j] >= 12 && (hit < 0 || tone[j] > tone[hit])) hit = j;
      if (hit < 0) all = false;
      else firsts.push(hit * HOP - CLICK_PEAK - k * beat);
    }
    if (!all) continue;
    const strength = firsts.length;
    if (!best || strength > best.strength) best = { strength, offset: median(firsts) + lead };
    if (best) break;
  }
  return best ? best.offset : null;
}

/** Where the hum's line lies against the situation's: the recording's time of the situation's 0, and the octaves between. */
function align(track, P, guess = null) {
  const { midi, voiced, n } = track;
  const s0 = P.line[0].on - 0.1;
  const s1 = P.line.at(-1).segEnd;
  const step = 0.01;
  const grid = [];
  for (let s = s0; s <= s1; s += step) {
    // the held parts of the notes, so that how the voice comes into them does not pull the line
    const note = P.line.find((l) => s >= l.on + 0.08 && s < l.segEnd - 0.04) ?? null;
    if (note) grid.push([s, note.pitch]);
  }
  const clicked = clicksIn(track, P);
  if (clicked !== null) guess = clicked;
  const at = (t) => {
    const r = Math.round(t / HOP);
    return r >= 0 && r < n ? r : -1;
  };
  const score = (o) => {
    let m = 0;
    for (const [s, p] of grid) {
      const r = at(s + o);
      if (r < 0 || !voiced[r]) continue;
      const d = (((midi[r] - p) % 12) + 18) % 12 - 6;
      m += Math.max(0, 1 - Math.abs(d) / 1.2);
    }
    let pen = 0;
    for (let s = s0 - 1.2; s < s0; s += step) {
      const r = at(s + o);
      if (r >= 0 && voiced[r]) pen++;
    }
    for (let s = s1 + 0.3; s < s1 + 1.5; s += step) {
      const r = at(s + o);
      if (r >= 0 && voiced[r]) pen++;
    }
    return m - 0.5 * pen;
  };
  let lo = -s1 + 0.5;
  let hi = track.length - s0 - 0.5;
  if (guess !== null) {
    lo = guess - 0.4;
    hi = guess + 0.4;
  }
  if (clicked !== null) lo = hi = clicked;
  let best = guess ?? 0;
  let bestScore = -Infinity;
  for (let o = lo; o <= hi; o += 0.01) {
    const v = score(o);
    if (v > bestScore) [best, bestScore] = [o, v];
  }
  if (clicked === null)
    for (let o = best - 0.012; o <= best + 0.012; o += 0.002) {
      const v = score(o);
      if (v > bestScore) [best, bestScore] = [o, v];
    }
  const diffs = [];
  for (const [s, p] of grid) {
    const r = at(s + best);
    if (r < 0 || !voiced[r]) continue;
    const d = (((midi[r] - p) % 12) + 18) % 12 - 6;
    if (Math.abs(d) < 1.2) diffs.push(midi[r] - p);
  }
  const octave = diffs.length ? 12 * Math.round(median(diffs) / 12) : -24;
  return { offset: Math.round(best * 1000) / 1000, octave, fit: Math.max(0, bestScore) / grid.length, sync: clicked !== null ? 'clicks' : 'pitch' };
}

/**
 * Each note of the line, measured where the voice goes into it: the dip in loudness (closure) and
 * how deep it is, whether the voice sounds through it, when it opens again, the noise as it opens,
 * where the pitch comes from, when it reaches the note, and how the note is held.
 */
function measure(track, offset, octave, P) {
  const { e, high, midi, voiced, n } = track;
  const fr = (s) => Math.round((s + offset) / HOP);
  const ok = (r) => r >= 0 && r < n;
  const vals = (arr, a, b, only = false) => {
    const out = [];
    for (let r = Math.max(0, fr(a)); r <= Math.min(n - 1, fr(b)); r++) if (!only || voiced[r]) out.push(arr[r]);
    return out;
  };
  return P.line.map((note, k) => {
    const prev = P.line[k - 1];
    const row = { id: note.id, pitch: note.pitch, on: Math.round(note.on * 1000), from: prev ? prev.pitch : null };
    // reaching the note: within 0.6 semitones for 30 ms
    let reach = null;
    for (let s = note.on - 0.25; s < note.segEnd - 0.03 && reach === null; s += HOP) {
      let good = true;
      for (let j = 0; j < 6 && good; j++) {
        const r = fr(s + j * HOP);
        good = ok(r) && voiced[r] && Math.abs(midi[r] - octave - note.pitch) <= 0.6;
      }
      if (good) reach = s;
    }
    row.reach = reach === null ? null : Math.round((reach - note.on) * 1000);
    if (reach !== null) {
      const before = [];
      for (let s = reach - 0.12; s < reach - 0.015; s += HOP) {
        const r = fr(s);
        if (ok(r) && voiced[r]) before.push(midi[r] - octave - note.pitch);
      }
      row.scoop = before.length >= 4 ? Math.round(median(before) * 10) / 10 : null;
    }
    const held = vals(voiced, note.on, note.segEnd);
    row.held = held.length ? Math.round((100 * held.reduce((a, b) => a + b, 0)) / held.length) : null;
    const cents = [];
    for (let s = (reach ?? note.on) + 0.05; s < note.segEnd - 0.02; s += HOP) {
      const r = fr(s);
      if (ok(r) && voiced[r]) cents.push((midi[r] - octave - note.pitch) * 100);
    }
    row.cents = cents.length >= 4 ? Math.round(median(cents)) : null;

    const refLevel = quantile(vals(e, prev ? prev.on : note.on, note.on + 0.4), 0.8);
    row.level = Math.round(refLevel * 10) / 10;
    if (!prev) {
      // the first note: where the voice begins
      let start = null;
      for (let s = note.on - 0.6; s < note.on + 0.3; s += HOP) {
        const r = fr(s);
        if (ok(r) && voiced[r] && e[r] > refLevel - 12) {
          start = s;
          break;
        }
      }
      row.release = start === null ? null : Math.round((start - note.on) * 1000);
      row.kind = 'onset';
      return row;
    }
    const a = Math.max(prev.on + 0.06, note.on - 0.45);
    const b = note.on + 0.15;
    let minR = -1;
    for (let r = Math.max(0, fr(a)); r <= Math.min(n - 1, fr(b)); r++) if (minR < 0 || e[r] < e[minR]) minR = r;
    if (minR < 0) return row;
    const depth = refLevel - e[minR];
    row.depth = Math.round(depth * 10) / 10;
    if (depth < 4) {
      row.closure = 0;
      row.kind = 'joined';
      return row;
    }
    const edge = refLevel - Math.min(6, depth / 2);
    let cs = minR;
    let ce = minR;
    while (cs - 1 >= Math.max(0, fr(prev.on + 0.03)) && e[cs - 1] < edge) cs--;
    while (ce + 1 < Math.min(n, fr(note.segEnd)) && e[ce + 1] < edge) ce++;
    row.closure = Math.round((ce - cs + 1) * HOP * 1000);
    row.release = Math.round(((ce + 1) * HOP - offset - note.on) * 1000);
    let v = 0;
    for (let r = cs; r <= ce; r++) v += voiced[r];
    row.voiced = Math.round((100 * v) / (ce - cs + 1));
    const after = [];
    for (let r = ce + 8; r <= Math.min(n - 1, ce + 40); r++) after.push(high[r]);
    let burst = -Infinity;
    for (let r = Math.max(0, ce - 3); r <= Math.min(n - 1, ce + 5); r++) burst = Math.max(burst, high[r]);
    row.burst = after.length ? Math.round((burst - median(after)) * 10) / 10 : null;
    const inside = [];
    for (let r = cs; r <= ce; r++) inside.push(high[r]);
    row.noise = after.length ? Math.round((median(inside) - median(after)) * 10) / 10 : null;
    row.kind = row.voiced >= 60 ? 'voiced dip' : 'silence';
    return row;
  });
}

/** What the voice now decides at each note of the line, from its events (voice-now.ts). */
function decisions(events, P) {
  return P.line.map((note, k) => {
    const prev = P.line[k - 1];
    const on = note.on * 1000;
    const out = [];
    for (const ev of events) {
      if (ev.tag === 'consonant' && Math.abs(ev.ms - on) < 3) out.push(`‘${ev.sound}’ ${Math.round(ev.durationMs)} ms`);
      if (ev.tag === 'articulation' && prev && ev.ms > prev.on * 1000 && ev.ms <= on + 1) {
        out.push(ev.type === 'stop' ? `stop ${Math.round(ev.durationMs)} ms${ev.breaks ? ' (break)' : ''}` : `pulse ${Math.round(ev.durationMs)} ms`);
      }
      if (ev.tag === 'breath' && ev.ms > (prev ? prev.on * 1000 : -1e9) && ev.ms <= on + 1) out.push('breath');
      if (ev.tag === 'pitch' && Math.abs(ev.ms - on) < 3) {
        if (ev.scoopSt) out.push(`scoop ${ev.scoopSt.toFixed(1)} st`);
        if (ev.portamento) out.push('slide from the roll');
        if (ev.glideMs) out.push(`glide ${Math.round(ev.glideMs)} ms`);
        if (ev.breakMs) out.push(`break ${Math.round(ev.breakMs)} ms`);
      }
      if (ev.tag === 'inflection' && Math.abs(ev.ms - on) < 3) out.push(`${ev.type} ${Math.abs(ev.depthSt).toFixed(1)} st`);
    }
    return out.length ? out.join(', ') : 'legato';
  });
}

// ---------- audio files ----------

async function decodeFile(buf) {
  const off = new OfflineAudioContext(1, 1, RATE);
  const audio = await off.decodeAudioData(buf);
  const x = new Float32Array(audio.length);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const ch = audio.getChannelData(c);
    for (let i = 0; i < x.length; i++) x[i] += ch[i] / audio.numberOfChannels;
  }
  return x;
}

function toBase64(x) {
  const pcm = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) pcm[i] = Math.round(Math.max(-1, Math.min(1, x[i])) * 32767);
  const bytes = new Uint8Array(pcm.buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64) {
  const s = atob(b64);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  const pcm = new Int16Array(bytes.buffer, 0, bytes.length >> 1);
  return Float32Array.from(pcm, (v) => v / 32768);
}

function wavOf(x) {
  const b = new DataView(new ArrayBuffer(44 + x.length * 2));
  const w = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF');
  b.setUint32(4, 36 + x.length * 2, true);
  w(8, 'WAVEfmt ');
  b.setUint32(16, 16, true);
  b.setUint16(20, 1, true);
  b.setUint16(22, 1, true);
  b.setUint32(24, RATE, true);
  b.setUint32(28, RATE * 2, true);
  b.setUint16(32, 2, true);
  b.setUint16(34, 16, true);
  w(36, 'data');
  b.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) b.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), true);
  return new Uint8Array(b.buffer);
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
/** A zip of files, stored. */
function zip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const dir = [];
  let at = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    let crc = 0xffffffff;
    for (const v of data) crc = CRC[(crc ^ v) & 0xff] ^ (crc >>> 8);
    crc = (crc ^ 0xffffffff) >>> 0;
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint32(14, crc, true);
    head.setUint32(18, data.length, true);
    head.setUint32(22, data.length, true);
    head.setUint16(26, name.length, true);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true);
    c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, at, true);
    parts.push(new Uint8Array(head.buffer), name, data);
    dir.push(new Uint8Array(c.buffer), name);
    at += 30 + name.length + data.length;
  }
  const size = dir.reduce((a, d) => a + d.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, at, true);
  return new Blob([...parts, ...dir, new Uint8Array(end.buffer)]);
}

// ---------- the store ----------

let db = null;
let assets = null;
let downloads = null;
const takes = new Map();
const audioOf = new Map();
const trackOf = new Map();
let shownId = null;
let pending = new Map();

const takesHere = () =>
  [...takes.values()].filter((t) => t.situation === cur.id).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));

async function connect() {
  const c = globalThis.claude;
  if (!c?.use) {
    $('takeStatus').textContent = 'Takes are kept only while this page is open here.';
    return;
  }
  const timer = setTimeout(() => {
    if (!db) $('takeStatus').textContent = 'Saved takes cannot be reached yet.';
  }, 10000);
  [db, assets, downloads] = await Promise.all([c.use('db'), c.use('assets'), c.use('downloads')]);
  clearTimeout(timer);
  $('saveFiles').hidden = !downloads;
  if (!db || !assets) {
    $('takeStatus').textContent = 'Takes cannot be saved in this view: they are kept only while the page is open.';
    db = null;
    return;
  }
  const loading = setTimeout(() => ($('takeStatus').textContent = 'Saved takes cannot be reached yet.'), 10000);
  db.collection('takes').onSnapshot(
    (snap) => {
      if (!snap.metadata.fromCache) clearTimeout(loading);
      if (!snap.metadata.fromCache && $('takeStatus').textContent.startsWith('Saved takes')) $('takeStatus').textContent = '';
      const seen = new Set();
      for (const d of snap.docs) {
        seen.add(d.id);
        takes.set(d.id, { ...d.data(), id: d.id });
      }
      for (const id of [...takes.keys()]) if (!seen.has(id) && !takes.get(id).local) takes.delete(id);
      renderList();
      renderTakes();
    },
    (err) => {
      clearTimeout(loading);
      $('takeStatus').textContent = `The saved takes could not be read (${err.code}).`;
    },
  );
}

function patch(id, fields) {
  const t = takes.get(id);
  Object.assign(t, fields);
  if (!db || t.local) return;
  clearTimeout(pending.get(id));
  pending.set(
    id,
    setTimeout(async () => {
      try {
        await db.doc(`takes/${id}`).update(fields);
      } catch (e) {
        $('takeStatus').textContent = `The change could not be saved (${e.code ?? e.message}).`;
      }
    }, 500),
  );
}

// ---------- the current voice ----------

const voices = new Map();
function voiceNow(s) {
  if (!voices.has(s.id))
    voices.set(
      s.id,
      (async () => {
        const [meta, wav] = await Promise.all([
          fetch(`voice/${s.id}.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))),
          fetch(`voice/${s.id}.wav`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status)))),
        ]);
        const x = await decodeFile(wav);
        return { meta, x, track: await analyse(x), offset: meta.padMs / 1000, octave: meta.shift };
      })().catch(() => null),
    );
  return voices.get(s.id);
}

// ---------- drawing ----------

const PADL = 40;
const PADR = 12;
const view = () => ({ t0: -0.4, t1: perf.dur + 0.6 });
function xOf(t, width) {
  const { t0, t1 } = view();
  return PADL + ((t - t0) / (t1 - t0)) * (width - PADL - PADR);
}

function humPath(track, offset, octave, x, y, lo, hi) {
  let d = '';
  let pen = false;
  let last = NaN;
  const { t0, t1 } = view();
  for (let r = Math.max(0, Math.floor((t0 + offset) / HOP)); r < Math.min(track.n, (t1 + offset) / HOP); r++) {
    const p = track.midi[r] - octave;
    if (!track.voiced[r] || p < lo - 0.5 || p > hi + 0.5 || Math.abs(p - last) > 1.5) {
      pen = false;
      last = track.voiced[r] ? p : NaN;
      if (!track.voiced[r]) continue;
    }
    d += `${pen ? 'L' : 'M'}${x(r * HOP - offset).toFixed(1)} ${y(p).toFixed(1)}`;
    pen = true;
    last = p;
  }
  return d;
}

let you = null; // { take, track, offset, octave }
let now = null; // the current voice, or null

function drawRoll() {
  const svg = $('roll');
  const W = svg.clientWidth;
  const H = svg.clientHeight;
  if (!W || !perf) return;
  const pitches = perf.notes.map((n) => n.pitch);
  const lo = Math.min(...pitches) - 2;
  const hi = Math.max(...pitches) + 2;
  const top = 10;
  const bottom = H - 30;
  const row = (bottom - top) / (hi - lo + 1);
  const y = (p) => top + (hi - p + 0.5) * row;
  const x = (t) => xOf(t, W);
  const out = [];
  for (let p = lo; p <= hi; p++)
    if (p % 12 === 0) {
      out.push(`<line x1="${PADL}" x2="${W - PADR}" y1="${y(p)}" y2="${y(p)}" stroke="var(--rule)"/>`);
      out.push(`<text x="${PADL - 6}" y="${y(p) + 4}" text-anchor="end" font-size="11" fill="var(--mute)">${nameOf(p)}</text>`);
    }
  const { t0, t1 } = view();
  for (let s = Math.ceil(t0); s <= t1; s++) {
    out.push(`<line x1="${x(s)}" x2="${x(s)}" y1="${bottom}" y2="${bottom + 5}" stroke="var(--mute)"/>`);
    out.push(`<text x="${x(s)}" y="${bottom + 18}" text-anchor="middle" font-size="11" fill="var(--mute)">${s} s</text>`);
  }
  // the pedal
  let down = null;
  for (const [t, v] of [...perf.pedal, [perf.dur + 1, 0]]) {
    if (v >= 64 && down === null) down = t;
    if (v < 64 && down !== null) {
      out.push(`<rect x="${x(down)}" y="${bottom - 6}" width="${Math.max(1, x(t) - x(down))}" height="6" fill="var(--soft)" stroke="var(--rule)"/>`);
      down = null;
    }
  }
  const h = Math.max(3, row * 0.8);
  for (const n of perf.notes) {
    const op = (0.3 + (0.7 * n.vel) / 127).toFixed(2);
    const fill = n.line ? 'var(--line)' : 'var(--note)';
    if (n.held > n.end + 0.01)
      out.push(`<line x1="${x(n.end)}" x2="${x(n.held)}" y1="${y(n.pitch)}" y2="${y(n.pitch)}" stroke="${fill}" stroke-opacity="${op * 0.6}" stroke-width="1.5"/>`);
    out.push(`<rect x="${x(n.on)}" y="${y(n.pitch) - h / 2}" width="${Math.max(2, x(n.end) - x(n.on))}" height="${h}" rx="2" fill="${fill}" fill-opacity="${op}"/>`);
  }
  if (now) out.push(`<path d="${humPath(now.track, now.offset, now.octave, x, y, lo, hi)}" fill="none" stroke="var(--model)" stroke-width="2" stroke-linejoin="round" opacity=".85"/>`);
  if (you) out.push(`<path d="${humPath(you.track, you.offset, you.octave, x, y, lo, hi)}" fill="none" stroke="var(--hum)" stroke-width="2.5" stroke-linejoin="round"/>`);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = out.join('');
  drawStrip($('specYou'), you);
  drawStrip($('specNow'), now);
}

function drawStrip(canvas, who) {
  const box = canvas.parentElement;
  box.hidden = !who;
  if (!who) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = canvas.clientWidth;
  const H = canvas.clientHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const g = canvas.getContext('2d');
  const ink = getComputedStyle(document.body).color.match(/\d+/g).map(Number);
  const img = g.createImageData(canvas.width, canvas.height);
  const { t0, t1 } = view();
  const { track, offset } = who;
  for (let px = 0; px < canvas.width; px++) {
    const xs = px / dpr;
    if (xs < PADL || xs > W - PADR) continue;
    const t = t0 + ((xs - PADL) / (W - PADL - PADR)) * (t1 - t0);
    const r = Math.round((t + offset) / HOP);
    if (r < 0 || r >= track.n) continue;
    for (let py = 0; py < canvas.height; py++) {
      const bin = 1 + Math.floor((1 - py / canvas.height) * (BINS - 2));
      const v = track.spec[r * BINS + bin];
      const i = (py * canvas.width + px) * 4;
      img.data[i] = ink[0];
      img.data[i + 1] = ink[1];
      img.data[i + 2] = ink[2];
      img.data[i + 3] = v;
    }
  }
  g.putImageData(img, 0, 0);
}

function drawTransitions() {
  const sec = $('measures');
  const rowsYou = you ? measure(you.track, you.offset, you.octave, perf) : null;
  const rowsNow = now ? measure(now.track, now.offset, now.octave, perf) : null;
  const said = now ? decisions(now.meta.events, perf) : null;
  sec.hidden = !rowsYou && !rowsNow;
  if (sec.hidden) return;
  $('nowMpm').hidden = !now || now.meta.mpm === perf.mpm;
  const estimated = you && !['clicks', 'recorded'].includes(you.take.sync);
  $('estimate').hidden = !estimated;
  const num = (v, unit = '') => (v === null || v === undefined || Number.isNaN(v) ? '' : `${v > 0 && unit === ' st' ? '+' : ''}${v}${unit}`);
  const differs = (a, b, key) => {
    if (!a || !b) return false;
    const lim = { closure: 40, depth: 6, voiced: 40, release: 40, reach: 50, burst: 6 }[key];
    return lim !== undefined && a[key] != null && b[key] != null && Math.abs(a[key] - b[key]) > lim;
  };
  const head = '<thead><tr><th>Note</th><th>Who</th><th>Dip ms</th><th>Depth dB</th><th>Voiced %</th><th>Opens ms</th><th>Burst dB</th><th>Noise dB</th><th>From st</th><th>Reaches ms</th><th>Held %</th><th>Cents</th></tr></thead>';
  const rows = perf.line
    .map((note, k) => {
      const label = k === 0 ? `${nameOf(note.pitch)} (first)` : `${nameOf(perf.line[k - 1].pitch)} → ${nameOf(note.pitch)}`;
      const one = (who, r, other, said) =>
        r
          ? `<tr><td>${label}</td><td>${who}${said ? `<br><span class="note">${esc(said)}</span>` : ''}</td>${['closure', 'depth', 'voiced', 'release', 'burst', 'noise', 'scoop', 'reach', 'held', 'cents']
              .map((key) => `<td${who !== 'You' && differs(r, other, key) && !(estimated && (key === 'release' || key === 'reach')) ? ' class="off"' : ''}>${who === 'You' && estimated && (key === 'release' || key === 'reach') && r[key] != null ? '≈' : ''}${num(r[key], key === 'scoop' ? ' st' : '')}</td>`)
              .join('')}</tr>`
          : '';
      return one('You', rowsYou?.[k], null, null) + one('The voice now', rowsNow?.[k], rowsYou?.[k], said?.[k]);
    })
    .join('');
  $('measTable').innerHTML = head + `<tbody>${rows}</tbody>`;

  // the dips themselves, around each piano onset
  const cells = perf.line.map((note, k) => {
    const W = 200;
    const H = 96;
    const a = -0.35;
    const b = 0.3;
    const x = (t) => ((t - a) / (b - a)) * W;
    const y = (db) => 8 + ((6 - db) / 46) * (H - 16);
    const curve = (who, rows) => {
      if (!who || !rows) return '';
      const ref = rows[k].level;
      let d = '';
      for (let t = a; t <= b; t += HOP) {
        const r = Math.round((note.on + t + who.offset) / HOP);
        if (r < 0 || r >= who.track.n) continue;
        const v = Math.max(-40, who.track.e[r] - ref);
        d += `${d ? 'L' : 'M'}${x(t).toFixed(1)} ${y(v).toFixed(1)}`;
      }
      return d;
    };
    const label = k === 0 ? `into ${nameOf(note.pitch)}` : `${nameOf(perf.line[k - 1].pitch)} → ${nameOf(note.pitch)}`;
    return `<figure><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Loudness around the onset of ${label}">
      <line x1="${x(0)}" x2="${x(0)}" y1="0" y2="${H}" stroke="var(--line)" stroke-dasharray="3 3"/>
      <line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="var(--rule)"/>
      <path d="${curve(now, rowsNow)}" fill="none" stroke="var(--model)" stroke-width="1.8"/>
      <path d="${curve(you, rowsYou)}" fill="none" stroke="var(--hum)" stroke-width="2.2"/>
    </svg><figcaption>${label}${said ? ` · ${esc(said[k])}` : ''}</figcaption></figure>`;
  });
  $('dips').innerHTML = cells.join('');
}

// ---------- playing ----------

let ctx = null;
let playing = null;

function stop() {
  if (!playing) return;
  for (const s of playing.sources)
    try {
      s.stop();
    } catch {
      /* already stopped */
    }
  cancelAnimationFrame(playing.raf);
  clearTimeout(playing.end);
  playing = null;
  $('cursor').hidden = true;
  $('play').textContent = 'Play';
}

function bufferOf(c, x) {
  const b = c.createBuffer(1, x.length, RATE);
  b.copyToChannel(x, 0);
  return b;
}

async function play({ record = null } = {}) {
  if (playing) return stop();
  ctx ??= new AudioContext();
  const c = ctx;
  await c.resume();
  const say = (t) => ($('say').textContent = t);
  const withPiano = $('lPiano').checked || record;
  const withYou = $('lYou').checked && you && !record;
  const withNow = $('lNow').checked && now && !record;
  if (!withPiano && !withYou && !withNow) return say('Choose something to play.');
  if (withPiano)
    try {
      await loadPiano(c, say);
    } catch {
      return say('The piano could not be loaded.');
    }
  const out = c.createDynamicsCompressor();
  const master = c.createGain();
  master.gain.value = 0.7;
  out.connect(master).connect(c.destination);
  const beat = 60 / perf.bpm;
  const lead = withPiano && $('countIn').checked ? beat * perf.beats : 0.4;
  const startAt = c.currentTime + 0.2 + lead;
  const sources = [];
  if (withPiano && $('countIn').checked)
    for (let k = 0; k < perf.beats; k++) {
      const o = c.createOscillator();
      const g = c.createGain();
      const t = startAt - lead + k * beat;
      o.frequency.value = k === 0 ? 1760 : 1320;
      g.gain.setValueAtTime(0.25, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + 0.08);
      sources.push(o);
    }
  if (withPiano) for (const n of perf.notes) sources.push(strike(c, out, n, startAt + n.on));
  const hum = (who, gain) => {
    const src = c.createBufferSource();
    src.buffer = bufferOf(c, who.x);
    const g = c.createGain();
    g.gain.value = gain;
    src.connect(g).connect(out);
    const from = Math.max(0, who.offset - lead + 0.1);
    src.start(startAt - who.offset + from, from);
    sources.push(src);
  };
  if (withYou) hum(you, 1.2);
  if (withNow) hum(now, 1.2);
  const endAt = startAt + perf.dur + 0.6;
  playing = { sources: sources.filter(Boolean), raf: 0, end: 0 };
  $('play').textContent = 'Stop';
  const cursor = $('cursor');
  const frame = () => {
    const t = c.currentTime - startAt;
    const W = $('roll').clientWidth;
    cursor.hidden = t < view().t0;
    cursor.style.transform = `translateX(${xOf(t, W)}px)`;
    if (playing) playing.raf = requestAnimationFrame(frame);
  };
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) frame();
  playing.end = setTimeout(() => {
    stop();
    record?.done();
  }, (endAt - c.currentTime) * 1000 + (record ? 900 : 0));
  record?.started(startAt);
}

// ---------- adding a take ----------

async function addTake(blobOrFile, source, guess = null) {
  const say = (t) => ($('takeStatus').textContent = t);
  const s = cur;
  const P = perf;
  try {
    say('Reading the recording…');
    const x = await decodeFile(await blobOrFile.arrayBuffer());
    if (x.length < RATE * 0.5) return say('The recording is too short.');
    if (x.length > RATE * 120) return say('The recording is longer than two minutes: cut it to the situation and try again.');
    const track = await analyse(x, (f) => say(`Listening to the hum, ${Math.round(f * 100)} %`));
    const { offset, octave, fit, sync } = align(track, P, guess);
    const id = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const half = (arr, scale) => Array.from({ length: Math.ceil(track.n / 2) }, (_, i) => (arr === 'midi' ? (track.voiced[2 * i] ? Math.round(track.midi[2 * i] * 100) : 0) : Math.round(track.e[2 * i] * scale) / scale));
    const take = {
      situation: s.id,
      title: s.title,
      createdAt: new Date().toISOString(),
      source,
      fileName: blobOrFile.name ?? '',
      sampleRate: RATE,
      durationS: Math.round((x.length / RATE) * 100) / 100,
      offsetS: offset,
      octave,
      sync: source === 'record' && sync === 'pitch' ? 'recorded' : sync,
      auto: { offsetS: offset, octave, fit: Math.round(fit * 1000) / 1000, sync },
      mpm: P.mpm,
      msm: P.msm,
      mpmEdited: P.mpm !== mpmOf(s),
      notes: P.notes.map((n) => ({ id: n.id, pitch: n.pitch, vel: n.vel, on: Math.round(n.on * 1e4) / 10, end: Math.round(n.end * 1e4) / 10, line: n.line })),
      pedal: P.pedal.map(([t, v]) => [Math.round(t * 1e4) / 10, v]),
      frameMs: 10,
      f0Cents: half('midi'),
      energyDb: half('e', 1),
      remark: '',
    };
    take.measures = measure(track, offset, octave, P);
    audioOf.set(id, x);
    trackOf.set(id, track);
    if (db && assets) {
      say('Saving the take…');
      const blob = new Blob([JSON.stringify({ format: 'pcm_s16le', sampleRate: RATE, channels: 1, length: x.length, data: toBase64(x) })], { type: 'application/json' });
      const up = await assets.upload(blob, { type: 'application/json' });
      take.audio = up.id;
      await db.doc(`takes/${id}`).set(take);
      takes.set(id, { ...take, id });
      say(sync === 'clicks' ? 'Saved, placed exactly by the count-in.' : `Saved. No count-in in the recording: placed by its pitch${fit < 0.25 ? ', only roughly: check the start' : ''}, so its timing against the piano is an estimate.`);
    } else {
      takes.set(id, { ...take, id, local: true });
      say('Kept while the page is open (it cannot be saved in this view).');
    }
    if (cur.id === s.id) await show(id);
    renderList();
  } catch (e) {
    say(e?.code === 'quota_or_state' || e?.code === 'quota_exceeded' ? `The store is full: ${e.message}` : `The recording could not be added: ${e?.message ?? e}`);
  }
}

async function loadTake(id) {
  if (trackOf.has(id)) return { x: audioOf.get(id), track: trackOf.get(id) };
  const t = takes.get(id);
  const r = await fetch(`/_blob/${t.audio}`);
  if (!r.ok) throw new Error(`the recording is missing (${r.status})`);
  const x = fromBase64((await r.json()).data);
  const track = await analyse(x);
  audioOf.set(id, x);
  trackOf.set(id, track);
  return { x, track };
}

async function show(id) {
  shownId = id;
  const t = id ? takes.get(id) : null;
  if (!t) {
    you = null;
  } else {
    try {
      const { x, track } = await loadTake(id);
      if (shownId !== id) return;
      you = { take: t, x, track, offset: t.offsetS, octave: t.octave };
    } catch (e) {
      you = null;
      $('takeStatus').textContent = `That take cannot be shown: ${e.message}`;
    }
  }
  $('lYou').disabled = !you;
  if (!you) $('lYou').checked = false;
  renderTakes();
  drawRoll();
  drawTransitions();
}

// ---------- the lists ----------

function renderList() {
  const counts = {};
  for (const t of takes.values()) counts[t.situation] = (counts[t.situation] ?? 0) + 1;
  $('list').innerHTML = GROUPS.map(
    (g) =>
      `<h3>${esc(g)}</h3>` +
      SITUATIONS.filter((s) => s.group === g)
        .map((s) => `<a href="#${s.id}"${cur && s.id === cur.id ? ' aria-current="page"' : ''}>${esc(s.title)}<span${counts[s.id] ? ' class="has"' : ''}>${counts[s.id] ? `${counts[s.id]} take${counts[s.id] > 1 ? 's' : ''}` : ''}</span></a>`)
        .join(''),
  ).join('');
}

const OCTAVES = [-36, -24, -12, 0, 12];
let confirmDelete = null;

function renderTakes() {
  const list = $('takes');
  if (list.contains(document.activeElement) && document.activeElement.matches('input')) return;
  const here = takesHere();
  if (shownId && !takes.has(shownId)) shownId = null;
  list.innerHTML = here
    .map((t) => {
      const when = new Date(t.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
      return `<li class="take${t.id === shownId ? ' on' : ''}" data-id="${esc(t.id)}">
        <div class="head"><b>${esc(when)}</b><span>${esc(t.fileName || (t.source === 'record' ? 'recorded here' : 'recording'))} · ${esc(t.durationS)} s${t.sync === 'clicks' ? ' · placed by the count-in' : t.sync === 'hand' ? ' · placed by hand' : t.sync === 'recorded' ? ' · recorded here' : ' · placed by pitch'}${t.mpmEdited ? ' · to an edited MPM' : ''}${t.local ? ' · not saved' : ''}</span></div>
        <div class="row">
          <button data-act="show">${t.id === shownId ? 'Shown' : 'Show'}</button>
          <label>Starts at <input type="number" step="0.005" data-f="offsetS" value="${esc(t.offsetS)}" aria-label="Where the situation starts in the recording, in seconds"> s</label>
          <label>Octaves <select data-f="octave">${OCTAVES.map((o) => `<option value="${o}"${o === t.octave ? ' selected' : ''}>${o > 0 ? '+' : ''}${o / 12}</option>`).join('')}</select></label>
          <button data-act="again">Place again</button>
          ${downloads ? '<button data-act="zip">Download</button>' : ''}
          <button data-act="del">${confirmDelete === t.id ? 'Delete for good' : 'Delete'}</button>
        </div>
        <div class="row"><input type="text" data-f="remark" placeholder="A remark on this take" value="${esc(t.remark ?? '')}" aria-label="Remark"></div>
      </li>`;
    })
    .join('');
}

$('takes').addEventListener('click', async (ev) => {
  const btn = ev.target.closest('button');
  if (!btn) return;
  const id = btn.closest('li').dataset.id;
  const t = takes.get(id);
  const act = btn.dataset.act;
  if (act === 'show') await show(id === shownId ? null : id);
  if (act === 'again') {
    const { track } = await loadTake(id);
    const a = align(track, perf);
    patch(id, { offsetS: a.offset, octave: a.octave, sync: a.sync, measures: measure(track, a.offset, a.octave, perf) });
    if (id === shownId) Object.assign(you, { offset: a.offset, octave: a.octave });
    renderTakes();
    drawRoll();
    drawTransitions();
  }
  if (act === 'zip') {
    try {
      const { x } = await loadTake(id);
      const { f0Cents, energyDb, ...meta } = t;
      const data = zip([
        { name: 'take.wav', data: wavOf(x) },
        { name: `${t.situation}.mpm`, data: t.mpm },
        { name: `${t.situation}.msm`, data: t.msm },
        { name: 'take.json', data: JSON.stringify({ ...meta, f0Cents, energyDb }, null, 1) },
      ]);
      await downloads.save({ filename: `${t.situation}-${t.createdAt.slice(0, 16).replace(/[:T]/g, '-')}.zip`, data });
    } catch (e) {
      if (e?.code !== 'declined') $('takeStatus').textContent = `Not downloaded: ${e?.message ?? e}`;
    }
  }
  if (act === 'del') {
    if (confirmDelete !== id) {
      confirmDelete = id;
      renderTakes();
      setTimeout(() => {
        if (confirmDelete === id) {
          confirmDelete = null;
          renderTakes();
        }
      }, 4000);
      return;
    }
    confirmDelete = null;
    try {
      if (db && !t.local) {
        await db.doc(`takes/${id}`).delete();
        if (t.audio) await assets.delete(t.audio).catch(() => null);
      }
      takes.delete(id);
      if (shownId === id) await show(null);
      renderTakes();
      renderList();
    } catch (e) {
      $('takeStatus').textContent = `Not deleted: ${e?.message ?? e}`;
    }
  }
});

$('takes').addEventListener('change', (ev) => {
  const el = ev.target;
  const id = el.closest('li')?.dataset.id;
  if (!id || !el.dataset.f) return;
  const f = el.dataset.f;
  const value = f === 'remark' ? el.value : Number(el.value);
  if (f !== 'remark' && !Number.isFinite(value)) return;
  const fields = { [f]: value };
  if (f === 'offsetS') fields.sync = 'hand';
  if (f !== 'remark' && trackOf.has(id)) {
    const t = { ...takes.get(id), ...fields };
    fields.measures = measure(trackOf.get(id), t.offsetS, t.octave, perf);
  }
  patch(id, fields);
  if (id === shownId && f !== 'remark') {
    you.offset = takes.get(id).offsetS;
    you.octave = takes.get(id).octave;
    drawRoll();
    drawTransitions();
  }
});

// ---------- a situation chosen ----------

async function choose(id) {
  stop();
  const s = SITUATIONS.find((x) => x.id === id) ?? SITUATIONS[0];
  cur = s;
  $('group').textContent = s.group;
  $('title').textContent = s.title;
  $('asks').textContent = s.asks;
  $('now').textContent = s.now;
  const edited = local.get(`mpm:${s.id}`);
  $('mpm').value = edited ?? mpmOf(s);
  $('mpmSay').textContent = edited ? 'An edited MPM, kept in this browser.' : '';
  $('msm').textContent = msmOf(s);
  applyMpm(false);
  renderList();
  const here = takesHere();
  you = null;
  now = null;
  $('lNow').disabled = true;
  await show(here[0]?.id ?? null);
  const v = await voiceNow(s);
  if (cur !== s) return;
  now = v;
  $('lNow').disabled = !now;
  if (!now) $('lNow').checked = false;
  drawRoll();
  drawTransitions();
}

function applyMpm(redraw = true) {
  try {
    perf = perform(cur, $('mpm').value);
    $('perfErr').hidden = true;
  } catch (e) {
    $('perfErr').hidden = false;
    $('perfErr').textContent = `The MPM cannot be performed: ${e.message}`;
    if (!perf) perf = perform(cur, mpmOf(cur));
  }
  if (redraw) {
    if (you) you.take && (you.offset = you.take.offsetS);
    drawRoll();
    drawTransitions();
  }
}

// ---------- controls ----------

$('play').addEventListener('click', () => play());
$('countIn').checked = local.get('countIn') !== '0';
$('countIn').addEventListener('change', () => local.set('countIn', $('countIn').checked ? '1' : '0'));
$('apply').addEventListener('click', () => {
  stop();
  applyMpm();
  const own = $('mpm').value === mpmOf(cur);
  local.set(`mpm:${cur.id}`, own ? null : $('mpm').value);
  $('mpmSay').textContent = own ? '' : 'Applied; kept in this browser.';
});
$('reset').addEventListener('click', () => {
  $('mpm').value = mpmOf(cur);
  local.set(`mpm:${cur.id}`, null);
  applyMpm();
  $('mpmSay').textContent = '';
});
const copy = async (text, what) => {
  try {
    await navigator.clipboard.writeText(text);
    $('mpmSay').textContent = `${what} copied.`;
  } catch {
    $('mpmSay').textContent = `${what} could not be copied here.`;
  }
};
$('copyMpm').addEventListener('click', () => copy(perf.mpm, 'MPM'));
$('copyMsm').addEventListener('click', () => copy(perf.msm, 'MSM'));
$('saveFiles').addEventListener('click', async () => {
  try {
    await downloads.save({ filename: `${cur.id}.zip`, data: zip([{ name: `${cur.id}.mpm`, data: perf.mpm }, { name: `${cur.id}.msm`, data: perf.msm }]) });
  } catch (e) {
    if (e?.code !== 'declined') $('mpmSay').textContent = `Not downloaded: ${e?.message ?? e}`;
  }
});

$('pick').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', () => {
  const f = $('file').files[0];
  if (f) addTake(f, 'upload');
  $('file').value = '';
});
const drop = $('drop');
drop.addEventListener('dragover', (e) => {
  e.preventDefault();
  drop.classList.add('over');
});
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  const f = e.dataTransfer.files[0];
  if (f) addTake(f, 'upload');
});

// recording here, only where the page's frame lets it use the microphone
const micAllowed = (() => {
  try {
    return Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder && document.featurePolicy?.allowsFeature?.('microphone'));
  } catch {
    return false;
  }
})();
if (micAllowed) {
  $('recordBtn').hidden = false;
  $('dropSay').textContent = 'Record with the piano (headphones keep it out of the take), or drop a recording made elsewhere.';
  $('recordBtn').addEventListener('click', async () => {
    if (playing) return stop();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch {
      $('takeStatus').textContent = 'The microphone is not available here: record elsewhere and drop the file.';
      return;
    }
    ctx ??= new AudioContext();
    const rec = new MediaRecorder(stream);
    const chunks = [];
    rec.ondataavailable = (e) => chunks.push(e.data);
    let recAt = 0;
    let startAt = 0;
    rec.onstart = () => (recAt = ctx.currentTime);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      addTake(new Blob(chunks, { type: rec.mimeType }), 'record', startAt - recAt);
    };
    rec.start();
    $('takeStatus').textContent = 'Recording…';
    await play({ record: { started: (t) => (startAt = t), done: () => rec.stop() } });
  });
}

addEventListener('hashchange', () => choose(location.hash.slice(1)));
addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, button')) return;
  if (e.key === ' ') {
    e.preventDefault();
    play();
  }
  const i = SITUATIONS.indexOf(cur);
  if (e.key === 'ArrowRight' && i + 1 < SITUATIONS.length) location.hash = SITUATIONS[i + 1].id;
  if (e.key === 'ArrowLeft' && i > 0) location.hash = SITUATIONS[i - 1].id;
});
const ro = new ResizeObserver(() => perf && drawRoll());
ro.observe($('roll'));

choose(location.hash.slice(1));
connect();

// The page's audio graph: the piano's two parts and the voice, each through its own bus into the
// master and into one room (a small hall, the voice after a short pre-delay), then a limiter.
import { seededRandom } from '../shared/math.ts';

export interface AudioGraph {
  readonly context: AudioContext;
  /** Everything, before the limiter. */
  readonly master: GainNode;
  /** The buses every lane plays into (lane.ts): the piano's piece, its harmonies, the voice. */
  readonly piano: GainNode;
  readonly harmonies: GainNode;
  readonly hum: GainNode;
}

/** The room: reverberation time per band (s), where the bands part (Hz), and its early reflections. */
const ROOM = {
  rt60: { low: 1.6, mid: 1.3, high: 0.6 },
  crossover: { lowMid: 500, midHigh: 4000 },
  /** The diffuse tail starts after the first reflections and swells in over this long (s). */
  tailStart: 0.018,
  tailSwell: 0.045,
  reflections: 14,
  /** The first reflection's time, the spacing of the others and how far each strays (s), and each one's loss. */
  firstReflection: 0.004,
  reflectionSpacing: 0.0042,
  reflectionJitter: 0.0015,
  reflectionDecay: 0.84,
  /** A reflection loses its highest highs: spread over three samples. */
  reflectionSpread: [0.5, 0.35, 0.15],
  /** The early reflections' energy against the tail's. */
  earlyEnergy: 0.35,
  length: 2.6,
} as const;

/** ln(1000), as rounded when the room was tuned: the decay of 60 dB. */
const LN_60DB = 6.9078;

/** How much of each source goes into the room (the wet level against the dry), and the voice's pre-delay. */
const SENDS = { wet: Math.pow(10, -16 / 20) * 3, piano: 1, voice: 1.3, voicePredelay: 0.02 } as const;
const MAX_PREDELAY = 0.1;

/** The limiter on the master: hard, from −3 dB. */
const LIMITER = { threshold: -3, knee: 0, ratio: 20, attack: 0.003, release: 0.15 } as const;

/**
 * The room as an impulse response: a few discrete early reflections, then a diffuse stereo tail
 * whose highs die away sooner than its lows (three bands, each with its own decay).
 */
function roomImpulse(context: AudioContext): AudioBuffer {
  const sr = context.sampleRate;
  const n = Math.floor(ROOM.length * sr);
  const buffer = context.createBuffer(2, n, sr);
  const onePole = (hz: number): number => 1 - Math.exp((-2 * Math.PI * hz) / sr);
  const aLow = onePole(ROOM.crossover.lowMid);
  const aHigh = onePole(ROOM.crossover.midHigh);
  const decay = (rt60: number): number => Math.exp(-LN_60DB / (rt60 * sr));
  const dLow = decay(ROOM.rt60.low);
  const dMid = decay(ROOM.rt60.mid);
  const dHigh = decay(ROOM.rt60.high);
  const start = Math.floor(ROOM.tailStart * sr);
  const swell = ROOM.tailSwell * sr;

  for (let ch = 0; ch < 2; ch++) {
    const random = seededRandom(11 + ch);
    const d = buffer.getChannelData(ch);
    // the tail: noise split into three bands (which sum back to the noise), each decaying at its rate
    let lp1 = 0;
    let lp2 = 0;
    let gLow = 1;
    let gMid = 1;
    let gHigh = 1;
    let energy = 0;
    for (let i = 0; i < n; i++) {
      const x = random.normal(0, 1);
      lp1 += aLow * (x - lp1);
      lp2 += aHigh * (x - lp2);
      const y = lp1 * gLow + (lp2 - lp1) * gMid + (x - lp2) * gHigh;
      gLow *= dLow;
      gMid *= dMid;
      gHigh *= dHigh;
      const k = i - start;
      const envelope = k < 0 ? 0 : k >= swell ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * k) / swell);
      d[i] = y * envelope;
      energy += d[i] * d[i];
    }
    const norm = 1 / Math.sqrt(energy);
    for (let i = 0; i < n; i++) d[i] *= norm;

    // early reflections: sparse, decaying, at slightly different times in each ear
    const taps: [number, number][] = [];
    let tapEnergy = 0;
    for (let r = 0; r < ROOM.reflections; r++) {
      const t =
        ROOM.firstReflection +
        r * ROOM.reflectionSpacing +
        random.uniform(-ROOM.reflectionJitter, ROOM.reflectionJitter);
      const amp = Math.pow(ROOM.reflectionDecay, r) * (random.uniform(0, 1) < 0.5 ? -1 : 1);
      taps.push([Math.floor(t * sr), amp]);
      tapEnergy += amp * amp;
    }
    const tapScale = Math.sqrt(ROOM.earlyEnergy / tapEnergy);
    for (const [at, amp] of taps)
      ROOM.reflectionSpread.forEach((share, s) => {
        if (at + s < n) d[at + s] += amp * tapScale * share;
      });
  }
  return buffer;
}

export function createAudioGraph(): AudioGraph {
  const context = new AudioContext();
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = LIMITER.threshold;
  limiter.knee.value = LIMITER.knee;
  limiter.ratio.value = LIMITER.ratio;
  limiter.attack.value = LIMITER.attack;
  limiter.release.value = LIMITER.release;
  const master = context.createGain();
  master.connect(limiter);
  limiter.connect(context.destination);

  const room = context.createConvolver();
  room.normalize = false;
  room.buffer = roomImpulse(context);
  const wet = context.createGain();
  wet.gain.value = SENDS.wet;
  room.connect(wet);
  wet.connect(master);

  const pianoSend = context.createGain();
  pianoSend.gain.value = SENDS.piano;
  pianoSend.connect(room);
  const piano = context.createGain();
  const harmonies = context.createGain();
  for (const bus of [piano, harmonies]) {
    bus.connect(master);
    bus.connect(pianoSend);
  }

  const hum = context.createGain();
  const humSend = context.createGain();
  const predelay = context.createDelay(MAX_PREDELAY);
  humSend.gain.value = SENDS.voice;
  predelay.delayTime.value = SENDS.voicePredelay;
  hum.connect(master);
  hum.connect(humSend);
  humSend.connect(predelay);
  predelay.connect(room);
  return { context, master, piano, harmonies, hum };
}

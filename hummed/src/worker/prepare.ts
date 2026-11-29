// Preparing a setting, step by step: espressivo performs the voice's MPM, the hummer makes its two
// gestural scores, VocalTractLab their tract states (voice-states.ts); with the piano's parts that is
// a level, which chunks are rendered from. The steps are apart so that workers can share them out,
// and the tools take the same steps.
import { exaggerateMpm, performMsmToData, type PerformanceData } from 'espressivo';
import {
  renderVoice,
  type Calibration,
  type DynamicsRange,
  type HumStyle,
  type Turns,
  type Voice,
  type VoiceInput,
} from '../hummer/index.ts';
import { interp } from '../shared/math.ts';
import type { PianoPart } from '../shared/piano.ts';
import {
  SLOTS_PER_SECOND,
  type LevelData,
  type Plan,
  type PlanBody,
  type Roll,
  type Setting,
  type StartAt,
  type Timings,
} from '../shared/protocol.ts';
import { shapeOf, threshold, type Shape } from '../shared/shape.ts';
import { MS_PER_STATE, PAD_MS, SAMPLE_RATE, STATE_STEP, type Seconds } from '../shared/units.ts';
import type { Reduction } from '../reduction/types.ts';
import type { StatePair } from '../vtl/engine.ts';
import type { ChunkSource } from './chunk.ts';
import { imprecise } from './imprecision.ts';
import { atTempo, voiceFactors, withSubNoteDynamics } from './levels.ts';
import type { Score } from './reductions.ts';

/** The voice's performance, and the same with sub-note dynamics, for the dynamics curve. */
export interface VoicePerformance {
  readonly performance: PerformanceData;
  readonly dynamics: PerformanceData;
}

/** The MPM as the voice performs it: exaggerated as the piano's in timing, its own way otherwise, and as fast. */
export const voiceMpm = (score: Score, shape: Shape): string =>
  atTempo(
    exaggerateMpm(score.mpm, { factors: voiceFactors(shape.pianoExaggeration, shape.voiceExaggeration) }).mpm,
    shape.tempo,
  );

/** The voice's performance of what it follows, struck as inexactly as the piano's. */
export const performNotes = (score: Score, mpm: string, shape: Shape): PerformanceData =>
  imprecise(performMsmToData({ msm: score.msm, mpm }), shape);

/** The same with sub-note dynamics: independent of `performNotes`, so another worker may make it. */
export const performDynamics = (score: Score, mpm: string): PerformanceData =>
  performMsmToData({ msm: score.msm, mpm: withSubNoteDynamics(mpm) });

/** Both of the voice's performances. */
export function performVoice(score: Score, shape: Shape): VoicePerformance {
  const mpm = voiceMpm(score, shape);
  return { performance: performNotes(score, mpm, shape), dynamics: performDynamics(score, mpm) };
}

/** What the hummer reads beside the performance and the reduction, from the reconstruction's own MPM and the data. */
export interface HumData {
  /** The MPM's own range of dynamics, against which the voice reads loudness. */
  readonly range: DynamicsRange;
  /** Where the MPM's dynamics and tempo turn back up: places to breathe. */
  readonly turns: Turns;
  readonly style: HumStyle;
  readonly calibration: Calibration;
}

/** The voice in a shape; the dynamics come performed, or as the curve another worker read of them. */
export function hum(
  performed: Pick<VoiceInput, 'performance' | 'dynamics'>,
  reduction: Reduction,
  data: HumData,
  shape: Shape,
): Voice {
  return renderVoice({
    ...performed,
    reduction,
    ...data,
    approximateness: shape.approximateness,
    threshold: threshold(shape),
  });
}

/** The piano at a setting: its two parts, and where the harmonies roll a chord (reductions.ts). */
export interface Piano {
  readonly piece: PianoPart;
  readonly harmonies: PianoPart;
  readonly rolls: readonly Roll[];
}

/** A prepared setting, as a worker keeps it. */
export interface Level extends ChunkSource {
  readonly setting: Setting;
  readonly plan: PlanBody;
}

export function makeLevel(
  setting: Setting,
  voice: Voice,
  states: StatePair,
  piano: Piano,
  timings: Timings,
): Level {
  const count = states.closed.count;
  const seams = voice.seams.map((ms) => Math.round(ms / MS_PER_STATE)).filter((i) => i > 0 && i < count);
  const shape = shapeOf(setting);
  return {
    setting,
    states,
    weight: voice.weight,
    seams: new Set(seams),
    plan: {
      type: 'plan',
      setting,
      pianoLevel: shape.pianoExaggeration,
      voiceLevel: shape.voiceExaggeration,
      // states i..j sound from i to j−1
      duration: ((count - 1) * STATE_STEP) / SAMPLE_RATE,
      bars: voice.bars,
      clock: { ticks: voice.clock.ticks, ms: voice.clock.ms },
      piece: piano.piece,
      harmonies: piano.harmonies,
      rolls: piano.rolls,
      timings,
      stateCount: count,
      seams,
    },
  };
}

/** A level's plan for a request: where the sound starts, and for a passage alone (`until`) where it ends. */
export function planOf(L: Level, id: number, start: StartAt, until?: StartAt): Plan {
  const seconds = (at: StartAt): Seconds =>
    'tick' in at ? interp(at.tick, L.plan.clock.ticks, L.plan.clock.ms) / 1000 + PAD_MS / 1000 : at.seconds;
  const startSeconds = seconds(start);
  const slot = SAMPLE_RATE / SLOTS_PER_SECOND;
  // the state at or before the start of the slot the start falls in
  const startState = Math.max(
    0,
    Math.min(
      L.plan.stateCount - 1,
      Math.floor((Math.floor(startSeconds * SLOTS_PER_SECOND) * slot) / STATE_STEP),
    ),
  );
  if (!until) return { ...L.plan, id, startSeconds, startState };
  // the state past the end of the slot the end falls in, one after the start at the least
  const endState = Math.max(
    startState + 1,
    Math.min(
      L.plan.stateCount,
      Math.ceil((Math.ceil(seconds(until) * SLOTS_PER_SECOND) * slot) / STATE_STEP),
    ),
  );
  return { ...L.plan, id, startSeconds, startState, endState };
}

/** A copy of a level for another worker, and its buffers to transfer. */
export function copyLevel(L: Level): { readonly data: LevelData; readonly transfer: ArrayBuffer[] } {
  const data = {
    plan: L.plan,
    closed: L.states.closed.tract.slice(),
    glottis: L.states.closed.glottis.slice(),
    open: L.states.open.tract.slice(),
    weight: L.weight.slice(),
  };
  return {
    data,
    transfer: [data.closed.buffer, data.glottis.buffer, data.open.buffer, data.weight.buffer],
  };
}

/** A level from another worker's copy. */
export function levelFrom(data: LevelData): Level {
  const count = data.plan.stateCount;
  return {
    setting: data.plan.setting,
    states: {
      closed: { count, tract: data.closed, glottis: data.glottis },
      open: { count, tract: data.open },
    },
    weight: data.weight,
    seams: new Set(data.plan.seams),
    plan: data.plan,
  };
}

// What the hummer reads beside the notes: the dynamics curve of a performance, the MPM's range of
// dynamics, and where the MPM turns back up.
import {
  DYNAMICS_MAP,
  dynamicsReadingsOf,
  isConstantDynamics,
  type Dynamics,
  type MpmRecord,
  type MsmRecord,
} from 'espressivo';
import { DocumentError, performanceOf } from '../shared/documents.ts';
import { volumeOf } from '../shared/performance.ts';
import { temposOf } from '../shared/tempo.ts';
import type { Seconds, Ticks } from '../shared/units.ts';

/** The dynamics over performed time. */
export interface DynamicsCurve {
  readonly times: readonly Seconds[];
  readonly values: readonly number[];
}

/** The volume espressivo starts from where the MPM has not spoken yet. */
const DEFAULT_VOLUME = 100;

/**
 * The dynamics of a score performed with sub-note dynamics: its volume without the points at the
 * default, but for one at the very beginning, and of points at one time the last. A DocumentError
 * where it was performed without.
 */
export function readDynamics(performed: MsmRecord): DynamicsCurve {
  const volume = volumeOf(performed);
  if (volume.length === 0) throw new DocumentError('the performance has no sub-note dynamics');
  const said = volume
    .map(({ ms, value }) => ({ at: ms / 1000, value }))
    .filter(({ at, value }) => value !== DEFAULT_VOLUME || at === 0);
  const points = said.filter(({ at }, i) => at !== said.at(i + 1)?.at);
  return { times: points.map(({ at }) => at), values: points.map(({ value }) => value) };
}

function dynamicsOf(mpm: MpmRecord): Dynamics[] {
  const { global } = performanceOf(mpm);
  const map = global.maps.get(DYNAMICS_MAP);
  return map ? dynamicsReadingsOf(map, global, global).filter((dynamics) => dynamics !== null) : [];
}

/** One instruction of a map: from its value to the one it moves to, the same where it stays. */
interface Step {
  readonly date: Ticks;
  readonly from: number;
  readonly to: number;
}

const dynamicsSteps = (mpm: MpmRecord): Step[] =>
  dynamicsOf(mpm).map(({ startDate, volume, transitionTo }) => ({
    date: startDate,
    from: volume,
    to: transitionTo,
  }));

const tempoSteps = (mpm: MpmRecord): Step[] =>
  temposOf(mpm).map((tempo) => ({
    date: tempo.startDate,
    from: tempo.bpm,
    to: tempo.kind === 'transitioning' ? tempo.transitionTo : tempo.bpm,
  }));

/**
 * The middle of an MPM's dynamics: the 10th and the 90th percentile of the levels its instructions
 * begin and arrive at, one that holds a level counted once.
 */
export interface DynamicsRange {
  readonly low: number;
  readonly high: number;
}

/** A DocumentError where the MPM has no dynamics. */
export function dynamicsRange(mpm: MpmRecord): DynamicsRange {
  const levels = dynamicsOf(mpm)
    .flatMap((dynamics) =>
      isConstantDynamics(dynamics) ? [dynamics.volume] : [dynamics.volume, dynamics.transitionTo],
    )
    .toSorted((a, b) => a - b);
  if (levels.length === 0) throw new DocumentError('the MPM has no dynamics');
  const at = (q: number): number => levels[Math.round(q * (levels.length - 1))];
  return { low: at(0.1), high: at(0.9) };
}

/** Where the MPM's dynamics and its tempo turn back up after falling. */
export interface Turns {
  readonly dynamics: readonly Ticks[];
  readonly tempo: readonly Ticks[];
}

/** Where a map rises, or starts higher, after an instruction that fell. */
const valleys = (steps: readonly Step[]): Ticks[] =>
  steps.slice(1).flatMap((step, i) => {
    const before = steps[i];
    const fell = before.to < before.from;
    return fell && (step.from > before.to || step.to > step.from) ? [step.date] : [];
  });

/**
 * Where the MPM turns back up: a diminuendo or a ritardando giving way to a phrase that grows or
 * moves on again. Exaggerating an MPM moves none of these places.
 */
export const turningPoints = (mpm: MpmRecord): Turns => ({
  dynamics: valleys(dynamicsSteps(mpm)),
  tempo: valleys(tempoSteps(mpm)),
});

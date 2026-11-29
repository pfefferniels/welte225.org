// A voice's tract states: VocalTractLab's of each gestural score, with the consonants' articulators
// moved in them (hummer/articulators.ts). The two scores are independent: two workers may each take one.
import { moveArticulators, type ArticulatorMove, type Voice } from '../hummer/index.ts';
import { MS_PER_STATE, SAMPLE_RATE, STATE_STEP } from '../shared/units.ts';
import type { States, VtlEngine } from '../vtl/engine.ts';

/** How many tract states VocalTractLab is given room for. */
export const maxStatesOf = (voice: Pick<Voice, 'endMs'>): number =>
  Math.ceil(((voice.endMs / 1000) * SAMPLE_RATE) / STATE_STEP) + 10;

/** One score's states, the articulators moved. */
export function scoreStates(
  engine: VtlEngine,
  score: string,
  maxStates: number,
  moves: readonly ArticulatorMove[],
): States {
  const states = engine.states(score, maxStates);
  moveArticulators(states.tract, states.count, engine.constants.tractParams, MS_PER_STATE, moves);
  return states;
}

export function voiceStates(
  engine: VtlEngine,
  voice: Voice,
  maxStates: number,
): { readonly closed: States; readonly open: States } {
  return {
    closed: scoreStates(engine, voice.closedScore, maxStates, voice.moves),
    open: scoreStates(engine, voice.openScore, maxStates, voice.moves),
  };
}

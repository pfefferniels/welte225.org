// A rendering's chunks: ranges of tract states cut where the voice is silent, in the order they are
// needed. The pool and the planning worker (which renders the first unasked) both work it out from the plan.
import type { Plan } from './protocol.ts';
import { SPECTROGRAM } from './spectrogram.ts';
import { SAMPLE_RATE, STATE_STEP } from './units.ts';

/** A range of tract states. */
export type Chunk = readonly [from: number, to: number];

/** Chunks shorter than this (1.5 s) are joined to the one before: each costs a little settling. */
const MIN_CHUNK_STATES = Math.round((1.5 * SAMPLE_RATE) / STATE_STEP);

/**
 * The chunks of a rendering in the order they are needed: from the start to the end, then from the
 * beginning up to the start, the start splitting the chunk it falls in. A plan with an end (a
 * passage alone) is one chunk, from its start to its end.
 */
export function chunkOrder(plan: Pick<Plan, 'stateCount' | 'seams' | 'startState' | 'endState'>): Chunk[] {
  if (plan.endState !== undefined) {
    const first = Math.max(0, Math.min(plan.stateCount - 1, plan.startState));
    return [[first, Math.max(first + 1, Math.min(plan.stateCount, plan.endState))]];
  }
  const cuts = [0];
  for (const seam of [...plan.seams].sort((a, b) => a - b)) {
    const last = cuts[cuts.length - 1] ?? 0;
    if (seam - last >= MIN_CHUNK_STATES && plan.stateCount - seam >= MIN_CHUNK_STATES) cuts.push(seam);
  }
  cuts.push(plan.stateCount);
  const chunks: Chunk[] = cuts.slice(1).map((to, i) => [cuts[i] ?? 0, to]);
  const start = Math.max(0, Math.min(plan.stateCount - 1, plan.startState));
  const k = chunks.findIndex(([from, to]) => from <= start && start < to);
  const [from, to] = chunks[k] ?? [0, plan.stateCount];
  if (start === from) return [...chunks.slice(k), ...chunks.slice(0, k)];
  return [[start, to], ...chunks.slice(k + 1), ...chunks.slice(0, k), [from, start]];
}

/** The spectrogram columns a chunk is sent with, [first, end): those whose centres fall in its samples. */
export function chunkColumns([from, to]: Chunk, stateCount: number): readonly [first: number, end: number] {
  const { hop } = SPECTROGRAM;
  const last = Math.min(to * STATE_STEP, (stateCount - 1) * STATE_STEP);
  return [Math.ceil((from * STATE_STEP) / hop), Math.ceil(last / hop)];
}

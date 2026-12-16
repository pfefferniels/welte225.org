// Where a passage lies in a rendering, and how it sounds on a lane of its own (playback/lane.ts):
// faded in up to its first tick and out at its end.
import type { AudioGraph } from '../playback/audio-graph.ts';
import { Weight } from '../playback/blend.ts';
import { Lane } from '../playback/lane.ts';
import type { PianoOutput } from '../playback/outputs.ts';
import type { Rendering } from '../playback/rendering.ts';
import { clip } from '../shared/math.ts';
import type { Mix } from '../shared/mix.ts';
import type { Seconds, Ticks } from '../shared/units.ts';

/**
 * A passage's sound begins this much of the score before its first tick (some 40 ms at Grünfeld's
 * tempo) and fades in up to it, so that what is struck on that tick is struck whole.
 */
export const LEAD: Ticks = 30;
/** The fade out up to a passage's end, so that nothing struck at the next tick is heard. */
export const FADE_OUT: Seconds = 0.12;
/** The fade in of a passage that goes on after waiting for its sound. */
const RESUME_FADE: Seconds = 0.02;
/** How much of a rendering has to be there before it plays. */
const FIRST_SOUND: Seconds = 0.4;
/** How much faster than real time a rendering has to come to play while the rest of it comes. */
const PACE = 1.15;

/** A passage in a rendering's time: where its sound begins, its first tick, and its end. */
export interface Stretch {
  readonly begin: Seconds;
  readonly from: Seconds;
  readonly to: Seconds;
}

/** A passage placed through a rendering's clock. */
export function stretchOf(rendering: Pick<Rendering, 'toSeconds'>, from: Ticks, to: Ticks): Stretch {
  const first = rendering.toSeconds(from);
  return {
    begin: Math.min(first, rendering.toSeconds(from - LEAD)),
    from: first,
    to: Math.max(first, rendering.toSeconds(to)),
  };
}

/**
 * The lane a passage plays on: it begins at context time `at` with the rendering's time `from`
 * (the passage's beginning, or where it goes on after waiting), fades in up to the first tick and
 * out at the end.
 */
export function laneOf(
  graph: AudioGraph,
  rendering: Rendering,
  stretch: Stretch,
  mix: Mix,
  piano: PianoOutput,
  at: number,
  from: Seconds = stretch.begin,
): Lane {
  // Rounding in `at - origin` can put the lane's beginning a hair before `from`, in the 10 ms slot
  // before the rendering's first; that slot never comes, and the passage would wait for it forever.
  let origin = at - from;
  while (at - origin < from) origin -= Math.abs(origin) * Number.EPSILON + Number.MIN_VALUE;
  // up to the first tick as the lane has it, that rounding with it: there it is whole
  const fadeIn = from < stretch.from ? origin + stretch.from - at : from > stretch.begin ? RESUME_FADE : 0;
  const lane = new Lane(
    graph,
    rendering,
    { origin, begin: at },
    fadeIn > 0 ? Weight.fadingIn(at, fadeIn) : new Weight(at, 1),
    mix,
    piano,
  );
  const fadeOut = clip((stretch.to - from) / 2, 0.005, FADE_OUT);
  lane.fadeOut(lane.at(stretch.to) - fadeOut, fadeOut);
  return lane;
}

/**
 * Whether a rendering can play from `t` to `to` now: all of it has come, or its first sound has and
 * the rest comes fast enough; one that comes more slowly than it plays has to be as far ahead as it
 * will fall behind.
 */
export function canPlay(rendering: Rendering, t: Seconds, to: Seconds): boolean {
  if (rendering.done || rendering.rendered(t, to)) return true;
  // what has come is counted in tenths of a second, which add up to a hair less than they are
  const there = Math.min(to - t, rendering.aheadOf(t) + 1e-6);
  return there >= FIRST_SOUND && there >= (to - t) * (1 - Math.min(1, rendering.speed() / PACE));
}

/**
 * The context time of what is heard now: the output's timestamp carried on by the page's clock, so
 * that the playhead moves evenly with the sound; the context's time where the browser has none.
 */
export function heardTime(context: AudioContext): number {
  const { contextTime, performanceTime } = context.getOutputTimestamp();
  if (!contextTime || !performanceTime) return context.currentTime;
  return Math.min(context.currentTime, contextTime + (performance.now() - performanceTime) / 1000);
}

// Every source the page plays has its place in context time. One whose place has passed, or is too
// close to be sure of, starts a little later and as much further into its sound: what is heard stays
// where its timeline puts it, and only the beginning that was missed is lost.
import type { Seconds } from '../shared/units.ts';

/** The audio thread renders 128 frames at a time. */
const QUANTUM = 128;
/** The page's reading of the context's time can be a quantum behind: sources start three quanta ahead at the earliest. */
const MARGIN_QUANTA = 3;

/** Where a source is started: when, how far into its sound, and how late that is against its place. */
export interface Start {
  readonly when: number;
  readonly offset: Seconds;
  readonly late: Seconds;
}

/**
 * Where to start a sound placed `offset` into it at context time `when`, the context being at `now`:
 * there, if that is at least `margin` ahead; else at `now + margin`, as much further into the sound
 * (at `rate` of its own time a second).
 */
export function startPlace(when: number, offset: Seconds, now: number, margin: Seconds, rate = 1): Start {
  const earliest = now + margin;
  if (when >= earliest) return { when, offset, late: 0 };
  return { when: earliest, offset: offset + (earliest - when) * rate, late: earliest - when };
}

/** How far ahead a context's sources start at the earliest; none offline, where nothing plays until all is scheduled. */
export const marginOf = (context: BaseAudioContext): Seconds =>
  'startRendering' in context ? 0 : (MARGIN_QUANTA * QUANTUM) / context.sampleRate;

/**
 * Start a source at its place: its sound's `offset` at context time `when` (a negative offset: its
 * first sample that much later), or later as far into it. Returns how late it started.
 */
export function startOn(source: AudioBufferSourceNode, when: number, offset: Seconds): Seconds {
  const rate = source.playbackRate.value;
  const first = offset < 0 ? { when: when - offset / rate, offset: 0 } : { when, offset };
  const start = startPlace(
    first.when,
    first.offset,
    source.context.currentTime,
    marginOf(source.context),
    rate,
  );
  source.start(start.when, start.offset);
  return start.late;
}

/** Of the sources kept for stopping, at most this many: beyond it the oldest, long over, are let go. */
const MOST_SOURCES = 400;
const KEPT_SOURCES = 300;

export const recentOf = <T>(sources: T[]): T[] =>
  sources.length > MOST_SOURCES ? sources.slice(-KEPT_SOURCES) : sources;

/** Stop sources, at once or at a context time; one not started or already stopped is let be. */
export function stopAll(sources: Iterable<AudioScheduledSourceNode>, at?: number): void {
  for (const source of sources) {
    try {
      source.stop(at);
    } catch {
      // not started, or already stopped
    }
  }
}

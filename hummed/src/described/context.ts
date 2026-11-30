// How much of the music around a passage is played and shown with it: the note or chord before it,
// to hear it against, and the one after, to hear where it leads. A chord is every note on one date.
import type { Ticks } from '../shared/units.ts';

/**
 * The stretch of the score to play for a passage (`to` exclusive), given every date a note begins
 * on, ascending: from the chord before its first to the chord after its last, both inclusive; at the
 * piece's ends, from its first or to its last. Of a passage without notes, the chords around where
 * it begins.
 */
export function contextOf(
  dates: readonly Ticks[],
  passage: { readonly from: Ticks; readonly to: Ticks },
): { from: Ticks; to: Ticks } {
  const inside = dates.filter((date) => date >= passage.from && date < passage.to);
  const first = inside.at(0) ?? passage.from;
  const last = inside.at(-1) ?? passage.from;
  return {
    from: dates.findLast((date) => date < first) ?? first,
    to: dates.find((date) => date > last) ?? last,
  };
}

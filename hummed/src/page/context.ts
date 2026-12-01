// How much of the music around a passage is played and shown with it: the passage alone, or with
// the note or chord after it, against which it is heard how its notes end. A chord is every note on
// one date.
import type { Ticks } from '../shared/units.ts';

/**
 * The stretch of the score to play for a passage, given every date a note begins on, ascending: the
 * first and the last chord played, both inclusive. They are its own first and last, or with
 * `following` the chord after its last (at the piece's end, its last). Of a passage without notes,
 * the chord sounding where it begins.
 */
export function contextOf(
  dates: readonly Ticks[],
  passage: { readonly from: Ticks; readonly to: Ticks },
  following: boolean,
): { from: Ticks; to: Ticks } {
  const inside = dates.filter((date) => date >= passage.from && date < passage.to);
  const sounding = dates.findLast((date) => date <= passage.from) ?? dates.at(0) ?? passage.from;
  const first = inside.at(0) ?? sounding;
  const last = inside.at(-1) ?? sounding;
  return { from: first, to: following ? (dates.find((date) => date > last) ?? last) : last };
}

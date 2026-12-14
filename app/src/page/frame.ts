// Where the roll is framed at a stop of the fader: so that the places its text is about are in
// view. Those are a correction's shifts, or every note for a mapping; in the roll text, at Base Text,
// Emulation and the versions alike, the whole roll, framed once for all of them as the thumb comes
// into the roll text and kept as it goes on in it (`frameKeyOf`). Where they fit at the reader's own
// zoom, the roll keeps that zoom and scrolls to them only where they are not in view; where they do
// not, it zooms out until they all are, and once at a stop whose places fit again, back to the
// reader's own zoom (roll.ts, `frame`).
import type { Ms } from '../shared/units.ts';
import type { Base } from './base.ts';
import { STEPS, STOPS, type Shows } from './fader.ts';
import type { Reach } from './reach.ts';

/** How far, in pixels, the places keep from either edge of the view. */
export const EDGE = 48;

/** What the stops of the roll text show: the roll as read, as each take emulates it, and its versions. */
const ROLL_TEXT: ReadonlySet<Shows['the']> = new Set(['base', 'emulated', 'version']);

/**
 * What the stop `stop` is framed for: the stops of the roll text all for one frame, the whole roll,
 * which is framed as the thumb comes into the roll text and not again until it leaves; any other
 * stop for its own places.
 */
export const frameKeyOf = (stop: number): string =>
  ROLL_TEXT.has(STOPS[stop].shows.the) ? 'roll text' : String(stop);

/**
 * The places a stop's text is about, on the page's clock: in the roll text the whole roll, from its
 * first note to the end of its last; none for a stop whose text is about the ideas, each at its own;
 * null until what they are found in is there.
 */
export function placesAt(shows: Shows, base: Base | null): Reach[] | null {
  const notesOf = (of: readonly { readonly gave: { readonly ms: Ms; readonly msEnd: Ms } }[]): Reach[] =>
    of.map(({ gave }) => ({ from: gave.ms, to: gave.msEnd }));
  switch (shows.the) {
    case 'corrected': {
      if (!base) return null;
      const step = base.corrected.steps.at(STEPS.findIndex(({ step: id }) => id === shows.step));
      if (!step) return [];
      // a mapping reaches every note
      if (step.mappings.length > 0) return notesOf(base.readings.notes);
      return step.shifts.flatMap(({ notes }) =>
        notes.map(({ sounded }) => ({ from: sounded.ms, to: sounded.msEnd })),
      );
    }
    case 'base':
    case 'emulated':
    case 'version': {
      if (!base) return null;
      const notes = notesOf(base.readings.notes);
      return notes.length === 0
        ? []
        : [
            {
              from: Math.min(...notes.map(({ from }) => from)),
              to: Math.max(...notes.map(({ to }) => to)),
            },
          ];
    }
    default:
      return [];
  }
}

/** How the roll is framed: its scale, in pixels per ms, and the moment at the middle of the view. */
export interface Frame {
  readonly ppt: number;
  readonly middle: Ms;
}

/**
 * The frame that shows `places` in a view `view` pixels wide, from `home`, the reader's own: as it is
 * where they are all in view, at least `EDGE` from either edge; at its scale about their middle where
 * they fit at it; else zoomed out to fit them, no further than `farthest`.
 */
export function frameOf(places: readonly Reach[], home: Frame, view: number, farthest: number): Frame {
  if (places.length === 0) return home;
  const from = Math.min(...places.map((place) => place.from));
  const to = Math.max(...places.map((place) => place.to));
  const middle = (from + to) / 2;
  const room = Math.max(1, view - 2 * EDGE);
  if ((to - from) * home.ppt > room)
    return { ppt: Math.max(farthest, room / Math.max(1, to - from)), middle };
  const reach = (view / 2 - EDGE) / home.ppt;
  return from >= home.middle - reach && to <= home.middle + reach ? home : { ppt: home.ppt, middle };
}

// Where the roll is framed at a stop of the fader: so that the places its text is about are in
// view. Those are a correction's shifts, or every note for a mapping; at Base Text the notes it takes
// from the other take; at Emulation the notes the takes read otherwise; on the way from one version
// to another, what the version being made changed since the one before it, so that it is seen as it
// is made. Where they fit at the reader's own zoom, the roll keeps that zoom and scrolls to them only
// where they are not in view; where they do not, it zooms out until they all are, and once at a stop
// whose places fit again, back to the reader's own zoom (roll.ts, `frame`).
import type { Ms } from '../shared/units.ts';
import type { Base } from './base.ts';
import { STEPS, type Shows } from './fader.ts';
import type { Reach } from './reach.ts';
import { spanOf, type Timeline } from './versions.ts';

/** How far, in pixels, the places keep from either edge of the view. */
export const EDGE = 48;

/** What the roll is framed for: what a stop shows, or the changes of the version at a place on the line, as they are made. */
export type Framed = Shows | { readonly the: 'changes'; readonly place: number };

/**
 * The places a stop's text is about, on the page's clock, or a version's changes; none for a stop
 * whose text is about no place, as a version's is not, or about the ideas, each at its own; null
 * until what they are found in is there.
 */
export function placesAt(shows: Framed, base: Base | null, timeline: Timeline | null): Reach[] | null {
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
    case 'base': {
      if (!base) return null;
      const { preferred, notes } = base.readings;
      return notesOf(notes.filter((note) => note.base !== preferred || note.velocityFrom !== preferred));
    }
    case 'emulated':
      return base ? notesOf(base.readings.notes.filter(({ differs }) => differs.length > 0)) : null;
    case 'changes':
      return timeline ? (timeline.versions.at(shows.place)?.changes.map(spanOf) ?? []) : null;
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

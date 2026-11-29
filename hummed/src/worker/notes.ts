// The score's notes as espressivo performs an MPM, at no setting, for a page that draws them. The
// MPM's ornaments are not expanded, so that every note performed is one of the score's, by its id.
import { performMsmToData } from 'espressivo';
import { readPerformance, repair } from '../hummer/performance.ts';
import type { PerformedNote } from '../shared/protocol.ts';
import type { Score } from './reductions.ts';

/** The score's notes as performed, each by its xml:id, in the score's order. */
export function performedNotes(score: Score): (readonly [id: string, note: PerformedNote])[] {
  const { notes } = readPerformance(performMsmToData(score, { expandOrnaments: false }));
  // strongly exaggerated, a rolled chord's note can come out with impossible times, or below velocity 1
  repair(notes);
  return notes.map((n) => [n.id, { on: n.onMs, off: n.endMs, velocity: Math.max(1, n.velocity) }]);
}

// The score's notes as espressivo performs an MPM, at no setting, for a page that draws them.
import type { Score } from '../shared/documents.ts';
import { performScore, readPerformance, repaired } from '../shared/performance.ts';
import type { PerformedNote } from '../shared/protocol.ts';

/** The score's notes as performed, each by its `xml:id`, in the score's order, no ornament expanded. */
export const performedNotes = (score: Score): (readonly [id: string, note: PerformedNote])[] =>
  repaired(readPerformance(performScore(score, { expandOrnaments: false })).notes).map(
    ({ id, onMs, endMs, velocity }) => [id, { on: onMs, off: endMs, velocity: Math.max(1, velocity) }],
  );

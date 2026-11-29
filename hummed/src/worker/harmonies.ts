// A harmonic reduction (MEI) as a score: espressivo converts it, reporting its grace notes beside it,
// and they are put back here, a thirty-second each, the last just before the note they lead to.
import { convertMeiToMsm, Msm, type Element } from 'espressivo';
import { QUARTER, type Ticks } from '../shared/units.ts';
import { notesOf, type ScoreNote } from './msm.ts';

/** How long a grace note put back lasts: a thirty-second. */
const GRACE: Ticks = 90;

/** Whether a note is a grace note as put back here: no longer than one, and off the quarter's pulse. */
export const isGrace = (n: Pick<ScoreNote, 'date' | 'duration'>): boolean =>
  n.duration <= GRACE && n.date % QUARTER !== 0;

class HarmoniesError extends Error {
  override name = 'HarmoniesError';
}

/** The note with an `xml:id`, and the part it is in. */
function findNote(msm: Msm, id: string): { readonly part: Element; readonly date: Ticks } {
  for (const part of msm.getPartsArray()) {
    const note = notesOf(part).find((n) => n.id === id);
    if (note) return { part, date: note.date };
  }
  throw new HarmoniesError(`a grace note leads to ${id}, which the score does not have`);
}

/** A reduction as a score, grace notes and all, to perform as the piece is performed. */
export function harmoniesScore(mei: string): string {
  const movement = convertMeiToMsm(mei).at(0);
  if (!movement) throw new HarmoniesError('the harmonies have no movement');
  if (movement.graces.length === 0) return movement.msm;
  const msm = new Msm(movement.msm);
  for (const group of movement.graces) {
    if (group.principal === null)
      throw new HarmoniesError(`a grace note (${group.notes.at(0)?.id ?? '?'}) leads to no note`);
    const { part, date } = findNote(msm, group.principal);
    const slots = Math.max(...group.notes.map((note) => note.slot)) + 1;
    for (const note of group.notes)
      msm.addNote(part, {
        date: date - GRACE * (slots - note.slot),
        duration: GRACE,
        midiPitch: note.pitch,
        ...(note.id !== null && { id: note.id }),
      });
  }
  return msm.toXML();
}

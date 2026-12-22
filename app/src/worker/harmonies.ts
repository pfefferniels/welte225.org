// A harmonic reduction (MEI) as a score, its grace notes put back where espressivo leaves them out.
import { convertMei, groupBy, Mei, type ConvertedMovement, type MsmRecord } from 'espressivo';
import { entryOf, notesOf, scoreNotes, withScoreEntries, type Strike } from '../shared/score.ts';
import { QUARTER, type Ticks } from '../shared/units.ts';

/** How long a grace note put back lasts: a thirty-second. */
const GRACE: Ticks = 90;

/** Whether a note is a grace note as put back here: no longer than one, and off the quarter's pulse. */
export const isGrace = (note: Pick<Strike, 'date' | 'duration'>): boolean =>
  note.duration <= GRACE && note.date % QUARTER !== 0;

class HarmoniesError extends Error {
  override name = 'HarmoniesError';
}

type GraceGroup = ConvertedMovement['graces'][number];

/** The notes of a group, one after another, the last ending where the note they lead to begins. */
function placed(group: GraceGroup, principal: Ticks): Strike[] {
  const slots = Math.max(...group.notes.map((note) => note.slot)) + 1;
  return group.notes.map(({ id, slot, pitch }) => ({
    id: id ?? '',
    date: principal - GRACE * (slots - slot),
    duration: GRACE,
    pitch,
  }));
}

/** The score with the grace notes in the parts of the notes they lead to, which must all be in it. */
function withGraces(msm: MsmRecord, groups: readonly GraceGroup[]): MsmRecord {
  const written = new Set(scoreNotes(msm).map((note) => note.id));
  const astray = groups.find(({ principal }) => principal === null || !written.has(principal));
  if (astray)
    throw new HarmoniesError(
      astray.principal === null
        ? `a grace note (${astray.notes.at(0)?.id ?? '?'}) leads to no note`
        : `a grace note leads to ${astray.principal}, which the score does not have`,
    );
  const leading = groupBy(groups, ({ principal }) => principal);
  return {
    ...msm,
    parts: msm.parts.map((part) => {
      const graces = notesOf(part).flatMap(({ id, date }) =>
        (leading.get(id) ?? []).flatMap((group) => placed(group, date)),
      );
      return withScoreEntries(part, (entries) => [...entries, ...graces.map(entryOf)]);
    }),
  };
}

/** A reduction as a score, grace notes and all. A HarmoniesError where the MEI has no movement. */
export function harmoniesScore(mei: string): MsmRecord {
  const movement = convertMei(Mei.fromXml(mei)).at(0);
  if (!movement) throw new HarmoniesError('the harmonies have no movement');
  return withGraces(movement.msm.record, movement.graces);
}

// The roll's material, made of the texts the site publishes: the piece as the roll plays it, the
// MPM's rendering laid on the recording's clock, the ideas, each with the notes it is about and
// what it wrote, and what is said of the corrections.
import { instructionsOf, type GoverningInstruction, type Score } from '../shared/documents.ts';
import { temposOf } from '../shared/tempo.ts';
import type { Ms, Ticks } from '../shared/units.ts';
import { contextOf } from './context.ts';
import { correctionsIn } from './layers/corrections.ts';
import { readPiece, type Piece, type WorkFile } from './piece.ts';
import {
  byCall,
  callsOf,
  notesOf,
  placed,
  remarksOf,
  writtenBy,
  type Remark,
  type Written,
} from './remarks.ts';
import { lay, perform, type Laid } from './rendering.ts';
import { spellerOf } from './staff.ts';
import type { Marked, RollData, RollNote } from './types.ts';

/** The score and the MPM, and what goes with them. */
export interface Texts extends Score {
  /** ../mpm/transcription.mei. */
  readonly mei: string;
  /** ../mpm/work.json, parsed. */
  readonly work: unknown;
}

export interface Described {
  readonly piece: Piece;
  readonly laid: Laid;
  readonly roll: RollData;
  readonly marked: readonly Marked[];
  /** What each remark wrote, by the remark's id. */
  readonly written: ReadonlyMap<string, Written>;
  /** The corrections' texts, by the calls they name. */
  readonly corrections: ReadonlyMap<string, Remark>;
}

/**
 * The stretch of the score played for a remark, `to` exclusive: its passage, and for one that wrote
 * articulations the chord after it, against which it is heard how its notes end.
 */
function heardFor(remark: Remark, piece: Piece, following: boolean): { from: Ticks; to: Ticks } {
  const context = contextOf(piece.dates, remark.about, following);
  return { from: context.from, to: piece.dates.find((date) => date > context.to) ?? piece.end };
}

/** Whether a remark wrote articulations into the MPM. */
const articulates = (
  written: Written | undefined,
  instructions: ReadonlyMap<string, GoverningInstruction>,
): boolean => written?.ids.some((id) => instructions.get(id)?.kind === 'articulation') ?? false;

/**
 * A remark with the notes of the roll it is about, and those played around them. An arrow goes from
 * the first note it names to the last, or where the roll does not play one, from or to the passage's
 * own first or last note.
 */
function mark(
  remark: Remark,
  notes: readonly RollNote[],
  byId: ReadonlyMap<string, RollNote>,
  heard: { from: Ticks; to: Ticks } | null,
): Marked {
  const own = notesOf(remark.about, notes);
  const mine = new Set(own);
  const around = heard
    ? notes.filter((note) => note.date >= heard.from && note.date < heard.to && !mine.has(note))
    : [];
  if (remark.about.kind !== 'arrow') return { remark, own, ends: null, heard, around };
  const named = remark.about.notes.map((id) => byId.get(id));
  const first = named.at(0) ?? own.at(0);
  const last = (named.length > 1 ? named.at(-1) : undefined) ?? own.at(-1);
  const ends = first && last && first.date < last.date ? ([first, last] as const) : null;
  return { remark, own, ends, heard, around };
}

export function assemble({ msm, mei, mpm, work }: Texts): Described {
  const piece = readPiece(msm, mei, work as WorkFile);
  const laid = lay(
    perform({ msm, mpm }),
    temposOf(mpm),
    piece.notes.map((note) => ({ id: note.id, date: note.date, ms: note.played.ms })),
    [...piece.dates, ...piece.beats],
    piece.end,
  );
  // a note the rendering lacks is drawn where it was played: it has no shadow
  const notes = piece.notes.map((note): RollNote => ({
    ...note,
    mpm: laid.notes.get(note.id) ?? note.played,
  }));
  const byId = new Map(notes.map((note) => [note.id, note]));
  const total: Ms = Math.max(
    laid.msAt(piece.end),
    ...notes.map((note) => Math.max(note.played.msEnd, note.mpm.msEnd)),
    ...piece.presses.map((press) => press.msEnd),
  );

  const remarked = remarksOf(work, correctionsIn(work));
  const said = remarked.corrections;
  const calls = callsOf(work);
  const ideas = remarked.ideas.map((remark) => placed(remark, calls, piece.dates, piece.end));
  const instructions = instructionsOf(mpm);
  const written = new Map(ideas.map((remark) => [remark.id, writtenBy(remark, calls, instructions)]));
  return {
    piece,
    laid,
    roll: {
      notes,
      graces: piece.graces,
      presses: piece.presses,
      moves: laid.pedals,
      bars: piece.bars,
      signature: piece.signature,
      spelledAt: spellerOf(
        [
          ...notes.map((note) => ({ ...note, ms: note.played.ms })),
          ...piece.graces.map((grace) => ({ ...grace, ms: grace.ms })),
        ],
        piece.signature,
      ),
      msAt: laid.msAt,
      total,
    },
    marked: ideas.map((remark) =>
      mark(
        remark,
        notes,
        byId,
        remark.about.kind === 'piece'
          ? null
          : heardFor(remark, piece, articulates(written.get(remark.id), instructions)),
      ),
    ),
    written,
    corrections: byCall(said),
  };
}

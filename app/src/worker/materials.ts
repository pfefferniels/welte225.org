// What the piano plays and the voice follows at an elaboration (shared/shape.ts), made from the texts
// once and when first needed: the reductions, the piece and its versions struck again, the melody.
import type { MpmRecord, MsmRecord } from 'espressivo';
import type { Reduction } from '../reduction/types.ts';
import type { Score } from '../shared/documents.ts';
import { lazy, memo } from '../shared/memo.ts';
import {
  harmoniesStage,
  MELODY_OCTAVES,
  pieceVersion,
  voiceFollows,
  type PieceVersion,
} from '../shared/shape.ts';
import type { Ticks } from '../shared/units.ts';
import { harmoniesScore } from './harmonies.ts';
import type { PianoScore } from './piano.ts';
import { reductions, sungReduction, voiceScore, type Reduced, type Reductions } from './reductions.ts';
import { gridRepeat, melodyLine, repeatedMpm, written } from './repeats.ts';

/** What the materials are made from: the piece and its MPM, and what goes with them. */
export interface Sources extends Score {
  /** The reductions as written (MEI): in half notes, in quarter notes, the accompaniment. */
  readonly halves: string;
  readonly quarters: string;
  readonly accompaniment: string;
  /** The ids of the piece's top voice (data/melody.json). */
  readonly melody: readonly string[];
}

/**
 * Whether the accompaniment keeps the MPM's pedalling: with instructions brought out, so that a remark
 * on the pedal is heard; not with the MPM as it is, as the voice and the piano were rendered ahead
 * (changing that means rendering them again).
 */
export const PEDALLED = { asItIs: false, broughtOut: true } as const;

/** The grid each version of the piece is struck again on, and whether the melody alone is. */
const GRIDS: Readonly<
  Record<Exclude<PieceVersion, 'piece'>, { readonly unit: Ticks; readonly melody: boolean }>
> = {
  'piece on eighths': { unit: 360, melody: false },
  'piece on sixteenths': { unit: 180, melody: true },
};

export interface Materials {
  readonly reductions: () => Reductions;
  /** A version of the piece: its score and its MPM. */
  readonly piece: (version: PieceVersion) => Score;
  /** What the piano plays from at an elaboration, and where its harmonies roll a chord. */
  readonly pianoScore: (elaboration: number) => {
    readonly score: PianoScore;
    readonly rolls: Reduced['rolls'];
  };
  /** What the voice follows at an elaboration, and what it sings there over the melodic reduction given. */
  readonly voiceScore: (elaboration: number) => Score;
  readonly sung: (elaboration: number, melodic: Reduction) => Reduction;
  /**
   * The same with another MPM (one with an emphasis brought out); what does not depend on the MPM
   * (the reductions' scores, the piece struck again, the melody) is shared.
   */
  readonly withMpm: (mpm: MpmRecord) => Materials;
}

/** The materials, each made when first asked for (converting the MEI and striking again take a while). */
export function materials(sources: Sources): Materials {
  const scores = lazy(() => ({
    halves: harmoniesScore(sources.halves),
    quarters: harmoniesScore(sources.quarters),
    accompaniment: harmoniesScore(sources.accompaniment),
  }));
  const top = new Set(sources.melody);
  const struckAgain = memo((version: Exclude<PieceVersion, 'piece'>): MsmRecord => {
    const { unit, melody } = GRIDS[version];
    return gridRepeat(sources.msm, unit, melody ? (id) => top.has(written(id)) : undefined);
  });
  const melodyOver = memo((bars: Reduction['bars']) => melodyLine(sources.msm, top, bars, MELODY_OCTAVES));
  const withMpm = (mpm: MpmRecord): Materials => {
    // an MPM other than the piece's own is one with instructions brought out
    const pedalled = mpm === sources.mpm ? PEDALLED.asItIs : PEDALLED.broughtOut;
    const reductionsOf = lazy(() => reductions(scores(), mpm, pedalled));
    const piece = memo((version: PieceVersion): Score => {
      if (version === 'piece') return { msm: sources.msm, mpm };
      const msm = struckAgain(version);
      return { msm, mpm: repeatedMpm(mpm, msm) };
    });
    return {
      reductions: reductionsOf,
      piece,
      pianoScore: (elaboration) => {
        const { rolls, ...harmonies } = reductionsOf().reduced(harmoniesStage(elaboration));
        return { score: { piece: piece(pieceVersion(elaboration)), harmonies }, rolls };
      },
      voiceScore: (elaboration) => voiceScore(voiceFollows(elaboration), piece('piece'), reductionsOf),
      sung: (elaboration, melodic) =>
        sungReduction(voiceFollows(elaboration), melodic, reductionsOf, () => melodyOver(melodic.bars)),
      withMpm,
    };
  };
  return withMpm(sources.mpm);
}

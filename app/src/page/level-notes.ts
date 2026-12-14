// A level drawn on the roll (levels.ts): the piano's notes as boxes, and over them the hummed voice
// as its sound (level-voice.ts): as it was heard where that has come, and otherwise guessed. Between
// two levels, notes both play move from one place to the other and the rest fade in or out. Also
// the levels' pedals.
import type { Ms } from '../shared/units.ts';
import { lerp } from './geometry.ts';
import { guessOf } from './level-guess.ts';
import { coverOf, GUESSED, KINDS, type Laid, type Sung } from './level-voice.ts';
import { pair, type Level, type LevelNote, type LevelVoice, type Paired, type Standing } from './levels.ts';
import { AROUND, ELSEWHERE, paintBand, paintBox, paintPedalRows, type Stretch } from './notes.ts';
import type { Sounded } from './rendering.ts';
import type { PedalRows, Sheet } from './sheet.ts';
import type { Signature } from './staff.ts';

/** A note's opacity by how it stands to the chosen idea. */
const STRENGTH: Readonly<Record<Standing, number>> = { own: 1, around: AROUND, beside: ELSEWHERE };

/** The opacity of a level's note or of a note of its voice, 0 to 1. */
export type StrengthOf = (note: LevelNote | LevelVoice) => number;

/** Opacity by standing to the chosen idea; full where none is chosen. */
export const byStanding =
  (standing: ((note: Pick<LevelNote, 'id' | 'date' | 'pitch'>) => Standing) | null): StrengthOf =>
  (note) =>
    standing ? STRENGTH[standing('id' in note ? note : { ...note, id: null })] : 1;

/** Two levels a transition lies between, with the notes they share paired. */
export interface Between {
  readonly left: Level | null;
  readonly right: Level | null;
  readonly notes: Paired<LevelNote>;
}

export const between = (left: Level | null, right: Level | null): Between => ({
  left,
  right,
  notes: pair(left?.notes ?? [], right?.notes ?? []),
});

const mixed = (a: Sounded, b: Sounded, t: number): Sounded => ({
  ms: lerp(a.ms, b.ms, t),
  msEnd: lerp(a.msEnd, b.msEnd, t),
  velocity: lerp(a.velocity, b.velocity, t),
});

/**
 * How much there is of what only the left level plays and of what only the right does; how far
 * shared notes have moved from left to right; how strongly the voice is drawn; and the opacity of
 * the shared notes.
 */
export interface Amounts {
  readonly left: number;
  readonly right: number;
  readonly move: number;
  readonly voiced: number;
  readonly whole: number;
}

/** The voice's sound laid on the levels, and how it is drawn. */
export interface Voicing {
  readonly sounding: readonly Laid[];
  readonly now: number;
  /** Lay the sound only over this stretch of the roll. */
  readonly window?: Stretch | null;
}

/**
 * The levels of a transition: the piano's notes and the hummed voice, each note at the opacity
 * `strength` gives it, with `bands` each key as loud as it goes on after it is struck. With a
 * `voicing`, each laid voice is drawn as its sound on its level, over a guess made from the level's
 * line that gives way to it as it comes in.
 */
export function paintLevels(
  sheet: Sheet,
  levels: Between,
  amounts: Amounts,
  strength: StrengthOf,
  signature: Signature,
  voicing: Voicing | null = null,
  bands = false,
): void {
  paintPiano(sheet, levels, amounts, strength, signature, bands);
  if (voicing) paintSound(sheet, levels, amounts, strength, signature, voicing);
}

/**
 * The piano: what only one level plays, at that level's amount; what both play, once, on its way;
 * with `bands`, a key that goes on louder or softer as its sound does (notes.ts: `paintBand`).
 */
function paintPiano(
  sheet: Sheet,
  { left, right, notes }: Between,
  amounts: Amounts,
  strength: StrengthOf,
  signature: Signature,
  bands: boolean,
): void {
  const { palette } = sheet;
  const drawn: { readonly note: LevelNote; readonly sounded: Sounded; readonly alpha: number }[] = [];
  for (const [level, amount, only] of [
    [left, amounts.left, notes.left],
    [right, amounts.right, notes.right],
  ] as const) {
    if (!level || amount <= 0.01) continue;
    for (const note of only) drawn.push({ note, sounded: note.sounded, alpha: amount * strength(note) });
  }
  if (left && right)
    for (const [a, b] of notes.both)
      drawn.push({
        note: b,
        sounded: mixed(a.sounded, b.sounded, amounts.move),
        alpha: amounts.whole * strength(b),
      });
  for (const { note, sounded, alpha } of drawn) {
    if (alpha <= 0.01) continue;
    const r = sheet.rect(note, sounded);
    const ink = note.harmonies ? palette.piano : palette.note;
    if (!sheet.seen(r.x - 14, r.x + r.w)) continue;
    if (bands && note.loudness) paintBand(sheet, note, sounded, note.loudness, ink, alpha, signature);
    else paintBox(sheet, note, r, ink, alpha, signature);
  }
}

/** The sides of a transition, left then right; a side fading out at nothing is left out. */
function sidesOf(
  { left, right }: Pick<Between, 'left' | 'right'>,
  amounts: Amounts,
): { level: Level; amount: number; side: 0 | 1 }[] {
  return [
    ...(left && amounts.left > 0.01 ? [{ level: left, amount: amounts.left, side: 0 as const }] : []),
    ...(right ? [{ level: right, amount: amounts.right, side: 1 as const }] : []),
  ];
}

/**
 * Each voice laid on a side's level, drawn as its sound, and under them the voice guessed from the
 * level's line; each gives way to those before it (level-voice.ts: `Kind`) as far as they have come.
 * A voice laid on both levels is drawn once, its columns on their way from left to right.
 */
function paintSound(
  sheet: Sheet,
  levels: Between,
  amounts: Amounts,
  strength: StrengthOf,
  signature: Signature,
  { sounding, now, window = null }: Voicing,
): void {
  // each side's voices, what gives way drawn first, under what it gives way to
  const rank = (one: Laid): number => KINDS.indexOf(one.kind);
  const on: [Laid[], Laid[]] = [[], []];
  for (const { level, side } of sidesOf(levels, amounts)) {
    const guess = guessOf(level);
    on[side] = [...sounding.filter((one) => one.level === level), ...(guess ? [guess] : [])].sort(
      (a, b) => rank(b) - rank(a),
    );
  }
  const voiced = Math.min(1, 0.25 + amounts.voiced);
  // over a window the picture is drawn whole; otherwise as strongly as the level's notes are
  const strengthsOf = (sung: Sung): { from: Ms; value: number }[] =>
    window ? [] : sung.level.voice.map((note) => ({ from: note.ms, value: strength(note) }));
  const inkOf = (one: Laid): number => (one.kind === 'heard' ? 1 : GUESSED);
  const amountOf = [amounts.left, amounts.right] as const;
  for (const side of [0, 1] as const) {
    const laid = on[side];
    for (const one of laid) {
      const same = (other: Laid): boolean =>
        other.sung.voice === one.sung.voice && other.at.length === one.at.length;
      // laid on both: drawn with the right side, on its way there
      if (side === 0 && on[1].some(same)) continue;
      const before = side === 1 ? on[0].find(same) : undefined;
      const at = before ? one.at.map((ms, k) => lerp(before.at[k], ms, amounts.move)) : one.at;
      const ink = before ? lerp(inkOf(before), inkOf(one), amounts.move) : inkOf(one);
      const amount = before ? amounts.whole : amountOf[side];
      const there = Math.max(one.sung.there.at(now), before?.sung.there.at(now) ?? 0);
      const under = laid.flatMap((other) => (rank(other) < rank(one) ? (coverOf(other, now) ?? []) : []));
      one.sung.paint(sheet, signature, voiced * amount * ink * there * (window?.alpha ?? 1), {
        strengths: strengthsOf(one.sung),
        at,
        under,
        window,
      });
    }
  }
}

/**
 * The levels' pedals in the roll's pedal rows over `stretch`, each at its level's amount, fading at
 * the stretch's ends as the roll's own do. Returns the highest opacity drawn.
 */
export function paintLevelPedals(
  sheet: Sheet,
  { left, right }: Pick<Between, 'left' | 'right'>,
  amounts: Pick<Amounts, 'left' | 'right'>,
  pedals: PedalRows,
  stretch: Pick<Stretch, 'from' | 'to' | 'alpha'> & { readonly fade?: Stretch['fade'] },
): number {
  let there = 0;
  for (const [level, amount] of [
    [left, amounts.left],
    [right, amounts.right],
  ] as const) {
    const alpha = stretch.alpha * amount;
    if (!level || level.pedals.length === 0 || alpha <= 0.01) continue;
    paintPedalRows(sheet, level.pedals, stretch.to, pedals, {
      ...stretch,
      alpha,
      fade: stretch.fade ?? null,
    });
    there = Math.max(there, alpha);
  }
  return there;
}

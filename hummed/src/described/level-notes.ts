// A level drawn on the roll (levels.ts): the piano's notes as boxes, and over them the hummed voice,
// as its sound where that has come (level-voice.ts) and otherwise as a line. Between two levels,
// notes both play move from one place to the other and the rest fade in or out. Also the levels'
// pedals.
import type { Ms } from '../shared/units.ts';
import { lerp } from './geometry.ts';
import { GUESSED, type Covered, type Laid, type Sung } from './level-voice.ts';
import { pair, type Level, type LevelNote, type LevelVoice, type Paired, type Standing } from './levels.ts';
import { AROUND, ELSEWHERE, paintBox, paintPedalRows, type Stretch } from './notes.ts';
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

/** The voice's line joins the next note when it starts within this of the previous note's end. */
const BREATH = 40;

/** Two levels a transition lies between, with the notes and voice notes they share paired. */
export interface Between {
  readonly left: Level | null;
  readonly right: Level | null;
  readonly notes: Paired<LevelNote>;
  /** For a voice note both levels hum, its counterpart on the other level. */
  readonly sungToo: ReadonlyMap<LevelVoice, LevelVoice>;
}

export function between(left: Level | null, right: Level | null): Between {
  const voice = pair(left?.voice ?? [], right?.voice ?? []);
  return {
    left,
    right,
    notes: pair(left?.notes ?? [], right?.notes ?? []),
    sungToo: new Map(voice.both.flatMap(([a, b]) => [[a, b] as const, [b, a] as const])),
  };
}

const mixed = (a: Sounded, b: Sounded, t: number): Sounded => ({
  ms: lerp(a.ms, b.ms, t),
  msEnd: lerp(a.msEnd, b.msEnd, t),
  velocity: lerp(a.velocity, b.velocity, t),
});
const asSounded = ({ ms, msEnd }: LevelVoice): Sounded => ({ ms, msEnd, velocity: 0 });

/**
 * How much there is of what only the left level plays and of what only the right does; how far
 * shared notes have moved from left to right; how strongly the voice's line is drawn; and the
 * opacity of the shared notes.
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
  /** Whether the line is drawn where no sound has come; false draws the sound alone. */
  readonly lined?: boolean;
}

/** Where a side's sound lies, and how much of the line is left under it. */
type Stands = Covered & { readonly left: number };

/**
 * The levels of a transition: the piano's notes and the hummed voice, each note at the opacity
 * `strength` gives it. With a `voicing`, each laid voice is drawn as its sound on its level, and the
 * line gives way to the sound as that comes in.
 */
export function paintLevels(
  sheet: Sheet,
  levels: Between,
  amounts: Amounts,
  strength: StrengthOf,
  signature: Signature,
  voicing: Voicing | null = null,
): void {
  paintPiano(sheet, levels, amounts, strength, signature);
  const voiced = Math.min(1, 0.25 + amounts.voiced);
  const stands = voicing
    ? paintSound(sheet, levels, amounts, strength, signature, voicing, voiced)
    : [null, null];
  paintLines(sheet, levels, amounts, strength, (voicing?.lined ?? true) ? stands : null, voiced);
}

/** The piano: what only one level plays, at that level's amount; what both play, once, on its way. */
function paintPiano(
  sheet: Sheet,
  { left, right, notes }: Between,
  amounts: Amounts,
  strength: StrengthOf,
  signature: Signature,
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
  const inks = [palette.piano, palette.right, palette.left] as const;
  for (const { note, sounded, alpha } of drawn) {
    if (alpha <= 0.01) continue;
    const r = sheet.rect(note, sounded);
    if (sheet.seen(r.x - 14, r.x + r.w)) paintBox(sheet, note, r, inks[note.hand], alpha, signature);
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
 * Each voice laid on a side's level, drawn as its sound. A voice laid on both levels is drawn once,
 * its columns on their way from left to right. Returns where the sound lies on each side.
 */
function paintSound(
  sheet: Sheet,
  levels: Between,
  amounts: Amounts,
  strength: StrengthOf,
  signature: Signature,
  { sounding, now, window = null }: Voicing,
  voiced: number,
): [Stands | null, Stands | null] {
  const on: [Laid[], Laid[]] = [[], []];
  for (const { level, side } of sidesOf(levels, amounts))
    on[side] = sounding.filter((one) => one.level === level);
  const stands: [Stands | null, Stands | null] = [null, null];
  const stand = (side: 0 | 1, covered: Covered | null, there: number): void => {
    const before = stands[side];
    if (!covered) return;
    stands[side] = before
      ? {
          from: Math.min(before.from, covered.from),
          come: Math.max(before.come, covered.come),
          to: Math.max(before.to, covered.to),
          left: Math.min(before.left, 1 - there),
        }
      : { ...covered, left: 1 - there };
  };
  // over a window the picture is drawn whole; otherwise as strongly as the level's notes are
  const strengthsOf = (sung: Sung): { from: Ms; value: number }[] =>
    window ? [] : sung.level.voice.map((note) => ({ from: note.ms, value: strength(note) }));
  const inkOf = (one: Laid): number => (one.guessed ? GUESSED : 1);
  const amountOf = [amounts.left, amounts.right] as const;
  for (const side of [0, 1] as const) {
    const laid = on[side];
    // a guess gives way to the heard voice it stands for, as far as that has come and is shown
    const heard = laid.find((one) => !one.guessed);
    const front = heard && heard.sung.voice.come > 0 ? heard.at[heard.sung.voice.come - 1] : -Infinity;
    const under = heard ? 1 - heard.sung.there.at(now) : 0;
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
      const covered = one.sung.paint(sheet, signature, voiced * amount * ink * there * (window?.alpha ?? 1), {
        strengths: strengthsOf(one.sung),
        at,
        after: one.guessed ? front : -Infinity,
        under,
        window,
      });
      stand(side, covered, there);
      if (before) stand(0, covered, there);
    }
  }
  return stands;
}

/**
 * Each side's hummed line, held through each note and joined to the next where it is sung on
 * without a breath; a note both levels hum is drawn with the right side, on its way there. Where a
 * side's sound has come (`stands`), the line gives way to it. Nothing with `stands` null.
 */
function paintLines(
  sheet: Sheet,
  { left, right, sungToo }: Between,
  amounts: Amounts,
  strength: StrengthOf,
  stands: readonly (Stands | null)[] | null,
  voiced: number,
): void {
  const { c, palette } = sheet;
  const width = lerp(2, 5, amounts.voiced);
  const lines = sidesOf({ left, right }, amounts).map(({ level, amount, side }) => ({
    side,
    notes: level.voice.map((note) => {
      const too = sungToo.get(note);
      const [a, b] = side === 0 ? [note, too] : [too, note];
      const at = left && right && a && b ? mixed(asSounded(a), asSounded(b), amounts.move) : asSounded(note);
      return {
        note,
        ...at,
        alpha: (too ? amounts.whole : amount) * strength(note),
        drawn: !(too && side === 0),
      };
    }),
  }));
  c.strokeStyle = palette.hum;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  // a wide faint halo under a narrow strong line
  for (const [wide, ink] of stands
    ? ([
        [width * 2.6, 0.16],
        [width, 0.9],
      ] as const)
    : []) {
    c.lineWidth = wide;
    for (const { side, notes } of lines) {
      const sound = stands?.[side] ?? null;
      const parts = sound
        ? [
            { from: sound.come, to: sound.to, share: 1 },
            { from: -1e6, to: sound.come, share: sound.left },
          ]
        : [{ from: -1e6, to: 1e6, share: 1 }];
      for (const { from, to, share } of parts) {
        if (share <= 0.01 || to <= from) continue;
        c.save();
        c.beginPath();
        c.rect(from, 0, to - from, sheet.height);
        c.clip();
        notes.forEach((one, i) => {
          const [xa, xb] = [sheet.x(one.ms), Math.max(sheet.x(one.msEnd) - width, sheet.x(one.ms) + 1)];
          const next = notes.at(i + 1);
          const on = next && Math.abs(next.ms - one.msEnd) < BREATH ? next : null;
          if (!sheet.seen(xa - wide, (on ? sheet.x(on.ms) : xb) + wide)) return;
          const y = sheet.y(one.note.step);
          if (one.drawn && one.alpha > 0.01) {
            c.globalAlpha = ink * voiced * one.alpha * share;
            sheet.line(xa, y, xb, y);
          }
          if (on && (one.drawn || on.drawn) && Math.min(one.alpha, on.alpha) > 0.01) {
            c.globalAlpha = ink * voiced * Math.min(one.alpha, on.alpha) * share;
            sheet.line(xb, y, sheet.x(on.ms), sheet.y(on.note.step));
          }
        });
        c.restore();
      }
    }
  }
  c.globalAlpha = 1;
  c.lineWidth = 1;
  c.lineCap = 'butt';
  c.lineJoin = 'miter';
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

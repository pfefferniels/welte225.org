// What is played at a level, drawn on the roll (levels.ts): the piano's notes as boxes, as the
// roll's own are (the piece's in the colours of the two hands, a reduction's in the piano's ink),
// and over them the line the voice hums, in the humming's colour; where the voice's sound has come,
// that is laid in the line's place, as it sounds, and where a guess at it is laid, that
// (level-voice.ts), the one coming as the other goes. Under them the pedals, as the piano is
// played with them there. On the way from one level to another both are drawn: what both play
// once, on its way from the one's place to the other's, and what only one of them plays as much as
// there is of it there.
import { GUESSED, type Covered, type Laid, type Sung } from './level-voice.ts';
import { pair, type Level, type LevelNote, type LevelVoice, type Paired, type Standing } from './levels.ts';
import type { Ms } from '../shared/units.ts';
import { AROUND, ELSEWHERE, paintBox, paintPedalRows, type Stretch } from './notes.ts';
import type { PedalKind, Sounded } from './rendering.ts';
import type { Sheet } from './sheet.ts';
import type { Signature } from './staff.ts';

/** How much is left of a note by how it stands to the idea that is chosen. */
const STRENGTH: Readonly<Record<Standing, number>> = { own: 1, around: AROUND, beside: ELSEWHERE };

/** How much there is of a note of a level, or of the voice's line, 0 to 1. */
export type StrengthOf = (note: LevelNote | LevelVoice) => number;

/** How much there is of a note by how it stands to the idea that is chosen; all of it where none is. */
export const byStanding =
  (standing: ((note: Pick<LevelNote, 'id' | 'date' | 'pitch'>) => Standing) | null): StrengthOf =>
  (note) =>
    standing ? STRENGTH[standing('id' in note ? note : { ...note, id: null })] : 1;

/** The voice's line goes on to the next note where it lets go of one no longer than this before it. */
const BREATH = 40;

/** The two levels a place of the fader lies between, and what they have of each other. */
export interface Between {
  readonly left: Level | null;
  readonly right: Level | null;
  readonly notes: Paired<LevelNote>;
  /** The note of the other's line that a note of the one's is, where both hum it. */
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

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const mixed = (a: Sounded, b: Sounded, t: number): Sounded => ({
  ms: lerp(a.ms, b.ms, t),
  msEnd: lerp(a.msEnd, b.msEnd, t),
  velocity: lerp(a.velocity, b.velocity, t),
});
const sung = ({ ms, msEnd }: LevelVoice): Sounded => ({ ms, msEnd, velocity: 0 });

/**
 * How much there is of what only the left level plays and of what only the right one does, how far
 * what both play has moved from the left's place to the right's, how much of the voice's line; and
 * how much of what both play there is at all.
 */
export interface Amounts {
  readonly left: number;
  readonly right: number;
  readonly move: number;
  readonly voiced: number;
  readonly whole: number;
}

/**
 * The levels at a place of the fader. `strength` says how much there is of a note: by how it
 * stands to the idea that is chosen (`byStanding`), or by how near it is to the line. `sounding` is what is laid on the
 * levels of the voice as it sounds, as far as its sound has come: each is drawn on the level it is
 * laid on, as much as there is of it at `now`, and that level's line where no sound has come, and
 * under the sound as much as that is yet to come. A voice laid on both levels is drawn once, its
 * columns on their way from the one's places to the other's, as the notes are. With a `window`
 * the pictures are laid over that stretch of the roll alone (the piece around the line); not
 * `lined`, the voice is drawn as it sounds alone, never as its line.
 */
export function paintLevels(
  sheet: Sheet,
  { left, right, notes, sungToo }: Between,
  amounts: Amounts,
  strength: StrengthOf,
  signature: Signature,
  sounding: readonly Laid[] = [],
  now: number = performance.now(),
  window: Stretch | null = null,
  lined = true,
): void {
  const { c, palette } = sheet;
  const sides = [
    { level: left, amount: amounts.left, only: notes.left },
    { level: right, amount: amounts.right, only: notes.right },
  ] as const;

  // the piano: what only one of the two plays, as much as there is of it; what both play, once
  const drawn: { readonly note: LevelNote; readonly sounded: Sounded; readonly alpha: number }[] = [];
  for (const { level, amount, only } of sides) {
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
  const seen = drawn.flatMap(({ note, sounded, alpha }) => {
    if (alpha <= 0.01) return [];
    const r = sheet.rect(note, sounded);
    return sheet.seen(r.x - 14, r.x + r.w) ? [{ note, r, alpha }] : [];
  });
  const inks = [palette.piano, palette.right, palette.left] as const;
  for (const { note, r, alpha } of seen) paintBox(sheet, note, r, inks[note.hand], alpha, signature);

  // the humming: each level's line through its notes, held at each and on to the next where it is
  // sung on without a breath; what both hum is drawn with the right one's, on its way there
  const lines = sides.flatMap(({ level, amount }, side) => {
    if (!level || (amount <= 0.01 && side === 0)) return [];
    return [
      level.voice.map((note) => {
        const too = sungToo.get(note);
        const [a, b] = side === 0 ? [note, too] : [too, note];
        const at = left && right && a && b ? mixed(sung(a), sung(b), amounts.move) : sung(note);
        return {
          note,
          ...at,
          alpha: (too ? amounts.whole : amount) * strength(note),
          drawn: !(too && side === 0),
        };
      }),
    ];
  });
  const width = lerp(2, 5, amounts.voiced);
  const voiced = Math.min(1, 0.25 + amounts.voiced);
  // a level's voice as it sounds (level-voice.ts), as strong as its line would be from note to
  // note; of the line, what no sound has come to yet is then drawn, and under the sound as much of
  // it as the sound is still to come by. One for each line.
  // (the level that is coming has its own from the first moment: what both have is drawn with it)
  const on = sides.map(({ level, amount }, side) =>
    level && (amount > 0.01 || side === 1) ? sounding.filter((one) => one.level === level) : [],
  );
  /** Where the sound stands on a side, and how much of the line is left under it. */
  type Stands = Covered & { readonly left: number };
  const stands: (Stands | null)[] = [null, null];
  const stand = (side: number, covered: Covered | null, there: number): void => {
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
  /**
   * A picture is as strong from note to note as the notes of the level it was made on are; laid
   * over a window, it is whole, and as much as the window has of it.
   */
  const strengthsOf = (sung: Sung): { from: number; value: number }[] =>
    window ? [] : sung.level.voice.map((note) => ({ from: note.ms, value: strength(note) }));
  const inkOf = (one: Laid): number => (one.guessed ? GUESSED : 1);
  for (const [side, laid] of on.entries()) {
    // a guess gives way to the voice it stands for, as far as that has come and as much as it is there
    const heard = laid.find((one) => !one.guessed);
    const front = heard && heard.sung.voice.come > 0 ? heard.at[heard.sung.voice.come - 1] : -Infinity;
    const under = heard ? 1 - heard.sung.there.at(now) : 0;
    for (const one of laid) {
      const same = (other: Laid): boolean =>
        other.sung.voice === one.sung.voice && other.at.length === one.at.length;
      // what is laid on both is drawn with the right one's, on its way there
      if (side === 0 && on[1].some(same)) continue;
      const before = side === 1 ? on[0].find(same) : undefined;
      const at = before ? one.at.map((ms, k) => lerp(before.at[k], ms, amounts.move)) : one.at;
      const ink = before ? lerp(inkOf(before), inkOf(one), amounts.move) : inkOf(one);
      const amount = before ? amounts.whole : sides[side].amount;
      // a picture that was there on the level before is there on this one
      const there = Math.max(one.sung.there.at(now), before?.sung.there.at(now) ?? 0);
      const covered = one.sung.paint(
        sheet,
        signature,
        voiced * amount * ink * there * (window?.alpha ?? 1),
        strengthsOf(one.sung),
        at,
        one.guessed ? front : -Infinity,
        under,
        window,
      );
      stand(side, covered, there);
      if (before) stand(0, covered, there);
    }
  }
  const still = sides.flatMap(({ level, amount }, side) => {
    if (!level || (amount <= 0.01 && side === 0)) return [];
    return [stands[side]];
  });
  c.strokeStyle = palette.hum;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const [wide, ink] of lined
    ? ([
        [width * 2.6, 0.16],
        [width, 0.9],
      ] as const)
    : []) {
    c.lineWidth = wide;
    for (const [k, line] of lines.entries()) {
      // where its sound has come, the line gives way to it; beyond where it is to come, there is none
      const sound = still[k];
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
        line.forEach((one, i) => {
          const [xa, xb] = [sheet.x(one.ms), Math.max(sheet.x(one.msEnd) - width, sheet.x(one.ms) + 1)];
          const next = line.at(i + 1);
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
 * The pedals as the piano is played with them at the levels, in the roll's pedal rows over a
 * stretch of it (the chosen idea's, where the roll's own pedals have given way): each level's as
 * much as there is of that level, coming and going at the stretch's ends as the roll's own do.
 * Returns how much of them is there at the most.
 */
export function paintLevelPedals(
  sheet: Sheet,
  { left, right }: Pick<Between, 'left' | 'right'>,
  amounts: Pick<Amounts, 'left' | 'right'>,
  pedals: readonly (readonly [PedalKind, string])[],
  stretch: {
    readonly from: Ms;
    readonly to: Ms;
    readonly alpha: number;
    /** Over how long they come at its beginning and go at its end; a few pixels where not given. */
    readonly fade?: readonly [Ms, Ms] | null;
  },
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

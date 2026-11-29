// What is played at a level, drawn on the roll (levels.ts): the piano's notes as boxes, as the
// roll's own are (the piece's in the colours of the two hands, a reduction's in the piano's ink),
// and over them the line the voice hums, in the humming's colour; where the voice's sound has come,
// that is laid in the line's place, as it sounds, and where a guess at it is laid, that
// (level-voice.ts). On the way from one level to another both are drawn: what both play once, on
// its way from the one's place to the other's, and what only one of them plays as much as there is
// of it there.
import { GUESSED, type Covered, type Laid, type Sung } from './level-voice.ts';
import { pair, type Level, type LevelNote, type LevelVoice, type Paired, type Standing } from './levels.ts';
import { AROUND, ELSEWHERE, paintBox } from './notes.ts';
import type { Sounded } from './rendering.ts';
import type { Sheet } from './sheet.ts';
import type { Signature } from './staff.ts';

/** How much is left of a note by how it stands to the idea that is chosen. */
const STRENGTH: Readonly<Record<Standing, number>> = { own: 1, around: AROUND, beside: ELSEWHERE };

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
 * The levels at a place of the fader. `standing` says how a note stands to the idea that is
 * chosen (null where none is: the whole level is there alike). `sounding` is what is laid on the
 * levels of the voice as it sounds, as far as its sound has come: each is drawn on the level it is
 * laid on, and that level's line only where no sound has come. A voice laid on both levels is
 * drawn once, its columns on their way from the one's places to the other's, as the notes are.
 */
export function paintLevels(
  sheet: Sheet,
  { left, right, notes, sungToo }: Between,
  amounts: Amounts,
  standing: ((note: Pick<LevelNote, 'id' | 'date' | 'pitch'>) => Standing) | null,
  signature: Signature,
  sounding: readonly Laid[] = [],
): void {
  const { c, palette } = sheet;
  const strength = (note: LevelNote | LevelVoice): number =>
    standing ? STRENGTH[standing('id' in note ? note : { ...note, id: null })] : 1;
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
  // note; of the line, only what no sound has come to yet is then drawn. One for each line.
  // (the level that is coming has its own from the first moment: what both have is drawn with it)
  const on = sides.map(({ level, amount }, side) =>
    level && (amount > 0.01 || side === 1) ? sounding.filter((one) => one.level === level) : [],
  );
  const stands: (Covered | null)[] = [null, null];
  const stand = (side: number, covered: Covered | null): void => {
    const before = stands[side];
    stands[side] =
      before && covered
        ? {
            from: Math.min(before.from, covered.from),
            come: Math.max(before.come, covered.come),
            to: Math.max(before.to, covered.to),
          }
        : (covered ?? before);
  };
  /** A picture is as strong from note to note as the notes of the level it was made on are. */
  const strengthsOf = (sung: Sung): { from: number; value: number }[] =>
    sung.level.voice.map((note) => ({ from: note.ms, value: strength(note) }));
  const inkOf = (one: Laid): number => (one.guessed ? GUESSED : 1);
  for (const [side, laid] of on.entries()) {
    // a guess gives way to the voice it stands for, as far as that has come
    const heard = laid.find((one) => !one.guessed);
    const front = heard && heard.sung.voice.come > 0 ? heard.at[heard.sung.voice.come - 1] : -Infinity;
    for (const one of laid) {
      const same = (other: Laid): boolean =>
        other.sung.voice === one.sung.voice && other.at.length === one.at.length;
      // what is laid on both is drawn with the right one's, on its way there
      if (side === 0 && on[1].some(same)) continue;
      const before = side === 1 ? on[0].find(same) : undefined;
      const at = before ? one.at.map((ms, k) => lerp(before.at[k], ms, amounts.move)) : one.at;
      const ink = before ? lerp(inkOf(before), inkOf(one), amounts.move) : inkOf(one);
      const amount = before ? amounts.whole : sides[side].amount;
      const covered = one.sung.paint(
        sheet,
        signature,
        voiced * amount * ink,
        strengthsOf(one.sung),
        at,
        one.guessed ? front : -Infinity,
      );
      stand(side, covered);
      if (before) stand(0, covered);
    }
  }
  const still = sides.flatMap(({ level, amount }, side) => {
    if (!level || (amount <= 0.01 && side === 0)) return [];
    const covered = stands[side];
    return [covered ? { from: covered.come, to: covered.to } : null];
  });
  c.strokeStyle = palette.hum;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const [wide, ink] of [
    [width * 2.6, 0.16],
    [width, 0.9],
  ] as const) {
    c.lineWidth = wide;
    for (const [k, line] of lines.entries()) {
      // where its sound has come, the line has given way to it
      const rest = still[k];
      if (rest) {
        c.save();
        c.beginPath();
        c.rect(rest.from, 0, Math.max(0, rest.to - rest.from), sheet.height);
        c.clip();
      }
      line.forEach((one, i) => {
        const [xa, xb] = [sheet.x(one.ms), Math.max(sheet.x(one.msEnd) - width, sheet.x(one.ms) + 1)];
        const next = line.at(i + 1);
        const on = next && Math.abs(next.ms - one.msEnd) < BREATH ? next : null;
        if (!sheet.seen(xa - wide, (on ? sheet.x(on.ms) : xb) + wide)) return;
        const y = sheet.y(one.note.step);
        if (one.drawn && one.alpha > 0.01) {
          c.globalAlpha = ink * voiced * one.alpha;
          sheet.line(xa, y, xb, y);
        }
        if (on && (one.drawn || on.drawn) && Math.min(one.alpha, on.alpha) > 0.01) {
          c.globalAlpha = ink * voiced * Math.min(one.alpha, on.alpha);
          sheet.line(xb, y, sheet.x(on.ms), sheet.y(on.note.step));
        }
      });
      if (rest) c.restore();
    }
  }
  c.globalAlpha = 1;
  c.lineWidth = 1;
  c.lineCap = 'butt';
  c.lineJoin = 'miter';
}

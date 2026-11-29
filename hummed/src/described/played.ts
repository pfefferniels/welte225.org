// What is played at a level, drawn on the roll (levels.ts): the piano's notes as boxes, as the
// roll's own are (the piece's in the colours of the two hands, a reduction's in the piano's ink),
// and over them the line the voice hums, in the humming's colour. Between two stops of the fader
// both levels are drawn: what both play once, on its way from the one's place to the other's, and
// what only one of them plays as much as the fader has of it there (fader.ts).
import type { Ms } from '../shared/units.ts';
import type { Stage } from './fader.ts';
import { pair, type Level, type LevelNote, type LevelVoice, type Paired, type Standing } from './levels.ts';
import { AROUND, ELSEWHERE, paintBox, paintLedgers } from './notes.ts';
import type { Sounded } from './rendering.ts';
import type { Sheet } from './sheet.ts';
import type { Signature } from './staff.ts';

/** How much is left of a note by how it stands to the idea that is chosen. */
const STRENGTH: Readonly<Record<Standing, number>> = { own: 1, around: AROUND, beside: ELSEWHERE };

/** The two levels a place of the fader lies between, and what they have of each other. */
export interface Between {
  readonly left: Level | null;
  readonly right: Level | null;
  readonly notes: Paired<LevelNote>;
  readonly voice: Paired<LevelVoice>;
}

export const between = (left: Level | null, right: Level | null): Between => ({
  left,
  right,
  notes: pair(left?.notes ?? [], right?.notes ?? []),
  voice: pair(left?.voice ?? [], right?.voice ?? []),
});

/** Where a note of a level is drawn now: on its way, where the level was laid anew. */
export type Where = (level: Level, key: string, to: Sounded) => Sounded;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const mixed = (a: Sounded, b: Sounded, t: number): Sounded => ({
  ms: lerp(a.ms, b.ms, t),
  msEnd: lerp(a.msEnd, b.msEnd, t),
  velocity: lerp(a.velocity, b.velocity, t),
});
const sung = ({ ms, msEnd }: LevelVoice): Sounded => ({ ms, msEnd, velocity: 0 });

/**
 * The levels at a place of the fader. `standing` says how a note stands to the idea that is
 * chosen (null where none is: the whole level is there alike).
 */
export function paintLevels(
  sheet: Sheet,
  { left, right, notes, voice }: Between,
  stage: Pick<Stage, 'left' | 'right' | 'move' | 'voiced'>,
  standing: ((note: LevelNote | (LevelVoice & { readonly id: null })) => Standing) | null,
  where: Where,
  signature: Signature,
): void {
  const { c, palette } = sheet;
  const strength = (note: LevelNote | LevelVoice): number =>
    standing ? STRENGTH[standing('id' in note ? note : { ...note, id: null })] : 1;
  const amounts = [stage.left?.amount ?? 0, stage.right?.amount ?? 0] as const;

  /** A note of one of the two, or of both: where it is drawn, and how much of it. */
  const drawn: { readonly note: LevelNote; readonly sounded: Sounded; readonly alpha: number }[] = [];
  const line: { readonly note: LevelVoice; readonly ms: Ms; readonly msEnd: Ms; readonly alpha: number }[] =
    [];
  for (const [side, level] of [left, right].entries()) {
    if (!level || amounts[side] <= 0.01) continue;
    for (const note of side === 0 ? notes.left : notes.right)
      drawn.push({
        note,
        sounded: where(level, note.key, note.sounded),
        alpha: amounts[side] * strength(note),
      });
    for (const note of side === 0 ? voice.left : voice.right)
      line.push({ note, ...where(level, note.key, sung(note)), alpha: amounts[side] * strength(note) });
  }
  if (left && right) {
    for (const [a, b] of notes.both) {
      const sounded = mixed(where(left, a.key, a.sounded), where(right, b.key, b.sounded), stage.move);
      drawn.push({ note: b, sounded, alpha: strength(b) });
    }
    for (const [a, b] of voice.both)
      line.push({
        note: b,
        ...mixed(where(left, a.key, sung(a)), where(right, b.key, sung(b)), stage.move),
        alpha: strength(b),
      });
  }

  const seen = drawn.flatMap(({ note, sounded, alpha }) => {
    const r = sheet.rect(note, sounded);
    return sheet.seen(r.x - 14, r.x + r.w) ? [{ note, r, alpha }] : [];
  });
  if (sheet.staff) for (const { note, r, alpha } of seen) paintLedgers(sheet, note, r, alpha);
  const inks = [palette.piano, palette.right, palette.left] as const;
  for (const { note, r, alpha } of seen) paintBox(sheet, note, r, inks[note.hand], alpha, signature);

  // the humming: a line through its notes, held at each, the wider and the darker the more of the
  // voice there is; under it its glow
  line.sort((a, b) => a.ms - b.ms);
  const width = lerp(2, 5, stage.voiced);
  c.strokeStyle = palette.hum;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (const [pass, wide, ink] of [
    ['glow', width * 2.6, 0.16],
    ['line', width, 1],
  ] as const) {
    c.lineWidth = wide;
    line.forEach(({ note, ms, msEnd, alpha }, i) => {
      const [xa, xb] = [sheet.x(ms), Math.max(sheet.x(msEnd) - width, sheet.x(ms) + 1)];
      const next = line.at(i + 1);
      // on to the next note where it is sung on without a breath
      const on = next && next.note.date - note.end < 1 && next.ms >= ms ? next : null;
      if (!sheet.seen(xa - wide, (on ? sheet.x(on.ms) : xb) + wide)) return;
      const y = sheet.y(sheet.rowOf(note));
      c.globalAlpha = ink * alpha * Math.min(1, 0.25 + stage.voiced) * (pass === 'glow' ? 1 : 0.9);
      c.beginPath();
      c.moveTo(xa, y);
      c.lineTo(xb, y);
      if (on) c.lineTo(sheet.x(on.ms), sheet.y(sheet.rowOf(on.note)));
      c.stroke();
    });
  }
  c.globalAlpha = 1;
  c.lineWidth = 1;
  c.lineCap = 'butt';
  c.lineJoin = 'miter';
}

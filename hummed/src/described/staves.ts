// What the roll is ruled with: the two staves, or a line under every C, where notes stand on them;
// the ruler with the bars' numbers and the ticks of the bars and beats; the playhead; and the
// gutter with the clefs and the key of the staves that are there. Nothing runs down the roll but
// the playhead: the ruler's ticks are all there is of the bars.
import type { Ms } from '../shared/units.ts';
import { smoothstep } from './geometry.ts';
import { accidental, clef } from './glyphs.ts';
import type { Bar } from './piece.ts';
import type { PedalKind } from './rendering.ts';
import { LANE, PEDAL, RULER, type Sheet } from './sheet.ts';
import { profile, soft, STAVES, type OnStaves, type StaffSpan } from './spans.ts';
import { linesOf, signatureMarks, type Signature, type StaffName } from './staff.ts';

/** A bar on the roll's clock: when it begins, and when the beats in it fall. */
export interface BarAt {
  readonly bar: Bar;
  readonly ms: Ms;
  readonly beats: readonly Ms[];
}

/** How much of each staff's clef the gutter shows. */
export type Clefs = OnStaves;

/** A staff's lines begin this far before its notes, with room for the clef and the key, and go on this far after them. */
const leadOf = (signature: Signature): number => 66 + 7 * signature.size;
const TAIL = 6;
/** Over how many pixels a staff's lines come and go at the ends of a stretch. */
const SOFT = 22;
const LINES = 0.55;

/**
 * From where to where on the sheet a staff's lines run for notes that sound from `from` to `to`,
 * the clef at their head: their soft ends with them.
 */
export const stretchOf = (
  sheet: Sheet,
  from: Ms,
  to: Ms,
  signature: Signature,
): { readonly xa: number; readonly xb: number } => ({
  xa: sheet.x(from) - (sheet.staff ? leadOf(signature) : 8) - SOFT,
  xb: sheet.x(to) + TAIL + SOFT,
});

const CLEF_OF = { treble: 'G', bass: 'F' } as const;
const bottomOf = (sheet: Sheet, staff: StaffName): number =>
  Math.round(sheet.y(linesOf(staff)[0] + sheet.lift(staff))) + 0.5;

/** A staff's clef on its bottom line and the key after it, beginning at `x`. */
function paintClef(sheet: Sheet, staff: StaffName, signature: Signature, x: number, alpha: number): void {
  const { c, palette, rows } = sheet;
  if (alpha <= 0.01) return;
  c.globalAlpha = alpha;
  c.strokeStyle = palette.muted;
  c.fillStyle = palette.muted;
  // the G clef curls round the second line from the bottom, the F clef's dots sit either side of the fourth
  clef(c, CLEF_OF[staff], x, bottomOf(sheet, staff), rows.rowH);
  signatureMarks(signature, staff).forEach(({ alter, step }, index) => {
    accidental(c, alter, x + 59 + index * 7, sheet.y(step + sheet.lift(staff)), rows.rowH);
  });
  c.globalAlpha = 1;
}

/** Key by key, the names of the Cs of a staff's half of the keyboard, beside their lines. */
function paintCs(sheet: Sheet, staff: StaffName, x: number, align: 'left' | 'right', alpha: number): void {
  const { c, palette, rows } = sheet;
  if (alpha <= 0.01) return;
  c.font = `400 10.5px ${palette.sans}`;
  c.textBaseline = 'middle';
  c.textAlign = align;
  c.fillStyle = palette.faint;
  c.globalAlpha = alpha;
  for (let pitch = rows.lo; pitch <= rows.hi; pitch++)
    if (pitch % 12 === 0 && pitch >= 60 === (staff === 'treble'))
      c.fillText(`C${Math.floor(pitch / 12) - 1}`, x, sheet.y(pitch));
  c.textAlign = 'left';
  c.globalAlpha = 1;
}

/**
 * The staves where notes stand on them: all along the roll by as much as `everywhere` says, and
 * over each stretch that has notes, softly at its two ends, the clef at its head. Key by key, a
 * line under every C instead. Returns how much of each staff's clef belongs in the gutter: of the
 * staves that are everywhere, and of the stretches whose heads lie left of what is seen.
 */
export function paintStaves(
  sheet: Sheet,
  spans: readonly StaffSpan[],
  everywhere: number,
  signature: Signature,
): Clefs {
  const { c, palette, gutter, width, rows } = sheet;
  const inGutter = { treble: everywhere, bass: everywhere };
  const ink = sheet.staff ? palette.faint : palette.grid;
  const strength = sheet.staff ? LINES : 0.7;
  const lead = sheet.staff ? leadOf(signature) : 8;
  c.lineWidth = 1;
  for (const staff of STAVES) {
    const mine = spans.filter((span) => span.staff === staff && span.alpha > 0.01);
    const stretches = mine.map((span) => {
      if (span.fade)
        return soft(
          sheet.x(span.from),
          sheet.x(span.to),
          span.fade[0] * sheet.ppt,
          span.fade[1] * sheet.ppt,
          span.alpha,
        );
      const { xa, xb } = stretchOf(sheet, span.from, span.to, signature);
      return soft(xa, xb, SOFT, SOFT, span.alpha);
    });
    const along = profile(stretches, everywhere, gutter, width);
    if (along.some(({ alpha }) => alpha > 0.01)) {
      const line = c.createLinearGradient(gutter, 0, width, 0);
      for (const { x, alpha } of along)
        line.addColorStop((x - gutter) / Math.max(1, width - gutter), sheet.tint(ink, strength * alpha));
      c.strokeStyle = line;
      const lines = sheet.staff
        ? linesOf(staff).map((step) => step + sheet.lift(staff))
        : // key by key the two halves of the keyboard stand for the two staves
          Array.from({ length: rows.hi - rows.lo + 1 }, (_, k) => rows.lo + k)
            .filter((pitch) => pitch % 12 === 0 && pitch >= 60 === (staff === 'treble'))
            .map((pitch) => pitch - 0.5);
      for (const row of lines) sheet.staffLine(row, gutter, width);
    }
    mine.forEach((span, i) => {
      const { xa, xb, comes } = stretches[i];
      if (xb < gutter) return;
      if (span.clef === 'gutter') {
        inGutter[staff] = Math.max(inGutter[staff], span.alpha);
        return;
      }
      // its clef at its head; as the head goes behind the gutter, the gutter's comes for it, and
      // soon: a clef cut by the gutter's edge is none
      const head = xa + comes;
      const hidden = smoothstep(0, 0.3, (gutter - head) / lead);
      inGutter[staff] = Math.max(inGutter[staff], span.alpha * hidden);
      // none where the head lies on a staff that began before it and is there as much
      const within = stretches.some(
        (other, k) => k !== i && other.xa < xa && other.xb - other.goes > head && other.alpha >= span.alpha,
      );
      if (hidden >= 1 || head > width || within) return;
      const alpha = span.alpha * (1 - everywhere) * (1 - hidden);
      if (sheet.staff) paintClef(sheet, staff, signature, head, alpha);
      else paintCs(sheet, staff, xa - 3, 'right', alpha);
    });
  }
  return inGutter;
}

/**
 * From afar the bars are too thin for a number each: every which bar has one (1, 2, 5, 10, …), and
 * how wide a bar is on the roll.
 */
function thinned(sheet: Sheet, bars: readonly BarAt[], total: Ms): { every: number; wide: number } {
  const wide = (total * sheet.ppt) / Math.max(1, bars.length);
  return { every: [1, 2, 5, 10, 20, 50].find((n) => n * wide >= 26) ?? 100, wide };
}

/** The ground above the roll, for the remarks about the whole piece and the ruler. */
export function paintHeader(sheet: Sheet): void {
  const { c, palette, width, top } = sheet;
  c.fillStyle = palette.ground;
  c.fillRect(0, 0, width, top - 5);
  c.strokeStyle = palette.rule;
  c.lineWidth = 1;
  sheet.line(0, top - 5.5, width, top - 5.5);
}

/**
 * The ruler: a tick and its number for each bar, as many as have room, and little ticks for the
 * beats where they are not too close. It carries all there is of the bars' division: no lines
 * run down the roll.
 */
export function paintRuler(sheet: Sheet, bars: readonly BarAt[], total: Ms): void {
  const { c, palette, gutter, width, top } = sheet;
  const { every, wide } = thinned(sheet, bars, total);
  const y = sheet.over + sheet.lanes * LANE + RULER / 2 + 1;
  // the ticks stand on the ruler's lower edge
  const foot = top - 5.5;
  c.font = `500 11px ${palette.sans}`;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.fillStyle = palette.ink;
  c.lineWidth = 1;
  let last = -Infinity;
  bars.forEach(({ bar, ms, beats }, i) => {
    const x = sheet.x(ms);
    const next = sheet.x(bars.at(i + 1)?.ms ?? total);
    if (!sheet.seen(x, next)) return;
    if ((next - x) / (beats.length + 1) >= 7) {
      c.strokeStyle = palette.faint;
      for (const beat of beats) {
        const bx = Math.round(sheet.x(beat)) + 0.5;
        if (bx >= gutter && bx <= width) sheet.line(bx, foot - 3, bx, foot);
      }
    }
    if (x < gutter - 2 || x > width) return;
    const numbered = bar.number % every === 0;
    // from afar the bars without a number keep no tick either
    if (!numbered && wide < 5) return;
    c.strokeStyle = palette.muted;
    const bx = Math.round(x) + 0.5;
    sheet.line(bx, foot - (numbered ? 8 : 5), bx, foot);
    if (!numbered || x - last < 18) return;
    last = x;
    c.fillText(String(bar.number), x + 4, y);
  });
}

/** The line where the playing is, or where it rests. */
export function paintPlayhead(sheet: Sheet, ms: Ms, playing: boolean): void {
  const { c, palette, gutter, width, top, floor } = sheet;
  const head = sheet.x(ms);
  if (!(playing || ms > 0) || head < gutter - 1 || head > width) return;
  const hx = Math.round(head) + 0.5;
  c.strokeStyle = palette.ink;
  c.fillStyle = palette.ink;
  c.lineWidth = playing ? 1.5 : 1;
  c.globalAlpha = playing ? 0.85 : 0.3;
  sheet.line(hx, top - 6, hx, floor);
  c.globalAlpha = playing ? 1 : 0.5;
  c.beginPath();
  c.moveTo(hx - 5, top - 14);
  c.lineTo(hx + 5, top - 14);
  c.lineTo(hx, top - 6);
  c.closePath();
  c.fill();
  c.globalAlpha = 1;
  c.lineWidth = 1;
}

/**
 * The gutter: the clefs and the key of the staves that reach it, each as much as there is of the
 * staff (`clefs`), on the beginning of its lines; and the pedals' names, as much as there is of
 * the pedals.
 */
export function paintGutter(
  sheet: Sheet,
  signature: Signature,
  pedals: readonly (readonly [PedalKind, string])[],
  clefs: Clefs,
  pedalled: number,
): void {
  const { c, palette, gutter, height, floor } = sheet;
  // as far down as the roll goes: under it lie the controls' panels
  const down = height - sheet.under;
  c.fillStyle = palette.ground;
  c.fillRect(0, 0, gutter, down);
  c.strokeStyle = palette.rule;
  c.lineWidth = 1;
  sheet.line(gutter - 0.5, 0, gutter - 0.5, down);
  for (const staff of STAVES) {
    const alpha = clefs[staff];
    if (alpha <= 0.01) continue;
    if (sheet.staff) {
      c.strokeStyle = palette.faint;
      c.globalAlpha = LINES * alpha;
      for (const step of linesOf(staff)) sheet.staffLine(step + sheet.lift(staff), 5, gutter);
      paintClef(sheet, staff, signature, 7, alpha);
      continue;
    }
    paintCs(sheet, staff, 7, 'left', alpha);
  }
  c.font = `400 10.5px ${palette.sans}`;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.fillStyle = palette.faint;
  c.globalAlpha = pedalled;
  if (pedalled > 0.01)
    pedals.forEach(([, label], row) => {
      c.fillText(label, 7, floor + 6 + row * (PEDAL + 4) + PEDAL / 2 + 0.5);
    });
  c.globalAlpha = 1;
}

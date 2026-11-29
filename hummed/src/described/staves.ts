// What the roll is ruled with: the two staves where notes stand on them; the ruler with the bars'
// numbers and the ticks of the bars and beats; the playhead; and the pedals' names beside their
// rows. Nothing runs down the roll but the playhead: the ruler's ticks are all there is of the
// bars. The staves have no clefs and no key: a note is read by where its box stands among the
// others, and its accidental says where it departs from the key.
import type { Ms } from '../shared/units.ts';
import type { Bar } from './piece.ts';
import type { PedalKind } from './rendering.ts';
import { LANE, PEDAL, RULER, type Sheet } from './sheet.ts';
import { profile, soft, STAVES, type StaffSpan } from './spans.ts';
import { linesOf } from './staff.ts';

/** A bar on the roll's clock: when it begins, and when the beats in it fall. */
export interface BarAt {
  readonly bar: Bar;
  readonly ms: Ms;
  readonly beats: readonly Ms[];
}

/** A staff's lines begin this far before its notes and go on this far after them. */
const LEAD = 10;
const TAIL = 6;
/** Over how many pixels a staff's lines come and go at the ends of a stretch. */
const SOFT = 22;
const LINES = 0.55;

/**
 * From where to where on the sheet a staff's lines run for notes that sound from `from` to `to`:
 * their soft ends with them.
 */
export const stretchOf = (sheet: Sheet, from: Ms, to: Ms): { readonly xa: number; readonly xb: number } => ({
  xa: sheet.x(from) - LEAD - SOFT,
  xb: sheet.x(to) + TAIL + SOFT,
});

/**
 * The staves where notes stand on them: all along the roll by as much as `everywhere` says, and
 * over each stretch that has notes, softly at its two ends.
 */
export function paintStaves(sheet: Sheet, spans: readonly StaffSpan[], everywhere: number): void {
  const { c, palette, width } = sheet;
  c.lineWidth = 1;
  for (const staff of STAVES) {
    const stretches = spans
      .filter((span) => span.staff === staff && span.alpha > 0.01)
      .map((span) => {
        if (span.fade)
          return soft(
            sheet.x(span.from),
            sheet.x(span.to),
            span.fade[0] * sheet.ppt,
            span.fade[1] * sheet.ppt,
            span.alpha,
          );
        const { xa, xb } = stretchOf(sheet, span.from, span.to);
        return soft(xa, xb, SOFT, SOFT, span.alpha);
      });
    const along = profile(stretches, everywhere, 0, width);
    if (!along.some(({ alpha }) => alpha > 0.01)) continue;
    const line = c.createLinearGradient(0, 0, width, 0);
    for (const { x, alpha } of along)
      line.addColorStop(x / Math.max(1, width), sheet.tint(palette.faint, LINES * alpha));
    c.strokeStyle = line;
    for (const step of linesOf(staff)) sheet.staffLine(step + sheet.lift(staff), 0, width);
  }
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
  const { c, palette, width, top } = sheet;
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
        if (bx >= 0 && bx <= width) sheet.line(bx, foot - 3, bx, foot);
      }
    }
    if (x < -2 || x > width) return;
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

/**
 * The line where the playing is, or where it rests. Over a copy's paper (`papered`: how much of
 * it is there) it runs down the whole sheet, and is light.
 */
export function paintPlayhead(sheet: Sheet, ms: Ms, playing: boolean, papered = 0): void {
  const { c, palette, width, top, floor, height } = sheet;
  const head = sheet.x(ms);
  if (!(playing || ms > 0) || head < -1 || head > width) return;
  const hx = Math.round(head) + 0.5;
  c.strokeStyle = palette.ink;
  c.fillStyle = palette.ink;
  c.lineWidth = playing ? 1.5 : 1;
  c.globalAlpha = (playing ? 0.85 : 0.3) * (1 - papered);
  sheet.line(hx, top - 6, hx, floor);
  if (papered > 0.01) {
    c.strokeStyle = palette.onPaper;
    c.globalAlpha = (playing ? 0.9 : 0.5) * papered;
    sheet.line(hx, top - 6, hx, height);
    c.strokeStyle = palette.ink;
  }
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
 * The pedals' names, as much as there is of the pedals: each at the left end of its row, on the
 * roll's ground, whatever of the row is scrolled under it.
 */
export function paintPedalNames(
  sheet: Sheet,
  pedals: readonly (readonly [PedalKind, string])[],
  pedalled: number,
): void {
  const { c, palette, floor } = sheet;
  if (pedalled <= 0.01) return;
  c.font = `400 10.5px ${palette.sans}`;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  pedals.forEach(([, label], row) => {
    const y = floor + 6 + row * (PEDAL + 4) + PEDAL / 2 + 0.5;
    c.globalAlpha = pedalled;
    c.fillStyle = palette.roll;
    c.fillRect(0, y - PEDAL / 2 - 2, sheet.gutter + c.measureText(label).width + 6, PEDAL + 4);
    c.fillStyle = palette.faint;
    c.fillText(label, sheet.gutter, y);
  });
  c.globalAlpha = 1;
}

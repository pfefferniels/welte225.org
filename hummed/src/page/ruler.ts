// The roll's furniture: the header ground, the ruler with bar numbers and bar and beat ticks, the
// playhead, and the pedal rows' labels. No lines run along or down the roll.
import type { Ms } from '../shared/units.ts';
import type { Bar } from './piece.ts';
import { LANE, PEDAL, PEDAL_ROW, RULER, type PedalRows, type Sheet } from './sheet.ts';

/** A bar on the roll's clock: where it begins, and where its beats fall. */
export interface BarAt {
  readonly bar: Bar;
  readonly ms: Ms;
  readonly beats: readonly Ms[];
}

/** The fewest pixels between numbered bars, and between beat ticks. */
const NUMBERED = 26;
const BEAT_SPACING = 7;

/** Which bars get a number (every 1st, 2nd, 5th, …) so numbers fit, and a bar's average width. */
function thinned(sheet: Sheet, bars: readonly BarAt[], total: Ms): { every: number; wide: number } {
  const wide = (total * sheet.ppt) / Math.max(1, bars.length);
  return { every: [1, 2, 5, 10, 20, 50].find((n) => n * wide >= NUMBERED) ?? 100, wide };
}

/** The ground above the roll, behind the remarks about the whole piece and the ruler. */
export function paintHeader(sheet: Sheet): void {
  const { c, palette, width, top } = sheet;
  c.fillStyle = palette.ground;
  c.fillRect(0, 0, width, top - 5);
  c.strokeStyle = palette.rule;
  c.lineWidth = 1;
  sheet.line(0, top - 5.5, width, top - 5.5);
}

/** The ruler: a tick and number for each bar that has room, and beat ticks where not too dense. */
export function paintRuler(sheet: Sheet, bars: readonly BarAt[], total: Ms): void {
  const { c, palette, width, top } = sheet;
  const { every, wide } = thinned(sheet, bars, total);
  const y = sheet.over + sheet.lanes * LANE + RULER / 2 + 1;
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
    if ((next - x) / (beats.length + 1) >= BEAT_SPACING) {
      c.strokeStyle = palette.faint;
      for (const beat of beats) {
        const bx = Math.round(sheet.x(beat)) + 0.5;
        if (bx >= 0 && bx <= width) sheet.line(bx, foot - 3, bx, foot);
      }
    }
    if (x < -2 || x > width) return;
    const numbered = bar.number % every === 0;
    // zoomed far out, unnumbered bars lose their tick too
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
 * The playhead, playing or at rest. Over a copy's paper (`papered`: how much paper is shown) it
 * runs down the whole sheet in a light colour.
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

/** Each pedal row's label at its left end, on the roll's ground, at opacity `pedalled`. */
export function paintPedalNames(sheet: Sheet, pedals: PedalRows, pedalled: number): void {
  const { c, palette } = sheet;
  if (pedalled <= 0.01) return;
  c.font = `400 10.5px ${palette.sans}`;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  pedals.forEach(([, label], row) => {
    const y = sheet.pedalRow(row) + PEDAL / 2 + 0.5;
    c.globalAlpha = pedalled;
    c.fillStyle = palette.roll;
    c.fillRect(0, y - PEDAL / 2 - 2, sheet.gutter + c.measureText(label).width + 6, PEDAL_ROW);
    c.fillStyle = palette.faint;
    c.fillText(label, sheet.gutter, y);
  });
  c.globalAlpha = 1;
}

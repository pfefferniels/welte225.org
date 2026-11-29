// The paper roll drawn (paper.ts): the roll's tracks in place of the staff, the bass at the bottom,
// a key at its pitch less 13 and the expression's tracks at both edges; every hole of the text at
// its own place along the roll, a note's dark and the expression's gray where there is no paper
// under them, outlined lightly where a copy's scan lies there (scans.ts), so that the paper is
// what is seen. What an edit inserted since the stop before is marked in one colour; what it
// deleted is emptied to a dashed outline in another and stays as a trace. On the way from the
// takes' readings the readings of the first version's take become its holes.
import type { Ms } from '../shared/units.ts';
import { ASIDE, readingBar } from './base-notes.ts';
import type { Base } from './base.ts';
import { clamp, type Rect } from './geometry.ts';
import type { Standing } from './levels.ts';
import { ease } from './motion.ts';
import { AROUND, ELSEWHERE } from './notes.ts';
import { presenceOf, type Hole, type Paper, type Stretch } from './paper.ts';
import { creditOf, type Band, type Scans } from './scans.ts';
import type { Sheet } from './sheet.ts';
import type { BarAt } from './staves.ts';
import type { Thing } from './types.ts';

/**
 * The tracks the band holds: the hundred of the tracker bar, the paper's edges beyond them, and a
 * little of what the scans show beside the paper.
 */
const FIRST = -2;
const LAST = 102.5;
/** The tracker bar: its tracks, and those among them that sound keys (the rest work the expression and the pedals). */
export const TRACKS: readonly [number, number] = [1, 100];
export const KEYS: readonly [number, number] = [11, 90];
/** A key's track is its pitch less this. */
export const KEY_OFFSET = 13;
/** How tall a hole is, of its track: as the scans have them. */
const TALL = 0.72;

const STRENGTH: Readonly<Record<Standing, number>> = { own: 1, around: AROUND, beside: ELSEWHERE };
type StandingOf = ((note: { id: string | null; date: number; pitch: number }) => Standing) | null;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Where the roll's width lies on the sheet: all of its height under the ruler. */
export function bandOf(sheet: Sheet): Band {
  const top = sheet.top + 2;
  const bottom = sheet.height - 4;
  const rowH = (bottom - top) / (LAST - FIRST);
  return { top, bottom, rowH, y: (track) => bottom - (track - FIRST) * rowH };
}

/** Where the fader is on the paper: on the way from stop `way` to the next (−1: from the readings to the first), `gone` of it done. */
export interface PaperAt {
  readonly way: number;
  readonly gone: number;
}

/** How an outline is drawn: whole, finely dashed as a reading set aside is, or dashed as the trace of a hole. */
type Dash = 'whole' | 'fine' | 'trace';
const DASHES: Readonly<Record<Dash, readonly number[]>> = { whole: [], fine: [2, 2], trace: [3, 2] };

/**
 * Rounded boxes to be filled and outlined, those that look alike in one path each. A box's ends
 * are round, as a hole's are, unless `corner` says how round.
 */
class Boxes {
  readonly #fills = new Map<string, { colour: string; alpha: number; corner: number; rects: Rect[] }>();
  readonly #strokes = new Map<
    string,
    { colour: string; alpha: number; width: number; dash: Dash; corner: number; rects: Rect[] }
  >();

  fill(colour: string, alpha: number, r: Rect, corner = Infinity): void {
    if (alpha <= 0.01) return;
    const a = Math.round(alpha * 100) / 100;
    const key = `${colour} ${a} ${corner}`;
    const there = this.#fills.get(key);
    if (there) there.rects.push(r);
    else this.#fills.set(key, { colour, alpha: a, corner, rects: [r] });
  }

  stroke(colour: string, alpha: number, width: number, dash: Dash, r: Rect, corner = Infinity): void {
    if (alpha <= 0.01) return;
    const a = Math.round(alpha * 100) / 100;
    const key = `${colour} ${a} ${width} ${dash} ${corner}`;
    const there = this.#strokes.get(key);
    if (there) there.rects.push(r);
    else this.#strokes.set(key, { colour, alpha: a, width, dash, corner, rects: [r] });
  }

  draw(c: CanvasRenderingContext2D): void {
    const path = (rects: readonly Rect[], inset: number, corner: number): void => {
      c.beginPath();
      for (const r of rects) {
        const [w, h] = [Math.max(1, r.w - 2 * inset), Math.max(1, r.h - 2 * inset)];
        c.roundRect(r.x + inset, r.y + inset, w, h, Math.min(corner, w / 2, h / 2));
      }
    };
    for (const { colour, alpha, corner, rects } of this.#fills.values()) {
      c.globalAlpha = alpha;
      c.fillStyle = colour;
      path(rects, 0, corner);
      c.fill();
    }
    for (const { colour, alpha, width, dash, corner, rects } of this.#strokes.values()) {
      c.globalAlpha = alpha;
      c.strokeStyle = colour;
      c.lineWidth = width;
      c.setLineDash([...DASHES[dash]]);
      path(rects, width / 2, corner);
      c.stroke();
    }
    c.setLineDash([]);
    c.lineWidth = 1;
    c.globalAlpha = 1;
  }
}

/** The tracks where no paper lies: the tracker bar's two edges, where the keys end, a line under every C. */
function paintTracks(sheet: Sheet, band: Band, amount: number): void {
  const { c, palette, gutter, width } = sheet;
  if (amount <= 0.01) return;
  c.lineWidth = 1;
  const line = (track: number): void => {
    const y = Math.round(band.y(track)) + 0.5;
    sheet.line(gutter, y, width, y);
  };
  c.strokeStyle = palette.grid;
  c.globalAlpha = 0.7 * amount;
  for (let track = KEYS[0]; track <= KEYS[1]; track++) if ((track + KEY_OFFSET) % 12 === 0) line(track - 0.5);
  c.strokeStyle = palette.faint;
  c.globalAlpha = 0.45 * amount;
  for (const edge of [KEYS[0] - 0.5, KEYS[1] + 0.5]) line(edge);
  c.globalAlpha = 0.8 * amount;
  for (const edge of [TRACKS[0] - 0.5, TRACKS[1] + 0.5]) line(edge);
  c.globalAlpha = 1;
}

/** A line of small words in a corner of the band: on the paper light on dark, off it muted. */
function paintCaption(sheet: Sheet, band: Band, text: string, onPaper: boolean, alpha: number): void {
  const { c, palette, width } = sheet;
  if (alpha <= 0.01 || text === '') return;
  c.font = `400 10.5px ${palette.sans}`;
  c.textBaseline = 'middle';
  c.textAlign = 'right';
  const w = c.measureText(text).width;
  const [x, y] = [width - 10, band.bottom - 13];
  c.globalAlpha = alpha * (onPaper ? 0.5 : 0.85);
  c.fillStyle = onPaper ? '#000000' : palette.roll;
  sheet.rounded(x - w - 7, y - 9, w + 14, 18, 9);
  c.fill();
  c.globalAlpha = alpha;
  c.fillStyle = onPaper ? '#ffffff' : palette.muted;
  c.fillText(text, x, y + 0.5);
  c.globalAlpha = 1;
  c.textAlign = 'left';
}

/** What a frame of the paper needs besides the paper itself. */
export interface PaperFrame {
  readonly at: PaperAt;
  /** The takes' readings, for the way from them to the first stop's holes. */
  readonly base: Base | null;
  readonly scans: Scans;
  readonly bars: readonly BarAt[];
  readonly total: Ms;
  readonly standing: StandingOf;
  /** The stretch that is played for the idea chosen, on the page's clock: the paper beside it is washed. */
  readonly passage: Stretch | null;
  readonly now: number;
}

/**
 * The paper where the fader is. Returns the holes as they are drawn, for the pointer, and how much
 * paper lies under them (0 to 1): what is drawn over it by others is drawn light by that much.
 */
export function paintPaper(
  sheet: Sheet,
  band: Band,
  paper: Paper,
  { at, base, scans, bars, total, standing, passage, now }: PaperFrame,
): { things: (Rect & { readonly thing: Thing })[]; papered: number } {
  const { c, palette, gutter, width } = sheet;
  const { way, gone } = at;
  const first = way < 0;
  // how much of the paper's own view there is: all of it but on the way from the readings
  const show = first ? ease(gone) : 1;
  const [from, to] = [paper.stops.at(Math.max(0, way)), paper.stops.at(way + 1)];
  if (!from) return { things: [], papered: 0 };

  // the scans: the copy of the stop that is left under the copy of the stop that is come to
  const coming = first ? 0 : ease(gone);
  const under =
    from.copy && !first && coming < 0.999 ? scans.paint(sheet, band, from.copy, paper, 1, now) : 0;
  const over = to?.copy && coming > 0 ? scans.paint(sheet, band, to.copy, paper, coming, now) * coming : 0;
  const papered = Math.max(under, over);
  paintTracks(sheet, band, show * (1 - papered));

  // an idea is chosen: the paper beside its passage goes pale, as the holes there do
  if (passage && standing && papered > 0.01) {
    const [xa, xb] = [sheet.x(passage.ms), sheet.x(passage.msEnd)];
    c.fillStyle = palette.roll;
    c.globalAlpha = 0.62 * papered;
    if (xa > gutter) c.fillRect(gutter, band.top, xa - gutter, band.bottom - band.top);
    if (xb < width) c.fillRect(Math.max(gutter, xb), band.top, width - xb, band.bottom - band.top);
    c.globalAlpha = 1;
  }
  paintBarsOn(sheet, band, bars, total, show, papered);

  const boxes = new Boxes();
  const things: (Rect & { readonly thing: Thing })[] = [];
  const tall = clamp(band.rowH * TALL, 2, 12);
  const rectOf = (hole: Hole, lies: Stretch): Rect => ({
    x: sheet.x(lies.ms),
    y: band.y(hole.track) - tall / 2,
    w: Math.max(2, (lies.msEnd - lies.ms) * sheet.ppt),
    h: tall,
  });
  const strengthOf = (hole: Hole): number =>
    standing ? STRENGTH[standing({ id: hole.note, date: hole.date, pitch: hole.pitch })] : 1;
  const inkOf = (hole: Hole): readonly [string, number] =>
    hole.key ? [palette.ink, 0.85] : [palette.muted, 0.62];

  // from the readings: those of the first version's take move to its holes and become them
  const moved = new Set<Hole>();
  const takes = base?.readings.takes ?? [];
  const take = takes.findIndex(({ version }) => version === from.version.id);
  const read = take < 0 ? undefined : paper.readFrom.at(take);
  if (first && base && read) {
    const e = ease(gone);
    for (const note of base.readings.notes) {
      const reading = note.readings[take];
      const hole = read.get(note.id);
      if (!reading || !hole?.in[0]) continue;
      moved.add(hole);
      const [a, b] = [readingBar(sheet, takes.length, note.written, reading, take), rectOf(hole, hole.at[0])];
      const r = { x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e), w: lerp(a.w, b.w, e), h: lerp(a.h, b.h, e) };
      if (!sheet.seen(r.x - 4, r.x + r.w + 4)) continue;
      const strength = strengthOf(hole);
      const taken = take === note.base;
      // a bar's corners, on their way to a hole's round ends
      const corner = lerp(2, tall / 2, e);
      // a reading set aside, faint and dashed in its take's colour, comes forward as the hole it is read from
      const colour = palette.takes[take % palette.takes.length];
      boxes.fill(colour, (taken ? 1 : ASIDE) * a.ink * (1 - e) * strength, r, corner);
      boxes.stroke(
        palette.ink,
        (taken ? 0.8 : 0.7) * (1 - e) * strength,
        0.8,
        taken ? 'whole' : 'fine',
        r,
        corner,
      );
      boxes.fill(inkOf(hole)[0], inkOf(hole)[1] * e * strength, r, corner);
      if (e >= 0.5) things.push({ thing: { kind: 'hole', id: hole.symbol.id }, ...r });
    }
  }

  const k = clamp(way, 0, paper.stops.length - 1);
  const next = Math.min(k + 1, paper.stops.length - 1);
  const along = first ? 0 : gone;
  for (const hole of paper.holes) {
    if (moved.has(hole)) continue;
    const { there, come, trace } = presenceOf(hole, way, first ? 0 : gone, paper);
    if (show <= 0.003 || (there <= 0.01 && trace <= 0.01)) continue;
    const lies = {
      ms: lerp(hole.at[k].ms, hole.at[next].ms, along),
      msEnd: lerp(hole.at[k].msEnd, hole.at[next].msEnd, along),
    };
    const r = rectOf(hole, lies);
    if (!sheet.seen(r.x - 4, r.x + r.w + 4)) continue;
    const strength = strengthOf(hole) * show;
    const [ink, solid] = inkOf(hole);
    const plain = Math.max(0, there - come);
    // an outline lies round the hole in the paper, not on its edge
    const round = { x: r.x - 1.5, y: r.y - 1.5, w: r.w + 3, h: r.h + 3 };
    boxes.fill(ink, solid * plain * (1 - papered) * strength, r);
    boxes.fill(palette.came, 0.92 * come * (1 - papered) * strength, r);
    boxes.stroke(palette.onPaper, 0.5 * plain * papered * strength, 0.8, 'whole', round);
    boxes.fill(palette.cameOnPaper, 0.2 * come * papered * strength, round);
    boxes.stroke(palette.cameOnPaper, 0.95 * come * papered * strength, 1.5, 'whole', round);
    boxes.stroke(palette.went, 0.95 * trace * (1 - papered) * strength, 1.2, 'trace', r);
    boxes.stroke(palette.wentOnPaper, 0.95 * trace * papered * strength, 1.4, 'trace', round);
    if (show >= 0.5 && there + trace >= 0.5)
      things.push({ thing: { kind: 'hole', id: hole.symbol.id }, ...round });
  }
  c.save();
  c.beginPath();
  c.rect(gutter, band.top - 2, width - gutter, band.bottom - band.top + 4);
  c.clip();
  boxes.draw(c);
  c.restore();

  // whose paper it is, where it is shown; and where it could not be had, that it is missing
  for (const [stop, amount] of [
    [first ? null : from, 1 - coming],
    [to, coming],
  ] as const) {
    if (!stop?.copy) continue;
    const credit = creditOf(stop.copy.scan);
    if (scans.failed(stop.copy))
      paintCaption(sheet, band, `The scan of ${stop.copy.siglum} could not be fetched`, false, amount);
    else
      paintCaption(
        sheet,
        band,
        `${stop.copy.siglum} · scan: ${credit?.holder ?? stop.copy.keeper ?? ''}`,
        true,
        amount * papered,
      );
  }
  return { things, papered };
}

/** The bars over the band: on the paper light, and where the band reaches below the staves' floor, as above it. */
function paintBarsOn(
  sheet: Sheet,
  band: Band,
  bars: readonly BarAt[],
  total: Ms,
  show: number,
  papered: number,
): void {
  const { c, palette, gutter, width, floor } = sheet;
  const wide = (total * sheet.ppt) / Math.max(1, bars.length);
  // from afar not every bar has a line: as the ruler has it
  const every = [1, 2, 5, 10, 20, 50].find((n) => n * wide >= 26) ?? 100;
  c.lineWidth = 1;
  for (const { bar, ms } of bars) {
    const x = Math.round(sheet.x(ms)) + 0.5;
    if (x < gutter || x > width || (bar.number % every !== 0 && wide < 10)) continue;
    c.strokeStyle = palette.muted;
    c.globalAlpha = 0.7 * show * (1 - papered);
    if (c.globalAlpha > 0.01) sheet.line(x, floor, x, band.bottom);
    c.strokeStyle = palette.onPaper;
    c.globalAlpha = 0.3 * papered;
    if (c.globalAlpha > 0.01) sheet.line(x, band.top, x, band.bottom);
  }
  c.globalAlpha = 1;
}

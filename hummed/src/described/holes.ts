// A copy's paper drawn (paper.ts): the roll's tracks over the whole sheet, the bass at the bottom,
// and under them the copy's scan (scans.ts), which is what is seen: a photograph of the roll. Over
// it only what is to be told apart is drawn: an outline round a hole that is marked as come or as
// gone, round the one pointed at, and round those of the idea that is chosen; and, dashed, the
// place of a hole the paper lacks. Where the scan has not come, or cannot be had, the holes are
// drawn themselves, a note's dark and the expression's gray, between the edges of the tracker bar.
// On the way from the takes' readings, the readings of the take the copy stands for become its
// holes.
//
// The band has the height it needs: the whole width of the paper in the sheet while that is the
// taller, and from the zoom on at which a millimetre across would be less than a millimetre
// along, as tall as that: the paper then keeps its shape as it is gone into. It is scrolled down
// as well as along, and a little beyond its edges, so that what lies under a panel can be drawn
// clear of it.
import { ASIDE, readingBar } from './base-notes.ts';
import type { Base } from './base.ts';
import { clamp, type Rect } from './geometry.ts';
import type { Track } from './layers/types.ts';
import type { Standing } from './levels.ts';
import { ease } from './motion.ts';
import { AROUND, ELSEWHERE } from './notes.ts';
import type { Hole, Paper, PaperCopy } from './paper.ts';
import type { Scans } from './scans.ts';
import type { Sheet } from './sheet.ts';
import type { Thing } from './types.ts';

/** The tracks the band holds: the hundred of the tracker bar, and the paper's edges beyond them. */
const FIRST = -1.5;
const LAST = 102;
/** The tracker bar: its tracks, and those among them that sound keys (the rest work the expression and the pedals). */
export const TRACKS: readonly [number, number] = [1, 100];
export const KEYS: readonly [number, number] = [11, 90];
/** How tall a hole is, of its track: as the scans have them. */
const TALL = 0.72;
/** The track the paper is scrolled to down the sheet when it is first taller than it: the middle of the keys in use. */
export const MIDDLE: Track = 46;

const STRENGTH: Readonly<Record<Standing, number>> = { own: 1, around: AROUND, beside: ELSEWHERE };
type StandingOf = ((note: { id: string | null; date: number; pitch: number }) => Standing) | null;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Where the roll's width lies on the canvas: a track's middle, and how tall a track is. */
export interface Band {
  readonly top: number;
  readonly bottom: number;
  readonly rowH: number;
  /** How far it can be scrolled down, and how far it is scrolled where it lies whole under the ruler. */
  readonly over: number;
  readonly rest: number;
  /** Whether it is taller than the sheet has room for. */
  readonly tall: boolean;
  y(track: Track): number;
  /** The track at a height of the sheet, with its fraction. */
  trackAt(y: number): number;
}

/**
 * Where a copy's paper lies on the sheet: all of the sheet's height under the ruler, or, gone into
 * so far that a track would be flatter than it is on the paper, as tall as the paper is. It is
 * scrolled down by `sheet.down`, and can be drawn up and down until its edge is at the sheet's
 * middle: the panels over the roll's corners hide no hole for good.
 */
export function bandOf(
  sheet: Pick<Sheet, 'height' | 'top' | 'ppt' | 'down'>,
  { copy }: Pick<PaperCopy, 'copy'>,
  paper: Pick<Paper, 'speed'>,
): Band {
  const room = sheet.height - 4 - (sheet.top + 2);
  const rows = LAST - FIRST;
  // a track is so many millimetres across, and a millimetre along the roll so many pixels
  const even = (sheet.ppt / paper.speed) * (copy.scan.separation / copy.scan.pxPerMm);
  const rowH = Math.max(room / rows, even);
  const rest = Math.max(0, room / 2);
  const over = Math.max(0, rowH * rows - room) + 2 * rest;
  const top = sheet.top + 2 + rest - clamp(sheet.down, 0, over);
  return {
    top,
    bottom: top + rowH * rows,
    rowH,
    over,
    rest,
    tall: rowH * rows > room + 0.5,
    y: (track) => top + (LAST - track) * rowH,
    trackAt: (y) => LAST - (y - top) / rowH,
  };
}

/** How an outline is drawn: whole, finely dashed as a reading set aside is, or dashed as the place of a hole that is not there. */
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

/** Where no paper lies: the tracker bar's two edges, and where its keys end. */
function paintTracks(sheet: Sheet, band: Band, amount: number): void {
  const { c, palette, width } = sheet;
  if (amount <= 0.01) return;
  c.lineWidth = 1;
  c.strokeStyle = palette.faint;
  for (const [edge, alpha] of [
    [KEYS[0] - 0.5, 0.35],
    [KEYS[1] + 0.5, 0.35],
    [TRACKS[0] - 0.5, 0.7],
    [TRACKS[1] + 0.5, 0.7],
  ] as const) {
    const y = Math.round(band.y(edge)) + 0.5;
    c.globalAlpha = alpha * amount;
    sheet.line(0, y, width, y);
  }
  c.globalAlpha = 1;
}

/** What a frame of a copy's stop needs besides the paper itself. */
export interface CopyFrame {
  /** How far the fader has come from the takes' readings, 0 to 1. */
  readonly gone: number;
  /** The takes' readings, for the way from them to the holes. */
  readonly base: Base | null;
  readonly scans: Scans;
  readonly standing: StandingOf;
  /** The stretch that is played for the idea chosen, on the page's clock: the paper beside it is washed. */
  readonly passage: { readonly ms: number; readonly msEnd: number } | null;
  /** The hole that is pointed at, by its symbol's id. */
  readonly pointed: string | null;
  readonly now: number;
}

/**
 * A copy's paper where the fader is. Returns the holes as they are drawn, for the pointer, and how
 * much paper lies under them (0 to 1): what is drawn over it by others is drawn light by that much.
 */
export function paintCopy(
  sheet: Sheet,
  band: Band,
  paper: Paper,
  copy: PaperCopy,
  { gone, base, scans, standing, passage, pointed, now }: CopyFrame,
): { things: (Rect & { readonly thing: Thing })[]; papered: number } {
  const { c, palette, width } = sheet;
  const show = ease(gone);
  const papered = scans.paint(sheet, band, copy.copy, paper, show, now) * show;
  paintTracks(sheet, band, show * (1 - papered));
  const [top, bottom] = [Math.max(band.top, sheet.top - 4), Math.min(band.bottom, sheet.height)];

  // an idea is chosen: the paper beside its passage goes pale, as the holes there do
  if (passage && standing && papered > 0.01) {
    const [xa, xb] = [sheet.x(passage.ms), sheet.x(passage.msEnd)];
    c.fillStyle = palette.roll;
    c.globalAlpha = 0.62 * papered;
    if (xa > 0) c.fillRect(0, top, xa, bottom - top);
    if (xb < width) c.fillRect(Math.max(0, xb), top, width - xb, bottom - top);
    c.globalAlpha = 1;
  }

  const boxes = new Boxes();
  const things: (Rect & { readonly thing: Thing })[] = [];
  const tall = Math.max(2, band.rowH * TALL);
  const rectOf = (hole: Hole): Rect => ({
    x: sheet.x(hole.ms),
    y: band.y(hole.track) - tall / 2,
    w: Math.max(2, (hole.msEnd - hole.ms) * sheet.ppt),
    h: tall,
  });
  const standingOf = (hole: Hole): Standing | null =>
    standing ? standing({ id: hole.note, date: hole.date, pitch: hole.pitch }) : null;
  const inkOf = (hole: Hole): readonly [string, number] =>
    hole.key ? [palette.ink, 0.85] : [palette.muted, 0.62];

  // from the readings: those of the take the copy stands for move to its holes and become them
  const moved = new Set<Hole>();
  const takes = base?.readings.takes ?? [];
  if (gone < 1 && base && copy.take >= 0) {
    for (const note of base.readings.notes) {
      const reading = note.readings[copy.take];
      const hole = copy.readFrom.get(note.id);
      if (!reading || !hole || hole.lacking) continue;
      moved.add(hole);
      const [a, b] = [readingBar(sheet, takes.length, note.written, reading, copy.take), rectOf(hole)];
      const r = {
        x: lerp(a.x, b.x, show),
        y: lerp(a.y, b.y, show),
        w: lerp(a.w, b.w, show),
        h: lerp(a.h, b.h, show),
      };
      if (!sheet.seen(r.x - 4, r.x + r.w + 4)) continue;
      const strength = STRENGTH[standingOf(hole) ?? 'own'];
      const taken = copy.take === note.base;
      // a bar's corners, on their way to a hole's round ends
      const corner = lerp(2, tall / 2, show);
      // a reading set aside, faint and dashed in its take's colour, comes forward as the hole it is read from
      const colour = palette.takes[copy.take % palette.takes.length];
      boxes.fill(colour, (taken ? 1 : ASIDE) * a.ink * (1 - show) * strength, r, corner);
      boxes.stroke(
        palette.ink,
        (taken ? 0.8 : 0.7) * (1 - show) * strength,
        0.8,
        taken ? 'whole' : 'fine',
        r,
        corner,
      );
      boxes.fill(inkOf(hole)[0], inkOf(hole)[1] * show * (1 - papered) * strength, r, corner);
    }
  }

  for (const hole of copy.holes) {
    const r = rectOf(hole);
    if (show <= 0.003 || !sheet.seen(r.x - 4, r.x + r.w + 4) || r.y > bottom || r.y + r.h < top) continue;
    const stands = standingOf(hole);
    const strength = STRENGTH[stands ?? 'own'] * show;
    // an outline lies round the hole in the paper, not on its edge
    const round = { x: r.x - 1.5, y: r.y - 1.5, w: r.w + 3, h: r.h + 3 };
    const [ink, solid] = inkOf(hole);
    if (hole.lacking) {
      // the paper has no such hole: where it would lie
      boxes.stroke(palette.muted, 0.9 * (1 - papered) * strength, 1.2, 'trace', r);
      boxes.stroke(palette.onPaper, 0.95 * papered * strength, 1.4, 'trace', round);
    } else if (hole.mark) {
      const [off, on] =
        hole.mark === 'came' ? [palette.came, palette.cameOnPaper] : [palette.went, palette.wentOnPaper];
      if (!moved.has(hole)) boxes.fill(off, 0.92 * (1 - papered) * strength, r);
      boxes.fill(on, 0.2 * papered * strength, round);
      boxes.stroke(on, 0.95 * papered * strength, 1.5, 'whole', round);
    } else {
      if (!moved.has(hole)) boxes.fill(ink, solid * (1 - papered) * strength, r);
      // what is the chosen idea's own is told apart from the rest of the paper
      if (stands === 'own') boxes.stroke(palette.onPaper, 0.7 * papered * show, 0.9, 'whole', round);
    }
    if (hole.symbol.id === pointed) {
      boxes.stroke(palette.onPaper, papered * show, 2, 'whole', round);
      boxes.stroke(palette.ink, (1 - papered) * show, 1.5, 'whole', round);
    }
    if (show >= 0.5) things.push({ thing: { kind: 'hole', id: hole.symbol.id }, ...round });
  }
  c.save();
  c.beginPath();
  c.rect(0, top, width, bottom - top);
  c.clip();
  boxes.draw(c);
  c.restore();
  return { things, papered };
}

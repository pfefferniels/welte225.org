// A copy's paper drawn (paper.ts): the tracker bar's tracks across the sheet, bass at the bottom,
// over the copy's scan (scans.ts). Over the scan only outlines are drawn: holes marked came or went,
// the hole pointed at, and dashed, holes the paper lacks. Where there is no scan the holes
// themselves are drawn, notes dark and expression grey. Coming from the emulation, the readings of
// the copy's take, alone on its branch and each in its copy's colour, turn into its holes: as long as
// the holes, as tall as one another; a reading no hole of the copy stands for fades as the paper
// comes.
//
// The band fills the sheet's height until, zoomed in, a millimetre across would be drawn smaller
// than one along; from there it keeps the paper's proportions and scrolls vertically.
import { ASIDE, comeForward, copyColour, lookOf, readingRect } from './base-roll.ts';
import type { Base } from './base.ts';
import { clamp, lerp, type Rect } from './geometry.ts';
import type { Track } from './layers/types.ts';
import { ease } from './motion.ts';
import type { Hole, Paper, PaperCopy } from './paper.ts';
import type { Scans } from './scans.ts';
import type { Sheet } from './sheet.ts';
import type { Thing } from './types.ts';

/** The tracks the band spans: the tracker bar's hundred and the paper's edges beyond them. */
const FIRST = -1.5;
const LAST = 102;
/** The tracker bar's tracks, and those that sound keys (the rest work expression and pedals). */
export const TRACKS: readonly [number, number] = [1, 100];
export const KEYS: readonly [number, number] = [11, 90];
/** A hole's height as a share of its track, as on the scans. */
const TALL = 0.72;
/** The track centred when a tall paper is first shown: the middle of the keys in use. */
export const MIDDLE: Track = 46;

/** Where the roll's width lies on the sheet. */
export interface Band {
  readonly top: number;
  readonly bottom: number;
  /** A track's height. */
  readonly rowH: number;
  /** How far it can be scrolled down, and the scroll at which it lies whole under the ruler. */
  readonly over: number;
  readonly rest: number;
  /** Whether it is taller than the sheet's room. */
  readonly tall: boolean;
  /** A track's middle. */
  y(track: Track): number;
  /** The (fractional) track at a height. */
  trackAt(y: number): number;
}

/**
 * Where a copy's paper lies: the sheet's height under the ruler, or as tall as the paper's
 * proportions need when zoomed in, scrolled by `sheet.down`. It scrolls until either edge reaches
 * the sheet's middle, so no hole stays hidden under a panel.
 */
export function bandOf(
  sheet: Pick<Sheet, 'height' | 'top' | 'ppt' | 'down'>,
  { copy }: Pick<PaperCopy, 'copy'>,
  paper: Pick<Paper, 'speed'>,
): Band {
  const room = sheet.height - 4 - (sheet.top + 2);
  const rows = LAST - FIRST;
  // a track's width in mm, at the pixels per mm along the roll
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

/** An outline's dash: solid, fine like a reading set aside, or the trace of a hole the paper lacks. */
type Dash = 'whole' | 'fine' | 'trace';
const DASHES: Readonly<Record<Dash, readonly number[]>> = { whole: [], fine: [2, 2], trace: [3, 2] };

/** Rounded boxes batched by look into one path each. Ends are fully round, like a hole's, unless `corner` says otherwise. */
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

/** Where there is no paper: the tracker bar's edges and the edges of its key tracks. */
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

/** What a frame at a copy needs besides the paper. */
export interface CopyFrame {
  /** How far the fader has come from the emulation, 0 to 1. */
  readonly gone: number;
  /** How far the copy's take stands alone, its readings each whole and in its copy's colour (`Rests`). */
  readonly alone: number;
  /** The takes' readings, which turn into the holes. */
  readonly base: Base | null;
  readonly scans: Scans;
  /** The hole pointed at, by its symbol's id. */
  readonly pointed: string | null;
  readonly now: number;
}

/**
 * A copy's paper. Returns its holes for the pointer, and how much scan lies under them (0 to 1),
 * by which marks drawn over it are lightened.
 */
export function paintCopy(
  sheet: Sheet,
  band: Band,
  paper: Paper,
  copy: PaperCopy,
  { gone, alone, base, scans, pointed, now }: CopyFrame,
): { things: (Rect & { readonly thing: Thing })[]; papered: number } {
  const { c, palette, width } = sheet;
  const show = ease(gone);
  const papered = scans.paint(sheet, band, copy.copy, paper, show, now) * show;
  paintTracks(sheet, band, show * (1 - papered));
  const [top, bottom] = [Math.max(band.top, sheet.top - 4), Math.min(band.bottom, sheet.height)];

  const boxes = new Boxes();
  const things: (Rect & { readonly thing: Thing })[] = [];
  const tall = Math.max(2, band.rowH * TALL);
  const rectOf = (hole: Hole): Rect => ({
    x: sheet.x(hole.ms),
    y: band.y(hole.track) - tall / 2,
    w: Math.max(2, (hole.msEnd - hole.ms) * sheet.ppt),
    h: tall,
  });
  const inkOf = (hole: Hole): readonly [string, number] =>
    hole.key ? [palette.ink, 0.85] : [palette.muted, 0.62];

  // the readings of the copy's take move to their holes and become them; one without a hole fades
  const moved = new Set<Hole>();
  if (gone < 1 && base && copy.take >= 0) {
    const own = copyColour(sheet, copy.take);
    const forward = comeForward(alone);
    for (const note of base.readings.notes) {
      const reading = note.readings[copy.take];
      if (!reading) continue;
      const found = copy.readFrom.get(note.id);
      const hole = found && !found.lacking ? found : null;
      if (hole) moved.add(hole);
      const a = readingRect(sheet, note, reading);
      const b = hole ? rectOf(hole) : a;
      const r = {
        x: lerp(a.x, b.x, show),
        y: lerp(a.y, b.y, show),
        w: lerp(a.w, b.w, show),
        h: lerp(a.h, b.h, show),
      };
      if (!sheet.seen(r.x - 4, r.x + r.w + 4)) continue;
      // a note's corners rounding into a hole's ends
      const corner = hole ? lerp(2.5, tall / 2, show) : 2.5;
      // as the emulation has it where the branches meet, then alone: a reading set aside or read
      // alike comes forward whole, in its copy's colour
      const look = lookOf(sheet, note, copy.take);
      const solid = look.taken || look.alike;
      const colour = sheet.mix(look.colour, own, forward);
      boxes.fill(colour, lerp(solid ? 1 : ASIDE, 1, forward) * a.ink * (1 - show), r, corner);
      if (!solid) boxes.stroke(colour, 0.95 * (1 - show) * (1 - forward), 1, 'fine', r, corner);
      if (hole) boxes.fill(inkOf(hole)[0], inkOf(hole)[1] * show * (1 - papered), r, corner);
    }
  }

  for (const hole of copy.holes) {
    const r = rectOf(hole);
    if (show <= 0.003 || !sheet.seen(r.x - 4, r.x + r.w + 4) || r.y > bottom || r.y + r.h < top) continue;
    // an outline goes round the hole, not on its edge
    const round = { x: r.x - 1.5, y: r.y - 1.5, w: r.w + 3, h: r.h + 3 };
    const [ink, solid] = inkOf(hole);
    if (hole.lacking) {
      boxes.stroke(palette.muted, 0.9 * (1 - papered) * show, 1.2, 'trace', r);
      boxes.stroke(palette.onPaper, 0.95 * papered * show, 1.4, 'trace', round);
    } else if (hole.mark) {
      const [off, on] =
        hole.mark === 'came' ? [palette.came, palette.cameOnPaper] : [palette.went, palette.wentOnPaper];
      if (!moved.has(hole)) boxes.fill(off, 0.92 * (1 - papered) * show, r);
      boxes.fill(on, 0.2 * papered * show, round);
      boxes.stroke(on, 0.95 * papered * show, 1.5, 'whole', round);
    } else if (!moved.has(hole)) boxes.fill(ink, solid * (1 - papered) * show, r);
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

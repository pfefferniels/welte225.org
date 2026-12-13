// The versions of the roll drawn (versions.ts): the tracker bar's tracks across the sheet, bass at
// the bottom, and the holes on them, as the place on the line of versions has them: the expression's
// grey, the notes in the colour of the copy whose take emulates the version (R1.1 green, R4 red),
// those of the versions between on the way from the one colour to the other. What a version changed
// since the one before it is seen only as it is made, nothing marked: from the one to the other the
// holes it took away fade out, those it moved go along their tracks to where it has them, and those
// it added fade in; back the other way, the same undone. Coming from the emulation, the readings of
// the earliest version's take, alone and each in its copy's colour, turn into its holes: as long as
// the holes, as tall as one another; a reading no hole stands for fades as the tracks come.
//
// The band fills the sheet's height until, zoomed in, a millimetre across would be drawn smaller
// than one along; from there it keeps the roll's proportions and scrolls vertically.
import { ASIDE, comeForward, copyColour, lookOf, readingRect } from './base-roll.ts';
import type { Base } from './base.ts';
import type { Rests } from './fader.ts';
import { clamp, lerp, smoothstep, type Rect } from './geometry.ts';
import type { Track } from './layers/types.ts';
import type { ThingAt } from './pointer.ts';
import type { Sheet } from './sheet.ts';
import { takesAlong, type Hole, type Timeline } from './versions.ts';

/** The tracks the band spans: the tracker bar's hundred and the roll's edges beyond them. */
const FIRST = -1.5;
const LAST = 102;
/** The tracker bar's tracks, and those that sound keys (the rest work expression and pedals). */
export const TRACKS: readonly [number, number] = [1, 100];
export const KEYS: readonly [number, number] = [11, 90];
/** A hole's height as a share of its track, as on the roll. */
const TALL = 0.72;
/**
 * The room kept clear under the ruler for the stop's panel and the captions, and over the controls
 * at the bottom, so that the expression's tracks at either edge, where most changes are, are seen.
 */
const CLEAR_TOP = 120;
const CLEAR_UNDER = 8;
/** The track centred when a tall band is first shown: the middle of the keys in use. */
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
 * Where the roll's width lies: the sheet's height under the ruler, or as tall as the roll's
 * proportions need when zoomed in, scrolled by `sheet.down`. It scrolls until either edge reaches
 * the sheet's middle, so no hole stays hidden under a panel.
 */
export function bandOf(
  sheet: Pick<Sheet, 'height' | 'top' | 'ppt' | 'down' | 'under'>,
  timeline: Pick<Timeline, 'speed' | 'pitch'>,
): Band {
  const clear = Math.min(CLEAR_TOP, Math.max(0, (sheet.height - sheet.top - sheet.under) / 4));
  const room = sheet.height - sheet.under - CLEAR_UNDER - (sheet.top + clear);
  const rows = LAST - FIRST;
  // a track's width, at the pixels per mm along the roll
  const even = (sheet.ppt / timeline.speed) * timeline.pitch;
  const rowH = Math.max(room / rows, even);
  const rest = Math.max(0, room / 2);
  const over = Math.max(0, rowH * rows - room) + 2 * rest;
  const top = sheet.top + clear + rest - clamp(sheet.down, 0, over);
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

/** An outline's dash: solid, or fine like a reading set aside. */
type Dash = 'whole' | 'fine';
const DASHES: Readonly<Record<Dash, readonly number[]>> = { whole: [], fine: [2, 2] };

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

/** The tracker bar's edges and the edges of its key tracks. */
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

/** What a frame of the versions needs besides the timeline. */
export interface VersionsFrame {
  /** What the stops after the emulation show (`Rests`): how far the readings are holes, and where on the line. */
  readonly rests: Rests;
  /** The takes' readings, which turn into the holes. */
  readonly base: Base | null;
  /** The hole pointed at, by its symbol's id; the change it is of, by its edit's id, whose holes are outlined too. */
  readonly pointed: string | null;
  readonly lit: string | null;
}

/**
 * Over which part of a step from one version to the next on the line the holes the later took away
 * fade out, those it moved go to where it has them, and those it added fade in: one after the other,
 * a little overlapping.
 */
export const GO: readonly [number, number] = [0, 0.45];
export const MOVE: readonly [number, number] = [0.25, 0.75];
export const COME: readonly [number, number] = [0.55, 1];

/**
 * How much of a hole shows a share `t` of the way from one version to the next, by whether each has
 * it: whole where both do, fading out where only the earlier does, in where only the later does.
 */
export function presenceOf(before: boolean, after: boolean, t: number): number {
  if (before === after) return Number(before);
  return before ? 1 - smoothstep(GO[0], GO[1], t) : smoothstep(COME[0], COME[1], t);
}

/**
 * The versions' holes as the frame has them, between two versions each change as far as it is made.
 * Returns the holes for the pointer.
 */
export function paintVersions(
  sheet: Sheet,
  band: Band,
  timeline: Timeline,
  { rests, base, pointed, lit }: VersionsFrame,
): { things: ThingAt[] } {
  const { c, palette, width } = sheet;
  const show = rests.holes;
  paintTracks(sheet, band, show);
  const [top, bottom] = [Math.max(band.top, sheet.top - 4), Math.min(band.bottom, sheet.height)];

  const boxes = new Boxes();
  const things: ThingAt[] = [];
  const tall = Math.max(2, band.rowH * TALL);
  const rectOf = (hole: Hole): Rect => ({
    x: sheet.x(hole.ms),
    y: band.y(hole.track) - tall / 2,
    w: Math.max(2, (hole.msEnd - hole.ms) * sheet.ppt),
    h: tall,
  });
  const seen = (r: Rect): boolean => sheet.seen(r.x - 4, r.x + r.w + 4) && r.y <= bottom && r.y + r.h >= top;
  // the notes in the colour of the copy whose take emulates the version, as at the emulation
  const takes = takesAlong(timeline.versions, rests.line);
  const notes = takes
    ? sheet.mix(copyColour(sheet, takes.from), copyColour(sheet, takes.to), takes.t)
    : palette.ink;
  const inkOf = (hole: Hole): readonly [string, number] => (hole.key ? [notes, 0.85] : [palette.muted, 0.62]);
  // the hole pointed at, and the others of the change it is of
  const outlined = new Set<string>(pointed === null ? [] : [pointed]);
  if (lit !== null)
    for (const { changes } of timeline.versions)
      for (const { edit, added, removed } of changes)
        if (edit.id === lit) for (const hole of [...added, ...removed]) outlined.add(hole.symbol.id);
  const outline = (r: Rect, amount: number): void => {
    boxes.stroke(palette.ink, amount, 1.5, 'whole', { x: r.x - 1.5, y: r.y - 1.5, w: r.w + 3, h: r.h + 3 });
  };

  // where on the line: between the version at `at` and the next, `t` of the way
  const last = timeline.versions.length - 1;
  const at = clamp(Math.floor(rests.line), 0, Math.max(0, last - 1));
  const t = clamp(rests.line - at, 0, 1);
  const presence = (hole: Hole): number =>
    last === 0 ? Number(hole.in[0]) : presenceOf(hole.in[at], hole.in[at + 1] ?? false, t);
  // the holes the next version moved, each going along its track from where it was to where it is
  const moving = timeline.versions.at(at + 1)?.moved ?? [];
  const goes = new Set(moving.flatMap((pair) => pair));
  const gone = smoothstep(MOVE[0], MOVE[1], t);

  // the readings of the earliest version's take move to their holes and become them; one without a
  // hole fades
  const becoming = new Set<Hole>();
  if (show < 1 && base) {
    const take = timeline.take;
    const own = copyColour(sheet, take);
    const forward = comeForward(rests.alone);
    for (const note of base.readings.notes) {
      const reading = note.readings[take];
      if (!reading) continue;
      const hole = timeline.readFrom.get(note.id) ?? null;
      if (hole) becoming.add(hole);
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
      // as the emulation has it, then alone: a reading set aside or read alike comes forward whole,
      // in its copy's colour
      const look = lookOf(sheet, note, take);
      const solid = look.taken || look.alike;
      const colour = sheet.mix(look.colour, own, forward);
      boxes.fill(colour, lerp(solid ? 1 : ASIDE, 1, forward) * a.ink * (1 - show), r, corner);
      if (!solid) boxes.stroke(colour, 0.95 * (1 - show) * (1 - forward), 1, 'fine', r, corner);
      if (hole) boxes.fill(inkOf(hole)[0], inkOf(hole)[1] * show, r, corner);
    }
  }

  if (show > 0.003) {
    for (const hole of timeline.holes) {
      if (goes.has(hole)) continue;
      const r = rectOf(hole);
      const here = presence(hole);
      if (here <= 0.003 || !seen(r)) continue;
      const [ink, solid] = inkOf(hole);
      if (!becoming.has(hole)) boxes.fill(ink, solid * show * here, r);
      if (outlined.has(hole.symbol.id)) outline(r, show * here);
      if (show >= 0.5 && here >= 0.5) things.push({ thing: { kind: 'hole', id: hole.symbol.id }, ...r });
    }
    for (const [was, now] of moving) {
      const [a, b] = [rectOf(was), rectOf(now)];
      const r = { x: lerp(a.x, b.x, gone), y: lerp(a.y, b.y, gone), w: lerp(a.w, b.w, gone), h: a.h };
      if (!seen(r)) continue;
      const [ink, solid] = inkOf(now);
      boxes.fill(ink, solid * show, r);
      // pointed at as the hole it is nearer
      const hole = gone < 0.5 ? was : now;
      if (outlined.has(was.symbol.id) || outlined.has(now.symbol.id)) outline(r, show);
      if (show >= 0.5) things.push({ thing: { kind: 'hole', id: hole.symbol.id }, ...r });
    }
  }

  c.save();
  c.beginPath();
  c.rect(0, top, width, bottom - top);
  c.clip();
  boxes.draw(c);
  c.restore();
  c.globalAlpha = 1;
  c.lineWidth = 1;
  return { things };
}

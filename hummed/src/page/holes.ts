// The versions of the roll drawn (versions.ts): the tracker bar's tracks across the sheet, bass at
// the bottom, and the holes on them, as the place on the line of versions has them, a hole one
// version has and the next has not fading as the fader goes from the one to the other: the
// expression's grey, the notes in the colour of the copy whose take emulates the version (R4 red,
// R1.1 green), those of the versions between on the way from the one colour to the other. What a version changed since the one before it on the line is marked as Roll
// Desk marks a version's edits: a green hull round what an edit added, a red one round what it took
// away, drawn dashed where it stood; a hole an edit moved along its track, dashed where it stood,
// with an arrow to where it went. Coming from the emulation, the readings of the preferred take, alone
// and each in its copy's colour, turn into its version's holes: as long as the holes, as tall as one
// another; a reading no hole stands for fades as the tracks come.
//
// The band fills the sheet's height until, zoomed in, a millimetre across would be drawn smaller
// than one along; from there it keeps the roll's proportions and scrolls vertically.
import { ASIDE, comeForward, copyColour, lookOf, readingRect } from './base-roll.ts';
import type { Base } from './base.ts';
import type { Rests } from './fader.ts';
import { clamp, hullOf, lerp, type Point, type Rect } from './geometry.ts';
import type { Track } from './layers/types.ts';
import { soft } from './marks.ts';
import type { ThingAt } from './pointer.ts';
import type { Sheet } from './sheet.ts';
import { movesOf, takesAlong, type Change, type Hole, type Timeline } from './versions.ts';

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
/** How far a hull round what a version changed keeps from its holes, and how close it comes. */
const PAD = 5;
const NEAR = 3;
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

/** An outline's dash: solid, fine like a reading set aside, or the trace of a hole taken away. */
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
  /** What the stops after the emulation show (`Rests`): how far the readings are holes, where on the line, what is marked. */
  readonly rests: Rests;
  /** The takes' readings, which turn into the holes. */
  readonly base: Base | null;
  /** The hole pointed at, by its symbol's id; the change pointed at, by its edit's id. */
  readonly pointed: string | null;
  readonly lit: string | null;
}

/** How each version's changes are drawn: Roll Desk's colours. */
interface ChangeLook {
  readonly fill: string;
  readonly line: string;
}

/** A change's holes laid out: its hulls' outlines, the ghosts of what it took away, its arrows. */
interface Laid {
  readonly change: Change;
  readonly hulls: readonly {
    readonly outline: readonly Point[];
    readonly look: ChangeLook;
    readonly box: Rect;
  }[];
  readonly ghosts: readonly { readonly r: Rect; readonly colour: string }[];
  readonly arrows: readonly (readonly [Rect, Rect])[];
}

/** Ends this many pixels apart or closer have not moved. */
const KEPT = 2;

/**
 * Where a hole moved, as Roll Desk tells it: an arrow at each end that moved, from where it was to
 * where it is, both ends being one where the hole kept its length (moved whole: at its start).
 */
export function movedEnds(was: Rect, now: Rect): (readonly [number, number])[] {
  const start = Math.abs(now.x - was.x) > KEPT;
  const end = Math.abs(now.x + now.w - (was.x + was.w)) > KEPT;
  const kept = Math.abs(now.w - was.w) <= KEPT;
  return [
    ...(start ? [[was.x, now.x] as const] : []),
    ...(end && !(start && kept) ? [[was.x + was.w, now.x + now.w] as const] : []),
  ];
}

/** An arrow from one place to another along a track, arched over it at `y`. */
function arrow(c: CanvasRenderingContext2D, x0: number, x1: number, y: number): void {
  const rise = clamp(Math.abs(x1 - x0) / 3, 5, 24);
  const [cx, cy] = [(x0 + x1) / 2, y - rise];
  c.beginPath();
  c.moveTo(x0, y);
  c.quadraticCurveTo(cx, cy, x1, y);
  c.stroke();
  // the head, along the curve's last tangent
  const angle = Math.atan2(y - cy, x1 - cx);
  const head = 5;
  c.beginPath();
  c.moveTo(x1, y);
  c.lineTo(x1 - head * Math.cos(angle - 0.45), y - head * Math.sin(angle - 0.45));
  c.lineTo(x1 - head * Math.cos(angle + 0.45), y - head * Math.sin(angle + 0.45));
  c.closePath();
  c.fill();
}

/**
 * The versions' holes as the frame has them, and what each version changed as far as it is marked.
 * Returns the holes and the changes' hulls for the pointer.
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

  // where on the line: between the version at `at` and the one before it
  const last = timeline.versions.length - 1;
  const at = clamp(Math.floor(rests.line), 0, Math.max(0, last - 1));
  const t = clamp(rests.line - at, 0, 1);
  const presence = (hole: Hole): number =>
    last === 0 ? Number(hole.in[0]) : lerp(Number(hole.in[at]), Number(hole.in[at + 1] ?? false), t);

  // the readings of the preferred take move to their holes and become them; one without a hole fades
  const moved = new Set<Hole>();
  if (show < 1 && base) {
    const take = timeline.take;
    const own = copyColour(sheet, take);
    const forward = comeForward(rests.alone);
    for (const note of base.readings.notes) {
      const reading = note.readings[take];
      if (!reading) continue;
      const hole = timeline.readFrom.get(note.id) ?? null;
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

  for (const hole of timeline.holes) {
    const r = rectOf(hole);
    const here = presence(hole);
    if (show <= 0.003 || here <= 0.003 || !seen(r)) continue;
    const [ink, solid] = inkOf(hole);
    if (!moved.has(hole)) boxes.fill(ink, solid * show * here, r);
    if (hole.symbol.id === pointed)
      boxes.stroke(palette.ink, show * here, 1.5, 'whole', {
        x: r.x - 1.5,
        y: r.y - 1.5,
        w: r.w + 3,
        h: r.h + 3,
      });
    if (show >= 0.5 && here >= 0.5) things.push({ thing: { kind: 'hole', id: hole.symbol.id }, ...r });
  }

  // what each version changed, as far as it is marked
  const looks = {
    added: { fill: palette.added, line: palette.addedLine },
    removed: { fill: palette.removed, line: palette.removedLine },
  } as const;
  const laid: (Laid & { readonly amount: number })[] = [];
  for (const version of timeline.versions) {
    const amount = (rests.said.changes[version.place] ?? 0) * show;
    if (amount <= 0.01) continue;
    for (const change of version.changes) {
      const { moved: pairs, added, removed } = movesOf(change);
      const all = [...change.added, ...change.removed].map(rectOf);
      if (!all.some(seen)) continue;
      const hull = (holes: readonly Hole[], look: ChangeLook): Laid['hulls'] => {
        if (holes.length === 0) return [];
        const rects = holes.map(rectOf);
        const outline = hullOf(rects, sheet.gutter - 60, width + 60, { pad: PAD, near: NEAR });
        const xs = outline.map(({ x }) => x);
        const ys = outline.map(({ y }) => y);
        const box = {
          x: Math.min(...xs),
          y: Math.min(...ys),
          w: Math.max(...xs) - Math.min(...xs),
          h: Math.max(...ys) - Math.min(...ys),
        };
        return [{ outline, look, box }];
      };
      laid.push({
        change,
        amount,
        hulls: [...hull(added, looks.added), ...hull(removed, looks.removed)],
        ghosts: [
          ...removed.map((hole) => ({ r: rectOf(hole), colour: palette.removedLine })),
          ...pairs.map(([was]) => ({ r: rectOf(was), colour: palette.moved })),
        ],
        arrows: pairs.map(([was, now]) => [rectOf(was), rectOf(now)] as const),
      });
    }
  }

  c.save();
  c.beginPath();
  c.rect(0, top, width, bottom - top);
  c.clip();
  // the hulls under the holes, their outlines and the rest over them
  for (const { hulls, amount, change } of laid) {
    const strong = change.edit.id === lit ? 1.6 : 1;
    for (const { outline, look } of hulls) {
      soft(c, outline);
      c.globalAlpha = Math.min(1, 0.32 * amount * strong);
      c.fillStyle = look.fill;
      c.fill();
    }
  }
  boxes.draw(c);
  for (const { hulls, ghosts, arrows, amount, change } of laid) {
    const strong = change.edit.id === lit;
    for (const { outline, look, box } of hulls) {
      soft(c, outline);
      c.globalAlpha = amount;
      c.strokeStyle = look.line;
      c.lineWidth = strong ? 2.2 : 1.3;
      c.stroke();
      things.push({ thing: { kind: 'change', id: change.edit.id }, ...box, outline });
    }
    c.lineWidth = strong ? 1.6 : 1.1;
    c.setLineDash([3, 2]);
    for (const { r, colour } of ghosts) {
      c.globalAlpha = 0.95 * amount;
      c.strokeStyle = colour;
      c.beginPath();
      c.roundRect(r.x - 1, r.y - 1, r.w + 2, r.h + 2, Math.min(r.h / 2 + 1, (r.w + 2) / 2));
      c.stroke();
    }
    c.setLineDash([]);
    c.strokeStyle = palette.moved;
    c.fillStyle = palette.moved;
    c.lineWidth = strong ? 2 : 1.3;
    c.globalAlpha = amount;
    for (const [was, now] of arrows) {
      const y = Math.min(was.y, now.y) - 0.5;
      for (const [from, to] of movedEnds(was, now)) arrow(c, from, to, y);
      const xs = [was.x, was.x + was.w, now.x, now.x + now.w];
      things.push({
        thing: { kind: 'change', id: change.edit.id },
        x: Math.min(...xs) - 4,
        y: y - 26,
        w: Math.max(...xs) - Math.min(...xs) + 8,
        h: Math.max(was.y + was.h, now.y + now.h) - y + 30,
      });
    }
  }
  c.restore();
  c.globalAlpha = 1;
  c.lineWidth = 1;
  return { things };
}

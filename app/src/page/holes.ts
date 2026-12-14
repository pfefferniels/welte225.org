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
// Inside the keys' tracks, where this roll has no notes, each half's dynamics as the version plays
// them (dynamics.ts) are drawn from piano to forte, the treble's under the treble's expression
// tracks and the bass's over the bass's, in the colour of the version's notes; from one version to
// the next the earlier's curves go as the later's come, the two seen together for most of the way.
//
// The band fills the sheet's height until, zoomed in, a millimetre across would be drawn smaller
// than one along; from there it keeps the roll's proportions and scrolls vertically.
import { ASIDE, comeForward, copyColour, lookOf, readingRect } from './base-roll.ts';
import { HALVES, LEVELS, rowAtMm, type Curves } from './dynamics.ts';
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

/**
 * The tracks each half's dynamics are drawn over, from piano to forte: inside the keys, by the half's
 * expression tracks, where the notes of this roll do not go (its keys reach from track 21 to 69).
 */
export const CURVE_TRACKS: Readonly<Record<'treble' | 'bass', readonly [number, number]>> = {
  treble: [81, 89.5],
  bass: [11.5, 20],
};
/**
 * Over which part of a step from one version to the next the earlier's curves go and the later's
 * come: overlapping most of the way, so that the two are seen together and how they differ.
 */
export const CURVE_GOES: readonly [number, number] = [0.4, 1];
export const CURVE_COMES: readonly [number, number] = [0, 0.6];

/** How strongly the versions' curves are drawn a share `t` of the way from one to the next: the earlier's, the later's. */
export const curvesAt = (t: number): readonly [number, number] => [
  1 - smoothstep(CURVE_GOES[0], CURVE_GOES[1], t),
  smoothstep(CURVE_COMES[0], CURVE_COMES[1], t),
];

/** The height of a velocity in a half's curve. */
const curveY = (band: Band, half: 'treble' | 'bass', velocity: number): number => {
  const [foot, head] = CURVE_TRACKS[half];
  return band.y(foot + ((velocity - LEVELS.piano) / (LEVELS.forte - LEVELS.piano)) * (head - foot));
};

/** The colour the notes' holes have at a place on the line, as the takes' copies have theirs. */
const notesColour = (sheet: Sheet, timeline: Timeline, line: number): string => {
  const takes = takesAlong(timeline.versions, line);
  return takes
    ? sheet.mix(copyColour(sheet, takes.from), copyColour(sheet, takes.to), takes.t)
    : sheet.palette.ink;
};

/**
 * Each half's dynamics as the versions at `at` and the next play them, a share `t` of the way from
 * the one to the other (`curvesAt`), over faint rules at piano, mezzoforte (dashed) and forte; at
 * each pixel across, the loudest the curve is there, so that a sforzando shows however far out.
 */
function paintDynamics(
  sheet: Sheet,
  band: Band,
  timeline: Timeline,
  curves: Curves,
  { at, t, show }: { readonly at: number; readonly t: number; readonly show: number },
): void {
  const { c, palette, width } = sheet;
  if (show <= 0.01) return;
  const last = timeline.versions.length - 1;
  const [going, coming] = curvesAt(t);
  const lines = (
    last === 0
      ? [[0, 1]]
      : [
          [at, going],
          [at + 1, coming],
        ]
  ).filter(([, amount]) => amount > 0.01);
  // the rows of paper at each pixel's edge
  const { paper } = curves;
  const edges = Float64Array.from({ length: width + 2 }, (_, x) =>
    rowAtMm(paper, timeline.mmAt(sheet.msAt(x))),
  );

  c.save();
  c.lineWidth = 1;
  const marks = [
    [LEVELS.piano, 'p'],
    [LEVELS.mezzoforte, 'mf'],
    [LEVELS.forte, 'f'],
  ] as const;
  c.strokeStyle = palette.faint;
  for (const half of HALVES)
    for (const [velocity] of marks) {
      const y = Math.round(curveY(band, half, velocity)) + 0.5;
      c.globalAlpha = 0.6 * show;
      c.setLineDash(velocity === LEVELS.mezzoforte ? [3, 3] : []);
      sheet.line(0, y, width, y);
    }
  c.setLineDash([]);
  // each rule marked at the left, as a score marks the dynamics, cleared of the rule by the ground
  c.font = `italic 600 10px ${palette.serif}`;
  c.textBaseline = 'middle';
  c.lineWidth = 3;
  c.lineJoin = 'round';
  c.strokeStyle = palette.roll;
  c.fillStyle = palette.muted;
  c.globalAlpha = 0.9 * show;
  for (const half of HALVES)
    for (const [velocity, mark] of marks) {
      const y = curveY(band, half, velocity);
      c.strokeText(mark, 4, y);
      c.fillText(mark, 4, y);
    }
  c.lineWidth = 1.5;
  c.lineJoin = 'round';
  for (const [place, amount] of lines) {
    const dynamics = curves.at(place);
    c.strokeStyle = notesColour(sheet, timeline, place);
    c.globalAlpha = 0.9 * show * amount;
    for (const half of HALVES) {
      const curve = dynamics[half];
      const most = curve.length - 1;
      c.beginPath();
      for (let x = 0; x <= width; x++) {
        const from = clamp(Math.floor(edges[x]), 0, most);
        const to = clamp(Math.ceil(edges[x + 1]), from + 1, most + 1);
        let loudest = curve[from];
        for (let row = from + 1; row < to; row++) if (curve[row] > loudest) loudest = curve[row];
        const y = curveY(band, half, loudest);
        if (x === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.stroke();
    }
  }
  c.restore();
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
  /** The versions' dynamics, drawn as curves; none, where they are not drawn. */
  readonly curves: Curves | null;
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
  { rests, base, pointed, lit, curves }: VersionsFrame,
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
  const notes = notesColour(sheet, timeline, rests.line);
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

  // the dynamics under the holes, within the band
  if (curves) {
    c.save();
    c.beginPath();
    c.rect(0, top, width, bottom - top);
    c.clip();
    paintDynamics(sheet, band, timeline, curves, { at, t, show });
    c.restore();
  }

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

// The Dynamics stop drawn (base.ts): the notes the corrections shift and those around them, each a
// mark at its onset and its velocity, with the MPM's loudness through them as a curve; a shifted
// note hollow where the mapping had it and solid where its shift put it; a hull round each shift's
// notes; the scale at the left, as mapped and, beside it, as read. On the way there and back
// the marks are the notes' boxes, moving between their staff rows and their loudness.
import type { Dynamics, Hulled, Loud, Plotted, Tick } from './base.ts';
import type { Found } from './base-notes.ts';
import { HULL, HULL_REACH, hullOf, lerp, smoothstep, type Point, type Rect } from './geometry.ts';
import { accidental } from './glyphs.ts';
import type { LevelNote } from './levels.ts';
import { soft } from './marks.ts';
import type { Drawn } from './notes.ts';
import type { ThingAt } from './pointer.ts';
import type { NoteRect, Sheet } from './sheet.ts';
import type { Signature } from './staff.ts';
import type { RollNote } from './types.ts';

/** A mark's radius. */
const DOT = 3;
/**
 * The opacity of a shifted note's mark, of a note's around it, of the hollow mark and its stroke,
 * and of the MPM's loudness; and how wide that is drawn.
 */
const SHIFTED = 0.95;
const AROUND = 0.4;
const HOLLOW = 0.8;
const CURVE = 0.45;
const CURVE_WIDTH = 1.5;
/** The least room between a hollow mark and a solid one for an arrowhead. */
const HEAD = 9;
/** How far over its top tick the scale's heading stands. */
const SCALE_HEAD = 16;

/** How a hull is drawn: its outline's opacity and width, and its fill's opacity. */
interface HullLook {
  readonly line: number;
  readonly width: number;
  readonly fill: number;
}
/** A shift's hull at rest, and emphasized. */
const HULLS: HullLook = { line: 0.4, width: 1, fill: 0.035 };
const HULL_LIT: HullLook = { line: 0.9, width: 1.5, fill: 0.08 };

/** How the stop is drawn in a frame. */
export interface DynamicsFrame {
  /**
   * How far the notes are at their loudness rather than in their staff rows, and how much there is
   * of their lines, hulls and scale.
   */
  readonly at: number;
  /** How strongly a note is drawn as a box in its row, where it comes from or goes back to. */
  readonly boxed: (note: LevelNote) => number;
  /** Whether a box carries its accidental: as the roll's own notes do, not where the readings draw it. */
  readonly accidentals: boolean;
  /** The shift whose hull is emphasized, by its call. */
  readonly lit: string | null;
}

/** A note as drawn in a frame: its box or mark as it is now, and where it was as mapped. */
interface Placed {
  readonly plotted: Plotted;
  readonly now: NoteRect;
  readonly was: Rect | null;
}

/** A mark centred at a point. */
const markAt = (x: number, y: number): Rect => ({ x: x - DOT, y: y - DOT, w: 2 * DOT, h: 2 * DOT });
const middleOf = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** Each note of a window as drawn at `at`: from its box in its row to its mark at its loudness. */
function placed(sheet: Sheet, window: readonly Plotted[], at: number): Placed[] {
  return window.map((plotted) => {
    const { note, mapped, shifted } = plotted;
    const box = sheet.rect(note, note.sounded);
    const x = sheet.x(note.sounded.ms);
    const mark = markAt(x, sheet.loud(note.sounded.velocity));
    const now = {
      x: lerp(box.x, mark.x, at),
      y: lerp(box.y, mark.y, at),
      w: lerp(box.w, mark.w, at),
      h: lerp(box.h, mark.h, at),
      ink: box.ink,
    };
    const moved = shifted && Math.abs(mapped - note.sounded.velocity) > 1e-6;
    const was = moved ? markAt(x, lerp(middleOf(box).y, sheet.loud(mapped), at)) : null;
    return { plotted, now, was };
  });
}

/** A hull round each shift's notes in view, where they are and where the mapping had them. */
function hullsOf(sheet: Sheet, shifts: readonly Hulled[], drawn: ReadonlyMap<string, Placed>): ThingAt[] {
  const { gutter, width } = sheet;
  return shifts.flatMap(({ shift, notes }) => {
    const rects = notes.flatMap((note) => {
      const one = drawn.get(note.key);
      if (!one) return [];
      const { now, was } = one;
      if (!was) return [now];
      const [top, bottom] = [Math.min(now.y, was.y), Math.max(now.y + now.h, was.y + was.h)];
      return [{ ...now, y: top, h: bottom - top }];
    });
    if (rects.length === 0) return [];
    const xa = Math.min(...rects.map((r) => r.x)) - HULL;
    const xb = Math.max(...rects.map((r) => r.x + r.w)) + HULL;
    if (!sheet.seen(xa, xb)) return [];
    const outline = hullOf(rects, gutter - HULL_REACH, width + HULL_REACH);
    const ys = outline.map((p) => p.y);
    const [ya, yb] = [Math.min(...ys), Math.max(...ys)];
    return [
      { thing: { kind: 'shift', id: shift.call } as const, x: xa, y: ya, w: xb - xa, h: yb - ya, outline },
    ];
  });
}

/** The hulls at opacity `amount`, the one of the shift `lit` emphasized over the rest. */
function paintHulls(sheet: Sheet, hulls: readonly ThingAt[], amount: number, lit: string | null): void {
  const { c, palette } = sheet;
  c.strokeStyle = palette.ink;
  c.fillStyle = palette.ink;
  const paint = (outline: readonly Point[], look: HullLook): void => {
    soft(c, outline);
    c.globalAlpha = look.fill * amount;
    c.fill();
    c.globalAlpha = look.line * amount;
    c.lineWidth = look.width;
    c.stroke();
  };
  for (const { thing, outline } of hulls) if (outline && thing.id !== lit) paint(outline, HULLS);
  const one = hulls.find(({ thing }) => thing.id === lit);
  if (one?.outline) paint(one.outline, HULL_LIT);
  c.lineWidth = 1;
}

/** The MPM's loudness through a window, which the corrections were brought in line with. */
function paintCurve(sheet: Sheet, curve: readonly Loud[], alpha: number): void {
  const { c, palette } = sheet;
  if (curve.length < 2) return;
  c.globalAlpha = alpha;
  c.strokeStyle = palette.ink;
  c.lineWidth = CURVE_WIDTH;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.beginPath();
  curve.forEach(({ ms, velocity }, k) => {
    const [x, y] = [sheet.x(ms), sheet.loud(velocity)];
    if (k === 0) c.moveTo(x, y);
    else c.lineTo(x, y);
  });
  c.stroke();
  c.lineCap = 'butt';
}

/** Where a shifted note was as mapped: a hollow mark, and a stroke from it to where it is now. */
function paintWas(sheet: Sheet, { now, was }: Placed, colour: string, alpha: number, stroke: number): void {
  const { c } = sheet;
  if (!was) return;
  const [from, to] = [middleOf(was), middleOf(now)];
  c.strokeStyle = colour;
  c.lineWidth = 1.2;
  c.globalAlpha = alpha;
  c.beginPath();
  c.arc(from.x, from.y, DOT - 0.6, 0, 2 * Math.PI);
  c.stroke();
  const gap = Math.abs(to.y - from.y) - 2 * DOT;
  if (stroke <= 0.01 || gap < 3) return;
  const down = Math.sign(to.y - from.y);
  const [ya, yb] = [from.y + down * (DOT + 1.5), to.y - down * (DOT + 1.5)];
  c.lineWidth = 1;
  c.globalAlpha = stroke;
  c.beginPath();
  c.moveTo(from.x, ya);
  c.lineTo(from.x, yb);
  if (gap >= HEAD) {
    c.moveTo(from.x - 2.5, yb - down * 3);
    c.lineTo(from.x, yb);
    c.lineTo(from.x + 2.5, yb - down * 3);
  }
  c.stroke();
}

/** A note's box turning into its mark: its onset and accidental fade as its corners round. */
function paintNote(
  sheet: Sheet,
  { plotted, now }: Placed,
  colour: string,
  frame: DynamicsFrame,
  signature: Signature,
): void {
  const { c } = sheet;
  const { at } = frame;
  const { note, shifted } = plotted;
  const boxed = frame.boxed(note);
  c.globalAlpha = lerp(now.ink * boxed, shifted ? SHIFTED : AROUND, at);
  c.fillStyle = colour;
  sheet.rounded(now.x, now.y, now.w, now.h, lerp(2.5, DOT, at));
  c.fill();
  const onset = (1 - at) * Math.min(1, now.ink + 0.25) * boxed;
  if (onset <= 0.01) return;
  c.globalAlpha = onset;
  c.fillRect(now.x, now.y, Math.min(2, now.w), now.h);
  if (!frame.accidentals || note.alter === (signature.get(note.letter) ?? 0)) return;
  c.strokeStyle = colour;
  c.lineWidth = 1;
  accidental(c, note.alter, now.x - 2.5, now.y + now.h / 2, sheet.rows.rowH);
}

/**
 * The scale at the left, under its heading: each tick's velocity as mapped and, fainter beside it,
 * the velocity read that the mapping takes there.
 */
function paintScale(sheet: Sheet, ticks: readonly Tick[], alpha: number): void {
  const { c, palette, gutter } = sheet;
  const top = ticks.at(-1);
  if (!top) return;
  c.textBaseline = 'middle';
  // the velocities as mapped end a little into the roll, those read begin after them
  const [ends, begins] = [gutter + 4, gutter + 7];
  const row = (y: number, now: string, was: string): void => {
    c.font = `400 9.5px ${palette.sans}`;
    const wide = c.measureText(was).width;
    c.globalAlpha = 0.85 * alpha;
    c.fillStyle = palette.roll;
    c.fillRect(0, y - 6, begins + wide + 4, 12);
    c.globalAlpha = alpha;
    c.fillStyle = palette.faint;
    c.textAlign = 'left';
    c.fillText(was, begins, y);
    c.font = `400 10px ${palette.sans}`;
    c.fillStyle = palette.muted;
    c.textAlign = 'right';
    c.fillText(now, ends, y);
  };
  for (const { velocity, read } of ticks)
    row(sheet.loud(velocity), String(velocity), String(Math.round(read)));
  row(sheet.loud(top.velocity) - SCALE_HEAD, 'vel.', 'read');
  c.textAlign = 'left';
}

/**
 * The Dynamics stop as far as the frame has it, the hull of the shift `frame.lit` emphasized.
 * Returns what can be pointed at: the notes of the roll (`notes`, by id), and the hulls.
 */
export function paintDynamics(
  sheet: Sheet,
  dynamics: Dynamics,
  frame: DynamicsFrame,
  signature: Signature,
  notes: ReadonlyMap<string, RollNote>,
): Found {
  const { c, palette } = sheet;
  const { at } = frame;
  const colourOf = (note: LevelNote): string => (note.hand === 1 ? palette.right : palette.left);
  // the windows in view, and their notes as drawn now
  const windows = dynamics.windows.flatMap((window, k) => {
    const ms = window.map(({ note }) => note.sounded);
    const [xa, xb] = [
      sheet.x(Math.min(...ms.map((s) => s.ms))),
      sheet.x(Math.max(...ms.map((s) => s.msEnd))),
    ];
    return sheet.seen(xa - 2 * HULL, xb + 2 * HULL)
      ? [{ notes: placed(sheet, window, at), curve: dynamics.curves[k] ?? [] }]
      : [];
  });
  const drawn = new Map(windows.flatMap(({ notes: its }) => its.map((one) => [one.plotted.note.key, one])));
  const hulls = hullsOf(sheet, dynamics.shifts, drawn);
  // the hulls, the curves and the strokes come once the notes are nearly there
  const late = smoothstep(0.5, 1, at);
  if (late > 0.01) paintHulls(sheet, hulls, late, frame.lit);
  for (const { notes: its, curve } of windows) {
    if (late > 0.01) paintCurve(sheet, curve, CURVE * late);
    for (const one of its) paintWas(sheet, one, colourOf(one.plotted.note), HOLLOW * at, HOLLOW * late);
  }
  // the notes around under the notes shifted
  for (const shifted of [false, true])
    for (const one of drawn.values())
      if (one.plotted.shifted === shifted)
        paintNote(sheet, one, colourOf(one.plotted.note), frame, signature);
  if (at > 0.01) paintScale(sheet, dynamics.scale.ticks, at);
  c.globalAlpha = 1;
  c.lineWidth = 1;
  if (at < 0.5) return { rects: [], things: [] };
  const rects = [...drawn.values()].flatMap(({ plotted, now, was }): Drawn[] => {
    const note = notes.get(plotted.note.key);
    return note ? [now, ...(was ? [was] : [])].map((r) => ({ note, ...r, ink: 1 })) : [];
  });
  return { rects, things: late < 0.5 ? [] : hulls };
}

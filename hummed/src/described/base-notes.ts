// The stops after the ideas drawn (base.ts). Corrections: the roll's notes drawn as a level, a dotted
// outline at the loudness a shifted note was read at (as MPM Desk's describe roll marks a note that
// arrived otherwise), a hull round each shift's notes, the grace notes, and the pedals as pressed.
// Base Text, as MPM Desk draws it: a bar per take's reading in the take's colour, the reading taken
// solid and the one set aside faint and dashed, braced where they differ. Between the two, each note
// splits into its readings.
import type { Base, Corrected, Read, ReadNote, Written } from './base.ts';
import { clamp, HULL, HULL_REACH, hullOf, lerp, type Point } from './geometry.ts';
import { accidental } from './glyphs.ts';
import { paintLevels, type Between } from './level-notes.ts';
import { soft } from './marks.ts';
import { paintBox, type Drawn } from './notes.ts';
import type { Press } from './piece.ts';
import type { ThingAt } from './pointer.ts';
import { PEDAL, type NoteRect, type PedalRows, type Sheet } from './sheet.ts';
import type { Signature } from './staff.ts';

/** The opacity of a reading set aside, relative to the one taken. */
export const ASIDE = 0.35;
/** A reading's opacity by its velocity on the roll, as in MPM Desk's base text. */
const readingInk = (velocity: number): number => clamp((velocity + 40) / 127, 0.25, 1);

/** Where a shifted note was read: a dotted outline at that loudness, round the note or within it. */
function paintWasRead(sheet: Sheet, corrected: Corrected, amount: number): void {
  const { c, palette } = sheet;
  if (amount <= 0.01) return;
  c.strokeStyle = palette.ink;
  c.lineWidth = 1;
  c.setLineDash([1.5, 2.5]);
  for (const note of corrected.level.notes) {
    const read = corrected.read.get(note.key);
    if (read === undefined) continue;
    const r = sheet.rect(note, { ...note.sounded, velocity: read });
    if (!sheet.seen(r.x, r.x + r.w)) continue;
    c.globalAlpha = 0.75 * amount;
    sheet.rounded(r.x + 0.5, r.y + 0.5, Math.max(1, r.w - 1), Math.max(1, r.h - 1), 2.5);
    c.stroke();
  }
  c.setLineDash([]);
  c.globalAlpha = 1;
}

/** How a hull is drawn: its outline's opacity and width, and its fill's opacity. */
interface HullLook {
  readonly line: number;
  readonly width: number;
  readonly fill: number;
}
/** A shift's hull at rest, and emphasized. */
const HULLS: HullLook = { line: 0.4, width: 1, fill: 0.035 };
const HULL_LIT: HullLook = { line: 0.9, width: 1.5, fill: 0.08 };

/**
 * A hull round each shift's notes in view, at their corrected loudness and the loudness read, at
 * opacity `amount`; the one of the shift `lit` (by its call) emphasized. Returns them for the pointer.
 */
function paintHulls(sheet: Sheet, corrected: Corrected, amount: number, lit: string | null): ThingAt[] {
  const { c, palette, gutter, width } = sheet;
  if (amount <= 0.01) return [];
  const hulls = corrected.shifts.flatMap(({ shift, notes }) => {
    const rects = notes.map((note) => {
      const r = sheet.rect(note, note.sounded);
      const read = corrected.read.get(note.key);
      if (read === undefined) return r;
      const was = sheet.rect(note, { ...note.sounded, velocity: read });
      const [top, bottom] = [Math.min(r.y, was.y), Math.max(r.y + r.h, was.y + was.h)];
      return { ...r, y: top, h: bottom - top };
    });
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
  for (const { thing, outline } of hulls) if (thing.id !== lit) paint(outline, HULLS);
  // the emphasized one over the rest
  const one = hulls.find(({ thing }) => thing.id === lit);
  if (one) paint(one.outline, HULL_LIT);
  c.globalAlpha = 1;
  c.lineWidth = 1;
  return hulls;
}

/** The grace notes as the take plays them: boxes like the notes', in the grace colour. */
function paintGraceNotes(sheet: Sheet, corrected: Corrected, amount: number, signature: Signature): void {
  if (amount <= 0.01) return;
  for (const { grace, sounded } of corrected.graces) {
    const r = sheet.rect(grace, sounded);
    if (!sheet.seen(r.x - 14, r.x + r.w)) continue;
    paintBox(sheet, grace, r, sheet.palette.grace, amount, signature);
  }
  sheet.c.globalAlpha = 1;
}

/** Pedal presses in the pedal rows: a colour, a band of the row's height (0 top to 1 bottom), filled or dashed. */
interface Pressed {
  readonly presses: readonly Press[];
  readonly colour: string;
  readonly alpha: number;
  readonly from: number;
  readonly to: number;
  readonly dashed: boolean;
}

function paintPresses(sheet: Sheet, pedals: PedalRows, sets: readonly Pressed[]): void {
  const { c, width, floor } = sheet;
  c.save();
  c.beginPath();
  c.rect(0, floor, width, sheet.foot);
  c.clip();
  c.lineWidth = 1;
  for (const { presses, colour, alpha, from, to, dashed } of sets) {
    if (alpha <= 0.01) continue;
    c.fillStyle = colour;
    c.strokeStyle = colour;
    c.setLineDash(dashed ? [2, 2] : []);
    pedals.forEach(([kind], row) => {
      const y = sheet.pedalRow(row) + from * PEDAL;
      const h = Math.max(2, (to - from) * PEDAL);
      for (const press of presses) {
        if (press.kind !== kind) continue;
        const [xa, xb] = [sheet.x(press.ms), sheet.x(press.msEnd)];
        if (!sheet.seen(xa, xb)) continue;
        c.globalAlpha = alpha * (dashed ? 0.45 : 1);
        c.fillRect(xa, y, Math.max(1, xb - xa), h);
        if (!dashed) continue;
        c.globalAlpha = alpha;
        c.strokeRect(xa + 0.5, y + 0.5, Math.max(1, xb - xa - 1), h - 1);
      }
    });
  }
  c.setLineDash([]);
  c.restore();
  c.globalAlpha = 1;
}

/**
 * The Corrections stop at opacity `amount`: the roll's notes drawn as the level `laid`
 * (`between(null, corrected.level)`), with the outlines, hulls, grace notes and pedals that go with
 * them; the hull of the shift `lit` emphasized. Returns the hulls.
 */
export function paintCorrected(
  sheet: Sheet,
  corrected: Corrected,
  laid: Between,
  amount: number,
  pedals: PedalRows,
  signature: Signature,
  lit: string | null,
): ThingAt[] {
  paintLevels(sheet, laid, { left: 0, right: amount, move: 1, voiced: 0, whole: 1 }, () => 1, signature);
  const hulls = paintHulls(sheet, corrected, amount, lit);
  paintWasRead(sheet, corrected, amount);
  paintGraceNotes(sheet, corrected, amount, signature);
  paintPresses(sheet, pedals, [
    {
      presses: corrected.presses,
      colour: sheet.palette.muted,
      alpha: 0.85 * amount,
      from: 0,
      to: 1,
      dashed: false,
    },
  ]);
  return hulls;
}

/** A small brace left of a note's differing readings, added to the current path. */
function braceLeft(c: CanvasRenderingContext2D, x: number, top: number, bottom: number): void {
  const mid = (top + bottom) / 2;
  const w = 3.5;
  c.moveTo(x, top);
  c.quadraticCurveTo(x - w * 0.6, top, x - w * 0.6, (top + mid) / 2);
  c.quadraticCurveTo(x - w * 0.6, mid, x - w, mid);
  c.quadraticCurveTo(x - w * 0.6, mid, x - w * 0.6, (mid + bottom) / 2);
  c.quadraticCurveTo(x - w * 0.6, bottom, x, bottom);
}

/**
 * Outlines batched by opacity into one path each: with the whole piece in view, a stroke per
 * outline is the frame's main cost.
 */
class Together<T> {
  readonly #by = new Map<number, T[]>();
  put(alpha: number, one: T): void {
    if (alpha <= 0.01) return;
    const key = Math.round(alpha * 200) / 200;
    const there = this.#by.get(key);
    if (there) there.push(one);
    else this.#by.set(key, [one]);
  }
  stroke(c: CanvasRenderingContext2D, add: (one: T) => void): void {
    for (const [alpha, all] of this.#by) {
      c.globalAlpha = alpha;
      c.beginPath();
      for (const one of all) add(one);
      c.stroke();
    }
  }
}

/** How much there is of the corrected notes (left) and of the readings (right), and how far notes have split. */
export interface Apart {
  readonly left: number;
  readonly right: number;
  readonly move: number;
  /**
   * The opacity of everything, where it gives way to a copy's paper; and the take whose readings
   * the paper draws instead, as they turn into its holes.
   */
  readonly whole?: number;
  readonly without?: number;
}

/** A reading bar's height: half a note's, within bounds. */
const barHeight = (sheet: Sheet): number => clamp(sheet.rows.unit * 0.5, 3, 7);

/** A reading's bar: half a row tall, the takes' bars stacked about the note's row. */
export function readingBar(
  sheet: Sheet,
  takes: number,
  written: Written,
  read: Read,
  take: number,
): NoteRect {
  const tall = barHeight(sheet);
  return {
    x: sheet.x(read.ms),
    y: sheet.y(written.step) + (take - (takes - 1) / 2) * (tall + 1) - tall / 2,
    w: Math.max(2, (read.msEnd - read.ms) * sheet.ppt),
    h: tall,
    ink: readingInk(read.velocity),
  };
}

/** What can be pointed at: the roll's notes, and other things (a grace note, a note no take plays, a hole, a hull). */
export interface Found {
  readonly rects: Drawn[];
  readonly things: ThingAt[];
}

/**
 * The takes' readings; on the way from the corrected notes, each note's box turns into the bar of
 * the reading taken while the one set aside emerges from under it, and the hulls fade, the shift
 * `lit`'s emphasized. Returns what can be pointed at.
 */
export function paintReadings(
  sheet: Sheet,
  { corrected, readings }: Base,
  pedals: PedalRows,
  { left, right, move, whole = 1, without = -1 }: Apart,
  signature: Signature,
  lit: string | null = null,
): Found {
  const { c, palette } = sheet;
  const drawn: Drawn[] = [];
  const things: Found['things'] = [];
  const tall = barHeight(sheet);
  const colourOf = (take: number): string => palette.takes[take % palette.takes.length];
  const between = (a: NoteRect, b: NoteRect, t: number): NoteRect => ({
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    w: lerp(a.w, b.w, t),
    h: lerp(a.h, b.h, t),
    ink: lerp(a.ink, b.ink, t),
  });
  // a note's corners, tightening to a bar's
  const corner = lerp(2.5, 2, move);
  const fill = (r: NoteRect, colour: string, alpha: number): void => {
    if (alpha <= 0.01) return;
    c.globalAlpha = alpha;
    c.fillStyle = colour;
    sheet.rounded(r.x, r.y, r.w, r.h, corner);
    c.fill();
  };
  const [taken, aside] = [new Together<NoteRect>(), new Together<NoteRect>()];
  const braces = new Together<{ readonly x: number; readonly top: number; readonly bottom: number }>();

  const one = (note: ReadNote): void => {
    const { written, base } = note;
    const box = sheet.rect(written, note.gave);
    const bars = note.readings.map(
      (read, take) => read && readingBar(sheet, readings.takes, written, read, take),
    );
    const first = bars[base];
    if (!first) return;
    let [xa, xb, ya, yb] = [first.x, first.x + first.w, first.y, first.y + first.h];
    for (const bar of bars) {
      if (!bar) continue;
      [xa, xb] = [Math.min(xa, bar.x), Math.max(xb, bar.x + bar.w)];
      [ya, yb] = [Math.min(ya, bar.y), Math.max(yb, bar.y + bar.h)];
    }
    if (!sheet.seen(Math.min(xa, box.x) - 14, Math.max(xb, box.x + box.w))) return;
    bars.forEach((bar, take) => {
      if (!bar || take === without) return;
      const r = between(box, bar, move);
      if (take === base) {
        // the note's box with its onset marked, turning into the take's bar
        const colour = !note.note ? palette.grace : note.note.part === 1 ? palette.right : palette.left;
        fill(r, colour, (1 - move) * box.ink * whole);
        c.globalAlpha = (1 - move) * Math.min(1, box.ink + 0.25) * whole;
        c.fillRect(r.x, r.y, Math.min(2, r.w), r.h);
        fill(r, colourOf(take), move * bar.ink * whole);
        taken.put(0.8 * move * whole, r);
      } else {
        fill(r, colourOf(take), ASIDE * right * bar.ink * whole);
        aside.put(0.7 * right * whole, r);
      }
    });
    if (written.alter !== (signature.get(written.letter) ?? 0)) {
      c.globalAlpha = whole;
      c.strokeStyle = palette.ink;
      c.lineWidth = 1;
      const y = sheet.y(written.step);
      accidental(c, written.alter, lerp(box.x, first.x, move) - 6, y, sheet.rows.rowH);
    }
    if (note.differs.length > 0 && bars.filter(Boolean).length > 1)
      braces.put(0.9 * right * whole, { x: xa - 1.5, top: ya, bottom: yb });
    // pointed at by whichever is more present: the box, or the readings
    const at = right < 0.5 ? box : { x: xa, y: ya, w: xb - xa, h: yb - ya, ink: 1 };
    if (whole < 0.5) return;
    if (note.note) drawn.push({ note: note.note, ...at });
    else things.push({ thing: { kind: 'grace', id: note.id }, ...at });
  };
  for (const note of readings.notes) one(note);
  const within = (r: NoteRect): void => {
    c.roundRect(r.x + 0.4, r.y + 0.4, Math.max(1, r.w - 0.8), Math.max(1, r.h - 0.8), Math.min(2, r.h / 2));
  };
  c.strokeStyle = palette.ink;
  c.lineWidth = 0.8;
  taken.stroke(c, within);
  c.setLineDash([2, 2]);
  aside.stroke(c, within);
  c.setLineDash([]);
  c.lineWidth = 1;
  braces.stroke(c, ({ x, top, bottom }) => {
    braceLeft(c, x, top, bottom);
  });

  // a dotted place where the score has a note no take plays
  c.strokeStyle = palette.ink;
  c.lineWidth = 1;
  c.setLineDash([1.5, 2.5]);
  for (const { id, written, ms } of readings.unplayed) {
    const x = sheet.x(ms);
    if (!sheet.seen(x - 4, x + 18) || right * whole <= 0.01) continue;
    const place = { x: x - 2.5, y: sheet.y(written.step) - tall - 3, w: 17, h: 2 * tall + 6 };
    c.globalAlpha = 0.7 * right * whole;
    sheet.rounded(place.x, place.y, place.w, place.h, 3);
    c.stroke();
    if (right * whole >= 0.5) things.push({ thing: { kind: 'unplayed', id }, ...place });
  }
  c.setLineDash([]);

  // what belongs to the corrected notes fades as they split
  const hulls = paintHulls(sheet, corrected, left, lit);
  if (left >= 0.5) things.push(...hulls);
  paintWasRead(sheet, corrected, left);
  const { preferred } = readings;
  paintPresses(sheet, pedals, [
    ...readings.presses.map((presses, take): Pressed =>
      take === preferred
        ? {
            presses,
            colour: palette.muted,
            alpha: 0.85 * (1 - move) * whole,
            from: 0,
            to: lerp(1, 0.45, move),
            dashed: false,
          }
        : { presses, colour: colourOf(take), alpha: 0.8 * right * whole, from: 0.55, to: 1, dashed: true },
    ),
    {
      presses: readings.presses[preferred] ?? [],
      colour: colourOf(preferred),
      alpha: 0.8 * move * whole,
      from: 0,
      to: lerp(1, 0.45, move),
      dashed: false,
    },
  ]);
  c.globalAlpha = 1;
  return { rects: drawn, things };
}

/** The corrected notes and grace notes as drawn, for the pointer. */
export function correctedRects(
  sheet: Sheet,
  corrected: Corrected,
  notes: ReadonlyMap<string, Drawn['note']>,
): Found {
  return {
    rects: corrected.level.notes.flatMap((laid) => {
      const note = notes.get(laid.key);
      const r = sheet.rect(laid, laid.sounded);
      return note && sheet.seen(r.x, r.x + r.w) ? [{ note, ...r }] : [];
    }),
    things: corrected.graces.flatMap(({ grace, sounded }) => {
      const r = sheet.rect(grace, sounded);
      return sheet.seen(r.x, r.x + r.w) ? [{ thing: { kind: 'grace', id: grace.id } as const, ...r }] : [];
    }),
  };
}

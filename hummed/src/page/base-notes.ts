// The Base Text stop drawn (base.ts), as MPM Desk draws it: a bar per take's reading in the take's
// colour, the reading taken solid and the one set aside faint and dashed, braced where they differ,
// and each take's pedals. On the way from the dynamics (base-dynamics.ts) the notes come back to their
// staff rows as boxes, and then each splits into its readings.
import type { Base, Read, ReadNote, Written } from './base.ts';
import { clamp, lerp } from './geometry.ts';
import { accidental } from './glyphs.ts';
import type { Drawn } from './notes.ts';
import type { Press } from './piece.ts';
import type { ThingAt } from './pointer.ts';
import { PEDAL, type NoteRect, type PedalRows, type Sheet } from './sheet.ts';
import type { Signature } from './staff.ts';

/** The opacity of a reading set aside, relative to the one taken. */
export const ASIDE = 0.35;
/** A reading's opacity by its velocity on the roll, as in MPM Desk's base text. */
const readingInk = (velocity: number): number => clamp((velocity + 40) / 127, 0.25, 1);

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

/** How much there is of the readings set aside (right), and how far the notes have split. */
export interface Apart {
  readonly right: number;
  readonly move: number;
  /**
   * The opacity of everything, where it gives way to a copy's paper; and the take whose readings
   * the paper draws instead, as they turn into its holes.
   */
  readonly whole?: number;
  readonly without?: number;
  /**
   * On the way from the dynamics: how far the notes they do not show have come back, and those
   * they do, which they draw until these are back in their rows.
   */
  readonly back?: { readonly amount: number; readonly drawn: ReadonlySet<string> };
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
 * The takes' readings; on the way from the dynamics, each note's box turns into the bar of the
 * reading taken while the one set aside emerges from under it. Returns what can be pointed at.
 */
export function paintReadings(
  sheet: Sheet,
  { readings }: Pick<Base, 'readings'>,
  pedals: PedalRows,
  { right, move, whole = 1, without = -1, back }: Apart,
  signature: Signature,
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
    // a note's accidental comes back with it, wherever the note is drawn on its way
    const returned = whole * (back?.amount ?? 1);
    const shown = back?.drawn.has(note.id) ? 0 : returned;
    bars.forEach((bar, take) => {
      if (!bar || take === without) return;
      const r = between(box, bar, move);
      if (take === base) {
        // the note's box with its onset marked, turning into the take's bar
        const colour = !note.note ? palette.grace : note.note.part === 1 ? palette.right : palette.left;
        fill(r, colour, (1 - move) * box.ink * shown);
        c.globalAlpha = (1 - move) * Math.min(1, box.ink + 0.25) * shown;
        c.fillRect(r.x, r.y, Math.min(2, r.w), r.h);
        fill(r, colourOf(take), move * bar.ink * shown);
        taken.put(0.8 * move * shown, r);
      } else {
        fill(r, colourOf(take), ASIDE * right * bar.ink * shown);
        aside.put(0.7 * right * shown, r);
      }
    });
    if (written.alter !== (signature.get(written.letter) ?? 0)) {
      c.globalAlpha = returned;
      c.strokeStyle = palette.ink;
      c.lineWidth = 1;
      const y = sheet.y(written.step);
      accidental(c, written.alter, lerp(box.x, first.x, move) - 6, y, sheet.rows.rowH);
    }
    if (note.differs.length > 0 && bars.filter(Boolean).length > 1)
      braces.put(0.9 * right * shown, { x: xa - 1.5, top: ya, bottom: yb });
    // pointed at by whichever is more present: the box, or the readings
    const at = right < 0.5 ? box : { x: xa, y: ya, w: xb - xa, h: yb - ya, ink: 1 };
    if (shown < 0.5) return;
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

  // the pedals come with the readings: the preferred take's above, the other's dashed below
  const { preferred } = readings;
  paintPresses(
    sheet,
    pedals,
    readings.presses.map((presses, take): Pressed =>
      take === preferred
        ? { presses, colour: colourOf(take), alpha: 0.8 * move * whole, from: 0, to: 0.45, dashed: false }
        : { presses, colour: colourOf(take), alpha: 0.8 * right * whole, from: 0.55, to: 1, dashed: true },
    ),
  );
  c.globalAlpha = 1;
  return { rects: drawn, things };
}

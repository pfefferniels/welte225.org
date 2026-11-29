// What the piece rests on, drawn (base.ts). What the roll gave: the notes themselves are drawn as
// a level's are (level-notes.ts), and here what belongs to them alone: a dotted outline at the
// loudness a note was read at where a correction at its place changed it, as MPM Desk's describe
// roll draws a note that arrived otherwise; the grace notes; the pedals as they were pressed. And
// the takes' readings, as MPM Desk's base text draws them: a bar for each take's reading of a
// note, the one taken solid, the one set aside faint and dashed, half a row apart, in the take's
// colour as strong as its velocity on the roll, braced where they differ. On the way from the one
// to the other a note comes apart into its readings.
import type { Base, Corrected, Read, ReadNote, Written } from './base.ts';
import { clamp, type Rect } from './geometry.ts';
import { accidental } from './glyphs.ts';
import type { Standing } from './levels.ts';
import { AROUND, ELSEWHERE, paintBox, paintLedgers, type Drawn } from './notes.ts';
import type { Press } from './piece.ts';
import type { PedalKind } from './rendering.ts';
import { PEDAL, type NoteRect, type Sheet } from './sheet.ts';
import type { Signature } from './staff.ts';
import type { Thing } from './types.ts';

/** How much is left of a note by how it stands to the idea that is chosen. */
const STRENGTH: Readonly<Record<Standing, number>> = { own: 1, around: AROUND, beside: ELSEWHERE };
type StandingOf = ((note: { id: string | null; date: number; pitch: number }) => Standing) | null;
const strengthOf = (
  standing: StandingOf,
  note: { id: string | null; date: number; pitch: number },
): number => (standing ? STRENGTH[standing(note)] : 1);

/** How much is left of a reading that is set aside, beside the one taken. */
export const ASIDE = 0.35;
/** A reading's ink by its velocity on the roll, as MPM Desk's base text has it. */
const inkOf = (velocity: number): number => clamp((velocity + 40) / 127, 0.25, 1);

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Where a note that a correction at its place changed was read: a dotted outline at that
 * loudness, round the note or within it.
 */
export function paintWasRead(sheet: Sheet, corrected: Corrected, amount: number, standing: StandingOf): void {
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
    c.globalAlpha = 0.75 * amount * strengthOf(standing, note);
    sheet.rounded(r.x + 0.5, r.y + 0.5, Math.max(1, r.w - 1), Math.max(1, r.h - 1), 2.5);
    c.stroke();
  }
  c.setLineDash([]);
  c.globalAlpha = 1;
}

/** The grace notes as the take plays them: boxes as the notes are, in the grace notes' colour. */
export function paintGraceNotes(
  sheet: Sheet,
  corrected: Corrected,
  amount: number,
  standing: StandingOf,
  signature: Signature,
): void {
  if (amount <= 0.01) return;
  for (const { grace, date, sounded } of corrected.graces) {
    const r = sheet.rect(grace, sounded);
    if (!sheet.seen(r.x - 14, r.x + r.w)) continue;
    const alpha = amount * strengthOf(standing, { id: grace.id, date, pitch: grace.pitch });
    paintLedgers(sheet, grace, r, alpha);
    paintBox(sheet, grace, r, sheet.palette.grace, alpha, signature);
  }
  sheet.c.globalAlpha = 1;
}

/** A set of presses in the pedals' rows: in a colour, over a part of the row's height, filled or outlined. */
interface Pressed {
  readonly presses: readonly Press[];
  readonly colour: string;
  readonly alpha: number;
  /** From how far down the row to how far, 0 to 1. */
  readonly from: number;
  readonly to: number;
  readonly dashed: boolean;
}

function paintPresses(
  sheet: Sheet,
  pedals: readonly (readonly [PedalKind, string])[],
  sets: readonly Pressed[],
): void {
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
      const y = floor + 6 + row * (PEDAL + 4) + from * PEDAL;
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

/** The pedals as they were pressed, whole in their rows. */
export function paintPressed(
  sheet: Sheet,
  presses: readonly Press[],
  pedals: readonly (readonly [PedalKind, string])[],
  amount: number,
): void {
  paintPresses(sheet, pedals, [
    { presses, colour: sheet.palette.muted, alpha: 0.85 * amount, from: 0, to: 1, dashed: false },
  ]);
}

/** A small brace at the left of the readings of a note that the takes read otherwise, added to the path. */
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
 * Outlines to be drawn together: a stroke for each is what a frame with the whole piece in sight
 * spends most on, so those as strong as one another go into one path.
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

/** How much there is of what the roll gave (the left) and of the readings (the right), and how far the notes have come apart. */
export interface Apart {
  readonly left: number;
  readonly right: number;
  readonly move: number;
  /**
   * How much is left of all of it, where it gives way to a copy's paper; and the take whose
   * readings are not drawn here, being drawn there as they become that copy's holes.
   */
  readonly whole?: number;
  readonly without?: number;
}

/** A reading's bar: half a row tall, the takes' one under the other. */
export function readingBar(
  sheet: Sheet,
  takes: number,
  written: Written,
  read: Read,
  take: number,
): NoteRect {
  const tall = clamp(sheet.rows.unit * 0.5, 3, 7);
  return {
    x: sheet.x(read.ms),
    y: sheet.y(sheet.rowOf(written)) + (take - (takes - 1) / 2) * (tall + 1) - tall / 2,
    w: Math.max(2, (read.msEnd - read.ms) * sheet.ppt),
    h: tall,
    ink: inkOf(read.velocity),
  };
}

/** What the pointer finds there: the notes of the roll, and what is none of them (a grace note, a note no take plays). */
export interface Found {
  readonly rects: Drawn[];
  readonly things: (Rect & { readonly thing: Thing })[];
}

/**
 * The takes' readings, and on the way to them from what the roll gave each note coming apart into
 * them: its box becomes the bar of the reading taken, the one set aside comes out from under it.
 * Returns the notes as they are drawn, for the pointer.
 */
export function paintReadings(
  sheet: Sheet,
  { corrected, readings }: Base,
  pedals: readonly (readonly [PedalKind, string])[],
  { left, right, move, whole = 1, without = -1 }: Apart,
  standing: StandingOf,
  signature: Signature,
): Found {
  const { c, palette } = sheet;
  const drawn: Drawn[] = [];
  const things: Found['things'] = [];
  const takes = readings.takes.length;
  const tall = clamp(sheet.rows.unit * 0.5, 3, 7);
  const colourOf = (take: number): string => palette.takes[take % palette.takes.length];
  /** A reading's bar: half a row tall, the takes' one under the other. */
  const barOf = (written: Written, read: Read, take: number): NoteRect =>
    readingBar(sheet, takes, written, read, take);
  const between = (a: NoteRect, b: NoteRect, t: number): NoteRect => ({
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    w: lerp(a.w, b.w, t),
    h: lerp(a.h, b.h, t),
    ink: lerp(a.ink, b.ink, t),
  });
  // a box's corners as a note's are, a bar's a little tighter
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
    // the note as the roll gave it: its box, which the reading taken is made of
    const box = sheet.rect(written, note.gave);
    const bars = note.readings.map((read, take) => read && barOf(written, read, take));
    const first = bars[base];
    if (!first) return;
    let [xa, xb, ya, yb] = [first.x, first.x + first.w, first.y, first.y + first.h];
    for (const bar of bars) {
      if (!bar) continue;
      [xa, xb] = [Math.min(xa, bar.x), Math.max(xb, bar.x + bar.w)];
      [ya, yb] = [Math.min(ya, bar.y), Math.max(yb, bar.y + bar.h)];
    }
    if (!sheet.seen(Math.min(xa, box.x) - 14, Math.max(xb, box.x + box.w))) return;
    const strength = whole * strengthOf(standing, { id: note.id, date: note.date, pitch: written.pitch });
    paintLedgers(sheet, written, between(box, first, move), strength);
    bars.forEach((bar, take) => {
      if (!bar || take === without) return;
      const r = between(box, bar, move);
      if (take === base) {
        // as a note is drawn, its beginning marked
        const colour = !note.note ? palette.grace : note.note.part === 1 ? palette.right : palette.left;
        fill(r, colour, (1 - move) * box.ink * strength);
        c.globalAlpha = (1 - move) * Math.min(1, box.ink + 0.25) * strength;
        c.fillRect(r.x, r.y, Math.min(2, r.w), r.h);
        fill(r, colourOf(take), move * bar.ink * strength);
        taken.put(0.8 * move * strength, r);
      } else {
        fill(r, colourOf(take), ASIDE * right * bar.ink * strength);
        aside.put(0.7 * right * strength, r);
      }
    });
    if (written.alter !== (signature.get(written.letter) ?? 0)) {
      c.globalAlpha = strength;
      c.strokeStyle = palette.ink;
      c.lineWidth = 1;
      const y = sheet.y(sheet.rowOf(written));
      accidental(c, written.alter, lerp(box.x, first.x, move) - 6, y, sheet.rows.rowH);
    }
    if (note.differs.length > 0 && bars.filter(Boolean).length > 1)
      braces.put(0.9 * right * strength, { x: xa - 1.5, top: ya, bottom: yb });
    // the pointer finds a note by what there is more of: its box, or its readings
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

  // the notes of the score that no take plays: a dotted place where the score has them
  c.strokeStyle = palette.ink;
  c.lineWidth = 1;
  c.setLineDash([1.5, 2.5]);
  for (const { id, written, date, ms } of readings.unplayed) {
    const x = sheet.x(ms);
    if (!sheet.seen(x - 4, x + 18) || right * whole <= 0.01) continue;
    const place = { x: x - 2.5, y: sheet.y(sheet.rowOf(written)) - tall - 3, w: 17, h: 2 * tall + 6 };
    c.globalAlpha = 0.7 * right * whole * strengthOf(standing, { id: null, date, pitch: written.pitch });
    sheet.rounded(place.x, place.y, place.w, place.h, 3);
    c.stroke();
    if (right * whole >= 0.5) things.push({ thing: { kind: 'unplayed', id }, ...place });
  }
  c.setLineDash([]);

  // what belongs to the notes as the roll gave them goes as they come apart
  paintWasRead(sheet, corrected, left, standing);
  const preferred = Math.max(0, readings.presses.indexOf(corrected.presses));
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

/** What the roll gave as it is drawn, for the pointer: its notes, and the grace notes. */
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

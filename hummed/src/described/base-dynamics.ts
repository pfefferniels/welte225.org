// The Dynamics stop drawn (base.ts): the notes the corrections shift and those around them, each a
// mark at its onset and its velocity; a shifted note hollow where the mapping had it and solid where
// its shift put it, and while its shift is heard (audition.ts) the version that sounds brought
// forward; a hull round each shift's notes, with its text over it (base-words.ts); the scale at the
// left, as mapped and, beside it, as read. On the way there and back the marks are the notes'
// boxes, moving between their staff rows and their loudness.
import type { Hearing, Version } from './audition.ts';
import type { Dynamics, Hulled, Plotted, Tick } from './base.ts';
import type { Found } from './base-notes.ts';
import { atRest, inView, litOver, unrepeated, type Hanging, type Hung } from './base-words.ts';
import {
  clamp,
  fitted,
  HULL,
  HULL_REACH,
  hullOf,
  lerp,
  smoothstep,
  type Point,
  type Rect,
} from './geometry.ts';
import { accidental } from './glyphs.ts';
import type { LevelNote } from './levels.ts';
import { soft } from './marks.ts';
import type { Drawn } from './notes.ts';
import type { ThingAt } from './pointer.ts';
import type { Remark } from './remarks.ts';
import type { NoteRect, Sheet } from './sheet.ts';
import type { Signature } from './staff.ts';
import type { RollNote } from './types.ts';
import { BESIDE, FOUND, label, type Ink } from './words-paint.ts';
import { INSET, swellAt, WORDS, type Lettering } from './words-text.ts';

/** A mark's radius. */
const DOT = 3;
/** The opacity of a shifted note's mark, of a note's around it, and of the hollow mark and its stroke. */
const SHIFTED = 0.95;
const AROUND = 0.4;
const HOLLOW = 0.8;
/** While a shift is heard, how much is left of the marks of the version that does not sound. */
const UNHEARD = 0.25;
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
   * of their hulls, texts and scale.
   */
  readonly at: number;
  /** How strongly a note is drawn as a box in its row, where it comes from or goes back to. */
  readonly boxed: (note: LevelNote) => number;
  /** Whether a box carries its accidental: as the roll's own notes do, not where the readings draw it. */
  readonly accidentals: boolean;
  /** The shift whose hull is emphasized and whose text stands in full, by its call. */
  readonly lit: string | null;
  /** Which version of which shift's stretch sounds. */
  readonly heard: Hearing | null;
}

/** The corrections' texts by the calls they name, and the lettering they are drawn in. */
export interface Texts {
  readonly said: ReadonlyMap<string, Remark>;
  readonly lettering: Lettering;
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

/** A shift's notes as drawn, each reaching from where it is to where the mapping had it. */
function marksOf(notes: readonly LevelNote[], drawn: ReadonlyMap<string, Placed>): Rect[] {
  return notes.flatMap((note) => {
    const one = drawn.get(note.key);
    if (!one) return [];
    const { now, was } = one;
    if (!was) return [now];
    const [top, bottom] = [Math.min(now.y, was.y), Math.max(now.y + now.h, was.y + was.h)];
    return [{ ...now, y: top, h: bottom - top }];
  });
}

/** A hull round each shift's notes in view, where they are and where the mapping had them. */
function hullsOf(sheet: Sheet, shifts: readonly Hulled[], drawn: ReadonlyMap<string, Placed>): ThingAt[] {
  const { gutter, width } = sheet;
  return shifts.flatMap(({ shift, notes }) => {
    const rects = marksOf(notes, drawn);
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

/**
 * Where a shifted note was as mapped: a hollow mark, and a stroke from it to where it is now. While
 * its shift is heard, the hollow mark is brought forward before the shift and the stroke after it.
 */
function paintWas(
  sheet: Sheet,
  { now, was }: Placed,
  colour: string,
  alpha: number,
  stroke: number,
  heard: Version | null,
): void {
  const { c } = sheet;
  if (!was) return;
  const [from, to] = [middleOf(was), middleOf(now)];
  const [ring, line] =
    heard === 'before' ? [1, stroke * UNHEARD] : heard === 'after' ? [alpha * UNHEARD, 1] : [alpha, stroke];
  c.strokeStyle = colour;
  c.lineWidth = heard === 'before' ? 2 : 1.2;
  c.globalAlpha = ring;
  c.beginPath();
  c.arc(from.x, from.y, DOT - 0.6, 0, 2 * Math.PI);
  c.stroke();
  if (heard === 'before') {
    c.fillStyle = colour;
    c.globalAlpha = 0.3;
    c.fill();
  }
  const gap = Math.abs(to.y - from.y) - 2 * DOT;
  if (line <= 0.01 || gap < 3) return;
  const down = Math.sign(to.y - from.y);
  const [ya, yb] = [from.y + down * (DOT + 1.5), to.y - down * (DOT + 1.5)];
  c.lineWidth = 1;
  c.globalAlpha = line;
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

/**
 * A note's box turning into its mark: its onset and accidental fade as its corners round. While its
 * shift is heard, its mark stands back before the shift and forward, a little larger, after it.
 */
function paintNote(
  sheet: Sheet,
  { plotted, now }: Placed,
  colour: string,
  frame: DynamicsFrame,
  signature: Signature,
  heard: Version | null,
): void {
  const { c } = sheet;
  const { at } = frame;
  const { note, shifted } = plotted;
  const boxed = frame.boxed(note);
  const alpha = lerp(now.ink * boxed, shifted ? SHIFTED : AROUND, at);
  const grow = heard === 'after' ? 1 : 0;
  c.globalAlpha = heard === 'after' ? 1 : heard === 'before' ? alpha * UNHEARD : alpha;
  c.fillStyle = colour;
  sheet.rounded(now.x - grow, now.y - grow, now.w + 2 * grow, now.h + 2 * grow, lerp(2.5, DOT, at) + grow);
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

/** A shift's text to be laid out over its hull. */
type Over = Hung & {
  readonly call: string;
  readonly remark: Remark;
  readonly text: string;
  readonly font: string;
};

/**
 * The shifts' texts at opacity `amount`, in the ideas' lettering as the piece is played as it is:
 * at rest as base-words.ts lays them out, dimmed beside the one of the shift `lit`, which stands in
 * full over its hull. A draft's ground is the draft's colour. Returns where they were drawn.
 */
function paintTexts(
  sheet: Sheet,
  shifts: readonly Hulled[],
  drawn: ReadonlyMap<string, Placed>,
  { said, lettering }: Texts,
  amount: number,
  lit: string | null,
): ThingAt[] {
  const swell = swellAt(0);
  const room = lettering.room;
  // the shifts that have a text, in the order they are struck
  const hung = shifts
    .flatMap(({ shift, notes }): (Over & { readonly first: number; readonly count: number })[] => {
      const remark = said.get(shift.call);
      const rects = marksOf(notes, drawn);
      if (!remark || rects.length === 0) return [];
      const font = lettering.faceOf(remark);
      const text = remark.text.replace(/\s+/g, ' ').trim();
      return [
        {
          call: shift.call,
          remark,
          text,
          font,
          first: Math.min(...notes.map(({ sounded }) => sounded.ms)),
          count: notes.length,
          xa: Math.min(...rects.map((r) => r.x)) - HULL,
          xb: Math.max(...rects.map((r) => r.x + r.w)) + HULL,
          top: Math.min(...rects.map((r) => r.y)) - HULL,
          w: lettering.width(text, font) * swell.scale,
        },
      ];
    })
    .sort((a, b) => a.first - b.first || b.count - a.count);
  const stands = unrepeated(
    hung.map(({ text, xa }) => ({ text, x: xa })),
    sheet.view,
  );
  const resting = hung.filter((_, k) => stands[k]);
  const places = atRest(resting, WORDS, room, sheet.x(0) + INSET.left, Infinity);
  // the text of the shift pointed at stands in full while its hull is in view
  const pointed = hung.find(({ call, xa, xb }) => call === lit && sheet.seen(xa, xb)) ?? null;
  const found: ThingAt[] = [];
  const paint = (one: Over, at: Hanging, from: number, to: number, ink: Ink, shows: number): void => {
    const measure = (words: string): number => lettering.width(words, one.font) * swell.scale;
    const words = fitted(one.text, to - from, measure);
    if (words === null) return;
    const w = measure(words);
    const cx = clamp(at.cx, from + w / 2, to - w / 2);
    const box = label(
      sheet,
      lettering,
      words,
      one.font,
      cx,
      at.cy,
      { ...ink, draft: one.remark.draft },
      swell,
    );
    if (shows >= FOUND) found.push({ thing: { kind: 'shift', id: one.call }, ...box, words: true });
  };
  const beside = pointed ? 1 : 0;
  resting.forEach((one, k) => {
    const at = places[k];
    if (!at || one === pointed || !sheet.seen(at.left, at.right)) return;
    const { from, to, shows } = inView(at, room);
    const whole = amount * shows;
    paint(
      one,
      at,
      from,
      to,
      {
        strength: whole * lerp(1, BESIDE.words, beside),
        ground: 0.8 * whole * lerp(1, BESIDE.ground, beside),
        lit: 0,
      },
      whole,
    );
  });
  if (pointed) {
    const at = litOver(pointed, WORDS, room);
    paint(pointed, at, room.left, room.right, { strength: amount, ground: 0.96 * amount, lit: amount }, 1);
  }
  return found;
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
 * The Dynamics stop as far as the frame has it, the hull of the shift `frame.lit` emphasized and
 * its text in full. Returns what can be pointed at: the notes of the roll (`notes`, by id), the
 * hulls and the texts.
 */
export function paintDynamics(
  sheet: Sheet,
  dynamics: Dynamics,
  frame: DynamicsFrame,
  signature: Signature,
  notes: ReadonlyMap<string, RollNote>,
  texts: Texts,
): Found {
  const { c, palette } = sheet;
  const { at, heard } = frame;
  const colourOf = (note: LevelNote): string => (note.hand === 1 ? palette.right : palette.left);
  // every note as drawn now, for the texts' places, which do not change as the roll is scrolled
  const all = dynamics.windows.map((window) => placed(sheet, window, at));
  const drawn = new Map(all.flat().map((one) => [one.plotted.note.key, one]));
  // the windows in view
  const shown = all
    .filter((window) => {
      const ms = window.map(({ plotted }) => plotted.note.sounded);
      const [xa, xb] = [
        sheet.x(Math.min(...ms.map((s) => s.ms))),
        sheet.x(Math.max(...ms.map((s) => s.msEnd))),
      ];
      return sheet.seen(xa - 2 * HULL, xb + 2 * HULL);
    })
    .flat();
  const hulls = hullsOf(sheet, dynamics.shifts, drawn);
  const sounding = new Set(
    (heard ? (dynamics.shifts.find(({ shift }) => shift.call === heard.call)?.notes ?? []) : []).map(
      ({ key }) => key,
    ),
  );
  const heardOf = (one: Placed): Version | null =>
    heard && sounding.has(one.plotted.note.key) ? heard.version : null;
  // the hulls and the strokes come once the notes are nearly there, and the texts with them
  const late = smoothstep(0.5, 1, at);
  if (late > 0.01) paintHulls(sheet, hulls, late, frame.lit);
  for (const one of shown)
    paintWas(sheet, one, colourOf(one.plotted.note), HOLLOW * at, HOLLOW * late, heardOf(one));
  // the notes around under the notes shifted
  for (const shifted of [false, true])
    for (const one of shown)
      if (one.plotted.shifted === shifted)
        paintNote(sheet, one, colourOf(one.plotted.note), frame, signature, heardOf(one));
  const worded = late > 0.01 ? paintTexts(sheet, dynamics.shifts, drawn, texts, late, frame.lit) : [];
  if (at > 0.01) paintScale(sheet, dynamics.scale.ticks, at);
  c.globalAlpha = 1;
  c.lineWidth = 1;
  if (at < 0.5) return { rects: [], things: [] };
  const rects = shown.flatMap(({ plotted, now, was }): Drawn[] => {
    const note = notes.get(plotted.note.key);
    return note ? [now, ...(was ? [was] : [])].map((r) => ({ note, ...r, ink: 1 })) : [];
  });
  return { rects, things: late < 0.5 ? [] : [...hulls, ...worded] };
}

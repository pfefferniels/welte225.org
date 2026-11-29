// Drawing the remarks as laid out by words.ts: arrows quiet at rest, braces and hulls while lit,
// words on a pale ground, lit words last and in full above their mark; and the remarks about the
// whole piece above the ruler. Returns what the pointer can find.
import { hullOf, lerp, LEAST, smoothstep, type Point, type Rect } from './geometry.ts';
import { arrow, brace, soft } from './marks.ts';
import { LANE, type Sheet } from './sheet.ts';
import type { Marked } from './types.ts';
import type { Lanes, Shown } from './words.ts';
import { WORDS, type Lettering } from './words-text.ts';

/** How much a remark must show to be found by the pointer and the arrow keys. */
export const FOUND = 0.3;
/** An arrow's opacity at rest; lit, it is whole. */
const ARROW = 0.5;
/** While something is lit, how much remains of the other remarks' words, their ground, and their arrows. */
const BESIDE = { words: 0.3, ground: 0.12, arrow: 0.5 } as const;
/** The words' ground. */
const GROUND = '#ffffff';
/** Where a copy's paper replaces the staff, lit words stand this far below the ruler. */
const ON_PAPER = 9;
/** How far beyond the canvas a hull is still traced, so its rounded ends stay off-screen. */
const HULL_REACH = 60;

/** What the pointer finds: remarks' words and arrows, and the areas that keep a lit remark under it. */
export interface Painted {
  readonly marks: (Rect & { readonly marked: Marked })[];
  readonly holds: (Rect & { readonly marked: Marked })[];
  /** Where each remark's words were drawn, on the canvas. */
  readonly drawn: (readonly [Marked, Rect])[];
}

/** How the remarks are drawn in a frame. */
export interface WordsLook {
  /** The most any remark is lit. */
  readonly any: number;
  readonly pointed: Marked | null;
  readonly chosen: Marked | null;
  /** How much shows of what is not lit: all of it at the ideas, nothing after them. */
  readonly unlit: number;
  /** How much the staff positions show: where a copy's paper replaces them, marks fade and lit words go to the top. */
  readonly staffed: number;
  /** The chosen idea's panel: its words, which it does not repeat, stand clear of it. */
  readonly panel: Rect | null;
}

/** Moves words centred at `at` and `w` wide off the panel: just above it, or below where the ruler leaves no room. */
function clearOf(at: Point, w: number, panel: Rect | null, ceiling: number): Point {
  if (
    !panel ||
    Math.abs(at.x - (panel.x + panel.w / 2)) >= (w + panel.w) / 2 ||
    Math.abs(at.y - (panel.y + panel.h / 2)) >= (WORDS + panel.h) / 2
  )
    return at;
  const over = panel.y - 3 - WORDS / 2;
  return { x: at.x, y: over >= ceiling + WORDS / 2 ? over : panel.y + panel.h + 3 + WORDS / 2 };
}

/** Words centred at (`cx`, `cy`) on a pale ground, underlined while lit. Returns their box. */
function label(
  sheet: Sheet,
  text: Lettering,
  words: string,
  font: string,
  cx: number,
  cy: number,
  look: { readonly strength: number; readonly ground: number; readonly lit: number },
): Rect {
  const { c, palette } = sheet;
  const width = text.width(words, font);
  const x = cx - width / 2;
  if (look.ground > 0) {
    c.globalAlpha = look.ground;
    c.fillStyle = GROUND;
    sheet.rounded(x - 4, cy - WORDS / 2, width + 8, WORDS, 3);
    c.fill();
  }
  c.font = font;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.globalAlpha = look.strength;
  c.fillStyle = palette.ink;
  c.fillText(words, x, cy + 0.5);
  if (look.lit > 0) {
    c.globalAlpha = look.lit;
    c.strokeStyle = palette.ink;
    c.lineWidth = 1;
    sheet.line(x, cy + 9.5, x + width, cy + 9.5);
  }
  c.globalAlpha = 1;
  return { x: x - 4, y: cy - WORDS / 2, w: width + 8, h: WORDS };
}

/** The range marks: every arrow, quiet at rest, fading where a lit remark's place is; braces and hulls while lit. */
function paintMarks(sheet: Sheet, shown: readonly Shown[], look: WordsLook, marks: Painted['marks']): void {
  const { c, palette, gutter, width } = sheet;
  const { any, unlit, staffed } = look;
  c.strokeStyle = palette.ink;
  c.fillStyle = palette.ink;
  for (const { marked, lit, there, forward, yields, hidden, mark } of shown) {
    c.lineWidth = lerp(1, 1.5, lit);
    if (mark.kind === 'arrow') {
      if (!sheet.seen(mark.from.x, mark.to.x)) continue;
      const rest = unlit * (1 - yields) * (1 - hidden);
      const quiet = ARROW * forward * lerp(1, BESIDE.arrow, Math.max(0, any - lit)) * rest;
      c.globalAlpha = there * lerp(quiet, 1, lit) * staffed;
      arrow(c, mark.from, mark.to, mark.apex);
      if (there * lerp(rest, 1, lit) >= FOUND)
        marks.push({ marked, x: mark.from.x, y: mark.apex - 6, w: mark.to.x - mark.from.x, h: 14 });
    } else if (lit > 0 && sheet.seen(mark.xa, mark.xb)) {
      c.globalAlpha = lit * staffed;
      if (mark.kind === 'brace') brace(c, mark.xa, mark.xb, mark.y);
      else {
        soft(c, hullOf(mark.rects, gutter - HULL_REACH, width + HULL_REACH));
        c.stroke();
        c.globalAlpha = lit * 0.05 * staffed;
        c.fill();
      }
    }
  }
  c.globalAlpha = 1;
}

/**
 * The remarks on passages: their marks, then their words, as much as fits at rest and in full when
 * lit; lit words are drawn last, over everything.
 */
export function paintRemarks(
  sheet: Sheet,
  text: Lettering,
  shown: readonly Shown[],
  look: WordsLook,
): Painted {
  const { view } = sheet;
  const { any, pointed, chosen, unlit, staffed, panel } = look;
  const marks: Painted['marks'] = [];
  const holds: Painted['holds'] = [];
  const drawn: (readonly [Marked, Rect])[] = [];
  paintMarks(sheet, shown, look, marks);

  const later: (() => void)[] = [];
  const ceiling = text.room.top;
  for (const { marked, xa, xb, lit, there, forward, gone, hidden, mark, words, extent, grip, cleared } of [
    ...shown,
  ].reverse()) {
    const held = marked === pointed || marked === chosen;
    const { font } = words;
    if (!held && lit <= 0 && (words.cy === null || !sheet.seen(words.left, words.right))) continue;
    const { text: rest, w: restW, at, room } = text.atRest(marked, words);
    const said = lit > 0 ? text.fit(marked, font, lerp(Math.max(room, restW), view - 20, lit)) : rest;
    const w = said === null ? 0 : text.width(said, font);
    const over = text.litAt(w, xa, xb, mark);
    const out = clearOf(
      { x: over.x, y: lerp(sheet.top + ON_PAPER + WORDS / 2, over.y, staffed) },
      w,
      marked === chosen ? panel : null,
      ceiling,
    );
    if (held) {
      // the pointer stays on it over its notes, its words at rest, and where they were when lit
      const were = [
        ...(rest !== null && words.cy !== null
          ? [{ xa: at - restW / 2, xb: at + restW / 2, y: words.cy }]
          : []),
        ...(grip
          ? [{ xa: grip.x - sheet.left, xb: grip.x + grip.w - sheet.left, y: grip.y + grip.h / 2 }]
          : []),
      ];
      const left = Math.min(xa, ...were.map((one) => one.xa)) - 6;
      const right = Math.max(xb, ...were.map((one) => one.xb)) + 6;
      const top = Math.min(out.y - WORDS / 2, extent.top, ...were.map((one) => one.y - WORDS / 2)) - 4;
      const bottom = Math.max(extent.bottom, ...were.map((one) => one.y + WORDS / 2)) + 6;
      holds.push({ marked, x: left, y: top, w: right - left, h: bottom - top });
      // and over its place and the words that moved aside for it, so they can be reached
      for (const r of cleared) holds.push({ marked, x: r.x - 5, y: r.y - 5, w: r.w + 10, h: r.h + 10 });
    }
    if (said === null) continue;
    const cx = lerp(at, out.x, lit);
    const cy = words.cy === null ? out.y : lerp(words.cy, out.y, lit);
    const beside = Math.max(0, any - lit);
    // words with little of their room in view fade out
    const enough = Math.max(1, Math.min(words.right - words.left, LEAST));
    const whole = there * unlit * smoothstep(enough / 2, enough, room) * (1 - gone) * (1 - hidden);
    const ink = {
      strength: Math.max(lit, whole * forward * lerp(1, BESIDE.words, beside)),
      ground: Math.max(0.96 * lit, 0.8 * whole * lerp(1, BESIDE.ground, beside)),
      lit,
    };
    const draw = (): void => {
      const box = label(sheet, text, said, font, cx, cy, ink);
      if (whole >= FOUND || lit > 0) marks.push({ marked, ...box });
      drawn.push([marked, box]);
    };
    if (lit > 0) later.push(draw);
    else draw();
  }
  for (const draw of later) draw();
  // the remark pointed at comes before the one chosen
  holds.sort((a, b) => Number(b.marked === pointed) - Number(a.marked === pointed));
  return { marks, holds, drawn };
}

/** The remarks about the whole piece, each in its row above the ruler. */
export function paintWhole(
  sheet: Sheet,
  text: Lettering,
  lanes: Lanes,
  any: number,
  unlit: number,
): (Rect & { readonly marked: Marked })[] {
  const marks: (Rect & { readonly marked: Marked })[] = [];
  for (const { marked, x, row, text: said, font, lit } of lanes.places) {
    const strength = Math.max(lit, unlit * lerp(1, BESIDE.words, Math.max(0, any - lit)));
    if (row >= sheet.lanes || said === null || strength < 0.02) continue;
    const cx = x + text.width(said, font) / 2;
    const cy = sheet.over + 3 + row * LANE + 10;
    marks.push({ marked, ...label(sheet, text, said, font, cx, cy, { strength, ground: 0, lit }) });
  }
  return marks;
}

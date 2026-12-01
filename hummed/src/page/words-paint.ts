// Drawing the remarks as laid out by words.ts: arrows quiet at rest, hulls while lit,
// words on a pale ground, as large and heavy as the piece is played exaggerated, lit words last and
// in full above their mark; and the remarks about the whole piece above the ruler. Returns what the
// pointer can find.
import { HULL_REACH, hullOf, lerp, LEAST, smoothstep, type Rect } from './geometry.ts';
import { arrow, soft } from './marks.ts';
import { LANE, type Sheet } from './sheet.ts';
import type { Marked } from './types.ts';
import type { Lanes, Shown } from './words.ts';
import { SWELL, swellAt, WORDS, type Lettering, type Swell } from './words-text.ts';

/** How much a remark must show to be found by the pointer and the arrow keys. */
export const FOUND = 0.3;
/** An arrow's opacity at rest; lit, it is whole. */
const ARROW = 0.5;
/** While something is lit, how much remains of the other remarks' words, their ground, and their arrows. */
export const BESIDE = { words: 0.3, ground: 0.12, arrow: 0.5 } as const;
/** The words' ground. */
const GROUND = '#ffffff';
/** Where a copy's paper replaces the staff, lit words stand this far below the ruler. */
const ON_PAPER = 9;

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
  /** How exaggerated the words are drawn, from 0 (as written) to 1. */
  readonly exaggerated: number;
  /** How much the staff positions show: where a copy's paper replaces them, marks fade and lit words go to the top. */
  readonly staffed: number;
  /** Where the chosen idea's words stand lit, and the frame round them and its buttons (places.ts). */
  readonly chosenAt: { readonly words: Rect; readonly frame: Rect } | null;
}

/** The rounded frame round the chosen idea's words and its buttons. */
function frame(sheet: Sheet, { x, y, w, h }: Rect, alpha: number): void {
  const { c, palette } = sheet;
  sheet.rounded(x, y, w, h, 10);
  c.globalAlpha = 0.88 * alpha;
  c.fillStyle = GROUND;
  c.fill();
  c.globalAlpha = alpha;
  c.strokeStyle = palette.rule;
  c.lineWidth = 1;
  c.stroke();
  c.globalAlpha = 1;
}

/** How words are drawn: how strongly, on how much of their ground, how lit; a draft's ground is its own. */
export interface Ink {
  readonly strength: number;
  readonly ground: number;
  readonly lit: number;
  readonly draft?: boolean;
}

/**
 * Words centred at (`cx`, `cy`) on a pale ground, underlined while lit, as large and heavy as
 * `swell` has them. Returns their box.
 */
export function label(
  sheet: Sheet,
  text: Lettering,
  words: string,
  font: string,
  cx: number,
  cy: number,
  look: Ink,
  { scale, stroke }: Swell,
): Rect {
  const { c, palette } = sheet;
  const width = text.width(words, font) * scale;
  const x = cx - width / 2;
  if (look.ground > 0) {
    c.globalAlpha = look.ground;
    c.fillStyle = look.draft ? palette.draft : GROUND;
    sheet.rounded(x - 4, cy - WORDS / 2, width + 8, WORDS, 3);
    c.fill();
  }
  c.save();
  c.translate(x, cy + 0.5);
  c.scale(scale, scale);
  c.font = font;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.globalAlpha = look.strength;
  c.fillStyle = palette.ink;
  c.fillText(words, 0, 0);
  if (stroke > 0) {
    c.strokeStyle = palette.ink;
    c.lineWidth = stroke / scale;
    c.lineJoin = 'round';
    c.strokeText(words, 0, 0);
  }
  c.restore();
  if (look.lit > 0) {
    // under the words as large as they are drawn
    const under = cy + 0.5 + 9 * scale * SWELL;
    c.globalAlpha = look.lit;
    c.strokeStyle = palette.ink;
    c.lineWidth = 1;
    sheet.line(x, under, x + width, under);
  }
  c.globalAlpha = 1;
  return { x: x - 4, y: cy - WORDS / 2, w: width + 8, h: WORDS };
}

/** The range marks: every arrow, quiet at rest, fading where a lit remark's place is; hulls while lit. */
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
    } else if (mark.kind === 'hull' && lit > 0 && sheet.seen(mark.xa, mark.xb)) {
      c.globalAlpha = lit * staffed;
      soft(c, hullOf(mark.rects, gutter - HULL_REACH, width + HULL_REACH));
      c.stroke();
      c.globalAlpha = lit * 0.05 * staffed;
      c.fill();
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
  const { any, pointed, chosen, unlit, staffed, chosenAt } = look;
  const swell = swellAt(look.exaggerated);
  const marks: Painted['marks'] = [];
  const holds: Painted['holds'] = [];
  const drawn: (readonly [Marked, Rect])[] = [];
  paintMarks(sheet, shown, look, marks);

  const later: (() => void)[] = [];
  for (const { marked, xa, xb, lit, there, forward, gone, hidden, mark, words, extent, grip, cleared } of [
    ...shown,
  ].reverse()) {
    const held = marked === pointed || marked === chosen;
    const { font } = words;
    if (!held && lit <= 0 && (words.cy === null || !sheet.seen(words.left, words.right))) continue;
    const { text: rest, w: restW, at, room } = text.atRest(marked, words);
    const said = lit > 0 ? text.fit(marked, font, lerp(Math.max(room, restW), view - 20, lit)) : rest;
    const w = said === null ? 0 : text.width(said, font);
    const framed = marked === chosen ? chosenAt : null;
    const over = framed
      ? { x: framed.words.x + framed.words.w / 2, y: framed.words.y + framed.words.h / 2 }
      : text.litAt(w, xa, xb, mark);
    const out = { x: over.x, y: lerp(sheet.top + ON_PAPER + WORDS / 2, over.y, staffed) };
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
      if (framed) holds.push({ marked, ...framed.frame });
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
      if (framed) frame(sheet, framed.frame, lit * staffed);
      const box = label(sheet, text, said, font, cx, cy, ink, swell);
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
  look: Pick<WordsLook, 'any' | 'unlit' | 'exaggerated'>,
): (Rect & { readonly marked: Marked })[] {
  const { any, unlit } = look;
  const swell = swellAt(look.exaggerated);
  const marks: (Rect & { readonly marked: Marked })[] = [];
  for (const { marked, x, row, text: said, font, lit } of lanes.places) {
    const strength = Math.max(lit, unlit * lerp(1, BESIDE.words, Math.max(0, any - lit)));
    if (row >= sheet.lanes || said === null || strength < 0.02) continue;
    const cx = x + text.width(said, font) / 2;
    const cy = sheet.over + 3 + row * LANE + 10;
    marks.push({ marked, ...label(sheet, text, said, font, cx, cy, { strength, ground: 0, lit }, swell) });
  }
  return marks;
}

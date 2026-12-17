// The roll's geometry, independent of the canvas: loudness as height, staff rows, the hull round a
// set of notes, how much of a remark is shown at a zoom, word placement, and zooming.

export const clamp = (value: number, lo: number, hi: number): number =>
  Math.min(Math.max(value, lo), Math.max(lo, hi));

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** 0 at `lo` to 1 at `hi`, with zero slope at both ends. */
export function smoothstep(lo: number, hi: number, x: number): number {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Linear interpolation through (xs, ys), extrapolated past both ends. */
export function along(xs: readonly number[], ys: readonly number[], x: number): number {
  const last = xs.length - 1;
  if (last < 0) return x;
  if (last === 0) return ys[0];
  let lo = 0;
  let hi = last;
  if (x <= xs[0]) hi = 1;
  else if (x >= xs[last]) lo = last - 1;
  else
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid;
      else hi = mid;
    }
  return ys[lo] + ((x - xs[lo]) / (xs[hi] - xs[lo])) * (ys[hi] - ys[lo]);
}

/**
 * A recording's loudness scale: its median velocity, and how many rows of loudness an octave of
 * velocity is, the 98th percentile lying two over the median. Logarithmic, since loudness is heard in
 * ratios. It says how solid a note is drawn; how tall, `tallness` says.
 */
export interface LoudnessScale {
  readonly level: number;
  readonly perOctave: number;
}

export function loudnessScale(velocities: readonly number[]): LoudnessScale {
  const sorted = [...velocities].sort((a, b) => a - b);
  const level = Math.max(1, sorted.at(sorted.length >> 1) ?? 1);
  const loudest = sorted.at(Math.floor(sorted.length * 0.98)) ?? level;
  return { level, perOctave: 2 / Math.max(0.15, Math.log2(Math.max(loudest, level + 1) / level)) };
}

/** Rows a velocity lies above the scale's level (negative: below). */
export const loudness = (scale: LoudnessScale, velocity: number): number =>
  scale.perOctave * Math.log2(Math.max(velocity, 1) / scale.level);

/** The loudest velocity there can be. */
const LOUDEST = 127;
/** How tall a note is drawn at the loudest velocity, in units of a note at the scale's level. */
export const TALLEST = 2.5;

/**
 * A note's height, in units of a note at the scale's level: logarithmic in its velocity, from one at
 * the level to `TALLEST` at the loudest velocity there can be, and at least a little. It does not
 * follow the recording's spread, as its loudness does: the roll is played within a narrow range,
 * which made the scale so steep that a level exaggerating the dynamics, an idea brought out in it,
 * drew its loud notes many rows tall, and as tall as one another where they were limited. Bounded by
 * what a velocity can be, a note is as tall however far the dynamics are exaggerated, and above the
 * softest a louder note is always the taller.
 */
export const tallness = ({ level }: LoudnessScale, velocity: number): number =>
  clamp(
    1 +
      ((TALLEST - 1) * Math.log2(Math.max(velocity, 1) / level)) / Math.log2(Math.max(LOUDEST / level, 1.01)),
    0.3,
    TALLEST,
  );
/** A note's opacity: the louder, the more solid. */
export const solidity = (scale: LoudnessScale, velocity: number): number =>
  clamp(0.7 + 0.15 * loudness(scale, velocity), 0.3, 1);

/** The lowest and highest staff positions written on. */
export interface Positions {
  readonly lo: number;
  readonly hi: number;
}

/** The position of middle C, used when nothing is written. */
const MIDDLE_C = 28;

export function positionsOf(notes: readonly { readonly step: number }[]): Positions {
  if (notes.length === 0) return { lo: MIDDLE_C, hi: MIDDLE_C };
  let [lo, hi] = [Infinity, -Infinity];
  for (const { step } of notes) {
    lo = Math.min(lo, step);
    hi = Math.max(hi, step);
  }
  return { lo, hi };
}

/** The rows laid over the available height, one per staff position. */
export interface Rows {
  readonly rowH: number;
  /** The height of a note at the scale's level. */
  readonly unit: number;
  readonly lo: number;
  readonly hi: number;
  /** Space left over above and below, each. */
  readonly pad: number;
}

/** The tallest a staff position is drawn, in pixels. */
export const STAFF_STEP = 8.5;

/** A row for every position from `lo` to `hi`, as tall as `room` allows, without breaks between staves. */
export function positionRows(room: number, { lo, hi }: Positions): Rows {
  const rows = hi - lo + 1;
  const rowH = clamp(room / rows, 3, STAFF_STEP);
  return {
    rowH,
    // a little taller than its row, so a soft note stays visible and neighbours stay distinct
    unit: rowH * 1.15,
    lo,
    hi,
    pad: Math.max(0, (room - rowH * rows) / 2),
  };
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** How far a hull stands off the notes it holds. */
export const HULL = 14;
/** How far beyond the canvas a hull is still traced, so its rounded ends stay off-screen. */
export const HULL_REACH = 60;

/**
 * An outline round note rectangles: smoothed upper and lower envelopes sampled every few pixels
 * between `from` and `to`, going along the top and back along the bottom; `pad` off the rectangles,
 * and coming no closer than `near` (less for a tighter hull, as round a version's holes).
 */
export function hullOf(
  rects: readonly Rect[],
  from: number,
  to: number,
  { pad = HULL, near = 8 }: { readonly pad?: number; readonly near?: number } = {},
): Point[] {
  const HULL = pad;
  const STEP = 4;
  const NEAR = near; // the closest it comes to a note
  const WIDE = 10; // steps: hollows narrower than twice this are filled
  const ROUND = 6; // steps: the smoothing radius
  const END = Math.min(26, 2 * pad); // the largest radius of the rounded ends
  const left = Math.max(from, Math.min(...rects.map((r) => r.x)) - HULL);
  const right = Math.min(to, Math.max(...rects.map((r) => r.x + r.w)) + HULL);
  const n = Math.max(2, Math.ceil((right - left) / STEP) + 1);
  const column = (): (number | null)[] => new Array<number | null>(n).fill(null);
  const [top, bottom, topMost, bottomMost] = [column(), column(), column(), column()];
  for (const r of rects) {
    const a = Math.max(0, Math.floor((r.x - HULL - left) / STEP));
    const b = Math.min(n - 1, Math.ceil((r.x + r.w + HULL - left) / STEP));
    for (let i = a; i <= b; i++) {
      top[i] = Math.min(top[i] ?? Infinity, r.y - HULL);
      bottom[i] = Math.max(bottom[i] ?? -Infinity, r.y + r.h + HULL);
      const x = left + i * STEP;
      if (x < r.x - NEAR || x > r.x + r.w + NEAR) continue;
      topMost[i] = Math.min(topMost[i] ?? Infinity, r.y - NEAR);
      bottomMost[i] = Math.max(bottomMost[i] ?? -Infinity, r.y + r.h + NEAR);
    }
  }
  /** Linear interpolation across the columns without a note. */
  const bridge = (values: readonly (number | null)[]): number[] => {
    const out = new Array<number>(n).fill(0);
    let before = -1;
    for (let i = 0; i < n; i++) {
      const value = values[i];
      if (value === null) continue;
      out[i] = value;
      for (let j = before + 1; j < i; j++)
        out[j] = before < 0 ? value : out[before] + ((value - out[before]) * (j - before)) / (i - before);
      before = i;
    }
    for (let j = before + 1; j < n; j++) out[j] = before < 0 ? 0 : out[before];
    return out;
  };
  const sliding = (
    values: readonly number[],
    radius: number,
    pick: (...window: number[]) => number,
  ): number[] => values.map((_, i) => pick(...values.slice(Math.max(0, i - radius), i + radius + 1)));
  const mean = (...values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length;
  // fill the hollows (a closing: `out` then `back`), smooth, and keep the distance to the notes
  const eased = (
    values: readonly number[],
    out: (...window: number[]) => number,
    back: (...window: number[]) => number,
    keep: (y: number, i: number) => number,
  ): number[] => {
    let line = sliding(sliding(values, WIDE, out), WIDE, back);
    line = sliding(sliding(line, ROUND, mean), ROUND, mean).map(keep);
    return sliding(line, 2, mean).map(keep);
  };
  const offTop = (y: number, i: number): number => Math.min(y, topMost[i] ?? Infinity);
  const offBottom = (y: number, i: number): number => Math.max(y, bottomMost[i] ?? -Infinity);
  const over = eased(bridge(top), Math.min, Math.max, offTop);
  const under = eased(bridge(bottom), Math.max, Math.min, offBottom);
  const close = (i: number, d: number): void => {
    const radius = Math.min((under[i] - over[i]) / 2, END);
    if (d >= radius) return;
    const inset = radius - Math.sqrt(radius * radius - (radius - d) ** 2);
    over[i] = offTop(over[i] + inset, i);
    under[i] = offBottom(under[i] - inset, i);
  };
  for (let k = 0; k * STEP < END && k < n / 2 - 1; k++) {
    close(k, k * STEP);
    close(n - 1 - k, k * STEP);
  }
  const points = over.map((y, i) => ({ x: left + i * STEP, y }));
  for (let i = n - 1; i >= 0; i--) points.push({ x: left + i * STEP, y: under[i] });
  return points;
}

/** Whether a point lies within a closed outline, such as a hull. */
export function enclosed(outline: readonly Point[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [a, b] = [outline[i], outline[j]];
    if (a.y > y !== b.y > y && x < a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y)) inside = !inside;
  }
  return inside;
}

/** The space the whole roll leaves free at its end when fitted into the window. */
export const MARGIN = 70;

/**
 * The passage widths on screen between which a remark appears, as shares of the fitted roll's
 * width: so the long passages' remarks show from afar and the short ones' closer in, and the fitted
 * roll shows the same remarks in any window. At 1215 pixels these are 30 and 72.
 */
export const SHOWS: readonly [number, number] = [30 / 1215, 72 / 1215];
/** Lower bounds in pixels: words of narrower passages could not be told apart. */
const SHOWS_AT_LEAST: readonly [number, number] = [6, 14];

/** The two widths for a window whose fitted roll would be `room` wide. */
export const shows = (room: number): [number, number] => [
  Math.max(SHOWS_AT_LEAST[0], SHOWS[0] * room),
  Math.max(SHOWS_AT_LEAST[1], SHOWS[1] * room),
];

/** How much a remark is shown, 0 to 1, for a passage `width` pixels wide. */
export const presence = (width: number, room: number): number => smoothstep(...shows(room), width);

/** The ink left of a remark whose passage is far wider than the view. */
export const BACK = 0.5;

/**
 * How far forward a remark stands, from 1 down to `BACK`: a passage wider than the `view` steps back
 * for the shorter ones within it, fully at twice the view's width.
 */
export const standing = (width: number, view: number): number =>
  1 - (1 - BACK) * smoothstep(view, 2 * view, width);

/** A remark's words to be placed. */
export interface Words {
  /** Where their middle would be: over the passage's middle, at the height of its notes. */
  readonly cx: number;
  readonly cy: number;
  /** Their full width, and their height. */
  readonly w: number;
  readonly h: number;
  /** The leftmost and rightmost x they may reach. */
  readonly lo: number;
  readonly hi: number;
}

/** Where words are placed: their vertical offset (negative: up) and their horizontal extent. */
export interface Placed {
  readonly off: number;
  readonly left: number;
  readonly width: number;
}

/** The most lines words may move up or down. */
const LINES_OFF = 6;
/** The cost of cutting words entirely, in lines of offset: cutting a third costs as much as one line. */
const CUT = 3;
/** Words are not cut below this width, in pixels. */
export const LEAST = 96;
/** The least gap between words on one line, so two remarks do not read as one. */
const APART = 14;

/** Where words stand: their horizontal and vertical extent. */
export interface Taken {
  readonly xa: number;
  readonly xb: number;
  readonly ya: number;
  readonly yb: number;
}

/**
 * Places words in order so that none overlap, earlier ones first, nor overlap words already `kept`
 * where they stand. Each keeps its full width where free, else is cut against its neighbours or
 * moved by whole lines, whichever costs less, always covering its passage's middle. Null where
 * nothing fits between `top` and `bottom`.
 */
export function placeWords(
  words: readonly Words[],
  top: number,
  bottom: number,
  kept: readonly Taken[] = [],
): (Placed | null)[] {
  const taken: Taken[] = [...kept];
  return words.map(({ cx, cy, w, h, lo, hi }) => {
    const line = h + 2;
    let best: (Placed & { cost: number; ya: number }) | null = null;
    for (let k = 0; k <= 2 * LINES_OFF; k++) {
      // 0, one up, one down, two up, …
      const lines = Math.ceil(k / 2);
      if (best && best.cost <= lines) break;
      const off = (k % 2 === 1 ? -1 : 1) * lines * line;
      const ya = cy + off - h / 2;
      if (ya < top || ya + h > bottom) continue;
      // what is free on this line on either side of the middle
      let left = lo;
      let right = hi;
      for (const other of taken) {
        if (other.ya >= ya + h + 2 || other.yb <= ya - 2) continue;
        if (other.xb + APART <= cx) left = Math.max(left, other.xb + APART);
        else if (other.xa - APART >= cx) right = Math.min(right, other.xa - APART);
        else left = right = cx;
      }
      const width = Math.min(w, right - left);
      if (width < Math.min(w, LEAST)) continue;
      const cost = lines + CUT * (1 - width / w);
      if (!best || cost < best.cost)
        best = { off, width, left: clamp(cx - width / 2, left, right - width), cost, ya };
    }
    if (!best) return null;
    taken.push({ xa: best.left, xb: best.left + best.width, ya: best.ya, yb: best.ya + h });
    return { off: best.off, left: best.left, width: best.width };
  });
}

/** Text cut to `width` with an ellipsis; null where fewer than four letters fit. */
export function fitted(text: string, width: number, measure: (text: string) => number): string | null {
  if (measure(text) <= width) return text;
  let lo = 0;
  let hi = text.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (measure(`${text.slice(0, mid).trimEnd()}…`) <= width) lo = mid;
    else hi = mid - 1;
  }
  return lo >= 4 ? `${text.slice(0, lo).trimEnd()}…` : null;
}

/** The gap between remarks on a row above the ruler. */
const ROW_GAP = 26;

/** Lays widths out in rows between `left` and `right`, starting a new row when one is full. */
export function rowsOf(
  widths: readonly number[],
  left: number,
  right: number,
): { places: { x: number; row: number }[]; rows: number } {
  const places: { x: number; row: number }[] = [];
  let x = left;
  let row = 0;
  for (const width of widths) {
    if (x + width > right && x > left) {
      row++;
      x = left;
    }
    places.push({ x, row });
    x += width + ROW_GAP;
  }
  return { places, rows: places.length > 0 ? row + 1 : 0 };
}

/**
 * The zoom limits, in pixels per millisecond: five minutes across a narrow window, and some five
 * seconds across a wide one.
 */
export const FARTHEST = 0.001;
export const CLOSEST = 0.25;

/** The zoom by `factor` that keeps the moment under `anchor` in place: the new scale and scroll. */
export function zoomAbout(
  ppt: number,
  factor: number,
  anchor: number,
  gutter: number,
  scrollLeft: number,
): { ppt: number; scrollLeft: number } {
  const ms = (anchor - gutter + scrollLeft) / ppt;
  const next = clamp(ppt * factor, FARTHEST, CLOSEST);
  return { ppt: next, scrollLeft: Math.max(0, gutter + ms * next - anchor) };
}

// The marks of a remark's range, stroked on the canvas: a bowed arrow from one note to another, and
// the outline of a hull round a set of notes. A passage has none: its lit notes show it.
import type { Point, Rect } from './geometry.ts';

type Context = CanvasRenderingContext2D;

/** A remark's range mark as laid out in a frame. */
export type RangeMark =
  | { readonly kind: 'span'; readonly xa: number; readonly xb: number; readonly y: number }
  | { readonly kind: 'arrow'; readonly from: Point; readonly to: Point; readonly apex: number }
  | {
      readonly kind: 'hull';
      readonly rects: readonly Rect[];
      readonly xa: number;
      readonly xb: number;
      readonly y: number;
    };

/** The y just above a mark. */
export const markTop = (mark: RangeMark): number => (mark.kind === 'arrow' ? mark.apex - 2 : mark.y);

/** A bowed arrow whose middle passes through the height `apex`. */
export function arrow(c: Context, from: Point, to: Point, apex: number): void {
  const control = { x: (from.x + to.x) / 2, y: 2 * apex - (from.y + to.y) / 2 };
  const angle = Math.atan2(to.y - control.y, to.x - control.x);
  c.beginPath();
  c.moveTo(from.x, from.y);
  c.quadraticCurveTo(control.x, control.y, to.x, to.y);
  for (const turn of [-0.45, 0.45]) {
    c.moveTo(to.x, to.y);
    c.lineTo(to.x - 9 * Math.cos(angle + turn), to.y - 9 * Math.sin(angle + turn));
  }
  c.stroke();
}

/** The path of a closed smooth curve through the midpoints between consecutive points. */
export function soft(c: Context, points: readonly Point[]): void {
  const n = points.length;
  c.beginPath();
  if (n < 3) return;
  const between = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const start = between(points[n - 1], points[0]);
  c.moveTo(start.x, start.y);
  for (let i = 0; i < n; i++) {
    const to = between(points[i], points[(i + 1) % n]);
    c.quadraticCurveTo(points[i].x, points[i].y, to.x, to.y);
  }
  c.closePath();
}

// Accidentals stroked as lines, the fallback for the music font (glyphs.ts). Coordinates are in
// staff spaces, `space` pixels each.

type Context = CanvasRenderingContext2D;

/** Cubic curves, each `[c1x, c1y, c2x, c2y, x, y]`. */
type Curves = readonly (readonly [number, number, number, number, number, number])[];

function trace(
  c: Context,
  x: number,
  y: number,
  space: number,
  start: readonly [number, number],
  curves: Curves,
): void {
  c.moveTo(x + start[0] * space, y + start[1] * space);
  for (const [ax, ay, bx, by, px, py] of curves)
    c.bezierCurveTo(
      x + ax * space,
      y + ay * space,
      x + bx * space,
      y + by * space,
      x + px * space,
      y + py * space,
    );
}

/** Each accidental's width, in staff spaces. */
const WIDTHS: ReadonlyMap<number, number> = new Map([
  [-2, 1.02],
  [-1, 0.56],
  [0, 0.46],
  [1, 0.6],
  [2, 0.56],
]);

/** A flat: its stem, and its belly centred on `y`. */
function flat(c: Context, x: number, y: number, space: number): void {
  c.beginPath();
  c.moveTo(x, y - 1.3 * space);
  c.lineTo(x, y + 0.46 * space);
  trace(
    c,
    x,
    y,
    space,
    [0, -0.12],
    [
      [0.2, -0.42, 0.52, -0.38, 0.5, -0.08],
      [0.48, 0.16, 0.22, 0.32, 0, 0.46],
    ],
  );
  c.stroke();
}

/** An accidental ending at `right`, centred on `y`; nothing for an alteration without a sign. */
export function accidental(c: Context, alter: number, right: number, y: number, space: number): void {
  const width = WIDTHS.get(alter);
  if (width === undefined) return;
  const x = right - width * space;
  const line = (x0: number, y0: number, x1: number, y1: number): void => {
    c.beginPath();
    c.moveTo(x + x0 * space, y + y0 * space);
    c.lineTo(x + x1 * space, y + y1 * space);
    c.stroke();
  };
  c.save();
  c.lineCap = 'butt';
  const thin = Math.max(1, space * 0.1);
  const thick = Math.max(1.6, space * 0.2);
  c.lineWidth = thin;
  if (alter === -1) flat(c, x, y, space);
  else if (alter === -2) {
    flat(c, x, y, space);
    flat(c, x + 0.48 * space, y, space);
  } else if (alter === 1) {
    line(0.16, -0.78, 0.16, 0.9);
    line(0.44, -0.9, 0.44, 0.78);
    c.lineWidth = thick;
    line(0, -0.2, 0.6, -0.38);
    line(0, 0.38, 0.6, 0.2);
  } else if (alter === 0) {
    line(0.05, -0.95, 0.05, 0.4);
    line(0.41, -0.4, 0.41, 0.95);
    c.lineWidth = thick;
    line(0.05, -0.24, 0.41, -0.36);
    line(0.05, 0.36, 0.41, 0.24);
  } else {
    // a double sharp
    c.lineWidth = thick * 0.8;
    line(0.04, -0.26, 0.52, 0.26);
    line(0.04, 0.26, 0.52, -0.26);
  }
  c.restore();
}

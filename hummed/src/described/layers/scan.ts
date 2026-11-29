// A copy's scan under the symbols: where a place on the axis and a track lie in the scan's pixels,
// and how to ask the image server for the piece over a stretch of the roll. The roll runs down a
// scan, its beginning at the top, the bass at the left: a place along it is a row, a track a
// column. The edition gives, for the copies Stanford scanned, the region of the scan that shows
// each hole, and the geometry is fitted to those; for the others it gives a measure of the tracks.
import type { EditionCopy, Hole } from './edition.ts';
import type { AxisMm, Copy, OwnMm, Px, Scan, Track } from './types.ts';

/** Roll Desk, which serves the scans the edition names by a path of its own. */
export const ROLL_DESK = 'https://rolldesk.welte225.org';

/**
 * The scans' resolution where the edition states none: Stanford's scanner's, by which the edition
 * counts its millimetres (a hole's depiction begins at this many rows to the mm, to the row).
 */
const PIXELS_PER_INCH = 300.25;
const MM_PER_INCH = 25.4;
/** The drift is measured over stretches of this length, where enough holes lie in one. */
const DRIFT_STRETCH: OwnMm = 250;
const DRIFT_HOLES = 3;

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const rms = (values: readonly number[]): number =>
  Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / Math.max(1, values.length));

/** Straight between the points of a table ascending in its first column, held beyond them. */
function between(table: readonly (readonly [number, number])[], x: number): number {
  if (table.length === 0) return 0;
  if (x <= table[0][0]) return table[0][1];
  const last = table[table.length - 1];
  if (x >= last[0]) return last[1];
  let k = 0;
  while (table[k + 1][0] < x) k++;
  const [x0, y0] = table[k];
  const [x1, y1] = table[k + 1];
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
}

type Depicted = Hole & { readonly depicted: readonly [Px, Px, Px, Px] };

/**
 * Where the tracks lie in a scan, fitted to the regions that show the copy's holes: the line
 * through the middles of the regions by their tracks, and, stretch by stretch along the roll, what
 * the line leaves over, the paper's wandering.
 */
function fitted(holes: readonly Depicted[]): Pick<Scan, 'separation' | 'offset' | 'drift'> & {
  across: Px;
  worst: Px;
} {
  const points = holes.map((hole) => ({
    track: hole.track,
    own: (hole.from + hole.to) / 2,
    column: hole.depicted[0] + hole.depicted[2] / 2,
  }));
  type Point = (typeof points)[number];
  const sum = (of: (point: Point) => number, among: readonly Point[] = points): number =>
    among.reduce((total, point) => total + of(point), 0);
  const n = points.length;
  const [tracks, columns] = [sum((p) => p.track), sum((p) => p.column)];
  const separation =
    (n * sum((p) => p.track * p.column) - tracks * columns) / (n * sum((p) => p.track ** 2) - tracks ** 2);
  const offset = (columns - separation * tracks) / n;
  const off = (point: Point): Px => point.column - (separation * point.track + offset);
  const drift: [OwnMm, Px][] = [];
  const first = Math.min(...points.map((p) => p.own));
  const last = Math.max(...points.map((p) => p.own));
  for (let from = Math.floor(first / DRIFT_STRETCH) * DRIFT_STRETCH; from <= last; from += DRIFT_STRETCH) {
    const within = points.filter((p) => p.own >= from && p.own < from + DRIFT_STRETCH);
    if (within.length >= DRIFT_HOLES)
      drift.push([sum((p) => p.own, within) / within.length, median(within.map(off))]);
  }
  const left = points.map((point) => off(point) - between(drift, point.own));
  return { separation, offset, drift, across: rms(left), worst: Math.max(...left.map(Math.abs)) };
}

/** A copy's scan and where the roll lies in it; null for a copy without one. */
export function scanOf(copy: EditionCopy): Scan | null {
  if (copy.scan === null || copy.length === null) return null;
  const service = (/^https?:/.test(copy.scan) ? copy.scan : ROLL_DESK + copy.scan).replace(/\/+$/, '');
  const pxPerMm = (copy.resolution ?? PIXELS_PER_INCH) / MM_PER_INCH;
  const rows = Math.round(copy.length * pxPerMm);
  // a hole across two tracks is no measure of where one lies
  const depicted = copy.holes.filter((hole): hole is Depicted => hole.depicted !== null && hole.spans === 1);
  if (depicted.length >= 2 * DRIFT_HOLES) {
    const { separation, offset, drift, across, worst } = fitted(depicted);
    return {
      service,
      pxPerMm,
      rows,
      separation,
      offset,
      drift,
      hole: median(depicted.map((hole) => hole.depicted[2])),
      from: 'depictions',
      rests: {
        holes: depicted.length,
        along: rms(depicted.map((hole) => hole.depicted[1] - pxPerMm * hole.from)),
        across,
        worst,
      },
    };
  }
  if (!copy.tracks) return null;
  const { separation, offset, shift } = copy.tracks;
  return {
    service,
    pxPerMm,
    rows,
    separation,
    // Roll Desk has a track's middle at offset + (track − shift) × separation
    offset: offset - shift * separation,
    drift: [],
    hole: separation,
    from: 'calibration',
    rests: null,
  };
}

type Aligned = Pick<Copy, 'alignment'>;
type Scanned = Aligned & { readonly scan: Scan };

/** A place of the axis on a copy's own paper, and back: `axis = (own + shift) × scale`. */
export const ownAt = ({ alignment }: Aligned, axis: AxisMm): OwnMm =>
  alignment ? axis / alignment.scale - alignment.shift : axis;
export const axisAt = ({ alignment }: Aligned, own: OwnMm): AxisMm =>
  alignment ? (own + alignment.shift) * alignment.scale : own;

/** The row of a copy's scan a place on the axis is in, and the place of a row. */
export const rowAt = (copy: Scanned, axis: AxisMm): Px => copy.scan.pxPerMm * ownAt(copy, axis);
export const axisAtRow = (copy: Scanned, row: Px): AxisMm => axisAt(copy, row / copy.scan.pxPerMm);

/** The column of a copy's scan the middle of a track is in, at a place on the axis; and the track of a column there. */
export const columnAt = (copy: Scanned, track: Track, axis: AxisMm): Px =>
  copy.scan.separation * track + copy.scan.offset + between(copy.scan.drift, ownAt(copy, axis));
export const trackAtColumn = (copy: Scanned, column: Px, axis: AxisMm): Track =>
  (column - copy.scan.offset - between(copy.scan.drift, ownAt(copy, axis))) / copy.scan.separation;

/** What an image service says of itself (its `info.json`), as far as asking it for tiles needs. */
export interface ScanInfo {
  readonly width: Px;
  readonly height: Px;
  /** The side of a tile, and by how much the scan can be had reduced. */
  readonly tile: Px;
  readonly scaleFactors: readonly number[];
  /**
   * The level of the IIIF Image API the service keeps to. At level 0 only its own tiles can be
   * had, unrotated; at level 2 any region at any size, turned by quarters (Stanford's keeps to it).
   */
  readonly level: number;
}

/** An image service's `info.json`, read; null where it is none. */
export function readInfo(json: unknown): ScanInfo | null {
  if (typeof json !== 'object' || json === null) return null;
  const info = json as Readonly<Record<string, unknown>>;
  const tiles = (Array.isArray(info['tiles']) ? info['tiles'][0] : null) as Readonly<
    Record<string, unknown>
  > | null;
  const { width, height } = info;
  if (typeof width !== 'number' || typeof height !== 'number') return null;
  const factors = Array.isArray(tiles?.['scaleFactors'])
    ? (tiles['scaleFactors'] as readonly unknown[]).filter((f): f is number => typeof f === 'number')
    : [];
  const level = /level(\d)\.json/.exec(JSON.stringify(info['profile'] ?? ''))?.[1];
  return {
    width,
    height,
    tile: typeof tiles?.['width'] === 'number' ? tiles['width'] : Math.max(width, height),
    scaleFactors: factors.length > 0 ? [...factors].sort((a, b) => a - b) : [1],
    level: level === undefined ? 0 : Number(level),
  };
}

/** A piece of a scan as an image, and where it lies. */
export interface Piece {
  readonly url: string;
  /** The rows and columns of the scan it shows, at full size: [from, to). */
  readonly rows: readonly [Px, Px];
  readonly columns: readonly [Px, Px];
  /** The stretch of the axis those rows are. */
  readonly from: AxisMm;
  readonly to: AxisMm;
  /**
   * The image's size, across the roll and along it, whichever way it comes turned; to a pixel, a
   * server rounding as it sees fit. It is laid over its rows and columns, not drawn by its size.
   */
  readonly across: Px;
  readonly along: Px;
}

const piece = (
  copy: Scanned,
  [x, y, w, h]: readonly [Px, Px, Px, Px],
  size: string,
  rotation: number,
  [across, along]: readonly [Px, Px],
): Piece => ({
  url: `${copy.scan.service}/${x},${y},${w},${h}/${size}/${rotation}/default.jpg`,
  rows: [y, y + h],
  columns: [x, x + w],
  from: axisAtRow(copy, y),
  to: axisAtRow(copy, y + h),
  across,
  along,
});

/**
 * The tiles of a scan over a stretch of the axis, for showing it at `shown` pixels to the mm of
 * the axis: the service's own tiles at the reduction that still has that many, or its finest. They
 * come unrotated, the roll running down; `rows` and `columns` say where each lies. Every image
 * service has these, and they are what a server keeps ready.
 */
export function tilesOver(copy: Scanned, info: ScanInfo, from: AxisMm, to: AxisMm, shown: number): Piece[] {
  // a mm of the axis is not a mm of the copy's paper, which the scale tells
  const fullSize = copy.scan.pxPerMm / (copy.alignment?.scale ?? 1);
  const factor =
    info.scaleFactors.findLast((scaleFactor) => fullSize / scaleFactor >= shown) ?? info.scaleFactors[0];
  const side = info.tile * factor;
  const first = Math.max(0, Math.floor(rowAt(copy, from) / side));
  const last = Math.min(Math.ceil(info.height / side), Math.ceil(rowAt(copy, to) / side));
  const pieces: Piece[] = [];
  for (let j = first; j < last; j++)
    for (let x = 0; x < info.width; x += side) {
      const [y, w, h] = [j * side, Math.min(side, info.width - x), Math.min(side, info.height - j * side)];
      const [across, along] = [Math.ceil(w / factor), Math.ceil(h / factor)];
      pieces.push(piece(copy, [x, y, w, h], `${across},`, 0, [across, along]));
    }
  return pieces;
}

/**
 * One image of a stretch of the axis between two tracks, `along` pixels long; with `turned`, the
 * server turns it so that the roll runs from left to right, the bass at the bottom, as a piano
 * roll is read. Only a service of level 2 has this (`ScanInfo.level`), and one image of a long
 * stretch is large: for a view that scrolls, the tiles.
 */
export function stretchOf(
  copy: Scanned,
  from: AxisMm,
  to: AxisMm,
  tracks: readonly [Track, Track],
  along: Px,
  turned = true,
): Piece {
  const y = Math.max(0, Math.floor(rowAt(copy, from)));
  const h = Math.min(copy.scan.rows, Math.ceil(rowAt(copy, to))) - y;
  // the columns of the tracks where the stretch's middle has them: the paper wanders little within one
  const middle = (from + to) / 2;
  const half = copy.scan.separation / 2;
  const x = Math.max(0, Math.floor(columnAt(copy, tracks[0], middle) - half));
  const w = Math.ceil(columnAt(copy, tracks[1], middle) + half) - x;
  return piece(copy, [x, y, w, h], `,${along}`, turned ? 270 : 0, [Math.round((w * along) / h), along]);
}

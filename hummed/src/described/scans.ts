// A copy's scan under its holes: the photograph of the paper, fetched from the image server in
// tiles (layers/scan.ts says which) and drawn turned, so that the roll runs from left to right
// with the bass at the bottom: a row of the scan is a place along the roll and so a time of the
// page's clock, a column a track. Nothing is asked for until a stop with paper comes into reach;
// then the whole roll very coarsely, two tiles, so that there is paper everywhere at once, and
// over it the stretch in sight at the size the zoom asks for. A server that does not answer
// leaves the stop without its paper: what is drawn says how much of it there is.
import type { Ms } from '../shared/units.ts';
import { axisAtRow, readInfo, tilesOver, trackAtColumn, type Piece, type ScanInfo } from './layers/scan.ts';
import type { AxisMm, Copy, Scan, Track } from './layers/types.ts';
import { Eased, GLIDE } from './motion.ts';
import type { Sheet } from './sheet.ts';

export type ScannedCopy = Copy & { readonly scan: Scan };

/** Where the roll's width lies on the canvas: a track's middle, and how tall a track is. */
export interface Band {
  readonly top: number;
  readonly bottom: number;
  readonly rowH: number;
  y(track: Track): number;
}

/** The clock and the axis, each from the other. */
export interface OnTheClock {
  readonly msAt: (mm: AxisMm) => Ms;
  readonly mmAt: (ms: Ms) => AxisMm;
}

/** No more tiles than this are asked for over what is in sight: beyond it, coarser ones. */
const MOST = 10;
/** A tile may be drawn this much larger than it is before a finer one is asked for. */
const STRETCHED = 1.18;
/** A tile is drawn in strips no longer than this: along one the roll's speed is as good as even. */
const STRIP: Ms = 4000;
/** How many images of a copy are kept. */
const KEPT = 24;
/** A scan that could not be had is asked for again after this long, if it is still wanted. */
const AGAIN: Ms = 20000;
/** The view has to ask for tiles of one size for this long before they are fetched. */
const SETTLED: Ms = 160;

/** Who keeps a scan, and where it is described, as far as the address of its image service tells. */
export function creditOf(
  scan: Pick<Scan, 'service'>,
): { readonly holder: string; readonly href: string } | null {
  // Stanford's image service names the object it is of: purl.stanford.edu describes that object
  const druid = /^https:\/\/stacks\.stanford\.edu\/image\/iiif\/([a-z0-9]+)(?:%2F|\/)/i.exec(
    scan.service,
  )?.[1];
  return druid
    ? { holder: 'Stanford University Libraries', href: `https://purl.stanford.edu/${druid}` }
    : null;
}

/**
 * Where a piece of a scan lies on the canvas, strip by strip along the roll: the rows of the piece
 * each strip is of, and its corners (the bass edge at the bottom).
 */
export function stripsOf(
  copy: ScannedCopy,
  piece: Pick<Piece, 'rows' | 'columns'>,
  { msAt }: Pick<OnTheClock, 'msAt'>,
  x: (ms: Ms) => number,
  y: (track: Track) => number,
): { rows: readonly [number, number]; xa: number; xb: number; ya: number; yb: number }[] {
  const [first, last] = piece.rows;
  const lasts = msAt(axisAtRow(copy, last)) - msAt(axisAtRow(copy, first));
  const count = Math.max(1, Math.ceil(lasts / STRIP));
  return Array.from({ length: count }, (_, k) => {
    const rows = [first + ((last - first) * k) / count, first + ((last - first) * (k + 1)) / count] as const;
    // the paper wanders a little sideways along the roll: a strip is laid by where its middle is
    const middle = axisAtRow(copy, (rows[0] + rows[1]) / 2);
    return {
      rows,
      xa: x(msAt(axisAtRow(copy, rows[0]))),
      xb: x(msAt(axisAtRow(copy, rows[1]))),
      ya: y(trackAtColumn(copy, piece.columns[0], middle)),
      yb: y(trackAtColumn(copy, piece.columns[1], middle)),
    };
  });
}

interface Tile {
  readonly image: HTMLImageElement;
  state: 'coming' | 'there' | 'failed';
  used: number;
}

interface Kept {
  info: ScanInfo | null;
  /** When it failed, if it did. */
  failed: number | null;
  /** The whole roll, coarsely. */
  whole: readonly Piece[];
  /** How large the tiles are that the view asks for (rows of the scan to a tile), since when; and those that were asked for last. */
  wanted: { readonly side: number; readonly since: number } | null;
  last: readonly Piece[];
  readonly tiles: Map<string, Tile>;
  /** How much of the paper is there to be drawn: it comes in once the first of it has arrived. */
  readonly there: Eased;
}

export class Scans {
  readonly #kept = new Map<string, Kept>();
  readonly #redraw: () => void;
  readonly #missing: () => void;
  readonly #calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  /** `redraw` when something has come; `missing` when a scan turns out not to be had. */
  constructor(redraw: () => void, missing: () => void) {
    this.#redraw = redraw;
    this.#missing = missing;
  }

  /** Whether a copy's scan was asked for and could not be had. */
  failed(copy: ScannedCopy): boolean {
    return (this.#kept.get(copy.id)?.failed ?? null) !== null;
  }

  #ask(copy: ScannedCopy, now: number): Kept {
    let kept = this.#kept.get(copy.id);
    if (kept && !(kept.failed !== null && now - kept.failed > AGAIN)) return kept;
    kept = {
      info: null,
      failed: null,
      whole: [],
      wanted: null,
      last: [],
      tiles: new Map(),
      there: new Eased(0),
    };
    this.#kept.set(copy.id, kept);
    const mine = kept;
    fetch(`${copy.scan.service}/info.json`)
      .then(async (response) => {
        if (!response.ok) throw new Error(`info.json: ${response.status}`);
        const info = readInfo(await response.json());
        if (!info) throw new Error('info.json is none');
        mine.info = info;
        mine.whole = tilesOver(copy, info, axisAtRow(copy, 0), axisAtRow(copy, info.height), 0);
        this.#redraw();
      })
      .catch((error: unknown) => {
        console.warn(`The scan of ${copy.siglum} could not be fetched.`, error);
        mine.failed = performance.now();
        this.#redraw();
        this.#missing();
      });
    return kept;
  }

  /** A tile's image: asked for where it is not there yet, unless only what is there is wanted. */
  #tile(kept: Kept, piece: Piece, now: number, ask: boolean): Tile | null {
    let tile = kept.tiles.get(piece.url);
    if (!tile && !ask) return null;
    if (!tile) {
      const image = new Image();
      const fresh: Tile = { image, state: 'coming', used: now };
      image.decoding = 'async';
      image.onload = () => {
        fresh.state = 'there';
        kept.there.aim(1, performance.now(), this.#calm.matches ? 0 : GLIDE);
        this.#redraw();
      };
      image.onerror = () => {
        fresh.state = 'failed';
        // without the roll as a whole there is no paper to speak of
        if (kept.whole.some(({ url }) => url === piece.url) && kept.there.target === 0) {
          kept.failed = performance.now();
          this.#missing();
        }
        this.#redraw();
      };
      image.src = piece.url;
      kept.tiles.set(piece.url, fresh);
      tile = fresh;
      if (kept.tiles.size > KEPT) {
        const whole = new Set(kept.whole.map(({ url }) => url));
        const oldest = [...kept.tiles]
          .filter(([url]) => !whole.has(url))
          .sort((a, b) => a[1].used - b[1].used);
        for (const [url] of oldest.slice(0, kept.tiles.size - KEPT)) kept.tiles.delete(url);
      }
    }
    tile.used = now;
    return tile;
  }

  /**
   * Draw a copy's scan within the band, `alpha` of it, and ask for what of it is missing. Returns
   * how much paper is there to be seen (0 to 1): none while nothing has come, or if it cannot be had.
   */
  paint(sheet: Sheet, band: Band, copy: ScannedCopy, clock: OnTheClock, alpha: number, now: number): number {
    if (alpha <= 0.003) return 0;
    const kept = this.#ask(copy, now);
    const { info } = kept;
    if (!info || kept.failed !== null) return 0;
    const { gutter, width } = sheet;
    const span = (width - gutter) / sheet.ppt;
    const from = sheet.left / sheet.ppt;
    // what is in sight, and a little on either side for what comes next: more ahead than behind
    const [a, b] = [clock.mmAt(from - span / 8), clock.mmAt(from + span * 1.25)];
    const along = sheet.ppt * ((clock.msAt(b) - clock.msAt(a)) / Math.max(1e-6, b - a));
    const across = (band.rowH * copy.scan.pxPerMm) / copy.scan.separation;
    let shown = (Math.max(along, across) * (window.devicePixelRatio || 1)) / STRETCHED;
    let pieces = tilesOver(copy, info, a, b, shown);
    while (pieces.length > MOST && shown > 0.01) {
      shown /= 2;
      pieces = tilesOver(copy, info, a, b, shown);
    }
    // while the zoom is on its way, tiles of every size in between would be asked for: only once
    // it has asked for the same size for a moment are they
    const side = pieces.length > 0 ? pieces[0].rows[1] - pieces[0].rows[0] : 0;
    if (kept.wanted?.side !== side) {
      kept.wanted = { side, since: kept.wanted ? now : -Infinity };
      setTimeout(this.#redraw, SETTLED + 20);
    }
    const steady = now - kept.wanted.since >= SETTLED;
    const before = steady ? [] : kept.last;
    if (steady) kept.last = pieces;
    const there = kept.there.at(now);
    const opaque = alpha * there >= 0.999;
    // while it comes or goes it must not lie over itself, or it would show through itself there:
    // then one set of tiles is laid, of it only the stretches that are all there, the whole roll's
    // coarse tiles only between them, and every edge on a pixel, so that they meet without a seam
    const sets = opaque ? [before, pieces] : [steady ? pieces : before];
    const ready = (piece: Piece, ask: boolean): Tile | null => {
      const tile = this.#tile(kept, piece, now, ask);
      return tile?.state === 'there' ? tile : null;
    };
    const fine = sets.flatMap((set) => {
      const tiles = set.map((piece) => ({ piece, tile: ready(piece, steady && set === pieces) }));
      if (opaque) return tiles;
      const missing = new Set(tiles.filter(({ tile }) => !tile).map(({ piece }) => piece.rows[0]));
      return tiles.filter(({ piece }) => !missing.has(piece.rows[0]));
    });
    // what is not laid now is asked for all the same
    if (!opaque && steady) for (const piece of pieces) this.#tile(kept, piece, now, true);
    const ratio = sheet.c.canvas.width / Math.max(1, sheet.width);
    const snapped = (v: number): number => (opaque ? v : Math.round(v * ratio) / ratio);
    const x = (ms: Ms): number => snapped(sheet.x(ms));
    const y = (track: Track): number => snapped(band.y(track));
    const xOfRow = (row: number): number => x(clock.msAt(axisAtRow(copy, row)));
    const { c } = sheet;
    const lay = (piece: Piece, tile: Tile): void => {
      const { naturalWidth: w, naturalHeight: h } = tile.image;
      for (const { rows, xa, xb, ya, yb } of stripsOf(copy, piece, clock, x, y)) {
        if (!sheet.seen(xa, xb)) continue;
        const sy = ((rows[0] - piece.rows[0]) / (piece.rows[1] - piece.rows[0])) * h;
        const sh = ((rows[1] - rows[0]) / (piece.rows[1] - piece.rows[0])) * h;
        c.save();
        // turned: the image's rows run along the canvas, its columns up it; where it is all
        // there, half a pixel over the next strip, so that no seam shows between them
        c.transform(0, (yb - ya) / w, (xb - xa + (opaque ? 0.5 : 0)) / sh, 0, xa, ya);
        c.drawImage(tile.image, 0, sy, w, sh, 0, 0, w, sh);
        c.restore();
      }
    };
    c.save();
    c.beginPath();
    c.rect(gutter, band.top, width - gutter, band.bottom - band.top);
    c.clip();
    c.imageSmoothingQuality = 'high';
    c.globalAlpha = alpha * there;
    c.save();
    if (!opaque) {
      // the coarse tiles, between the stretches the finer ones hold
      const held = fine
        .map(({ piece }) => [xOfRow(piece.rows[0]), xOfRow(piece.rows[1])] as const)
        .sort((p, q) => p[0] - q[0]);
      c.beginPath();
      let from = gutter;
      for (const [xa, xb] of held) {
        if (xa > from) c.rect(from, band.top, xa - from, band.bottom - band.top);
        from = Math.max(from, xb);
      }
      if (from < width) c.rect(from, band.top, width - from, band.bottom - band.top);
      c.clip();
    }
    for (const piece of kept.whole) {
      const tile = ready(piece, true);
      if (tile) lay(piece, tile);
    }
    c.restore();
    for (const { piece, tile } of fine) if (tile) lay(piece, tile);
    c.restore();
    if (kept.there.moving(now)) this.#redraw();
    return there;
  }
}

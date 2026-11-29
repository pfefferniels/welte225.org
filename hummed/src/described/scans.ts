// A copy's scan under its holes: the photograph of the paper, fetched from the image server in
// tiles (layers/scan.ts says which) and laid turned, so that the roll runs from left to right
// with the bass at the bottom: a row of the scan is a place along the roll and so a time of the
// page's clock, a column a track. A tile is turned once, when it has come, and drawn straight. Nothing is asked for until a stop with paper comes into reach;
// then the whole roll very coarsely, a few tiles, so that there is paper everywhere at once, and
// over it the stretch in sight at the size the zoom asks for. A tile that is still on its way
// when the roll has been scrolled on is let go: its request is cancelled. A server that does not
// answer leaves the stop without its paper: what is drawn says how much of it there is.
import type { Ms } from '../shared/units.ts';
import { axisAtRow, readInfo, tilesOver, trackAtColumn, type Piece, type ScanInfo } from './layers/scan.ts';
import type { AxisMm, Track } from './layers/types.ts';
import { Eased, GLIDE } from './motion.ts';
import type { ScannedCopy } from './paper.ts';
import type { Sheet } from './sheet.ts';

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

/** An entity of the edition as the site names it: by the first eight of its id. */
export const entityIri = (id: string): string => `https://welte225.org/${id.slice(0, 8)}`;

/**
 * Whose a copy's scan is, and where it is described. Stanford's image service names the object
 * it is of, which purl.stanford.edu describes; a scan Roll Desk serves is credited to the copy's
 * keeper, and described where the site has the copy.
 */
export function creditOf(copy: Pick<ScannedCopy, 'id' | 'keeper' | 'scan'>): {
  readonly holder: string;
  readonly href: string;
} {
  const druid = /^https:\/\/stacks\.stanford\.edu\/image\/iiif\/([a-z0-9]+)(?:%2F|\/)/i.exec(
    copy.scan.service,
  )?.[1];
  return druid
    ? { holder: 'Stanford University Libraries', href: `https://purl.stanford.edu/${druid}` }
    : { holder: `${copy.keeper ?? 'its keeper'}, via Roll Desk`, href: entityIri(copy.id) };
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
  /** The request while it is on its way; then the picture, turned as it is laid. */
  image: HTMLImageElement | null;
  turned: HTMLCanvasElement | null;
  state: 'coming' | 'there' | 'failed';
  used: number;
}

/**
 * A tile turned as it is laid: the scan's rows along it, its columns down it. A picture turned as
 * it is drawn costs several times what one drawn straight does where the canvas is not the
 * graphics card's, and the paper is drawn anew with every frame of a scroll.
 */
function turned(image: HTMLImageElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalHeight;
  canvas.height = image.naturalWidth;
  const c = canvas.getContext('2d');
  c?.setTransform(0, 1, 1, 0, 0, 0);
  c?.drawImage(image, 0, 0);
  return canvas;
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
  /** How many requests were cancelled because the roll was scrolled on before they were answered. */
  cancelled = 0;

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

  /**
   * The roll has been scrolled or zoomed on: the tiles that are still on their way and are no
   * longer wanted are let go, and their requests cancelled (an image without an address is one
   * the browser stops fetching).
   */
  #letGo(kept: Kept, wanted: readonly Piece[]): void {
    const keep = new Set([...wanted, ...kept.whole].map(({ url }) => url));
    for (const [url, tile] of kept.tiles) {
      if (tile.state !== 'coming' || !tile.image || keep.has(url)) continue;
      tile.image.onload = null;
      tile.image.onerror = null;
      tile.image.src = '';
      kept.tiles.delete(url);
      this.cancelled += 1;
    }
  }

  /** A tile's image: asked for where it is not there yet, unless only what is there is wanted. */
  #tile(kept: Kept, piece: Piece, now: number, ask: boolean): Tile | null {
    let tile = kept.tiles.get(piece.url);
    if (!tile && !ask) return null;
    if (!tile) {
      const image = new Image();
      const fresh: Tile = { image, turned: null, state: 'coming', used: now };
      image.decoding = 'async';
      image.onload = () => {
        fresh.turned = turned(image);
        fresh.image = null;
        fresh.state = 'there';
        kept.there.aim(1, performance.now(), this.#calm.matches ? 0 : GLIDE);
        this.#redraw();
      };
      image.onerror = () => {
        fresh.image = null;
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
    const { width } = sheet;
    const span = width / sheet.ppt;
    const from = (sheet.left - sheet.gutter) / sheet.ppt;
    // what of the band is seen: under the ruler, down to the sheet's foot
    const [top, bottom] = [Math.max(band.top, sheet.top - 4), Math.min(band.bottom, sheet.height)];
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
    if (steady) {
      kept.last = pieces;
      this.#letGo(kept, pieces);
    }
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
    const lay = (piece: Piece, { turned: picture }: Tile): void => {
      if (!picture) return;
      const { width: long, height: across } = picture;
      for (const { rows, xa, xb, ya, yb } of stripsOf(copy, piece, clock, x, y)) {
        if (!sheet.seen(xa, xb)) continue;
        const sx = ((rows[0] - piece.rows[0]) / (piece.rows[1] - piece.rows[0])) * long;
        const sw = ((rows[1] - rows[0]) / (piece.rows[1] - piece.rows[0])) * long;
        c.save();
        // the scan's rows run along the canvas, its columns up it; where it is all there, half
        // a pixel over the next strip and the next tile, so that no seam shows between them
        const over = opaque ? 0.5 : 0;
        c.transform((xb - xa + over) / sw, 0, 0, (yb - ya + Math.sign(yb - ya) * over) / across, xa, ya);
        c.drawImage(picture, sx, 0, sw, across, 0, 0, sw, across);
        c.restore();
      }
    };
    c.save();
    c.beginPath();
    c.rect(0, top, width, bottom - top);
    c.clip();
    // a tile is drawn a little larger than it is at the most, and across the roll no smaller
    // than half: the plain way between neighbouring pixels looks as the costlier ones do there,
    // and where the canvas is not the graphics card's it is several times as quick
    c.imageSmoothingQuality = 'low';
    c.globalAlpha = alpha * there;
    c.save();
    if (!opaque) {
      // the coarse tiles, between the stretches the finer ones hold
      const held = fine
        .map(({ piece }) => [xOfRow(piece.rows[0]), xOfRow(piece.rows[1])] as const)
        .sort((p, q) => p[0] - q[0]);
      c.beginPath();
      let from = 0;
      for (const [xa, xb] of held) {
        if (xa > from) c.rect(from, top, xa - from, bottom - top);
        from = Math.max(from, xb);
      }
      if (from < width) c.rect(from, top, width - from, bottom - top);
      c.clip();
    }
    // the whole roll's coarse tiles are asked for at once; where the finer ones are all there
    // they would only be drawn to be covered
    const covered = opaque && steady && fine.length > 0 && fine.every(({ tile }) => tile);
    for (const piece of kept.whole) {
      const tile = ready(piece, true);
      if (tile && !covered) lay(piece, tile);
    }
    c.restore();
    for (const { piece, tile } of fine) if (tile) lay(piece, tile);
    c.restore();
    if (kept.there.moving(now)) this.#redraw();
    return there;
  }
}

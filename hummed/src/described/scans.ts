// A copy's scan under its holes: fetched from the image server in tiles (layers/scan.ts chooses
// them) and laid rotated, so the roll runs left to right with the bass at the bottom; a scan row is
// a time on the page's clock, a column a track. Nothing is fetched until a stop with paper comes
// into reach; then the whole roll coarsely, so there is paper everywhere at once, and over it the
// stretch in view at the resolution the zoom needs. Tiles still loading when the view has moved on
// are cancelled. If the server does not answer, the stop goes without its paper.
import type { Ms } from '../shared/units.ts';
import type { Band } from './holes.ts';
import { axisAtRow, readInfo, tilesOver, trackAtColumn, type Piece, type ScanInfo } from './layers/scan.ts';
import type { AxisMm, Track } from './layers/types.ts';
import { Eased, glideTime } from './motion.ts';
import type { ScannedCopy } from './paper.ts';
import type { Sheet } from './sheet.ts';

/** The page's clock and the roll's axis, each from the other. */
export interface OnTheClock {
  readonly msAt: (mm: AxisMm) => Ms;
  readonly mmAt: (ms: Ms) => AxisMm;
}

/** The most tiles requested over the view; beyond it, coarser ones. */
const MOST = 10;
/** How much a tile may be enlarged before a finer one is requested. */
const STRETCHED = 1.18;
/** The longest strip a tile is drawn in: along one, the roll's speed is as good as constant. */
const STRIP: Ms = 4000;
/** How many tiles of a copy are kept. */
const KEPT = 24;
/** A scan that failed is requested again after this, if still wanted. */
const AGAIN: Ms = 20000;
/** How long the view must want one tile size before those tiles are fetched (not during a zoom). */
const SETTLED: Ms = 160;

/** An entity of the edition as the site names it: by the first eight characters of its id. */
export const entityIri = (id: string): string => `https://welte225.org/${id.slice(0, 8)}`;

/**
 * Whose a copy's scan is, and where it is described: Stanford's image service names the object,
 * which purl.stanford.edu describes; a Roll Desk scan is credited to the copy's keeper and
 * described at the copy's entity.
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
 * A scan piece's strips along the roll: the piece's rows each covers, and its corners on the canvas
 * (the bass edge at the bottom).
 */
function stripsOf(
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
    // the paper drifts sideways along the roll: a strip is placed by its middle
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
  /** The request while loading; then the image, rotated as it is laid. */
  image: HTMLImageElement | null;
  turned: HTMLCanvasElement | null;
  state: 'coming' | 'there' | 'failed';
  used: number;
}

/**
 * A tile rotated once on arrival, so it is drawn unrotated: drawing a rotated image costs several
 * times more on a software canvas, and the paper is redrawn every frame of a scroll.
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
  /** The tile size the view wants (scan rows per tile) and since when; and the pieces last wanted. */
  wanted: { readonly side: number; readonly since: number } | null;
  last: readonly Piece[];
  readonly tiles: Map<string, Tile>;
  /** How much of the paper is shown: it fades in once the first tile has arrived. */
  readonly there: Eased;
}

export class Scans {
  readonly #kept = new Map<string, Kept>();
  readonly #redraw: () => void;
  readonly #missing: () => void;

  /** `redraw` when a tile arrives; `missing` when a scan turns out unavailable. */
  constructor(redraw: () => void, missing: () => void) {
    this.#redraw = redraw;
    this.#missing = missing;
  }

  /** Whether a copy's scan was requested and failed. */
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

  /** Cancels tiles still loading that are no longer wanted (clearing an image's src stops its fetch). */
  #letGo(kept: Kept, wanted: readonly Piece[]): void {
    const keep = new Set([...wanted, ...kept.whole].map(({ url }) => url));
    for (const [url, tile] of kept.tiles) {
      if (tile.state !== 'coming' || !tile.image || keep.has(url)) continue;
      tile.image.onload = null;
      tile.image.onerror = null;
      tile.image.src = '';
      kept.tiles.delete(url);
    }
  }

  /** A piece's tile, requested if missing and `ask`; null where it is not requested. */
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
        kept.there.aim(1, performance.now(), glideTime());
        this.#redraw();
      };
      image.onerror = () => {
        fresh.image = null;
        fresh.state = 'failed';
        // without the coarse whole roll there is no paper to speak of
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
   * Draws a copy's scan within the band at opacity `alpha`, requesting what is missing. Returns how
   * much paper is shown (0 to 1): none until the first tile arrives, or if the scan is unavailable.
   */
  paint(
    sheet: Sheet,
    band: Pick<Band, 'top' | 'bottom' | 'rowH' | 'y'>,
    copy: ScannedCopy,
    clock: OnTheClock,
    alpha: number,
    now: number,
  ): number {
    if (alpha <= 0.003) return 0;
    const kept = this.#ask(copy, now);
    const { info } = kept;
    if (!info || kept.failed !== null) return 0;
    const { width } = sheet;
    const span = width / sheet.ppt;
    const from = (sheet.left - sheet.gutter) / sheet.ppt;
    const [top, bottom] = [Math.max(band.top, sheet.top - 4), Math.min(band.bottom, sheet.height)];
    // the view, with some margin either side: more ahead than behind
    const [a, b] = [clock.mmAt(from - span / 8), clock.mmAt(from + span * 1.25)];
    const along = sheet.ppt * ((clock.msAt(b) - clock.msAt(a)) / Math.max(1e-6, b - a));
    const across = (band.rowH * copy.scan.pxPerMm) / copy.scan.separation;
    let shown = (Math.max(along, across) * (window.devicePixelRatio || 1)) / STRETCHED;
    let pieces = tilesOver(copy, info, a, b, shown);
    while (pieces.length > MOST && shown > 0.01) {
      shown /= 2;
      pieces = tilesOver(copy, info, a, b, shown);
    }
    // during a zoom every intermediate tile size would be requested: wait until one size holds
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
    // while translucent, tiles must not overlap or the overlap would show: lay one set, only the
    // stretches whose tiles are all there, the coarse tiles only between them, edges on whole pixels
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
    // request what is not laid now all the same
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
        // when opaque, overlap the next strip and tile by half a pixel so no seam shows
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
    // tiles are drawn at most a little enlarged and at least half size across: there the cheapest
    // interpolation looks as good as the costlier ones, and is several times faster on a software canvas
    c.imageSmoothingQuality = 'low';
    c.globalAlpha = alpha * there;
    c.save();
    if (!opaque) {
      // the coarse tiles only between the stretches the finer ones cover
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
    // the coarse tiles are always requested; where the fine ones all are there they would be hidden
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

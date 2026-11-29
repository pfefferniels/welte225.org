// Accidentals in Bravura Text, the SMuFL font MPM Desk uses (hosted in fonts/ with its licence),
// drawn as strokes (glyphs-drawn.ts) until the font has loaded or where it fails to.
import { clamp } from './geometry.ts';
import * as drawn from './glyphs-drawn.ts';

type Context = CanvasRenderingContext2D;

const MUSIC_FONT = "'Bravura Text'";
/** The SMuFL glyph for each alteration in semitones. */
const ACCIDENTALS: ReadonlyMap<number, string> = new Map([
  [-2, ''],
  [-1, ''],
  [0, ''],
  [1, ''],
  [2, ''],
]);
/**
 * The glyphs are registered against a staff whose bottom line is the baseline, five spaces to the
 * em: an accidental is centred two spaces up, this far in em.
 */
const ACCIDENTAL_RISE = 0.4;

let loaded = false;

/**
 * Loads the music font and calls `come` once it can be drawn. A font of music glyphs alone must be
 * requested and checked with those glyphs, not with ordinary text.
 */
export function wantMusicFont(come: () => void): void {
  const glyphs = [...ACCIDENTALS.values()].join('');
  const font = `20px ${MUSIC_FONT}`;
  document.fonts
    .load(font, glyphs)
    .then((faces) => {
      loaded = faces.length > 0 && document.fonts.check(font, glyphs);
      if (loaded) come();
    })
    .catch(() => undefined);
}

/** Fills a glyph in the current stroke colour, so callers set one colour for strokes and glyphs. */
function glyph(
  c: Context,
  text: string,
  size: number,
  x: number,
  baseline: number,
  align: 'left' | 'right',
): void {
  const fill = c.fillStyle;
  c.font = `${size}px ${MUSIC_FONT}`;
  c.textBaseline = 'alphabetic';
  c.textAlign = align;
  c.fillStyle = c.strokeStyle;
  c.fillText(text, x, baseline);
  c.fillStyle = fill;
  c.textAlign = 'left';
}

/**
 * An accidental ending at `right`, centred on `y`; nothing for an alteration without a sign. It is
 * sized to the note box rather than to a staff, as in MPM Desk, but stays large enough to read.
 */
export function accidental(c: Context, alter: number, right: number, y: number, rowH: number): void {
  const sign = ACCIDENTALS.get(alter);
  if (sign === undefined) return;
  if (loaded) {
    const size = clamp(rowH * 4.2, 20, 36);
    glyph(c, sign, size, right, y + ACCIDENTAL_RISE * size, 'right');
  } else drawn.accidental(c, alter, right, y, clamp(rowH * 2, 8, 15));
}

// The accidentals: glyphs of Bravura Text, the SMuFL font MPM Desk sets them in, which the site
// hosts beside the page (../described/fonts/, with its licence). Its glyphs at the SMuFL code
// points are registered against a staff, not each against a line of its own: the bottom line of
// that staff is the baseline and one em is five staff spaces, so an accidental is centred two
// spaces above the baseline. Until the font has come, and where it does not come, the roll draws
// them as lines (glyphs-drawn.ts). The staves have no clefs.
import { clamp } from './geometry.ts';
import * as drawn from './glyphs-drawn.ts';

type Context = CanvasRenderingContext2D;

const MUSIC_FONT = "'Bravura Text'";
/** Alteration in semitones to the accidental that writes it. */
const ACCIDENTALS: ReadonlyMap<number, string> = new Map([
  [-2, '\uE264'],
  [-1, '\uE260'],
  [0, '\uE261'],
  [1, '\uE262'],
  [2, '\uE263'],
]);
/** How far above the baseline the line or space an accidental is on runs, in em. */
const ACCIDENTAL_RISE = 0.4;

let there = false;

/**
 * Ask for the font, and say when it is there to draw with. A font of music glyphs alone is not
 * found by asking for ordinary text: it is asked for, and checked, with the glyphs themselves.
 */
export function wantMusicFont(come: () => void): void {
  const glyphs = [...ACCIDENTALS.values()].join('');
  const font = `20px ${MUSIC_FONT}`;
  document.fonts
    .load(font, glyphs)
    .then((faces) => {
      there = faces.length > 0 && document.fonts.check(font, glyphs);
      if (there) come();
    })
    .catch(() => undefined);
}

/** Draw a glyph in the colour the lines are drawn in: whoever calls sets one colour for either. */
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
 * An accidental ending at `right`, on the line or in the space at `y`; nothing for an alteration
 * there is no sign for. It is under half the size the staff would ask for: a note here is a box,
 * a good half of a notehead tall, and its accidental goes with the box, as in MPM Desk; never too
 * small to tell a sharp from a natural.
 */
export function accidental(c: Context, alter: number, right: number, y: number, rowH: number): void {
  const sign = ACCIDENTALS.get(alter);
  if (sign === undefined) return;
  if (there) {
    const size = clamp(rowH * 4.2, 20, 36);
    glyph(c, sign, size, right, y + ACCIDENTAL_RISE * size, 'right');
  } else drawn.accidental(c, alter, right, y, clamp(rowH * 2, 8, 15));
}

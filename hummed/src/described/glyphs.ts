// The clefs and the accidentals: glyphs of Bravura Text, the SMuFL font MPM Desk sets them in,
// which the site hosts beside the page (../described/fonts/, with its licence). Its glyphs at the
// SMuFL code points are registered against a staff, not each against a line of its own: the
// bottom line of that staff is the baseline and its five lines span 0.8 em, so one em is five
// staff spaces; a clef set with its baseline on a staff's bottom line is on its line, the G clef
// curled round the second and the F clef's dots either side of the fourth; an accidental is
// centred two spaces above the baseline. Until the font has come, and where it does not come,
// the roll draws them as lines (glyphs-drawn.ts): a staff without its clefs is not read.
import { clamp } from './geometry.ts';
import * as drawn from './glyphs-drawn.ts';

type Context = CanvasRenderingContext2D;

const MUSIC_FONT = "'Bravura Text'";
const CLEFS = { G: '\uE050', F: '\uE062' } as const;
/** Alteration in semitones to the accidental that writes it. */
const ACCIDENTALS: ReadonlyMap<number, string> = new Map([
  [-2, '\uE264'],
  [-1, '\uE260'],
  [0, '\uE261'],
  [1, '\uE262'],
  [2, '\uE263'],
]);
/** Staff positions in an em: five spaces, each two positions. */
const ROWS_PER_EM = 10;
/** How far above the baseline the line or space an accidental is on runs, in em. */
const ACCIDENTAL_RISE = 0.4;

let there = false;

/**
 * Ask for the font, and say when it is there to draw with. A font of music glyphs alone is not
 * found by asking for ordinary text: it is asked for, and checked, with the glyphs themselves.
 */
export function wantMusicFont(come: () => void): void {
  const glyphs = [...Object.values(CLEFS), ...ACCIDENTALS.values()].join('');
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
 * A clef beginning at `x`, on the staff whose bottom line is at `bottom` and whose positions are
 * `rowH` apart.
 */
export function clef(c: Context, which: keyof typeof CLEFS, x: number, bottom: number, rowH: number): void {
  if (there) {
    glyph(c, CLEFS[which], rowH * ROWS_PER_EM, x, bottom, 'left');
    return;
  }
  const space = rowH * 2;
  const axis = x + 1 + (drawn.G_CLEF_WIDTH / 2) * space;
  // drawn, the G clef is given by the line it curls round, the F clef by the line its dots are either side of
  if (which === 'G') drawn.gClef(c, axis, bottom - space, space);
  else drawn.fClef(c, axis, bottom - 3 * space, space);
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

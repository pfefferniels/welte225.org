// The roll's own notes, as far as they are in sight: a box where the MPM renders each (where it was
// played is shown at Corrections, not here); the grace notes; under the keys the pedals.
// At rest none of them is seen. They come into sight for the remark that is lit, and around the
// line while the piece plays from it (`Light`); and they go as the fader leaves the ideas, and
// where a chosen idea's passage is shown at another level (level-notes.ts). Around the line they
// also give way to the level the piece is played at from it, where that is another than the piece
// as Grünfeld plays it, except in the passage of a remark that is lit: that is its own.
import type { Ms } from '../shared/units.ts';
import { clamp, smoothstep } from './geometry.ts';
import { accidental } from './glyphs.ts';
import type { Grace } from './piece.ts';
import type { PedalKind, Sounded } from './rendering.ts';
import { PEDAL, type NoteRect, type Sheet } from './sheet.ts';
import type { Signature, Spelled } from './staff.ts';
import type { RollData, RollNote } from './types.ts';

/** How solid the notes played around a remark's own are beside them, and the rest of a level beside both. */
export const AROUND = 0.38;
export const ELSEWHERE = 0.22;
/**
 * While the piece plays from the line, the notes are in sight from so long behind the line to so
 * long ahead of it, coming and going over the first and the last part of each.
 */
const BEHIND: readonly [Ms, Ms] = [1500, 300];
const AHEAD: readonly [Ms, Ms] = [2500, 4500];
/** From how solid on a note can be pointed at. */
const POINTED_FROM = 0.3;
/** Over how many pixels the pedals come and go at the ends of a stretch. */
const PEDAL_FADE = 28;

/** A remark that is lit, as far as the notes are concerned: its own, those around, when they sound. */
export interface Lit {
  readonly own: readonly RollNote[];
  readonly around: readonly RollNote[];
  readonly lit: number;
  readonly from: Ms;
  readonly to: Ms;
  readonly heard: readonly [Ms, Ms];
}

/** How much of the notes is in sight: of a note, and of whatever else sounds at a time. */
export interface Light {
  readonly note: (note: RollNote) => number;
  readonly at: (ms: Ms) => number;
  /** What is in sight everywhere, whatever is lit. */
  readonly rest: number;
  /** How lit the most lit remark is, whatever of the notes is in sight. */
  readonly any: number;
  /** The stretches the pedals are in sight over, beyond what is in sight everywhere. */
  readonly stretches: readonly Stretch[];
  /**
   * How much there is, over a time, of the level the piece is played at from the line: around the
   * line, but not in the passage of a remark that is lit; and the stretch its pedals are in sight over.
   */
  readonly level: (from: Ms, to: Ms) => number;
  readonly levelStretch: Stretch | null;
}

/** A stretch of the roll something is in sight over. */
export interface Stretch {
  readonly from: Ms;
  readonly to: Ms;
  readonly alpha: number;
  /** Over how long it comes at its beginning and goes at its end; null for a few pixels. */
  readonly fade: readonly [Ms, Ms] | null;
}

/**
 * What is in sight: the notes of the remarks that are lit (`whole`: of one about the whole
 * piece), and those around the playhead as far as the piece plays from it (`following`); all of it
 * by as much as the roll's own notes are shown at all (`share`: wholly at the ideas, not after
 * them). `levelled` is how far the level the piece is played at has taken the place of the roll's
 * own notes around the line.
 */
export function lightOf(
  lit: readonly Lit[],
  whole: number,
  following: number,
  head: Ms,
  share: number,
  levelled = 0,
): Light {
  const own = new Map<string, number>();
  let any = whole;
  for (const one of lit) {
    any = Math.max(any, one.lit);
    for (const note of one.around) own.set(note.id, Math.max(own.get(note.id) ?? 0, AROUND * one.lit));
    for (const note of one.own) own.set(note.id, Math.max(own.get(note.id) ?? 0, one.lit));
  }
  const rest = whole * share;
  const lantern = (from: Ms, to: Ms): number => {
    if (following <= 0) return 0;
    const ahead = head < from ? from - head : 0;
    const behind = head > to ? head - to : 0;
    return (
      following * (1 - smoothstep(AHEAD[0], AHEAD[1], ahead)) * (1 - smoothstep(BEHIND[1], BEHIND[0], behind))
    );
  };
  /** How much a time is held by a remark that is lit: in its passage, or anywhere for one about the whole piece. */
  const held = (ms: Ms): number =>
    Math.max(whole, ...lit.map((one) => (ms >= one.heard[0] && ms < one.heard[1] ? one.lit : 0)));
  /** Of the roll's own notes around the line, what the level has not taken. */
  const ownAround = (from: Ms, to: Ms): number =>
    levelled <= 0 ? lantern(from, to) : lantern(from, to) * (1 - levelled * (1 - held(from)));
  const lanternStretch = (alpha: number): Stretch => ({
    from: head - BEHIND[0],
    to: head + AHEAD[1],
    alpha,
    fade: [BEHIND[0] - BEHIND[1], AHEAD[1] - AHEAD[0]] as const,
  });
  return {
    any,
    rest,
    note: (note) => share * Math.max(whole, own.get(note.id) ?? 0, ownAround(note.mpm.ms, note.mpm.msEnd)),
    at: (ms) =>
      share *
      Math.max(
        whole,
        ownAround(ms, ms),
        ...lit.map((one) =>
          ms >= one.from && ms < one.to
            ? one.lit
            : ms >= one.heard[0] && ms < one.heard[1]
              ? AROUND * one.lit
              : 0,
        ),
      ),
    stretches: [
      ...lit.map((one) => ({
        from: one.heard[0],
        to: one.heard[1],
        alpha: (one.lit - whole) * share,
        fade: null,
      })),
      lanternStretch((following - whole) * share * (1 - levelled)),
    ].filter((stretch) => stretch.alpha > 0.01),
    level: (from, to) => share * lantern(from, to) * (1 - held(from)),
    levelStretch: following * share > 0.01 ? lanternStretch((following - whole) * share) : null,
  };
}

/** A note as it is written, for drawing it at its position. */
type Written = Spelled & { readonly step: number };

/** A note's box in a colour, its beginning marked, with an accidental where it departs from the key. */
export function paintBox(
  sheet: Sheet,
  note: Written,
  r: NoteRect,
  colour: string,
  alpha: number,
  signature: Signature,
): void {
  const { c } = sheet;
  c.globalAlpha = r.ink * alpha;
  c.fillStyle = colour;
  sheet.rounded(r.x, r.y, r.w, r.h, 2.5);
  c.fill();
  c.globalAlpha = Math.min(1, r.ink + 0.25) * alpha;
  c.fillRect(r.x, r.y, Math.min(2, r.w), r.h);
  if (note.alter !== (signature.get(note.letter) ?? 0)) {
    c.strokeStyle = colour;
    c.lineWidth = 1;
    accidental(c, note.alter, r.x - 2.5, r.y + r.h / 2, sheet.rows.rowH);
  }
}

/** A note as it was drawn, for the pointer. */
export type Drawn = NoteRect & { readonly note: RollNote };

/**
 * The notes that are in sight, the loudest first so that a soft note over a loud one stays to be
 * seen. `sounded` is where a note is drawn now. Returns what can be pointed at.
 */
export function paintNotes(
  sheet: Sheet,
  loudFirst: readonly RollNote[],
  light: Light,
  signature: Signature,
  sounded: (note: RollNote) => Sounded,
): Drawn[] {
  const { c, palette } = sheet;
  const rects: Drawn[] = [];
  for (const note of loudFirst) {
    const alpha = light.note(note);
    if (alpha <= 0.01) continue;
    const r = sheet.rect(note, sounded(note));
    if (!sheet.seen(r.x - 14, r.x + r.w)) continue;
    paintBox(sheet, note, r, note.part === 1 ? palette.right : palette.left, alpha, signature);
    if (alpha >= POINTED_FROM) rects.push({ note, ...r });
  }
  c.globalAlpha = 1;
  return rects;
}

/** The grace notes, where they were played. */
export function paintGraces(sheet: Sheet, graces: readonly Grace[], light: Light): void {
  const { c, palette, width } = sheet;
  for (const grace of graces) {
    const x = sheet.x(grace.ms);
    const alpha = light.at(grace.ms);
    if (x < -6 || x > width || alpha <= 0.01) continue;
    const y = sheet.y(grace.step);
    const size = clamp(sheet.rows.unit, 5, 13);
    c.fillStyle = palette.grace;
    c.globalAlpha = 0.85 * alpha;
    c.beginPath();
    c.moveTo(x, y - size * 0.7);
    c.lineTo(x + size, y);
    c.lineTo(x, y + size * 0.7);
    c.closePath();
    c.fill();
  }
  c.globalAlpha = 1;
}

/** A pedal's place from a moment on, on the roll's clock: 0 up, 127 down. */
export interface PedalAt {
  readonly kind: PedalKind;
  readonly ms: Ms;
  readonly value: number;
}

/**
 * The pedals' rows over a stretch of the roll: how deep each pedal is, move by move in the order
 * of time and from the last move to `end`, as strong as `alpha`; all of it from `from` to `to`,
 * or, with `fade`, coming over so long at the stretch's beginning and going at its end (null:
 * over a few pixels).
 */
export function paintPedalRows(
  sheet: Sheet,
  moves: readonly PedalAt[],
  end: Ms,
  pedals: readonly (readonly [PedalKind, string])[],
  { from, to, alpha, fade }: { from: Ms; to: Ms; alpha: number; fade?: readonly [Ms, Ms] | null },
): void {
  const { c, palette, width, floor } = sheet;
  const [xa, xb] = [sheet.x(from), sheet.x(to)];
  const [left, right] = [Math.max(xa, 0), Math.min(xb, width)];
  if (alpha <= 0.01 || right <= left) return;
  let ink: string | CanvasGradient = palette.muted;
  if (fade !== undefined) {
    // the colour comes over the stretch's first pixels and goes over its last
    const [rise, fall] = fade ? [fade[0] * sheet.ppt, fade[1] * sheet.ppt] : [PEDAL_FADE, PEDAL_FADE];
    ink = c.createLinearGradient(xa, 0, xb, 0);
    ink.addColorStop(0, sheet.clear(palette.muted));
    ink.addColorStop(Math.min(0.5, rise / (xb - xa)), palette.muted);
    ink.addColorStop(Math.max(0.5, 1 - fall / (xb - xa)), palette.muted);
    ink.addColorStop(1, sheet.clear(palette.muted));
  }
  c.save();
  c.beginPath();
  c.rect(left, floor, right - left, sheet.foot);
  c.clip();
  c.fillStyle = ink;
  c.globalAlpha = 0.85 * alpha;
  pedals.forEach(([kind], row) => {
    // one outline for all its moves: drawn move by move, a ramp would be striped where they meet
    const its = moves.filter((move) => move.kind === kind);
    const low = floor + 6 + row * (PEDAL + 4) + PEDAL;
    c.beginPath();
    c.moveTo(sheet.x(its.at(0)?.ms ?? 0), low);
    its.forEach((move, i) => {
      const [ma, mb] = [sheet.x(move.ms), sheet.x(its.at(i + 1)?.ms ?? end)];
      if (mb < left || ma > right) return;
      const depth = (move.value / 127) * PEDAL;
      c.lineTo(ma, low);
      c.lineTo(ma, low - depth);
      c.lineTo(mb, low - depth);
      c.lineTo(mb, low);
    });
    c.closePath();
    c.fill();
  });
  c.restore();
  c.globalAlpha = 1;
}

/**
 * The pedals, where the notes are in sight: everywhere, or over the stretches that are played for
 * what is lit, coming and going at their ends; how deep the MPM has each. How they were pressed
 * is shown at Corrections.
 */
export function paintPedals(
  sheet: Sheet,
  data: Pick<RollData, 'moves' | 'total'>,
  pedals: readonly (readonly [PedalKind, string])[],
  light: Light,
): void {
  paintPedalRows(sheet, data.moves, data.total, pedals, { from: 0, to: data.total, alpha: light.rest });
  for (const stretch of light.stretches) paintPedalRows(sheet, data.moves, data.total, pedals, stretch);
}

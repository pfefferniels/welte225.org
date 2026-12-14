// The roll's own notes as the MPM renders them, its grace notes and its pedals, and how much of each
// is visible (`Light`): the notes of lit remarks, those around the line while the piece plays from
// it, where a level the piece is played at may take their place, and on the way from the ideas all
// of them, unlit.
import type { Ms } from '../shared/units.ts';
import { clamp, smoothstep } from './geometry.ts';
import { accidental } from './glyphs.ts';
import type { Grace } from './piece.ts';
import type { PedalKind, Sounded } from './rendering.ts';
import { PEDAL, type NoteRect, type PedalRows, type Sheet } from './sheet.ts';
import type { Signature, Spelled } from './staff.ts';
import type { RollData, RollNote } from './types.ts';

/** The opacity of the notes played around a remark's own, and of the rest of a level beside both. */
export const AROUND = 0.38;
export const ELSEWHERE = 0.22;
/**
 * While the piece plays from the line, notes are visible from `BEHIND[0]` before it to `AHEAD[1]`
 * after it, fading over the outer part of each stretch.
 */
const BEHIND: readonly [Ms, Ms] = [1500, 300];
const AHEAD: readonly [Ms, Ms] = [2500, 4500];
/** The least opacity at which a note can be pointed at. */
const POINTED_FROM = 0.3;
/** The pixels over which pedals fade in and out at the ends of a stretch. */
const PEDAL_FADE = 28;

/** A lit remark as the notes see it: its own notes, those around them, and its stretches of time. */
export interface Lit {
  readonly own: readonly RollNote[];
  readonly around: readonly RollNote[];
  readonly lit: number;
  readonly from: Ms;
  readonly to: Ms;
  readonly heard: readonly [Ms, Ms];
  /** How much of the roll's notes over its heard stretch a level leaves: less for the chosen idea's. */
  readonly kept?: number;
}

/** How visible the notes are: each note, and anything else sounding at a time. */
export interface Light {
  readonly note: (note: RollNote) => number;
  /** How visible a note is whatever share of the roll's notes the fader shows: those a stop keeps as the rest go. */
  readonly unfaded: (note: RollNote) => number;
  readonly at: (ms: Ms) => number;
  /** How much of the pedals is visible everywhere. */
  readonly rest: number;
  /** The most any remark is lit. */
  readonly any: number;
  /** Where the pedals are visible beyond `rest`. */
  readonly stretches: readonly Stretch[];
  /**
   * How visible the level the piece is played at is over a time: around the line but not in a lit
   * remark's passage; and the stretch where its pedals are visible.
   */
  readonly level: (from: Ms, to: Ms) => number;
  readonly levelStretch: Stretch | null;
}

/** A stretch of the roll something is visible over. */
export interface Stretch {
  readonly from: Ms;
  readonly to: Ms;
  readonly alpha: number;
  /** How long it fades in at its start and out at its end; null for a few pixels. */
  readonly fade: readonly [Ms, Ms] | null;
}

/**
 * What is visible: the notes of the lit remarks (`whole`: how lit a remark about the whole piece
 * is), those around the playhead while the piece plays from it (`following`) and, `unlit` as much,
 * all of them, all scaled by `share`, how much of the roll's own notes the fader shows. `levelled`
 * is how far the level the piece is played at has replaced the roll's own notes around the line.
 */
export function lightOf(
  lit: readonly Lit[],
  whole: number,
  following: number,
  head: Ms,
  share: number,
  levelled = 0,
  unlit = 0,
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
  /** How much a lit remark holds a time: within its heard stretch, or anywhere for the whole piece. */
  const held = (ms: Ms): number =>
    Math.max(whole, ...lit.map((one) => (ms >= one.heard[0] && ms < one.heard[1] ? one.lit : 0)));
  /** The roll's own notes around the line, less what the level has taken. */
  const ownAround = (from: Ms, to: Ms): number =>
    levelled <= 0 ? lantern(from, to) : lantern(from, to) * (1 - levelled * (1 - held(from)));
  /** How much of the roll's notes a level leaves at a time: all, but in the chosen idea's passage. */
  const keptAt = (ms: Ms): number =>
    Math.min(1, ...lit.map((one) => (ms >= one.heard[0] && ms < one.heard[1] ? (one.kept ?? 1) : 1)));
  /** The notes unlit, less what a level takes: around the line, and in the chosen idea's passage. */
  const unlitOver = (from: Ms, to: Ms): number =>
    unlit <= 0 ? 0 : unlit * (1 - levelled * lantern(from, to) * (1 - held(from))) * keptAt(from);
  const lanternStretch = (alpha: number): Stretch => ({
    from: head - BEHIND[0],
    to: head + AHEAD[1],
    alpha,
    fade: [BEHIND[0] - BEHIND[1], AHEAD[1] - AHEAD[0]] as const,
  });
  const unfaded = ({ id, mpm }: RollNote): number =>
    Math.max(whole, unlitOver(mpm.ms, mpm.msEnd), own.get(id) ?? 0, ownAround(mpm.ms, mpm.msEnd));
  return {
    any,
    rest,
    note: (note) => share * unfaded(note),
    unfaded,
    at: (ms) =>
      share *
      Math.max(
        whole,
        unlitOver(ms, ms),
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

/** A note as written, with its staff position. */
type Written = Spelled & { readonly step: number };

/** A note's box in a colour, its onset marked, with an accidental where it departs from the key. */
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
  paintStrike(sheet, note, r, colour, alpha, signature);
}

/** A note's onset marked over its box `r` (as tall as it is struck), with its accidental. */
function paintStrike(
  sheet: Sheet,
  note: Written,
  r: NoteRect,
  colour: string,
  alpha: number,
  signature: Signature,
): void {
  const { c } = sheet;
  c.globalAlpha = Math.min(1, r.ink + 0.25) * alpha;
  c.fillStyle = colour;
  c.fillRect(r.x, r.y, Math.min(2, r.w), r.h);
  if (note.alter !== (signature.get(note.letter) ?? 0)) {
    c.strokeStyle = colour;
    c.lineWidth = 1;
    accidental(c, note.alter, r.x - 2.5, r.y + r.h / 2, sheet.rows.rowH);
  }
}

/** Below this a band's height (px) and ink hardly move, and it is drawn as a box. */
const STILL: readonly [number, number] = [0.5, 0.02];

/**
 * A note drawn as its sound goes on after it is struck: at each of even steps over it as tall and
 * as solid as it is loud there (`loudness`, moving from the velocity it is struck with in
 * `sounded`); as a box where that hardly moves.
 */
export function paintBand(
  sheet: Sheet,
  note: Written,
  sounded: Sounded,
  loudness: readonly number[],
  colour: string,
  alpha: number,
  signature: Signature,
): void {
  const r = sheet.rect(note, sounded);
  const steps = loudness.map((v) =>
    sheet.rect(note, { ...sounded, velocity: sounded.velocity + v - loudness[0] }),
  );
  if (
    steps.length < 2 ||
    steps.every((s) => Math.abs(s.h - r.h) < STILL[0] && Math.abs(s.ink - r.ink) < STILL[1])
  ) {
    paintBox(sheet, note, r, colour, alpha, signature);
    return;
  }
  const { c } = sheet;
  const middle = r.y + r.h / 2;
  const last = steps.length - 1;
  const xAt = (k: number): number => r.x + (r.w * k) / last;
  const top = (k: number): number => middle - steps[k].h / 2;
  const bottom = (k: number): number => middle + steps[k].h / 2;
  // its corners rounded as a box's are
  const round = Math.min(2.5, r.w / last / 2, ...steps.map((s) => s.h / 2));
  c.beginPath();
  c.moveTo(r.x, middle);
  c.arcTo(r.x, top(0), xAt(1), top(1), round);
  for (let k = 1; k < last; k++) c.lineTo(xAt(k), top(k));
  c.arcTo(r.x + r.w, top(last), r.x + r.w, middle, round);
  c.arcTo(r.x + r.w, bottom(last), xAt(last - 1), bottom(last - 1), round);
  for (let k = last - 1; k > 0; k--) c.lineTo(xAt(k), bottom(k));
  c.arcTo(r.x, bottom(0), r.x, middle, round);
  c.closePath();
  const ink = c.createLinearGradient(r.x, 0, r.x + r.w, 0);
  steps.forEach((s, k) => {
    ink.addColorStop(k / last, sheet.tint(colour, s.ink));
  });
  c.globalAlpha = alpha;
  c.fillStyle = ink;
  c.fill();
  paintStrike(sheet, note, r, colour, alpha, signature);
}

/** A note as drawn, for the pointer. */
export type Drawn = NoteRect & { readonly note: RollNote };

/**
 * The visible notes, loudest first so a soft note over a loud one stays visible. `sounded` is where
 * a note is drawn now. Returns those that can be pointed at.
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
    paintBox(sheet, note, r, palette.note, alpha, signature);
    if (alpha >= POINTED_FROM) rects.push({ note, ...r });
  }
  c.globalAlpha = 1;
  return rects;
}

/**
 * The grace notes as triangles where they were played, each with an accidental where it departs
 * from the key, as a note does.
 */
export function paintGraces(
  sheet: Sheet,
  graces: readonly Grace[],
  light: Light,
  signature: Signature,
): void {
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
    if (grace.alter !== (signature.get(grace.letter) ?? 0)) {
      c.strokeStyle = palette.grace;
      c.lineWidth = 1;
      accidental(c, grace.alter, x - 2, y, sheet.rows.rowH);
    }
  }
  c.globalAlpha = 1;
}

/** A pedal's depth from a moment on: 0 up, 127 down. */
export interface PedalAt {
  readonly kind: PedalKind;
  readonly ms: Ms;
  readonly value: number;
}

/**
 * The pedal rows over `from` to `to`: each pedal's depth move by move, the last held to `end`, at
 * opacity `alpha`. Without `fade` the stretch is solid; with one it fades in and out at its ends
 * over the given times (null: over a few pixels).
 */
export function paintPedalRows(
  sheet: Sheet,
  moves: readonly PedalAt[],
  end: Ms,
  pedals: PedalRows,
  { from, to, alpha, fade }: { from: Ms; to: Ms; alpha: number; fade?: readonly [Ms, Ms] | null },
): void {
  const { c, palette, width, floor } = sheet;
  const [xa, xb] = [sheet.x(from), sheet.x(to)];
  const [left, right] = [Math.max(xa, 0), Math.min(xb, width)];
  if (alpha <= 0.01 || right <= left) return;
  let ink: string | CanvasGradient = palette.muted;
  if (fade !== undefined) {
    const [rise, fall] = fade ? [fade[0] * sheet.ppt, fade[1] * sheet.ppt] : [PEDAL_FADE, PEDAL_FADE];
    const none = sheet.tint(palette.muted, 0);
    ink = c.createLinearGradient(xa, 0, xb, 0);
    ink.addColorStop(0, none);
    ink.addColorStop(Math.min(0.5, rise / (xb - xa)), palette.muted);
    ink.addColorStop(Math.max(0.5, 1 - fall / (xb - xa)), palette.muted);
    ink.addColorStop(1, none);
  }
  c.save();
  c.beginPath();
  c.rect(left, floor, right - left, sheet.foot);
  c.clip();
  c.fillStyle = ink;
  c.globalAlpha = 0.85 * alpha;
  pedals.forEach(([kind], row) => {
    // one outline for all its moves: filled move by move, the ramps would show seams
    const its = moves.filter((move) => move.kind === kind);
    const low = sheet.pedalRow(row) + PEDAL;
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

/** The pedals as the MPM moves them: everywhere `light.rest` shows them, and over its stretches. */
export function paintPedals(
  sheet: Sheet,
  data: Pick<RollData, 'moves' | 'total'>,
  pedals: PedalRows,
  light: Light,
): void {
  paintPedalRows(sheet, data.moves, data.total, pedals, { from: 0, to: data.total, alpha: light.rest });
  for (const stretch of light.stretches) paintPedalRows(sheet, data.moves, data.total, pedals, stretch);
}

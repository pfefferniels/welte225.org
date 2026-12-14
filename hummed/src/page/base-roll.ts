// The stops after the ideas on the piano roll (base.ts): every note of the roll in its staff row, as
// long and as loud as the step of the chain the fader is at has it, as tall as it is loud, so that
// the softest notes, where most corrections are, are told apart too (sheet.ts, `rect`). From
// Corrections to Base Text the corrections are undone: each note a shift softened grows back into
// the dotted outline of its loudness as mapped, inside its shift's hull; then every note shrinks or
// grows as the mapping is undone, to as loud as it was read. While a correction's reason is said, by
// how many steps of velocity it changes each note it reaches is written after the note, as MPM Desk
// writes a difference of velocity: the fainter the fewer the steps. From Base Text to Emulation the choice
// is undone, the general one and the local ones alike: a note the takes read alike turns the colour
// of both, one they read otherwise the colour of the copy whose take the base text follows, as that
// take reads it, and the reading set aside comes out of it, dashed, in the other copy's colour,
// where that take has it. The pedals come apart the same way. The choice is made only at Emulation:
// on from it, what is not the take of the earliest version's gives way (`alone`), and its readings
// turn into the holes of that version (holes.ts).
// What is said over the notes, the reasons, base-reasons.ts draws.
import type { Hearing } from './audition.ts';
import type { Base, BasedPress, Read, ReadNote } from './base.ts';
import type { Rests } from './fader.ts';
import { clamp, HULL, HULL_REACH, hullOf, lerp, smoothstep, type Point, type Rect } from './geometry.ts';
import { soft } from './marks.ts';
import { paintBox, type Drawn } from './notes.ts';
import type { ThingAt } from './pointer.ts';
import { PEDAL, type NoteRect, type PedalRows, type Sheet } from './sheet.ts';
import type { Signature } from './staff.ts';

/**
 * How much of what is not the take's that stands alone remains (`Rests`): it gives way over the first
 * half, before the take comes forward over the second (`comeForward`), so that the copies' colours
 * are never seen through one another.
 */
export const givenWay = (alone: number): number => clamp(1 - 2 * alone, 0, 1);
/** How far the take that stands alone has come forward, whole and in its copy's colour. */
export const comeForward = (alone: number): number => clamp(2 * alone - 1, 0, 1);

/** The opacity of a reading set aside's fill, relative to the one taken, where it is drawn alone. */
export const ASIDE = 0.3;
/** How much of the notes no shift reaches shows while the shifts are: as much as of the roll's notes unlit. */
const BACK = 0.5;
/** Velocities this close are the same: the layers keep four decimals, the roll's notes all of them. */
const SAME = 0.01;
/** Boxes at least this tall are edged in the roll's ground, so that overlapping ones stay apart. */
const EDGED = 6;

/** Steps of velocity at and past which a correction's change is written at full strength, as MPM Desk has it. */
const CLEAR_STEPS = 8;
/** The faintest a change is written: a step or two, still to be read. */
const FAINTEST = 0.5;
/**
 * How strongly a change of velocity is written beside a note: in proportion to how many steps it
 * is, from faint at a step to full at `CLEAR_STEPS` and past, so that the eye goes to the changes
 * that can be heard and a run of small ones still shows as a run.
 */
export const significance = (steps: number): number => clamp(Math.abs(steps) / CLEAR_STEPS, FAINTEST, 1);
/** A change of velocity as it is written: signed, in whole steps. */
export const signedSteps = (steps: number): string => {
  const whole = Math.round(steps);
  return `${whole > 0 ? '+' : whole < 0 ? '−' : '±'}${Math.abs(whole)}`;
};
/** From a note to what is written after it, in pixels. */
const FIGURE_GAP = 3;
/** How far toward the ink a figure is written from its note's colour, to be read against the roll. */
const INKED = 0.45;

/**
 * Out from a stretch a correction changes, how far the roll stays whole, and over how much further
 * it fades away, in pixels.
 */
const NEAR = 24;
const FADING = 120;
/** A stretch of the roll, from one x to another. */
export type Span = readonly [number, number];
/**
 * How much of what lies from `xa` to `xb` is kept while the roll is narrowed to the stretches
 * `spans`: whole within `NEAR` of the nearest, fading over `FADING` past that.
 */
export const keptNear = (spans: readonly Span[], xa: number, xb: number): number => {
  const off = Math.min(...spans.map(([sa, sb]) => Math.max(0, sa - xb, xa - sb)));
  return 1 - smoothstep(NEAR, NEAR + FADING, off);
};

/** What can be pointed at: the roll's notes, and other things (a grace note, a note no take plays, a hole, a hull). */
export interface Found {
  readonly rects: Drawn[];
  readonly things: ThingAt[];
}

/** How the stops are drawn in a frame. */
export interface RestsFrame {
  readonly rests: Rests;
  /** How strongly a note is drawn where the roll's own notes come in unlit, before the stops have it whole. */
  readonly boxed: (note: ReadNote) => number;
  /**
   * On the way to the versions: the opacity of everything, and the take whose readings the versions'
   * holes draw instead, as they turn into them.
   */
  readonly whole?: number;
  readonly without?: number;
  /** The shift whose hull is emphasized, by its call; which version of which shift's stretch sounds. */
  readonly lit: string | null;
  readonly heard: Hearing | null;
}

/** A shift's notes as drawn, where they are and where the mapping had them: its texts stand over these. */
export interface Hung {
  readonly call: string;
  /** Its correction's place among them. */
  readonly step: number;
  readonly rects: readonly Rect[];
  readonly first: number;
}

/** How a reading is drawn: in the colour of the copy its take stands for, or of both where the takes read it alike. */
export interface Look {
  readonly colour: string;
  readonly taken: boolean;
  readonly alike: boolean;
}

/** Whether the takes read a note alike: more than one plays it, and they do not differ. */
export const alike = (note: Pick<ReadNote, 'readings' | 'differs'>): boolean =>
  note.differs.length === 0 && note.readings.filter((reading) => reading !== null).length > 1;

/** A copy's colour, by the take that stands for it. */
export const copyColour = (sheet: Sheet, take: number): string =>
  sheet.palette.takes[take % sheet.palette.takes.length];

/** How a take's reading of a note is drawn at the emulation. */
export const lookOf = (sheet: Sheet, note: ReadNote, take: number): Look => {
  const both = alike(note);
  return {
    colour: both ? sheet.palette.faint : copyColour(sheet, take),
    taken: take === note.base,
    alike: both,
  };
};

/** A reading's box at the emulation: in its note's row, as long as the take has it, as tall as loud. */
export const readingRect = (sheet: Sheet, note: ReadNote, read: Read): NoteRect =>
  sheet.rect(note.written, read, 1);

/** The colour a note is drawn in as the roll's, whatever its hand; a grace note's its own. */
const rollColour = (sheet: Sheet, note: ReadNote): string =>
  note.note ? sheet.palette.note : sheet.palette.grace;

const between = (a: NoteRect, b: NoteRect, t: number): NoteRect =>
  t <= 0
    ? a
    : t >= 1
      ? b
      : {
          x: lerp(a.x, b.x, t),
          y: lerp(a.y, b.y, t),
          w: lerp(a.w, b.w, t),
          h: lerp(a.h, b.h, t),
          ink: lerp(a.ink, b.ink, t),
        };

/**
 * Pedal presses in the pedal rows: a colour, a band of the row's height (0 top to 1 bottom), filled
 * or dashed. A press a correction redraws is as deep as the pedal is down along its line, straight
 * from point to point, as the curve fitted to it goes.
 */
interface Pressed {
  readonly presses: readonly BasedPress[];
  readonly colour: string;
  readonly alpha: number;
  readonly from: number;
  readonly to: number;
  readonly dashed: boolean;
}

function paintPresses(
  sheet: Sheet,
  pedals: PedalRows,
  sets: readonly Pressed[],
  kept: (xa: number, xb: number) => number,
): void {
  const { c, width, floor } = sheet;
  c.save();
  c.beginPath();
  c.rect(0, floor, width, sheet.foot);
  c.clip();
  c.lineWidth = 1;
  for (const { presses, colour, alpha, from, to, dashed } of sets) {
    if (alpha <= 0.01) continue;
    c.fillStyle = colour;
    c.strokeStyle = colour;
    c.setLineDash(dashed ? [2, 2] : []);
    pedals.forEach(([kind], row) => {
      const y = sheet.pedalRow(row) + from * PEDAL;
      const h = Math.max(2, (to - from) * PEDAL);
      for (const press of presses) {
        if (press.kind !== kind) continue;
        const [xa, xb] = [sheet.x(press.ms), sheet.x(press.msEnd)];
        if (!sheet.seen(xa, xb)) continue;
        const left = alpha * kept(xa, xb);
        if (left <= 0.01) continue;
        c.globalAlpha = left * (dashed ? 0.45 : 1);
        if (press.travel && !dashed) {
          c.beginPath();
          c.moveTo(xa, y + h);
          for (const { ms, position } of press.travel) c.lineTo(sheet.x(ms), y + h - position * h);
          c.lineTo(xb, y + h);
          c.closePath();
          c.fill();
          continue;
        }
        c.fillRect(xa, y, Math.max(1, xb - xa), h);
        if (!dashed) continue;
        c.globalAlpha = left;
        c.strokeRect(xa + 0.5, y + 0.5, Math.max(1, xb - xa - 1), h - 1);
      }
    });
  }
  c.setLineDash([]);
  c.restore();
  c.globalAlpha = 1;
}

/** How a hull is drawn: its outline's opacity and width, and its fill's opacity. */
interface HullLook {
  readonly line: number;
  readonly width: number;
  readonly fill: number;
}
/** A shift's hull at rest, and emphasized. */
const HULLS: HullLook = { line: 0.4, width: 1, fill: 0.035 };
const HULL_LIT: HullLook = { line: 0.9, width: 1.5, fill: 0.08 };

/** The hulls at opacity `amount`, the one of the shift `lit` emphasized over the rest. */
function paintHulls(sheet: Sheet, hulls: readonly ThingAt[], amount: number, lit: string | null): void {
  const { c, palette } = sheet;
  c.strokeStyle = palette.ink;
  c.fillStyle = palette.ink;
  const paint = (outline: readonly Point[], look: HullLook): void => {
    soft(c, outline);
    c.globalAlpha = look.fill * amount;
    c.fill();
    c.globalAlpha = look.line * amount;
    c.lineWidth = look.width;
    c.stroke();
  };
  for (const { thing, outline } of hulls) if (outline && thing.id !== lit) paint(outline, HULLS);
  const one = hulls.find(({ thing }) => thing.id === lit);
  if (one?.outline) paint(one.outline, HULL_LIT);
  c.lineWidth = 1;
  c.globalAlpha = 1;
}

/** A note as the frame draws it: the reading taken, and those set aside. */
interface Placed {
  readonly note: ReadNote;
  readonly box: NoteRect | null;
  readonly colour: string;
  readonly alpha: number;
  /**
   * Where it was before its correction, for a note a shift softened, while that correction's reason
   * is said; and how strongly that is outlined.
   */
  readonly was: NoteRect | null;
  readonly outlined: number;
  /**
   * By how many steps of velocity the correction whose reason is said most changes it, and how
   * strongly that is written after it; null where none does.
   */
  readonly figure: { readonly steps: number; readonly amount: number } | null;
  readonly aside: readonly { readonly r: NoteRect; readonly colour: string }[];
  /** How much of it is kept while the roll is narrowed to the stretches a correction changes. */
  readonly kept: number;
}

/**
 * By how many steps of velocity the correction whose reason is said changes each note it reaches,
 * written after the note and level with it, in its colour deepened toward the ink and cleared of
 * what it crosses by the roll's ground, the fainter the fewer the steps (`significance`), as MPM Desk writes a difference
 * of velocity beside a note. After the dotted outline where the note was before it, where that
 * reaches further.
 */
function paintFigures(sheet: Sheet, placed: readonly Placed[]): void {
  const { c, palette } = sheet;
  const size = clamp(Math.round(sheet.rows.unit * 1.35), 9, 12);
  c.save();
  c.font = `600 ${size}px ${palette.sans}`;
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.lineWidth = 3;
  c.strokeStyle = palette.roll;
  for (const { box, was, colour, figure, kept } of placed) {
    if (!box || !figure || figure.amount * kept <= 0.01) continue;
    const x = Math.max(box.x + box.w, was ? was.x + was.w : -Infinity) + FIGURE_GAP;
    if (!sheet.seen(x, x + 4 * size)) continue;
    const y = box.y + box.h / 2;
    const text = signedSteps(figure.steps);
    c.globalAlpha = significance(figure.steps) * figure.amount * kept;
    c.strokeText(text, x, y);
    c.fillStyle = sheet.mix(colour, palette.ink, INKED);
    c.fillText(text, x, y);
  }
  c.restore();
}

/**
 * The stops after the ideas as far as the frame has them; at a correction's stop, the roll narrowed
 * to the stretches its shifts change, what lies away from them faded out. Returns what can be
 * pointed at, and each shift's notes as drawn, for its text.
 */
export function paintRests(
  sheet: Sheet,
  base: Base,
  frame: RestsFrame,
  pedals: PedalRows,
  signature: Signature,
): Found & { readonly hung: readonly Hung[] } {
  const { c, palette } = sheet;
  const { shown, undone, apart, alone, said, narrowed } = frame.rests;
  const { readings, corrected } = base;
  const { steps, changes } = corrected;
  const whole = frame.whole ?? 1;
  const without = frame.without ?? -1;
  const { heard } = frame;
  const before = heard?.version === 'before' ? corrected.without.get(heard.call) : undefined;
  const sounding = new Set(
    heard
      ? (corrected.shifts.find(({ shift }) => shift.call === heard.call)?.notes ?? []).map(({ key }) => key)
      : [],
  );
  const madeOf = (step: number): number => 1 - (undone[step] ?? 0);
  const saidOf = (step: number): number => said.steps[step] ?? 0;
  // how far the mappings are made, which every shift is made after
  const mapping = steps.findIndex(({ mappings }) => mappings.length > 0);
  const mapped = madeOf(mapping);
  // how far the mapping's reason is said while it is made: every note's change by it is written
  const mappingSaid = mapping < 0 ? 0 : saidOf(mapping) * mapped * whole;
  // while a correction's reason is said, the notes its shifts do not reach stand back
  const shifting = steps.map(({ shifts }, step) => (shifts.length > 0 ? saidOf(step) : 0));
  // after the emulation, what is not the preferred take's: it gives way before that take comes forward alone
  const others = without >= 0 ? givenWay(alone) : 1;
  const forward = comeForward(alone);
  // while the roll is narrowed to a correction's stretches, from the first of its shifts' notes to
  // the last of each, what lies away from them fades
  const gaveOf = new Map(readings.notes.map(({ id, gave }) => [id, gave]));
  const stretches = steps.map(({ shifts }, step): readonly Span[] | null => {
    if ((narrowed[step] ?? 0) <= 0.003) return null;
    const spans = shifts.flatMap(({ notes }): Span[] => {
      const gave = notes.flatMap(({ key }) => gaveOf.get(key) ?? []);
      if (gave.length === 0) return [];
      const first = Math.min(...gave.map(({ ms }) => ms));
      const last = Math.max(...gave.map(({ msEnd }) => msEnd));
      return [[sheet.x(first) - HULL, sheet.x(last) + HULL]];
    });
    return spans.length > 0 ? spans : null;
  });
  const kept = (xa: number, xb: number): number =>
    1 -
    stretches.reduce(
      (sum, spans, step) => (spans ? sum + (narrowed[step] ?? 0) * (1 - keptNear(spans, xa, xb)) : sum),
      0,
    );

  const placed: Placed[] = [];
  for (const note of readings.notes) {
    const taken = note.readings[note.base];
    const loud = note.readings[note.velocityFrom];
    if (!taken || !loud) continue;
    const { gave, written } = note;
    const its = changes.get(note.id) ?? [];
    // as loud as the mappings and the shifts as far as they are made leave it
    const made = its.reduce((sum, { change, step }) => sum + change * madeOf(step), 0);
    const velocity = before?.get(note.id) ?? lerp(loud.velocity, note.mapped, mapped) + made;
    // where its correction's reason is said, a dotted outline where the note was before it, filled as
    // it is undone
    const [mine, outlined] = its.reduce<[number, number]>(
      ([best, amount], { step }) => {
        const one = saidOf(step) * madeOf(step) * whole;
        return one > amount ? [step, one] : [best, amount];
      },
      [-1, 0],
    );
    const unmade = its
      .filter(({ step }) => step === mine)
      .reduce((sum, { change, step }) => sum + change * madeOf(step), 0);
    const reached = new Set(its.map(({ step }) => step));
    const back = Math.max(0, ...shifting.map((amount, step) => (reached.has(step) ? 0 : amount)));
    // by how much the correction said most changes it: its shifts, or the mapping, from as read
    const by = its.filter(({ step }) => step === mine).reduce((sum, { change }) => sum + change, 0);
    const figure =
      note.note === null
        ? null
        : mappingSaid > outlined
          ? { steps: note.mapped - loud.velocity, amount: mappingSaid }
          : outlined > 0
            ? { steps: by, amount: outlined }
            : null;
    // as the roll's own notes where they come from the ideas, then as tall as loud; as the takes come
    // apart, as its take reads it, no other's choice in it
    const box = between(
      sheet.rect(written, { ms: gave.ms, msEnd: gave.msEnd, velocity }, shown),
      readingRect(sheet, note, taken),
      apart,
    );
    const both = alike(note);
    // what the holes draw as they turn into them, this does not
    const papered = without >= 0 && (note.base === without || (both && note.readings[without] !== null));
    const aside = note.readings.flatMap((read, take) =>
      read && take !== note.base && take !== without && !both && apart > 0.003
        ? [{ r: between(box, readingRect(sheet, note, read), apart), colour: copyColour(sheet, take) }]
        : [],
    );
    const xa = Math.min(box.x, ...aside.map(({ r }) => r.x));
    const xb = Math.max(box.x + box.w, ...aside.map(({ r }) => r.x + r.w));
    if (!sheet.seen(xa - 14, xb)) continue;
    const shifted = outlined > 0.01 && Math.abs(unmade) > SAME && note.note !== null;
    const left = kept(xa, xb);
    placed.push({
      note,
      box: papered ? null : box,
      colour: sheet.mix(rollColour(sheet, note), lookOf(sheet, note, note.base).colour, apart),
      alpha: lerp(frame.boxed(note), lerp(1, BACK, back), shown) * whole * others * left,
      was: shifted ? sheet.rect(written, { ...gave, velocity: velocity - unmade }, shown) : null,
      outlined,
      figure: figure && Math.round(figure.steps) !== 0 ? figure : null,
      aside,
      kept: left,
    });
  }

  // the hulls round the shifts' notes of each correction whose reason is said, reaching to where
  // they were before it, under the notes
  const hung: Hung[] = [];
  const things: ThingAt[] = [];
  const at = new Map(placed.map((one) => [one.note.id, one]));
  steps.forEach(({ shifts }, step) => {
    const amount = saidOf(step) * whole;
    if (amount <= 0.01) return;
    const hulls: ThingAt[] = [];
    for (const { shift, notes } of shifts) {
      const rects = notes.flatMap(({ key }): Rect[] => {
        const one = at.get(key);
        if (!one?.box) return [];
        const { box, was } = one;
        if (!was) return [box];
        const [top, bottom] = [Math.min(box.y, was.y), Math.max(box.y + box.h, was.y + was.h)];
        return [{ ...box, y: top, h: bottom - top }];
      });
      if (rects.length === 0) continue;
      const xa = Math.min(...rects.map((r) => r.x)) - HULL;
      const xb = Math.max(...rects.map((r) => r.x + r.w)) + HULL;
      hung.push({
        call: shift.call,
        step,
        rects,
        first: Math.min(...notes.map(({ sounded }) => sounded.ms)),
      });
      if (!sheet.seen(xa, xb)) continue;
      const outline = hullOf(rects, sheet.gutter - HULL_REACH, sheet.width + HULL_REACH);
      const ys = outline.map((p) => p.y);
      const [ya, yb] = [Math.min(...ys), Math.max(...ys)];
      hulls.push({ thing: { kind: 'shift', id: shift.call }, x: xa, y: ya, w: xb - xa, h: yb - ya, outline });
    }
    paintHulls(sheet, hulls, amount, frame.lit);
    if (amount >= 0.5) things.push(...hulls);
  });

  // the loudest first, so that a soft note over a loud one stays visible, each edged in the ground
  const order = [...placed].sort((a, b) => (b.box?.h ?? 0) - (a.box?.h ?? 0));
  c.lineWidth = 1;
  for (const { note, box, colour, alpha } of order) {
    if (!box || alpha <= 0.01) continue;
    paintBox(sheet, note.written, box, colour, alpha, signature);
    if (box.h < EDGED) continue;
    c.globalAlpha = 0.8 * alpha;
    c.strokeStyle = palette.roll;
    sheet.rounded(box.x + 0.5, box.y + 0.5, Math.max(1, box.w - 1), box.h - 1, 2.5);
    c.stroke();
  }

  // where a shift had a note before it softened it, dotted; the notes heard, outlined
  c.strokeStyle = palette.ink;
  c.lineWidth = 1;
  c.setLineDash([1.5, 2.5]);
  for (const { was, box, outlined, kept: left } of placed) {
    if (!was || !box || outlined * left <= 0.01) continue;
    c.globalAlpha = 0.75 * outlined * left;
    sheet.rounded(was.x + 0.5, was.y + 0.5, Math.max(1, was.w - 1), Math.max(1, was.h - 1), 2.5);
    c.stroke();
  }
  c.setLineDash([]);
  paintFigures(sheet, placed);
  if (heard) {
    c.lineWidth = 1.5;
    for (const { note, box, kept: left } of placed) {
      if (!box || !sounding.has(note.id)) continue;
      c.globalAlpha = 0.9 * whole * left;
      sheet.rounded(box.x - 1.5, box.y - 1.5, box.w + 3, box.h + 3, 3.5);
      c.stroke();
    }
  }

  // the readings set aside over the ones taken, dashed in their copy's colour
  c.lineWidth = 1.3;
  c.setLineDash([3, 2]);
  for (const { aside, kept: left } of placed)
    for (const { r, colour } of aside) {
      c.strokeStyle = colour;
      c.globalAlpha = apart * whole * others * left;
      sheet.rounded(r.x + 0.65, r.y + 0.65, Math.max(1, r.w - 1.3), Math.max(1, r.h - 1.3), 2);
      c.stroke();
    }
  c.setLineDash([]);

  // a dotted place where the score has a note no take plays, once the takes come apart
  const places = apart * whole;
  c.strokeStyle = palette.ink;
  c.lineWidth = 1;
  c.setLineDash([1.5, 2.5]);
  const tall = clamp(sheet.rows.unit * 0.5, 3, 7);
  for (const { id, written, ms } of readings.unplayed) {
    const x = sheet.x(ms);
    if (!sheet.seen(x - 4, x + 18) || places <= 0.01) continue;
    const place = { x: x - 2.5, y: sheet.y(written.step) - tall - 3, w: 17, h: 2 * tall + 6 };
    c.globalAlpha = 0.7 * places;
    sheet.rounded(place.x, place.y, place.w, place.h, 3);
    c.stroke();
    if (places >= 0.5) things.push({ thing: { kind: 'unplayed', id }, ...place });
  }
  c.setLineDash([]);

  // the base text's pedals as the roll's, giving way to each take's in its copy's colour; after the
  // emulation, the preferred take's alone, over the whole of each row
  const { preferred } = readings;
  paintPresses(
    sheet,
    pedals,
    [
      {
        presses: readings.based,
        colour: palette.muted,
        alpha: 0.8 * shown * whole * (1 - apart),
        from: 0,
        to: 1,
        dashed: false,
      },
      ...readings.presses.map((presses, take): Pressed => {
        const [from, to] = take === preferred ? [0, 0.45] : [0.55, 1];
        const own = take === without;
        return {
          presses,
          colour: copyColour(sheet, take),
          alpha: 0.8 * apart * whole * (own ? 1 : others),
          from: own ? lerp(from, 0, forward) : from,
          to: own ? lerp(to, 1, forward) : to,
          dashed: take !== preferred && !(own && forward >= 0.5),
        };
      }),
    ],
    kept,
  );
  c.globalAlpha = 1;

  // pointed at by the note's box, or with its readings apart, by all of them, once the stops have
  // the notes and while the holes have not
  const rects: Drawn[] = [];
  for (const { note, box, aside, kept: left } of placed) {
    if (shown * whole < 0.5 || left < 0.5) continue;
    const all = [...(box ? [box] : []), ...(apart >= 0.5 ? aside.map(({ r }) => r) : [])];
    if (all.length === 0) continue;
    const xa = Math.min(...all.map((r) => r.x));
    const ya = Math.min(...all.map((r) => r.y));
    const r = {
      x: xa,
      y: ya,
      w: Math.max(...all.map((one) => one.x + one.w)) - xa,
      h: Math.max(...all.map((one) => one.y + one.h)) - ya,
      ink: 1,
    };
    if (note.note) rects.push({ note: note.note, ...r });
    else things.push({ thing: { kind: 'grace', id: note.id }, ...r });
  }
  return { rects, things, hung };
}

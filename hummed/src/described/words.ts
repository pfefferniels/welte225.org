// The remarks on the roll: each one's words where its notes are, and what marks its range. At rest
// the roll is words and arrows: a direction's bowed arrow is always there with its words; the brace
// over a passage and the hull round a set of notes come with the notes, when the remark is lit, and
// go with them. A remark is there by how wide its passage is on the screen (geometry.ts), and its
// words stand so that none lie on one another, wherever the roll is scrolled to. A remark that is
// lit has its place to itself: the others' words go aside from it (aside.ts) and their arrows give
// way there, and come back when it is let go. While the piece plays from the line with nothing
// chosen, only the remarks the line is in are there, each coming as the line enters its passage
// and going as it leaves, their words clear of the notes round the line.
import type { Ms, Ticks } from '../shared/units.ts';
import { aside, within } from './aside.ts';
import {
  clamp,
  fitted,
  HULL,
  hullOf,
  LEAST,
  MARGIN,
  placeWords,
  presence,
  rowsOf,
  smoothstep,
  standing,
  type Point,
  type Rect,
} from './geometry.ts';
import { arrow, BRACE, brace, soft } from './marks.ts';
import { Eased } from './motion.ts';
import type { Lit } from './notes.ts';
import type { Sounded } from './rendering.ts';
import { AFTER, LANE, type Sheet } from './sheet.ts';
import type { Marked, RollData, RollNote } from './types.ts';

const WORDS = 20; // the height of a remark's words on their ground

/**
 * Where the chosen idea's words stand that its panel would lie over, as it may where there is no
 * room beside the idea: just over the panel, or under it where the ruler leaves no room over it.
 * The panel does not say them again: on the roll they are the idea's name. `top` is the ruler's
 * lower edge.
 */
const clearOf = (at: Point, w: number, panel: Rect | null, top: number): Point => {
  if (
    !panel ||
    Math.abs(at.x - (panel.x + panel.w / 2)) >= (w + panel.w) / 2 ||
    Math.abs(at.y - (panel.y + panel.h / 2)) >= (WORDS + panel.h) / 2
  )
    return at;
  const over = panel.y - 3 - WORDS / 2;
  return { x: at.x, y: over >= top + 3 + WORDS / 2 ? over : panel.y + panel.h + 3 + WORDS / 2 };
};
/** How much there a remark has to be for the pointer and the arrow keys to find it. */
const FOUND = 0.3;
/** How strong an arrow is at rest; lit, it is whole. */
const ARROW = 0.5;
/** While something is lit, how much is left of the other remarks' words, their ground and their arrows. */
const BESIDE = { words: 0.3, ground: 0.12, arrow: 0.5 } as const;
/** Words whose room changes by less than this as the zoom goes simply have it; by more, they glide. */
const STEP = 12;
/** Words that found no room are read once their remark is lit: they grow from so wide. */
const UNPLACED = 130;
/** The words' faces, by how long the passage is in the score: a bar and more, half a bar and more, less. */
const FACES: readonly (readonly [Ticks, string])[] = [
  [2880, '600 16px'],
  [1440, '500 14.5px'],
  [0, '400 13.5px'],
];

/** A remark's passage in the roll's time, and the stretch that is played for it. */
interface Span {
  readonly from: Ms;
  readonly to: Ms;
  readonly heard: readonly [Ms, Ms];
}

/**
 * What of a remark moves in time: how lit it is, how far its words are off their place, up or
 * down, and how far their room reaches to either side of the middle of its passage.
 */
interface Moving {
  readonly lit: Eased;
  readonly off: Eased;
  readonly left: Eased;
  readonly right: Eased;
  /**
   * How far its words have gone aside from the place a lit remark takes; how much they have given
   * way where there was nowhere to go; and how much its arrow has, where it runs through such a
   * place.
   */
  readonly dx: Eased;
  readonly dy: Eased;
  readonly gone: Eased;
  readonly yields: Eased;
  /** How much the line where the playing is, is in its passage. */
  readonly on: Eased;
  /**
   * Where its words went aside to while the piece plays from the line, and for what layout: they
   * stay there while the line is in its passage, whoever comes and goes beside them.
   */
  stay: { readonly dx: number; readonly dy: number; readonly key: string } | null;
  /**
   * Whether it was there when the roll was last drawn, and its words had a place: what comes into
   * sight is where it belongs at once.
   */
  there: boolean;
  placed: boolean;
  /**
   * Where its words were last drawn, and where they were when it was lit, both along the roll: the
   * pointer that lit it there stays with it.
   */
  drawn: Rect | null;
  grip: Rect | null;
}

/**
 * The piece plays from the line with nothing chosen: how much of that there is, eased, and whether
 * it does; where the line is; and the band down the sheet that the notes round the line take,
 * which the words keep out of.
 */
export interface Follow {
  readonly amount: number;
  readonly on: boolean;
  readonly head: Ms;
  readonly top: number;
  readonly bottom: number;
}

/** The place a lit remark takes on the sheet with its notes: from where to where, from above them to below. */
export interface Place {
  readonly marked: Marked;
  readonly xa: number;
  readonly xb: number;
  readonly top: number;
  readonly bottom: number;
  /** What else of the sheet is its own: the panel that lies over the roll with its line. */
  readonly also?: readonly Rect[];
}

/** What marks a remark's range, as it stands in a frame. */
type Spot =
  | { readonly kind: 'brace'; readonly xa: number; readonly xb: number; readonly y: number }
  | { readonly kind: 'arrow'; readonly from: Point; readonly to: Point; readonly apex: number }
  | {
      readonly kind: 'hull';
      readonly rects: readonly Rect[];
      readonly xa: number;
      readonly xb: number;
      readonly y: number;
    };

/** A remark as it is drawn in a frame. */
export interface Shown {
  readonly marked: Marked;
  readonly xa: number;
  readonly xb: number;
  /** How lit it is, how much there (lit, it is), and how far forward it stands, each 0 to 1. */
  readonly lit: number;
  readonly there: number;
  readonly forward: number;
  /** How much its words have given way to a lit remark, finding no place beside it; and its arrow. */
  readonly gone: number;
  readonly yields: number;
  /** How much of it is hidden while the piece plays from the line and the line is not in its passage. */
  readonly hidden: number;
  readonly spot: Spot;
  /**
   * Its words at rest: their face, the middle of its passage, which they stand over, their height
   * (none where they found no room), and from where to where they have room.
   */
  readonly words: {
    readonly font: string;
    readonly cx: number;
    readonly cy: number | null;
    readonly left: number;
    readonly right: number;
  };
}

/** The remarks about the whole piece in their rows above the ruler. */
export interface Lanes {
  readonly rows: number;
  readonly places: readonly {
    readonly x: number;
    readonly row: number;
    readonly text: string | null;
    readonly font: string;
  }[];
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const length = ({ remark }: Marked): Ticks => remark.about.to - remark.about.from;

export class Remarks {
  /** The remarks in the roll, the shortest passage's first, and those about the whole piece. */
  #inRoll: readonly Marked[] = [];
  #whole: readonly Marked[] = [];
  #total: Ms = 0;
  readonly #spans = new Map<Marked, Span>();
  /** The notes an arrow bows over: those of its hand between its two ends. */
  readonly #between = new Map<Marked, readonly RollNote[]>();
  /** The remarks on shorter passages within each remark's own: those it steps back for. */
  readonly #within = new Map<Marked, readonly Marked[]>();
  readonly #moving = new Map<Marked, Moving>();
  /** Where each remark's notes are in the height: their top, their bottom, their middle. As laid out. */
  readonly #extents = new Map<
    Marked,
    { readonly top: number; readonly bottom: number; readonly cy: number }
  >();
  readonly #widths = new Map<string, number>();
  /**
   * What each lit remark has to itself, as last reckoned: its place, and where the words stand
   * that went aside for it. Over all of it the pointer stays with the remark.
   */
  readonly #cleared = new Map<Marked, Rect[]>();

  set(data: RollData, marked: readonly Marked[]): void {
    this.#inRoll = marked
      .filter(({ remark, own }) => remark.about.kind !== 'piece' && own.length > 0)
      .sort((a, b) => length(a) - length(b));
    this.#whole = marked.filter(({ remark }) => remark.about.kind === 'piece');
    this.#total = data.total;
    this.#spans.clear();
    this.#between.clear();
    this.#within.clear();
    this.#moving.clear();
    this.#extents.clear();
    for (const one of marked) {
      const { from, to } = one.remark.about;
      const heard = one.heard ?? { from, to };
      this.#spans.set(one, {
        from: data.msAt(from),
        to: data.msAt(to),
        heard: [data.msAt(heard.from), data.msAt(heard.to)],
      });
      this.#moving.set(one, {
        lit: new Eased(0),
        off: new Eased(0),
        left: new Eased(0),
        right: new Eased(0),
        dx: new Eased(0),
        dy: new Eased(0),
        gone: new Eased(0),
        yields: new Eased(0),
        on: new Eased(0),
        stay: null,
        there: false,
        placed: false,
        drawn: null,
        grip: null,
      });
      if (!one.ends) continue;
      const [first, last] = one.ends;
      this.#between.set(
        one,
        data.notes.filter((n) => n.part === first.part && n.date > first.date && n.date < last.date),
      );
    }
    for (const one of this.#inRoll)
      this.#within.set(
        one,
        this.#inRoll.filter(
          (other) =>
            length(other) < length(one) &&
            other.remark.about.from < one.remark.about.to &&
            other.remark.about.to > one.remark.about.from,
        ),
      );
  }

  get any(): boolean {
    return this.#inRoll.length > 0;
  }

  /** The roll is laid out anew: where the notes are in the height is to be found again. */
  laidOut(): void {
    this.#extents.clear();
  }

  /** A remark's passage in the roll's time. */
  spanOf(marked: Marked): { readonly from: Ms; readonly to: Ms } | undefined {
    return this.#spans.get(marked);
  }

  /** How much a remark is there at a zoom (`ppt`), in a window whose roll is `view` wide. */
  presenceOf(marked: Marked, ppt: number, view: number): number {
    const span = this.#spans.get(marked);
    if (!span) return 0;
    return marked.remark.about.kind === 'piece' ? 1 : presence((span.to - span.from) * ppt, view - MARGIN);
  }

  /** Whether a remark is there enough to be read and found. */
  found(marked: Marked, ppt: number, view: number): boolean {
    return this.presenceOf(marked, ppt, view) >= FOUND;
  }

  /** Light the remarks that `on` says, and let the others go out, each in `glide`. */
  relight(on: (marked: Marked) => boolean, now: number, glide: Ms): void {
    for (const [marked, moving] of this.#moving) {
      const lit = on(marked);
      // where its words stood when it was lit, the pointer is still on it
      if (!lit) moving.grip = null;
      else if (moving.lit.target === 0) moving.grip = moving.drawn;
      moving.lit.aim(lit ? 1 : 0, now, glide);
    }
  }

  /** Whether anything of the remarks is on its way. */
  gliding(now: number): boolean {
    for (const { lit, off, left, right, dx, dy, gone, yields, on } of this.#moving.values())
      if ([lit, off, left, right, dx, dy, gone, yields, on].some((one) => one.moving(now))) return true;
    return false;
  }

  /** What is lit, for the notes: the remarks in the roll, and how lit the most lit about the whole piece is. */
  lit(shown: readonly Shown[], now: number): { readonly lit: Lit[]; readonly whole: number } {
    const lit = shown.flatMap(({ marked, lit: by }): Lit[] => {
      const span = this.#spans.get(marked);
      return by > 0 && span ? [{ own: marked.own, around: marked.around, lit: by, ...span }] : [];
    });
    const whole = Math.max(0, ...this.#whole.map((marked) => this.#moving.get(marked)?.lit.at(now) ?? 0));
    return { lit, whole };
  }

  /** Where a remark's notes are in the height, as the MPM has them. */
  #extentOf(
    sheet: Sheet,
    marked: Marked,
  ): { readonly top: number; readonly bottom: number; readonly cy: number } {
    let extent = this.#extents.get(marked);
    if (extent) return extent;
    let top = Infinity;
    let bottom = -Infinity;
    for (const note of marked.own) {
      const r = sheet.rect(note, note.mpm);
      top = Math.min(top, r.y);
      bottom = Math.max(bottom, r.y + r.h);
    }
    // an arrow's words stand with the hand it runs through, a passage's between all its notes
    const hand = marked.ends?.[0].part;
    const line = marked.own.filter((note) => hand === undefined || note.part === hand);
    const cy = line.reduce((sum, note) => sum + sheet.y(note.step), 0) / Math.max(1, line.length);
    extent = { top, bottom, cy };
    this.#extents.set(marked, extent);
    return extent;
  }

  /** The face of a remark's words: the longer its passage in the score, the larger. */
  #faceOf(sheet: Sheet, marked: Marked): string {
    const reach = marked.remark.about.kind === 'piece' ? Infinity : length(marked);
    const face = FACES.find(([least]) => reach >= least) ?? FACES[FACES.length - 1];
    return `${face[1]} ${sheet.palette.serif}`;
  }
  #widthOf(sheet: Sheet, text: string, font: string): number {
    const key = `${font}\n${text}`;
    let width = this.#widths.get(key);
    if (width === undefined) {
      sheet.c.font = font;
      width = sheet.c.measureText(text).width;
      this.#widths.set(key, width);
    }
    return width;
  }
  /** A remark's words on one line, cut to a width; null where they do not fit at all. */
  #words(sheet: Sheet, marked: Marked, font: string, most: number): string | null {
    return fitted(marked.remark.text.replace(/\s+/g, ' ').trim(), Math.ceil(most / 6) * 6, (text) =>
      this.#widthOf(sheet, text, font),
    );
  }

  /**
   * The remarks that are there, each where it stands in this frame: what marks it by its notes, and
   * its words over the middle of its passage at the height of its notes, with room for all they
   * say where nothing stands in the way, and otherwise less of it, or put off their place
   * (`placeWords`), the longer passage's before the shorter's. Where they stand does not depend on
   * where the roll is scrolled to; with the zoom it changes, and they glide there (`glide`: in how
   * long). `places` are what the remarks that are lit take of the sheet: the others' words go
   * aside from them. With `follow` the piece plays from the line: a remark the line is in is
   * there whatever the zoom, and its words stand clear of the notes round the line.
   */
  arrange(
    sheet: Sheet,
    now: number,
    glide: Ms,
    sounded: (note: RollNote) => Sounded,
    places: readonly Place[] = [],
    follow: Follow = { amount: 0, on: false, head: 0, top: 0, bottom: 0 },
  ): Shown[] {
    const { view, gutter, width, ppt } = sheet;
    const ceiling = sheet.top + 3;
    const present: (Omit<Shown, 'words' | 'gone' | 'yields' | 'hidden'> & {
      readonly on: number;
      readonly moving: Moving;
      readonly come: boolean;
      readonly lasts: Ms;
    })[] = [];

    for (const marked of this.#inRoll) {
      const moving = this.#moving.get(marked);
      const span = this.#spans.get(marked);
      if (!moving || !span) continue;
      const xa = sheet.x(span.from);
      const xb = Math.max(sheet.x(span.to), xa + 14);
      const lit = moving.lit.at(now);
      // the line is in its passage: while the piece plays from it, the remark is there for that
      moving.on.aim(follow.head >= span.from && follow.head < span.to ? 1 : 0, now, glide);
      const on = moving.on.at(now);
      const there = Math.max(this.presenceOf(marked, ppt, view), lit, on * follow.amount);
      const come = !moving.there;
      moving.there = there > 0;
      if (there <= 0) continue;
      const extent = this.#extentOf(sheet, marked);
      // gone into closely, it steps back for the shorter passages' remarks in it, as far as they are there
      const shorter = Math.max(
        0,
        ...(this.#within.get(marked) ?? []).map((other) => this.presenceOf(other, ppt, view)),
      );
      const forward = lerp(1 - (1 - standing(xb - xa, view)) * shorter, 1, lit);
      const kind = marked.remark.about.kind;
      let spot: Spot;
      if (kind === 'arrow' && marked.ends) {
        const [a, b] = [
          sheet.rect(marked.ends[0], sounded(marked.ends[0])),
          sheet.rect(marked.ends[1], sounded(marked.ends[1])),
        ];
        const from = { x: a.x + Math.min(a.w / 2, 5), y: a.y - 3 };
        const to = { x: Math.max(b.x + Math.min(b.w / 2, 3), from.x + 14), y: b.y - 4 };
        // over the notes of its hand that lie between
        const between = (this.#between.get(marked) ?? []).map((note) => sheet.rect(note, sounded(note)).y);
        spot = {
          kind: 'arrow',
          from,
          to,
          apex: Math.min(from.y, to.y, ...between) - clamp((to.x - from.x) * 0.08, 8, 22),
        };
      } else if (kind === 'span' || kind === 'arrow') {
        spot = { kind: 'brace', xa, xb, y: Math.max(extent.top - 5, ceiling + BRACE) };
      } else {
        const rects = marked.own.map((note) => sheet.rect(note, sounded(note)));
        spot = {
          kind: 'hull',
          rects,
          xa: Math.min(...rects.map((r) => r.x)) - HULL,
          xb: Math.max(...rects.map((r) => r.x + r.w)) + HULL,
          y: Math.min(...rects.map((r) => r.y)) - HULL - 1,
        };
      }
      present.push({
        marked,
        xa,
        xb,
        lit,
        there,
        forward,
        spot,
        on,
        moving,
        come,
        lasts: span.to - span.from,
      });
    }

    // the words: those of the passage that lasts longer first, which is there the more
    const worded = present.map(({ marked, xa, xb, lasts }, index) => {
      const font = this.#faceOf(sheet, marked);
      // all they say, as far as the window is wide
      const w = this.#widthOf(sheet, this.#words(sheet, marked, font, view - 24) ?? '', font);
      // a passage wider than half of what is seen keeps its words in sight as it is scrolled through
      const mid = (xa + xb) / 2;
      const lo = Math.max(xa, gutter) + w / 2 + 8;
      const hi = Math.min(xb, width) - w / 2 - 8;
      const held = smoothstep(view / 2, view, xb - xa);
      const cx = lerp(mid, lo <= hi ? clamp(mid, lo, hi) : mid, held);
      return { marked, index, font, w, cx, lasts, held: held > 0 };
    });
    const order = [...worded].sort(
      (a, b) =>
        Number(a.held) - Number(b.held) ||
        b.lasts - a.lasts ||
        a.marked.remark.about.from - b.marked.remark.about.from,
    );
    const placed = placeWords(
      order.map(({ marked, cx, w }) => ({
        cx,
        cy: this.#extentOf(sheet, marked).cy,
        w,
        h: WORDS,
        // on the roll, and past its end as far as the window is free there
        lo: sheet.x(0) + 6,
        hi: sheet.x(this.#total) + AFTER - 8,
      })),
      ceiling,
      sheet.floor - 2,
    );
    const words = worded.map(({ font, cx }): Shown['words'] => ({
      font,
      cx,
      cy: null,
      left: cx - UNPLACED / 2,
      right: cx + UNPLACED / 2,
    }));
    order.forEach(({ marked, index, font, cx, w }, i) => {
      const place = placed[i];
      const { moving, come, on } = present[index];
      const at = come || !moving.placed ? 0 : glide;
      moving.placed = place !== null;
      if (place === null) {
        // no room at this zoom, and the line is in its passage: over the middle of it, at the
        // height of its notes, from where its words go clear of them with the others'
        if (on * follow.amount > 0)
          words[index] = {
            font,
            cx,
            cy: this.#extentOf(sheet, marked).cy,
            left: cx - w / 2,
            right: cx + w / 2,
          };
        return;
      }
      const reach = (side: Eased, to: number): number => {
        if (at > 0 && Math.abs(to - side.target) < STEP) side.shift(to - side.target);
        else side.aim(to, now, at);
        return cx + side.at(now);
      };
      moving.off.aim(place.off, now, at);
      words[index] = {
        font,
        cx,
        cy: this.#extentOf(sheet, marked).cy + moving.off.at(now),
        left: reach(moving.left, place.left - cx),
        right: reach(moving.right, place.left + place.width - cx),
      };
    });
    this.#aside(sheet, now, glide, present, words, places, follow);
    return present.map(({ marked, xa, xb, lit, there, forward, spot, on, moving }, index) => {
      const [dx, dy] = [moving.dx.at(now), moving.dy.at(now)];
      const at = words[index];
      return {
        marked,
        xa,
        xb,
        lit,
        there,
        forward,
        gone: moving.gone.at(now),
        yields: moving.yields.at(now),
        hidden: follow.amount * (1 - on),
        spot,
        words: {
          ...at,
          cx: at.cx + dx,
          cy: at.cy === null ? null : at.cy + dy,
          left: at.left + dx,
          right: at.right + dx,
        },
      };
    });
  }

  /** A remark's words at rest in their room, as much of them as is seen of it: what they say, how wide, and their middle. */
  #atRest(
    sheet: Sheet,
    marked: Marked,
    words: Shown['words'],
  ): { readonly text: string | null; readonly w: number; readonly at: number; readonly room: number } {
    const from = Math.max(words.left, sheet.gutter + 6);
    const to = Math.min(words.right, sheet.width - 8);
    const text = words.cy === null ? null : this.#words(sheet, marked, words.font, to - from);
    const w = text === null ? 0 : this.#widthOf(sheet, text, words.font);
    return { text, w, at: Math.max(from + w / 2, Math.min(words.cx, to - w / 2)), room: to - from };
  }

  /** Where a lit remark's words stand: all they say, out of the way of its notes, over what marks it. */
  #out(sheet: Sheet, w: number, xa: number, xb: number, spot: Spot): Point {
    const { gutter, width } = sheet;
    const over = spot.kind === 'brace' ? spot.y - BRACE : spot.kind === 'arrow' ? spot.apex - 2 : spot.y;
    return {
      x: clamp((Math.max(xa, gutter) + Math.min(xb, width)) / 2, gutter + 6 + w / 2, width - 8 - w / 2),
      y: Math.max(over - 3 - WORDS / 2, sheet.top + 3 + WORDS / 2),
    };
  }

  /**
   * A lit remark has its place to itself: what its notes take (`places`) and where its
   * own words stand. The words of the others that stand there go aside, the longer passage's
   * first, to where nothing else stands; where there is no such place they give way, as an arrow
   * does that runs through one. They glide there, and back when the remark is let go.
   *
   * While the piece plays from the line, the band the notes round it take is such a place for the
   * words of the remarks the line is in, all along the roll: they stand over or under it, and one
   * that has gone there stays where it went while the line is in its passage, those that come
   * later keeping clear of it. The others are not there to be placed.
   */
  #aside(
    sheet: Sheet,
    now: number,
    glide: Ms,
    present: readonly {
      readonly marked: Marked;
      readonly xa: number;
      readonly xb: number;
      readonly spot: Spot;
      readonly on: number;
      readonly moving: Moving;
      readonly come: boolean;
      readonly lasts: Ms;
    }[],
    words: readonly Shown['words'][],
    places: readonly Place[],
    follow: Follow,
  ): void {
    const held = new Set(places.map(({ marked }) => marked));
    this.#cleared.clear();
    const taken = places.flatMap((place): Rect[] => {
      const index = present.findIndex(({ marked }) => marked === place.marked);
      if (index < 0) return [];
      const { marked, xa, xb, spot } = present[index];
      const { font } = words[index];
      const w = this.#widthOf(sheet, this.#words(sheet, marked, font, sheet.view - 20) ?? '', font);
      const out = this.#out(sheet, w, xa, xb, spot);
      const left = Math.min(place.xa, out.x - w / 2 - 6);
      const top = Math.min(place.top, out.y - WORDS / 2 - 2);
      const all = { x: left, y: top, w: Math.max(place.xb, out.x + w / 2 + 6) - left, h: place.bottom - top };
      this.#cleared.set(marked, [all]);
      // and where its words stood when it was lit, the pointer is: nothing comes to lie under it
      const grip = present[index].moving.grip;
      return [all, ...(grip ? [{ ...grip, x: grip.x - sheet.left }] : []), ...(place.also ?? [])];
    });
    // the words keep out of the lit remarks' places, and of the band of the notes round the line
    const clear = follow.on
      ? [...taken, { x: -1e6, y: follow.top, w: 3e6, h: follow.bottom - follow.top }]
      : taken;
    const key = `${sheet.ppt} ${sheet.rows.rowH} ${sheet.top} ${sheet.height}`;
    const boxes = present.map(({ marked, moving }, index): Rect | null => {
      if (
        clear.length === 0 ||
        held.has(marked) ||
        (follow.on && moving.on.target === 0) ||
        !sheet.seen(words[index].left, words[index].right)
      )
        return null;
      const { text, w, at } = this.#atRest(sheet, marked, words[index]);
      const cy = words[index].cy;
      return text === null || cy === null
        ? null
        : { x: at - w / 2 - 4, y: cy - WORDS / 2, w: w + 8, h: WORDS };
    });
    // what stands clear of the places stays, and is what those that go aside keep clear of
    const others = boxes.flatMap((box) => (box && !within(box, clear) ? [box] : []));
    // and so are those that went aside before and stay where they went
    const stays = present.map(({ moving }, index) => {
      const [box, stay] = [boxes[index], moving.stay];
      if (!follow.on || !box || stay?.key !== key || !within(box, clear)) return null;
      const moved = { x: box.x + stay.dx, y: box.y + stay.dy, w: box.w, h: box.h };
      if (within(moved, clear)) return null;
      others.push(moved);
      return stay;
    });
    const room = {
      top: sheet.top + 3,
      bottom: sheet.floor - 2,
      left: sheet.gutter + 6,
      right: sheet.width - 8,
    };
    const order = present.map((_, index) => index).sort((a, b) => present[b].lasts - present[a].lasts);
    for (const index of order) {
      const { moving, come, spot } = present[index];
      const box = boxes[index];
      const to =
        stays[index] ?? (box && within(box, clear) ? aside(box, clear, others, room) : { dx: 0, dy: 0 });
      moving.stay = follow.on && box && to && within(box, clear) ? { dx: to.dx, dy: to.dy, key } : null;
      if (box && to && !stays[index] && (to.dx !== 0 || to.dy !== 0)) {
        const moved = { x: box.x + to.dx, y: box.y + to.dy, w: box.w, h: box.h };
        others.push(moved);
        for (const mine of this.#cleared.values()) if (within(box, mine.slice(0, 1))) mine.push(moved);
      }
      const through =
        spot.kind === 'arrow' &&
        !held.has(present[index].marked) &&
        within(
          {
            x: spot.from.x,
            y: spot.apex - 6,
            w: spot.to.x - spot.from.x,
            h: Math.max(spot.from.y, spot.to.y) - spot.apex + 6,
          },
          taken,
        );
      const at = come ? 0 : glide;
      moving.dx.aim(to?.dx ?? 0, now, at);
      moving.dy.aim(to?.dy ?? 0, now, at);
      moving.gone.aim(to ? 0 : 1, now, at);
      moving.yields.aim(through ? 1 : 0, now, at);
    }
  }

  /** Words with their middle at a place, on a pale ground: `strength` of the ink, `ground` of the ground. */
  #label(
    sheet: Sheet,
    text: string,
    font: string,
    cx: number,
    cy: number,
    look: { readonly strength: number; readonly ground: number; readonly lit: number },
  ): Rect {
    const { c, palette } = sheet;
    const width = this.#widthOf(sheet, text, font);
    const x = cx - width / 2;
    if (look.ground > 0) {
      c.globalAlpha = look.ground;
      c.fillStyle = '#ffffff';
      sheet.rounded(x - 4, cy - WORDS / 2, width + 8, WORDS, 3);
      c.fill();
    }
    c.font = font;
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    c.globalAlpha = look.strength;
    c.fillStyle = palette.ink;
    c.fillText(text, x, cy + 0.5);
    if (look.lit > 0) {
      c.globalAlpha = look.lit;
      c.strokeStyle = palette.ink;
      c.lineWidth = 1;
      sheet.line(x, cy + 9.5, x + width, cy + 9.5);
    }
    c.globalAlpha = 1;
    return { x: x - 4, y: cy - WORDS / 2, w: width + 8, h: WORDS };
  }

  /**
   * The remarks: an arrow quiet at rest, its words and every other remark's on their pale ground.
   * What is lit is drawn last and whole, its brace or hull with it, its words out of the way of its
   * notes, over what marks it; beside it the others are pale. `any` is how lit the most lit is.
   * `unlit` is how much is left of what is not lit: all of it at the ideas, nothing after them.
   * `staffed` is how much of the staff positions there is: where they have given way to a copy's
   * paper, a brace, a hull or an arrow, which lie by the notes at their positions, go with them, and the lit
   * remark's words stand at the top. `panel` is where the chosen idea's panel stands: it does not
   * say the idea's words again, so where it would stand over them they stand clear of it (`clearOf`).
   * Returns what the pointer finds: the words and arrows, and where it stays with a lit remark.
   */
  paint(
    sheet: Sheet,
    shown: readonly Shown[],
    any: number,
    pointed: Marked | null,
    chosen: Marked | null,
    unlit: number,
    staffed = 1,
    panel: Rect | null = null,
  ): { marks: (Rect & { readonly marked: Marked })[]; holds: (Rect & { readonly marked: Marked })[] } {
    const { c, palette, gutter, width, view } = sheet;
    const marks: (Rect & { readonly marked: Marked })[] = [];
    const holds: (Rect & { readonly marked: Marked })[] = [];

    c.strokeStyle = palette.ink;
    c.fillStyle = palette.ink;
    for (const { marked, lit, there, forward, yields, hidden, spot } of shown) {
      c.lineWidth = lerp(1, 1.5, lit);
      if (spot.kind === 'arrow') {
        if (!sheet.seen(spot.from.x, spot.to.x)) continue;
        // in the place of a lit remark, another's arrow gives way; and while the piece plays from
        // the line, that of a remark the line is not in
        const rest = unlit * (1 - yields) * (1 - hidden);
        const quiet = ARROW * forward * lerp(1, BESIDE.arrow, Math.max(0, any - lit)) * rest;
        c.globalAlpha = there * lerp(quiet, 1, lit) * staffed;
        arrow(c, spot.from, spot.to, spot.apex);
        if (there * lerp(rest, 1, lit) >= FOUND)
          marks.push({ marked, x: spot.from.x, y: spot.apex - 6, w: spot.to.x - spot.from.x, h: 14 });
      } else if (lit > 0 && sheet.seen(spot.xa, spot.xb)) {
        // a brace or a hull comes with the notes
        c.globalAlpha = lit * staffed;
        if (spot.kind === 'brace') brace(c, spot.xa, spot.xb, spot.y);
        else {
          soft(c, hullOf(spot.rects, gutter - 60, width + 60));
          c.stroke();
          c.globalAlpha = lit * 0.05 * staffed;
          c.fill();
        }
      }
    }
    c.globalAlpha = 1;

    /** The lit remarks' words are drawn last, over everything. */
    const later: (() => void)[] = [];
    for (const { marked, xa, xb, lit, there, forward, gone, hidden, spot, words } of [...shown].reverse()) {
      const held = marked === pointed || marked === chosen;
      const { font } = words;
      if (!held && lit <= 0 && (words.cy === null || !sheet.seen(words.left, words.right))) continue;
      // at rest: as much of them as has room in what is seen of their place, from their beginning
      // on, over the middle of the passage or as near it as may be
      const { text: rest, w: restW, at, room } = this.#atRest(sheet, marked, words);
      // lit: all they say, out of the way of its notes, over what marks it, in the middle of what is
      // seen of its passage
      const text =
        lit > 0 ? this.#words(sheet, marked, font, lerp(Math.max(room, restW), view - 20, lit)) : rest;
      const w = text === null ? 0 : this.#widthOf(sheet, text, font);
      const over = this.#out(sheet, w, xa, xb, spot);
      const out = clearOf(
        { x: over.x, y: lerp(sheet.top + 9 + WORDS / 2, over.y, staffed) },
        w,
        marked === chosen ? panel : null,
        sheet.top,
      );
      // on it, the pointer stays on it over its notes, and where its words were: at rest, and
      // when it was lit, if they had gone aside then
      if (held) {
        const extent = this.#extentOf(sheet, marked);
        const grip = this.#moving.get(marked)?.grip;
        const were = [
          ...(rest !== null && words.cy !== null
            ? [{ xa: at - restW / 2, xb: at + restW / 2, y: words.cy }]
            : []),
          ...(grip
            ? [{ xa: grip.x - sheet.left, xb: grip.x + grip.w - sheet.left, y: grip.y + grip.h / 2 }]
            : []),
        ];
        const left = Math.min(xa, ...were.map((one) => one.xa)) - 6;
        const right = Math.max(xb, ...were.map((one) => one.xb)) + 6;
        const top = Math.min(out.y - WORDS / 2, extent.top, ...were.map((one) => one.y - WORDS / 2)) - 4;
        const bottom = Math.max(extent.bottom, ...were.map((one) => one.y + WORDS / 2)) + 6;
        holds.push({ marked, x: left, y: top, w: right - left, h: bottom - top });
        // and over its place, and the words that went aside for it: they are reached by resting on them
        for (const r of this.#cleared.get(marked) ?? [])
          holds.push({ marked, x: r.x - 5, y: r.y - 5, w: r.w + 10, h: r.h + 10 });
      }
      if (text === null) continue;
      const cx = lerp(at, out.x, lit);
      const cy = words.cy === null ? out.y : lerp(words.cy, out.y, lit);
      const beside = Math.max(0, any - lit);
      // with little of their place in sight, they go out
      const enough = Math.max(1, Math.min(words.right - words.left, LEAST));
      // and where a lit remark has taken their place and left them none beside it, they give way
      const whole = there * unlit * smoothstep(enough / 2, enough, room) * (1 - gone) * (1 - hidden);
      const look = {
        strength: Math.max(lit, whole * forward * lerp(1, BESIDE.words, beside)),
        ground: Math.max(0.96 * lit, 0.8 * whole * lerp(1, BESIDE.ground, beside)),
        lit,
      };
      const draw = (): void => {
        const box = this.#label(sheet, text, font, cx, cy, look);
        if (whole >= FOUND || lit > 0) marks.push({ marked, ...box });
        const moving = this.#moving.get(marked);
        if (moving) moving.drawn = { ...box, x: box.x + sheet.left };
      };
      if (lit > 0) later.push(draw);
      else draw();
    }
    for (const draw of later) draw();
    // the remark the pointer is on comes before the one that is chosen
    holds.sort((a, b) => Number(b.marked === pointed) - Number(a.marked === pointed));
    return { marks, holds };
  }

  /** The remarks about the whole piece in rows along the top, as many as they take. */
  lanes(sheet: Sheet): Lanes {
    const said = this.#whole.map((marked) => {
      const font = this.#faceOf(sheet, marked);
      return { font, text: this.#words(sheet, marked, font, 420) };
    });
    const { places, rows } = rowsOf(
      said.map(({ text, font }) => this.#widthOf(sheet, text ?? '', font)),
      sheet.gutter + 8,
      sheet.width - 8,
    );
    return { rows, places: places.map((place, i) => ({ ...place, ...said[i] })) };
  }

  /** The remarks about the whole piece, each in its place above the ruler. */
  paintWhole(
    sheet: Sheet,
    lanes: Lanes,
    any: number,
    now: number,
    unlit: number,
  ): (Rect & { readonly marked: Marked })[] {
    const marks: (Rect & { readonly marked: Marked })[] = [];
    this.#whole.forEach((marked, i) => {
      const { x, row, text, font } = lanes.places[i];
      const lit = this.#moving.get(marked)?.lit.at(now) ?? 0;
      const strength = Math.max(lit, unlit * lerp(1, BESIDE.words, Math.max(0, any - lit)));
      if (row >= sheet.lanes || text === null || strength < 0.02) return;
      const cx = x + this.#widthOf(sheet, text, font) / 2;
      marks.push({
        marked,
        ...this.#label(sheet, text, font, cx, sheet.over + 3 + row * LANE + 10, {
          strength,
          ground: 0,
          lit,
        }),
      });
    });
    return marks;
  }
}

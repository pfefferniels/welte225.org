// The remarks on the roll, laid out frame by frame: each remark's words at the height of its notes
// over its passage's middle, placed so none overlap, and the mark of its range (a direction's
// arrow, or a hull while lit). A remark shows by how wide its passage is on screen; a lit
// remark has its place to itself, the others' words moving aside (aside.ts). While the piece plays
// from the line with nothing chosen, only the remarks the line is in show, clear of the notes around
// it; the words the line brings in fade in where they go, and those it leaves fade where they are.
// Everything else glides; words-paint.ts draws the result.
import type { Ms } from '../shared/units.ts';
import { aside, within, type Room } from './aside.ts';
import {
  clamp,
  HULL,
  lerp,
  MARGIN,
  placeWords,
  presence,
  rowsOf,
  smoothstep,
  standing,
  type Rect,
  type Taken,
} from './geometry.ts';
import type { RangeMark } from './marks.ts';
import { Eased } from './motion.ts';
import type { Lit } from './notes.ts';
import type { Sounded } from './rendering.ts';
import { AFTER, type Sheet } from './sheet.ts';
import type { Marked, RollData, RollNote } from './types.ts';
import { FOUND, paintRemarks, paintWhole, type Painted, type WordsLook } from './words-paint.ts';
import { INSET, lengthOf, Lettering, swellAt, WORDS, type Resting } from './words-text.ts';

/** Room changes smaller than this, as the zoom changes, are taken at once; larger ones glide. */
const STEP = 12;
/** Words that found no room show once lit, growing from this width. */
const UNPLACED = 130;
/** Words of a passage wider than half the view stay in view as it is scrolled through; this far from its ends. */
const HELD_INSET = 8;
/** The widest the remarks about the whole piece are drawn. */
const WHOLE_WIDTH = 420;

/** A remark's passage on the roll's clock, and the stretch played for it. */
interface Span {
  readonly from: Ms;
  readonly to: Ms;
  readonly heard: readonly [Ms, Ms];
}

/** The animated state of a remark. */
interface Moving {
  readonly lit: Eased;
  /** Its words' vertical offset from their place, and their room's reach either side of their middle. */
  readonly off: Eased;
  readonly left: Eased;
  readonly right: Eased;
  /** How far its words have moved aside for a lit remark; how far they have faded for want of room; how far its arrow has. */
  readonly dx: Eased;
  readonly dy: Eased;
  readonly gone: Eased;
  readonly yields: Eased;
  /** Whether the line is in its passage. */
  readonly on: Eased;
  /** Where its words moved aside to while the piece plays from the line, for which layout: they stay there. */
  stay: { readonly dx: number; readonly dy: number; readonly key: string } | null;
  /**
   * Whether it showed at the last frame, not hidden by the line, and its words had a place: what
   * newly appears does not glide.
   */
  there: boolean;
  placed: boolean;
  /** Where its words were last drawn, and where they were when it was lit, in roll coordinates. */
  drawn: Rect | null;
  grip: Rect | null;
}

/** A remark's notes' vertical extent, and the height its words stand at. */
interface Extent {
  readonly top: number;
  readonly bottom: number;
  readonly cy: number;
}

/**
 * The piece playing from the line with nothing chosen: how much (eased), whether it is, the line's
 * time, and the band around the line's notes that words keep out of.
 */
export interface Follow {
  readonly amount: number;
  readonly on: boolean;
  readonly head: Ms;
  readonly top: number;
  readonly bottom: number;
}

const STILL: Follow = { amount: 0, on: false, head: 0, top: 0, bottom: 0 };

/** The place a lit remark takes with its notes. */
export interface Place {
  readonly marked: Marked;
  readonly xa: number;
  readonly xb: number;
  readonly top: number;
  readonly bottom: number;
  /** More of the sheet it takes: the chosen idea's panel, and its words with it. */
  readonly also?: readonly Rect[];
}

/** A remark as laid out in a frame. */
export interface Shown {
  readonly marked: Marked;
  readonly xa: number;
  readonly xb: number;
  /** How lit it is, how much it shows (lit, it does), and how far forward it stands; each 0 to 1. */
  readonly lit: number;
  readonly there: number;
  readonly forward: number;
  /** How far its words have faded for want of room beside a lit remark, and its arrow likewise. */
  readonly gone: number;
  readonly yields: number;
  /** How far it is hidden because the piece plays from the line outside its passage. */
  readonly hidden: number;
  readonly mark: RangeMark;
  readonly words: Resting;
  readonly extent: Extent;
  /** Where its words were when it was lit, in roll coordinates; and while lit, the area it keeps clear. */
  readonly grip: Rect | null;
  readonly cleared: readonly Rect[];
}

/** The remarks about the whole piece in their rows above the ruler. */
export interface Lanes {
  readonly rows: number;
  readonly places: readonly {
    readonly marked: Marked;
    readonly x: number;
    readonly row: number;
    readonly text: string | null;
    readonly font: string;
    readonly lit: number;
  }[];
}

/** A remark showing in a frame, before its words are placed. */
type Present = Pick<Shown, 'marked' | 'xa' | 'xb' | 'lit' | 'there' | 'forward' | 'hidden' | 'mark'> & {
  readonly on: number;
  readonly moving: Moving;
  /** Whether its words take their place at once: it newly shows, or the line brings it in. */
  readonly come: boolean;
  /** Whether the line has left its passage: its words stay where they are as they fade. */
  readonly leaving: boolean;
  readonly lasts: Ms;
};

export class Remarks {
  readonly #sheet: Sheet;
  readonly #text: Lettering;
  /** The remarks on passages, shortest first; and those about the whole piece. */
  #inRoll: readonly Marked[] = [];
  #whole: readonly Marked[] = [];
  #total: Ms = 0;
  readonly #spans = new Map<Marked, Span>();
  /** The notes an arrow bows over: its hand's, between its two ends. */
  readonly #between = new Map<Marked, readonly RollNote[]>();
  /** The remarks on shorter passages within each remark's, for which it steps back. */
  readonly #within = new Map<Marked, readonly Marked[]>();
  readonly #moving = new Map<Marked, Moving>();
  /** Cached per layout. */
  readonly #extents = new Map<Marked, Extent>();
  /** What each lit remark keeps clear, as last laid out: its place, and where words moved aside for it stand. */
  readonly #cleared = new Map<Marked, Rect[]>();

  constructor(sheet: Sheet) {
    this.#sheet = sheet;
    this.#text = new Lettering(sheet);
  }

  set(data: RollData, marked: readonly Marked[]): void {
    this.#inRoll = marked
      .filter(({ remark, own }) => remark.about.kind !== 'piece' && own.length > 0)
      .sort((a, b) => lengthOf(a) - lengthOf(b));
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
            lengthOf(other) < lengthOf(one) &&
            other.remark.about.from < one.remark.about.to &&
            other.remark.about.to > one.remark.about.from,
        ),
      );
  }

  /** Whether there are remarks on passages. */
  get any(): boolean {
    return this.#inRoll.length > 0;
  }

  /** Call after a layout: the notes' heights change. */
  laidOut(): void {
    this.#extents.clear();
  }

  /** A remark's passage on the roll's clock. */
  spanOf(marked: Marked): { readonly from: Ms; readonly to: Ms } | undefined {
    return this.#spans.get(marked);
  }

  /**
   * Where a remark's words stand once it is lit, in full, as large as they are drawn at an
   * exaggeration; null for one without a passage.
   */
  litWords(marked: Marked, sounded: (note: RollNote) => Sounded, exaggerated: number): Rect | null {
    const span = this.#spans.get(marked);
    if (!span) return null;
    const [xa, xb] = this.#across(span);
    const laid = this.#litBox(marked, xa, xb, this.#markOf(marked, xa, xb, sounded));
    const w = laid.w * swellAt(exaggerated).scale;
    return { ...laid, x: laid.x + (laid.w - w) / 2, w };
  }

  /** Where a passage lies across the sheet: at least wide enough for a mark. */
  #across(span: Span): readonly [number, number] {
    const xa = this.#sheet.x(span.from);
    return [xa, Math.max(this.#sheet.x(span.to), xa + 14)];
  }

  /** A lit remark's words in full, where `Lettering.litAt` puts them. */
  #litBox(marked: Marked, xa: number, xb: number, mark: RangeMark): Rect {
    const text = this.#text;
    const font = text.face(marked);
    const w = text.width(text.fit(marked, font, this.#sheet.view - 20) ?? '', font);
    const at = text.litAt(w, xa, xb, mark);
    return { x: at.x - w / 2, y: at.y - WORDS / 2, w, h: WORDS };
  }

  /** How much a remark shows at zoom `ppt`, in a view `view` wide. */
  #presenceOf(marked: Marked, ppt: number, view: number): number {
    const span = this.#spans.get(marked);
    if (!span) return 0;
    return marked.remark.about.kind === 'piece' ? 1 : presence((span.to - span.from) * ppt, view - MARGIN);
  }

  /** Whether a remark shows enough to be read and found. */
  found(marked: Marked, ppt: number, view: number): boolean {
    return this.#presenceOf(marked, ppt, view) >= FOUND;
  }

  /** Lights the remarks `on` accepts and dims the others, over `glide`. */
  relight(on: (marked: Marked) => boolean, now: number, glide: Ms): void {
    for (const [marked, moving] of this.#moving) {
      const lit = on(marked);
      // the pointer that lit it where its words stood stays on it
      if (!lit) moving.grip = null;
      else if (moving.lit.target === 0) moving.grip = moving.drawn;
      moving.lit.aim(lit ? 1 : 0, now, glide);
    }
  }

  /** Whether anything is still moving. */
  gliding(now: number): boolean {
    for (const { lit, off, left, right, dx, dy, gone, yields, on } of this.#moving.values())
      if ([lit, off, left, right, dx, dy, gone, yields, on].some((one) => one.moving(now))) return true;
    return false;
  }

  /** What is lit, for the notes: the lit remarks on passages, and the most lit about the whole piece. */
  lit(shown: readonly Shown[], now: number): { readonly lit: Lit[]; readonly whole: number } {
    const lit = shown.flatMap(({ marked, lit: by }): Lit[] => {
      const span = this.#spans.get(marked);
      return by > 0 && span ? [{ own: marked.own, around: marked.around, lit: by, ...span }] : [];
    });
    const whole = Math.max(0, ...this.#whole.map((marked) => this.#moving.get(marked)?.lit.at(now) ?? 0));
    return { lit, whole };
  }

  #extentOf(marked: Marked): Extent {
    let extent = this.#extents.get(marked);
    if (extent) return extent;
    const sheet = this.#sheet;
    let top = Infinity;
    let bottom = -Infinity;
    for (const note of marked.own) {
      const r = sheet.rect(note, note.mpm);
      top = Math.min(top, r.y);
      bottom = Math.max(bottom, r.y + r.h);
    }
    // an arrow's words stand at its hand's notes, a passage's amid all of them
    const hand = marked.ends?.[0].part;
    const line = marked.own.filter((note) => hand === undefined || note.part === hand);
    const cy = line.reduce((sum, note) => sum + sheet.y(note.step), 0) / Math.max(1, line.length);
    extent = { top, bottom, cy };
    this.#extents.set(marked, extent);
    return extent;
  }

  /**
   * The remarks showing in this frame: their marks, and their words placed by `placeWords`, longer
   * passages first. Placement depends on the zoom, not the scroll, and glides (over `glide`) as the
   * zoom changes. Other remarks' words move aside from the lit remarks' `places`. With `follow`,
   * the remarks the line is in show at any zoom, their words clear of the notes around the line.
   */
  arrange(
    now: number,
    glide: Ms,
    sounded: (note: RollNote) => Sounded,
    places: readonly Place[] = [],
    follow: Follow = STILL,
  ): Shown[] {
    const present = this.#present(now, glide, sounded, follow);
    const words = this.#rest(present, now, glide, follow);
    this.#aside(now, glide, present, words, places, follow);
    return present.map(({ marked, xa, xb, lit, there, forward, hidden, mark, moving }, index) => {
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
        hidden,
        mark,
        words: {
          ...at,
          cx: at.cx + dx,
          cy: at.cy === null ? null : at.cy + dy,
          left: at.left + dx,
          right: at.right + dx,
        },
        extent: this.#extentOf(marked),
        grip: moving.grip,
        cleared: this.#cleared.get(marked) ?? [],
      };
    });
  }

  /** The remarks on passages that show, with their marks. */
  #present(now: number, glide: Ms, sounded: (note: RollNote) => Sounded, follow: Follow): Present[] {
    const sheet = this.#sheet;
    const { view, ppt } = sheet;
    const present: Present[] = [];
    for (const marked of this.#inRoll) {
      const moving = this.#moving.get(marked);
      const span = this.#spans.get(marked);
      if (!moving || !span) continue;
      const [xa, xb] = this.#across(span);
      const lit = moving.lit.at(now);
      moving.on.aim(follow.head >= span.from && follow.head < span.to ? 1 : 0, now, glide);
      const on = moving.on.at(now);
      const there = Math.max(this.#presenceOf(marked, ppt, view), lit, on * follow.amount);
      // what the line hides does not show: words it brings in fade in at their place, and those
      // it leaves fade out at theirs
      const hidden = follow.amount * (1 - on);
      const leaving = follow.on && moving.on.target === 0;
      const come = !moving.there;
      moving.there = there * (1 - hidden) > 0;
      if (there <= 0) continue;
      // zoomed in, a long passage's remark steps back for the shorter ones within it
      const shorter = Math.max(
        0,
        ...(this.#within.get(marked) ?? []).map((other) => this.#presenceOf(other, ppt, view)),
      );
      const forward = lerp(1 - (1 - standing(xb - xa, view)) * shorter, 1, lit);
      const mark = this.#markOf(marked, xa, xb, sounded);
      present.push({
        marked,
        xa,
        xb,
        lit,
        there,
        forward,
        hidden,
        mark,
        on,
        moving,
        come,
        leaving,
        lasts: span.to - span.from,
      });
    }
    return present;
  }

  /** A remark's range mark: a direction's arrow over its hand's notes, a hull, or a passage's top. */
  #markOf(marked: Marked, xa: number, xb: number, sounded: (note: RollNote) => Sounded): RangeMark {
    const sheet = this.#sheet;
    const kind = marked.remark.about.kind;
    if (kind === 'arrow' && marked.ends) {
      const [a, b] = [
        sheet.rect(marked.ends[0], sounded(marked.ends[0])),
        sheet.rect(marked.ends[1], sounded(marked.ends[1])),
      ];
      const from = { x: a.x + Math.min(a.w / 2, 5), y: a.y - 3 };
      const to = { x: Math.max(b.x + Math.min(b.w / 2, 3), from.x + 14), y: b.y - 4 };
      const between = (this.#between.get(marked) ?? []).map((note) => sheet.rect(note, sounded(note)).y);
      return {
        kind: 'arrow',
        from,
        to,
        apex: Math.min(from.y, to.y, ...between) - clamp((to.x - from.x) * 0.08, 8, 22),
      };
    }
    if (kind === 'span' || kind === 'arrow')
      return {
        kind: 'span',
        xa,
        xb,
        y: Math.max(this.#extentOf(marked).top - 5, this.#text.room.top),
      };
    const rects = marked.own.map((note) => sheet.rect(note, sounded(note)));
    return {
      kind: 'hull',
      rects,
      xa: Math.min(...rects.map((r) => r.x)) - HULL,
      xb: Math.max(...rects.map((r) => r.x + r.w)) + HULL,
      y: Math.min(...rects.map((r) => r.y)) - HULL - 1,
    };
  }

  /**
   * The words at rest: placed so none overlap, longer passages first, gliding to new places. While
   * the piece plays from the line, the words already there stay where they are, and those it brings
   * in take room around them.
   */
  #rest(present: readonly Present[], now: number, glide: Ms, follow: Follow): Resting[] {
    const sheet = this.#sheet;
    const text = this.#text;
    const { view, gutter, width } = sheet;
    const worded = present.map(({ marked, xa, xb, lasts }, index) => {
      const font = text.face(marked);
      const w = text.width(text.fit(marked, font, view - 24) ?? '', font);
      const mid = (xa + xb) / 2;
      const lo = Math.max(xa, gutter) + w / 2 + HELD_INSET;
      const hi = Math.min(xb, width) - w / 2 - HELD_INSET;
      const held = smoothstep(view / 2, view, xb - xa);
      const cx = lerp(mid, lo <= hi ? clamp(mid, lo, hi) : mid, held);
      return { marked, index, font, w, cx, lasts, held: held > 0 };
    });
    const still = present.map(({ come }) => follow.on && !come);
    // where the words that stay stand, as they show
    const kept = worded.flatMap(({ marked, index, cx, w }): Taken[] => {
      const { moving, on } = present[index];
      if (!still[index] || on <= 0) return [];
      const [left, right] = moving.placed ? [moving.left.target, moving.right.target] : [-w / 2, w / 2];
      const cy = this.#extentOf(marked).cy + (moving.placed ? moving.off.target : 0) + moving.dy.target;
      const x = cx + moving.dx.target;
      return [{ xa: x + left, xb: x + right, ya: cy - WORDS / 2, yb: cy + WORDS / 2 }];
    });
    const order = worded
      .filter(({ index }) => !still[index] && !present[index].leaving)
      .sort(
        (a, b) =>
          Number(a.held) - Number(b.held) ||
          b.lasts - a.lasts ||
          a.marked.remark.about.from - b.marked.remark.about.from,
      );
    const room = text.room;
    const placed = placeWords(
      order.map(({ marked, cx, w }) => ({
        cx,
        cy: this.#extentOf(marked).cy,
        w,
        h: WORDS,
        // on the roll, and past its end as far as the scroll goes
        lo: sheet.x(0) + INSET.left,
        hi: sheet.x(this.#total) + AFTER - INSET.right,
      })),
      room.top,
      room.bottom,
      kept,
    );
    const words = worded.map(({ marked, index, font, w, cx }): Resting => {
      const { moving, on } = present[index];
      const cy = this.#extentOf(marked).cy;
      if (still[index] && moving.placed)
        return {
          font,
          cx,
          cy: cy + moving.off.at(now),
          left: cx + moving.left.at(now),
          right: cx + moving.right.at(now),
        };
      if (still[index] && on * follow.amount > 0)
        return { font, cx, cy, left: cx - w / 2, right: cx + w / 2 };
      return { font, cx, cy: null, left: cx - UNPLACED / 2, right: cx + UNPLACED / 2 };
    });
    order.forEach(({ marked, index, font, cx, w }, i) => {
      const place = placed[i];
      const { moving, come, on } = present[index];
      const at = come || !moving.placed ? 0 : glide;
      moving.placed = place !== null;
      if (place === null) {
        // no room at this zoom, but the line is in its passage: at its notes, from where it moves
        // clear of them with the others
        if (on * follow.amount > 0)
          words[index] = { font, cx, cy: this.#extentOf(marked).cy, left: cx - w / 2, right: cx + w / 2 };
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
        cy: this.#extentOf(marked).cy + moving.off.at(now),
        left: reach(moving.left, place.left - cx),
        right: reach(moving.right, place.left + place.width - cx),
      };
    });
    return words;
  }

  /**
   * A lit remark has its place and its own words' place to itself: other words there move aside,
   * longer passages first, to free room, or fade where there is none; an arrow through it fades.
   * While the piece plays from the line, the band of the notes around it is such a place for the
   * remarks the line is in: their words go above or below it and stay there while the line is in
   * their passage, later ones keeping clear of them.
   */
  #aside(
    now: number,
    glide: Ms,
    present: readonly Present[],
    words: readonly Resting[],
    places: readonly Place[],
    follow: Follow,
  ): void {
    const sheet = this.#sheet;
    const text = this.#text;
    const held = new Set(places.map(({ marked }) => marked));
    this.#cleared.clear();
    const taken = places.flatMap((place): Rect[] => {
      const index = present.findIndex(({ marked }) => marked === place.marked);
      if (index < 0) return [];
      const { marked, xa, xb, mark, moving } = present[index];
      const lit = this.#litBox(marked, xa, xb, mark);
      const left = Math.min(place.xa, lit.x - 6);
      const top = Math.min(place.top, lit.y - 2);
      const all = { x: left, y: top, w: Math.max(place.xb, lit.x + lit.w + 6) - left, h: place.bottom - top };
      this.#cleared.set(marked, [all]);
      // nothing moves under the pointer that lit it where its words stood
      const grip = moving.grip;
      return [all, ...(grip ? [{ ...grip, x: grip.x - sheet.left }] : []), ...(place.also ?? [])];
    });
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
      const { text: rest, w, at } = text.atRest(marked, words[index]);
      const cy = words[index].cy;
      return rest === null || cy === null
        ? null
        : { x: at - w / 2 - 4, y: cy - WORDS / 2, w: w + 8, h: WORDS };
    });
    // words clear of the places stay, and the moving words keep clear of them
    const others = boxes.flatMap((box) => (box && !within(box, clear) ? [box] : []));
    // so do words that moved aside before and stay there
    const stays = present.map(({ moving }, index) => {
      const [box, stay] = [boxes[index], moving.stay];
      if (!follow.on || !box || stay?.key !== key || !within(box, clear)) return null;
      const moved = { x: box.x + stay.dx, y: box.y + stay.dy, w: box.w, h: box.h };
      if (within(moved, clear)) return null;
      others.push(moved);
      return stay;
    });
    const room: Room = text.room;
    const order = present.map((_, index) => index).sort((a, b) => present[b].lasts - present[a].lasts);
    for (const index of order) {
      const { marked, moving, come, leaving, mark } = present[index];
      const box = boxes[index];
      const to =
        stays[index] ?? (box && within(box, clear) ? aside(box, clear, others, room) : { dx: 0, dy: 0 });
      moving.stay = follow.on && box && to && within(box, clear) ? { dx: to.dx, dy: to.dy, key } : null;
      if (box && to && !stays[index] && (to.dx !== 0 || to.dy !== 0)) {
        const moved = { x: box.x + to.dx, y: box.y + to.dy, w: box.w, h: box.h };
        others.push(moved);
        for (const mine of this.#cleared.values()) if (within(box, mine.slice(0, 1))) mine.push(moved);
      }
      if (leaving) continue;
      const through =
        mark.kind === 'arrow' &&
        !held.has(marked) &&
        within(
          {
            x: mark.from.x,
            y: mark.apex - 6,
            w: mark.to.x - mark.from.x,
            h: Math.max(mark.from.y, mark.to.y) - mark.apex + 6,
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

  /** Draws the remarks on passages (words-paint.ts), remembering where each one's words were drawn. */
  paint(shown: readonly Shown[], look: WordsLook): Painted {
    const painted = paintRemarks(this.#sheet, this.#text, shown, look);
    for (const [marked, box] of painted.drawn) {
      const moving = this.#moving.get(marked);
      if (moving) moving.drawn = { ...box, x: box.x + this.#sheet.left };
    }
    return painted;
  }

  /** The remarks about the whole piece in rows, as many as they take. */
  lanes(now: number): Lanes {
    const sheet = this.#sheet;
    const text = this.#text;
    const said = this.#whole.map((marked) => {
      const font = text.face(marked);
      return {
        marked,
        font,
        text: text.fit(marked, font, WHOLE_WIDTH),
        lit: this.#moving.get(marked)?.lit.at(now) ?? 0,
      };
    });
    const { places, rows } = rowsOf(
      said.map((one) => text.width(one.text ?? '', one.font)),
      sheet.gutter + 8,
      sheet.width - 8,
    );
    return { rows, places: places.map((place, i) => ({ ...place, ...said[i] })) };
  }

  /** Draws the remarks about the whole piece above the ruler. */
  paintWhole(
    lanes: Lanes,
    look: Pick<WordsLook, 'any' | 'unlit' | 'exaggerated'>,
  ): (Rect & { readonly marked: Marked })[] {
    return paintWhole(this.#sheet, this.#text, lanes, look);
  }
}

// The fader's track, an SVG slider: a line with a stop for each one given, their groups named above
// it, and a thumb to drag. It knows where its stops stand and what they are called, not what the
// page shows at them; it reports where the thumb is as it moves, and where it comes to rest.
//
// A group can be a region rather than a row of stops: its name stands over a bracket as long as the
// stretch where the thumb is nearest one of its stops, and a click on it goes to the first; its stops
// have no tick, and the name of the one the thumb is nearest shows under it only while it slides.
//
// Where stops have branches, the track forks after its last stop in a line: the upper branch goes
// straight on, the lower leaves by a short kink, and each ends in a stop; the bracket of the group
// the fork is in reaches on to the branches' ends. The thumb is on one branch
// at a time, chosen by clicking a stop's name, by the pointer's height when dragged past the fork,
// or by the up and down keys; it goes from one branch to the other back through the fork. The names
// that have room are shown, the nearest stop's and the ends' first.
//
// Over the thumb a word the page gives can stand in a bubble that points at it, and goes with it.
import { clamp } from './geometry.ts';
import { ease, GLIDE, glideTime } from './motion.ts';

export interface TrackStop {
  readonly label: string;
  readonly group: string;
  /** After the fork: the branch it ends, the upper 0. */
  readonly branch?: number;
  /** Whether its group is a region, and it a place in it rather than a stop to be seen. */
  readonly region?: boolean;
}

export interface TrackListeners {
  /** The thumb is at a place, counted in stops along its way, on a branch: in every frame while it moves. */
  onMove(at: number, branch: number): void;
  /** It has come to rest, nearest this stop. */
  onSettle(stop: number): void;
  /** The place in words for assistive technology, where there is more to it than its stop; else null. */
  say?(at: number, branch: number): string | null;
}

const SVG = 'http://www.w3.org/2000/svg';
/**
 * Room on either side of the line; the heights of the groups' brackets, the line and the names. Under
 * the brackets, over the line, the bubble over the thumb has room clear of the groups' names.
 */
const PAD = 12;
const BRACKET = 15;
const LINE = 45;
const NAMES = 64;
/** The lower branch: how far under the line it runs, and over how wide a kink it gets there. */
const DROP = 20;
const KINK = 14;
/**
 * Let go within this of a stop, the thumb snaps to it; the least room between groups' names, and
 * between stops'.
 */
const SNAP = 14;
const APART = 14;
const NEAR = 9;
/** How far the arrow keys move the thumb, in stops; with Shift, the stride. */
const STEP = 0.1;
const STRIDE = 0.5;
/** Dragged past the fork, the pointer chooses a branch from this far off the middle between the two. */
const DEAD_ZONE = 3;
/** A glide takes `GLIDE` and, in proportion, this long more for the whole length of the track. */
const GLIDE_PER_TRACK = 520;
/** The radii of a stop's tick and of the thumb, and how far a name stands from its stop. */
const TICK = 3.2;
const THUMB = 7.5;
const NAME_GAP = 4;
/** How long the name of a stop in a region stays under the thumb once it has stopped sliding. */
const LINGER = 900;
/** How far a region's bracket keeps from where the next one's begins. */
const INSET = 3;
/**
 * The bubble over the thumb: its height, the room on either side of its word, the radius of its
 * corners, its point's half width and height, and how far the point keeps from the thumb.
 */
const BUBBLE = 15;
const BUBBLE_PAD = 6;
const ROUND = 4;
const POINT = 4;
const POINT_HIGH = 4;
const OVER = 1.5;

function make<K extends keyof SVGElementTagNameMap>(
  name: K,
  parent: Element,
  attributes: Readonly<Record<string, string | number>> = {},
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  parent.append(element);
  return element;
}

export class Track {
  readonly #svg: SVGSVGElement;
  readonly #stops: readonly TrackStop[];
  /**
   * How many stops stand in a line (the last of them the fork, where there are branches); the stop
   * each branch ends in.
   */
  readonly #trunk: number;
  readonly #ends: readonly number[];
  readonly #places: readonly number[];
  readonly #turns: readonly number[];
  readonly #listeners: TrackListeners;
  #at = 0;
  #branch = 0;
  #width = 0;
  #frame = 0;
  #dragging = false;
  /** When the thumb last slid (dragged, gliding or stepped), and the repaint that hides its region's name after. */
  #slid = -Infinity;
  #hiding = 0;
  /** Where the pointer wants the thumb while it crosses from one branch to the other. */
  #wanted: number | null = null;
  #fill: SVGPathElement | null = null;
  #thumb: SVGCircleElement | null = null;
  /** The word over the thumb, if any, and its bubble: its shape, its text and how wide that is. */
  #note: string | null = null;
  #bubble: {
    readonly group: SVGGElement;
    readonly shape: SVGPathElement;
    readonly word: SVGTextElement;
    wide: number;
  } | null = null;
  #rails: SVGElement[] = [];
  #marks: {
    readonly stop: number;
    readonly tick: SVGCircleElement;
    readonly name: SVGTextElement;
    readonly wide: number;
    /** Where its name begins, at its widest. */
    from: number;
  }[] = [];

  /**
   * `places` are where the stops stand along the line, from 0 to 1: those in a line, and one for the
   * branches' ends, which stand one over the other. `turns` are, for each way between two stops, how
   * far along it the thumb is nearer the next (half way where none is given).
   */
  constructor(
    svg: SVGSVGElement,
    stops: readonly TrackStop[],
    places: readonly number[],
    listeners: TrackListeners,
    turns: readonly number[] = [],
  ) {
    this.#svg = svg;
    this.#stops = stops;
    const ends = stops.flatMap((stop, index) => (stop.branch === undefined ? [] : [index]));
    this.#ends = ends.sort((a, b) => (stops[a].branch ?? 0) - (stops[b].branch ?? 0));
    this.#trunk = stops.length - ends.length;
    this.#places = places;
    this.#turns = turns;
    this.#listeners = listeners;
    svg.setAttribute('role', 'slider');
    svg.setAttribute('tabindex', '0');
    svg.setAttribute('aria-orientation', 'horizontal');
    svg.setAttribute('aria-valuemin', '0');
    svg.setAttribute('aria-valuemax', String(this.#last));
    new ResizeObserver(() => {
      this.#build();
    }).observe(svg);
    svg.addEventListener('pointerdown', (event) => {
      if (event.button > 0) return;
      cancelAnimationFrame(this.#frame);
      this.#wanted = null;
      this.#dragging = true;
      svg.setPointerCapture(event.pointerId);
      this.#drag(event);
    });
    svg.addEventListener('pointermove', (event) => {
      if (this.#dragging) this.#drag(event);
    });
    const release = (): void => {
      if (!this.#dragging) return;
      this.#dragging = false;
      // crossing to the other branch, it comes to rest once there
      if (this.#wanted !== null) return;
      this.#rest();
    };
    svg.addEventListener('pointerup', release);
    svg.addEventListener('pointercancel', release);
    svg.addEventListener('keydown', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const by = event.shiftKey ? STRIDE : STEP;
      const near = this.#nearest(this.#at);
      if (event.key === 'ArrowRight') this.#step(by);
      else if (event.key === 'ArrowLeft') this.#step(-by);
      else if (event.key === 'ArrowUp') this.toBranch(0);
      else if (event.key === 'ArrowDown') this.toBranch(this.#ends.length - 1);
      else if (event.key === 'PageUp' || event.key === ']') this.#to(this.#at < near ? near : near + 1);
      else if (event.key === 'PageDown' || event.key === '[') this.#to(this.#at > near ? near : near - 1);
      else if (event.key === 'Home') this.#to(0);
      else if (event.key === 'End') this.#to(this.#last);
      else return;
      event.preventDefault();
    });
  }

  /** The last place: the end of a branch, or the last stop of a track that has none. */
  get #last(): number {
    return this.#ends.length > 0 ? this.#trunk : this.#trunk - 1;
  }
  /** The place of the fork; past the last place where the track has none. */
  get #fork(): number {
    return this.#ends.length > 0 ? this.#trunk - 1 : Infinity;
  }

  /** Where the thumb is, in stops along its way, and on which branch. */
  get at(): number {
    return this.#at;
  }
  get branch(): number {
    return this.#branch;
  }
  /** A word to stand over the thumb, in a bubble that points at it; null for none. */
  set note(word: string | null) {
    if (word === this.#note) return;
    this.#note = word;
    this.#word();
    this.#placeNote();
  }

  /** The stop it is nearest. */
  get stop(): number {
    const place = this.#nearest(this.#at);
    return place > this.#fork ? this.#ends[this.#branch] : place;
  }

  /** The place of the stop nearest a place along the way taken. */
  #nearest(at: number): number {
    const first = clamp(Math.floor(at), 0, Math.max(0, this.#last - 1));
    return clamp(at - first >= (this.#turns[first] ?? 0.5) ? first + 1 : first, 0, this.#last);
  }

  /** Go to a stop: gliding, or at once (always at once where less motion is asked for). */
  go(stop: number, glide = true): void {
    const index = clamp(Math.round(stop), 0, this.#stops.length - 1);
    const branch = this.#stops[index].branch;
    this.#travel(branch === undefined ? index : this.#last, branch ?? this.#branch, glide);
  }

  /** Take a branch: from past the fork, back through it and as far out again; before it, at once. */
  toBranch(branch: number, glide = true): void {
    if (this.#ends.length === 0) return;
    this.#travel(this.#at, clamp(branch, 0, this.#ends.length - 1), glide);
  }

  /** Go to a place along the way taken. */
  #to(place: number): void {
    this.#travel(clamp(place, 0, this.#last), this.#branch, true);
  }

  /**
   * Go to a place on a branch: straight along the way taken, or to the other branch back through
   * the fork.
   */
  #travel(to: number, branch: number, glide: boolean): void {
    cancelAnimationFrame(this.#frame);
    this.#wanted = null;
    const across = branch !== this.#branch && this.#at > this.#fork;
    const legs = across ? [this.#fork, to] : [to];
    if (!across) this.#branch = branch;
    if (!glide || glideTime() === 0) {
      this.#branch = branch;
      this.#set(to);
      this.#listeners.onSettle(this.stop);
      return;
    }
    const leg = (k: number): void => {
      const [from, end] = [this.#at, legs[k]];
      const far = Math.abs(this.#place(end) - this.#place(from));
      const start = performance.now();
      const lasts = far === 0 ? 0 : GLIDE + GLIDE_PER_TRACK * far;
      const frame = (now: number): void => {
        const t = lasts === 0 ? 1 : Math.min(1, (now - start) / lasts);
        this.#slide();
        this.#set(from + (end - from) * ease(t));
        if (t < 1) this.#frame = requestAnimationFrame(frame);
        else if (k + 1 < legs.length) {
          this.#branch = branch;
          leg(k + 1);
        } else this.#listeners.onSettle(this.stop);
      };
      this.#frame = requestAnimationFrame(frame);
    };
    // report the branch taken at once, though the thumb has yet to move
    this.#set(this.#at);
    leg(0);
  }

  /** Where a place counted in stops is along the line, from 0 to 1. */
  #place(at: number): number {
    const first = clamp(Math.floor(at), 0, this.#places.length - 2);
    return this.#places[first] + (at - first) * (this.#places[first + 1] - this.#places[first]);
  }
  #x(at: number): number {
    return PAD + this.#place(at) * (this.#width - 2 * PAD);
  }
  /** How far down a branch runs at a place: the lower one drops over its kink. */
  #y(at: number, branch: number): number {
    if (branch === 0 || at <= this.#fork) return LINE;
    return LINE + DROP * clamp((this.#x(at) - this.#x(this.#fork)) / KINK, 0, 1);
  }

  #set(at: number): void {
    this.#at = clamp(at, 0, this.#last);
    this.#paint();
    this.#listeners.onMove(this.#at, this.#branch);
  }

  /** The thumb slides: a region's stop has its name under it until a little after it stops. */
  #slide(): void {
    this.#slid = performance.now();
    clearTimeout(this.#hiding);
    this.#hiding = window.setTimeout(() => {
      this.#paint();
    }, LINGER + 30);
  }
  get #sliding(): boolean {
    return this.#dragging || performance.now() - this.#slid < LINGER;
  }

  #rest(): void {
    const stop = this.stop;
    const place = this.#stops[stop].branch === undefined ? stop : this.#last;
    if (Math.abs(this.#x(this.#at) - this.#x(place)) < SNAP) this.go(stop);
    else this.#listeners.onSettle(stop);
  }

  #step(by: number): void {
    cancelAnimationFrame(this.#frame);
    this.#wanted = null;
    // rounded, so that steps reach a stop exactly
    this.#slide();
    this.#set(Math.round((this.#at + by) * 100) / 100);
    this.#listeners.onSettle(this.stop);
  }

  #drag(event: PointerEvent): void {
    this.#slide();
    const box = this.#svg.getBoundingClientRect();
    const share = clamp((event.clientX - box.left - PAD) / (this.#width - 2 * PAD), 0, 1);
    const next = this.#places.findIndex((place) => place >= share);
    const first = clamp(next - 1, 0, this.#places.length - 2);
    const to = first + (share - this.#places[first]) / (this.#places[first + 1] - this.#places[first]);
    // past the fork the pointer's height chooses the branch
    const off = event.clientY - box.top - (LINE + DROP / 2);
    const branch =
      to <= this.#fork || Math.abs(off) < DEAD_ZONE ? this.#branch : off > 0 ? this.#ends.length - 1 : 0;
    if (this.#wanted !== null) {
      // already crossing: it goes on to where the pointer now is
      this.#wanted = to;
      return;
    }
    if (branch === this.#branch || this.#at <= this.#fork) {
      this.#branch = branch;
      this.#set(to);
      return;
    }
    this.#across(branch, to);
  }

  /** Dragged to the other branch: the thumb runs back to the fork and out to the pointer, then follows it. */
  #across(branch: number, to: number): void {
    if (glideTime() === 0) {
      this.#branch = branch;
      this.#set(to);
      return;
    }
    this.#wanted = to;
    let before = performance.now();
    let back = true;
    const frame = (now: number): void => {
      const wanted = this.#wanted;
      if (wanted === null) return;
      // a branch's length in a glide
      const far = ((now - before) / GLIDE) * (this.#last - this.#fork);
      before = now;
      this.#slide();
      if (back) {
        this.#set(Math.max(this.#fork, this.#at - far));
        if (this.#at <= this.#fork) {
          this.#branch = branch;
          back = false;
        }
      } else {
        const next = this.#at + clamp(wanted - this.#at, -far, far);
        this.#set(next);
        if (Math.abs(wanted - next) < 1e-6) {
          this.#wanted = null;
          if (!this.#dragging) this.#rest();
          return;
        }
      }
      this.#frame = requestAnimationFrame(frame);
    };
    this.#frame = requestAnimationFrame(frame);
  }

  /**
   * Where a region of the stops from `first` to `last` reaches along the line: from where the thumb
   * comes to be nearest the first to where it is no longer nearest the last, a little short of either.
   */
  #reach(first: number, last: number): [number, number] {
    const from = first === 0 ? 0 : first - 1 + (this.#turns[first - 1] ?? 0.5);
    const to = last >= this.#trunk - 1 ? last : last + (this.#turns[last] ?? 0.5);
    return [this.#x(from) + (first === 0 ? 0 : INSET), this.#x(to) - (to === last ? 0 : INSET)];
  }

  /** Build the line, its stops and their names, as wide as the element. */
  #build(): void {
    const svg = this.#svg;
    this.#width = svg.clientWidth;
    svg.replaceChildren();
    if (this.#width <= 2 * PAD) return;
    const [fork, last] = [this.#x(Math.min(this.#fork, this.#last)), this.#x(this.#last)];
    // each named group's name over its stops, bracketed where it has more than one, unless it is a
    // single stop of that name (a single stop's other name stands centred over it); cut short where
    // it would reach the next group's. A region's is over where the thumb is nearest its stops; the
    // last group's, over the branches too.
    let first = 0;
    for (let i = 0; i < this.#trunk; i++) {
      const stop = this.#stops[i];
      if (i + 1 < this.#trunk && this.#stops[i + 1].group === stop.group) continue;
      const region = stop.region === true && stop.group !== '';
      const [xa, xb] = region
        ? this.#reach(first, i)
        : [this.#x(first), i === this.#trunk - 1 ? last : this.#x(i)];
      const next = (i + 1 < this.#trunk ? this.#x(i + 1) : this.#width) - xa - APART;
      const alone = i === first && first > 0 && !region;
      const room = region ? xb - xa : alone ? 2 * Math.min(xa - this.#x(i - 1) - APART, next) : next;
      if ((i > first || region) && stop.group !== '')
        make('path', svg, { class: 'bracket', d: `M${xa} ${BRACKET + 4}V${BRACKET}H${xb}V${BRACKET + 4}` });
      if ((i > first || region || stop.group !== stop.label) && stop.group !== '') {
        const name = make('text', svg, {
          class: region ? 'group region' : 'group',
          x: first === 0 && !region ? xa - NAME_GAP : xa,
          y: BRACKET - 5,
          ...(alone && { 'text-anchor': 'middle' }),
        });
        name.textContent = stop.group;
        for (let cut = stop.group.length - 1; cut > 0 && name.getComputedTextLength() > room; cut--)
          name.textContent = `${stop.group.slice(0, cut).trimEnd()}…`;
        const to = first;
        if (region)
          name.addEventListener('pointerdown', (event) => {
            event.stopPropagation();
            svg.focus({ preventScroll: true });
            this.go(to);
          });
      }
      first = i + 1;
    }
    this.#rails = [make('path', svg, { class: 'rail', d: `M${this.#x(0)} ${LINE}H${fork}` })];
    this.#ends.forEach((_, branch) => {
      const d =
        branch === 0 ? `M${fork} ${LINE}H${last}` : `M${fork} ${LINE}L${fork + KINK} ${LINE + DROP}H${last}`;
      this.#rails.push(make('path', svg, { class: 'rail', d }));
    });
    this.#fill = make('path', svg, { class: 'fill' });
    this.#marks = this.#stops.map((stop, i) => {
      const end = stop.branch !== undefined;
      const x = end ? last : this.#x(i);
      const y = end && stop.branch !== 0 ? LINE + DROP : LINE;
      // a branch's end is told by its branch, which the page may colour
      // a place in a region has none
      const tick = make('circle', svg, {
        class: end ? `tick end-${stop.branch ?? 0}` : 'tick',
        cx: x,
        cy: y,
        r: TICK,
        ...(stop.region === true && { display: 'none' }),
      });
      // a branch's end has its name on its own side; the fork's ends at the fork, clear of the kink
      const side = i === 0 ? 'start' : end || i === this.#fork || i === this.#trunk - 1 ? 'end' : 'middle';
      const name = make('text', svg, {
        class: 'stop',
        x: side === 'start' ? x - NAME_GAP : side === 'end' ? x + NAME_GAP : x,
        y: !end ? NAMES : stop.branch === 0 ? LINE - 10 : LINE + DROP + 19,
        'text-anchor': side,
      });
      name.textContent = stop.label;
      name.addEventListener('pointerdown', (event) => {
        event.stopPropagation();
        svg.focus({ preventScroll: true });
        this.go(i);
      });
      // measured in the style of the thumb's stop, its widest
      name.classList.add('on');
      const wide = name.getComputedTextLength();
      name.classList.remove('on');
      const from = side === 'start' ? x - NAME_GAP : side === 'end' ? x + NAME_GAP - wide : x - wide / 2;
      return { stop: i, tick, name, wide, from };
    });
    // a name that would touch the next one moves left, as far as it still stands over its stop; a
    // region's, which stand alone under the thumb, stay where they are
    for (let i = this.#trunk - 2; i > 0; i--) {
      const [mark, next] = [this.#marks[i], this.#marks[i + 1]];
      if (this.#stops[i].region === true || this.#stops[i + 1].region === true) continue;
      const short = mark.from + mark.wide + NEAR - next.from;
      if (short <= 0) continue;
      const aside = Math.min(short + 0.5, mark.wide / 2 - 8);
      mark.from -= aside;
      mark.name.setAttribute('x', String(this.#x(i) - aside));
    }
    this.#thumb = make('circle', svg, { class: 'thumb', r: THUMB });
    const group = make('g', svg, { class: 'note' });
    this.#bubble = {
      group,
      shape: make('path', group),
      word: make('text', group, { 'text-anchor': 'middle' }),
      wide: 0,
    };
    this.#word();
    this.#paint();
  }

  /** The bubble's word, measured; hidden where there is none. */
  #word(): void {
    const bubble = this.#bubble;
    if (!bubble) return;
    // measured once shown: hidden, it has no length
    bubble.group.style.display = this.#note === null ? 'none' : '';
    bubble.word.textContent = this.#note ?? '';
    bubble.wide = this.#note === null ? 0 : bubble.word.getComputedTextLength();
  }

  /** The bubble over the thumb, its point at it, as wide as its word and kept within the line's ends. */
  #placeNote(): void {
    const bubble = this.#bubble;
    if (!bubble || this.#note === null) return;
    const [x, y] = [this.#x(this.#at), this.#y(this.#at, this.#branch)];
    const wide = Math.min(bubble.wide + 2 * BUBBLE_PAD, this.#width);
    const left = clamp(x - wide / 2, 0, this.#width - wide);
    const right = left + wide;
    const tip = y - THUMB - OVER;
    const bottom = tip - POINT_HIGH;
    const top = bottom - BUBBLE;
    // the point clear of the corners
    const at = clamp(x, left + ROUND + POINT, right - ROUND - POINT);
    const corner = (to: string): string => `A${ROUND} ${ROUND} 0 0 1 ${to}`;
    bubble.shape.setAttribute(
      'd',
      `M${left + ROUND} ${top}H${right - ROUND}${corner(`${right} ${top + ROUND}`)}V${bottom - ROUND}` +
        `${corner(`${right - ROUND} ${bottom}`)}H${at + POINT}L${at} ${tip}L${at - POINT} ${bottom}` +
        `H${left + ROUND}${corner(`${left} ${bottom - ROUND}`)}V${top + ROUND}${corner(`${left + ROUND} ${top}`)}Z`,
    );
    bubble.word.setAttribute('x', String((left + right) / 2));
    bubble.word.setAttribute('y', String(bottom - 4));
  }

  #paint(): void {
    if (!this.#fill || !this.#thumb) return;
    const [x, y] = [this.#x(this.#at), this.#y(this.#at, this.#branch)];
    const near = this.stop;
    const fork = this.#x(Math.min(this.#fork, this.#last));
    const past = this.#at > this.#fork;
    const out = !past ? '' : y === LINE ? `H${x}` : `L${Math.min(x, fork + KINK)} ${y}H${x}`;
    this.#fill.setAttribute('d', `M${this.#x(0)} ${LINE}H${past ? fork : x}${out}`);
    this.#thumb.setAttribute('cx', String(x));
    this.#thumb.setAttribute('cy', String(y));
    this.#placeNote();
    this.#rails.forEach((rail, k) => {
      rail.classList.toggle('off', k > 0 && k - 1 !== this.#branch);
    });
    // the names in the line that have room: the nearest stop's first, then the ends', then outwards;
    // of a region's, only the nearest's, and only while the thumb slides
    const taken: (readonly [number, number])[] = [];
    const sliding = this.#sliding;
    const line = this.#marks.filter(
      ({ stop }) => stop < this.#trunk && (this.#stops[stop].region !== true || (stop === near && sliding)),
    );
    const rank = (i: number): number =>
      i === near ? -2 : i === 0 || i === this.#trunk - 1 ? -1 : Math.abs(i - Math.min(near, this.#trunk));
    const shown = new Set<number>();
    for (const { stop, wide, from } of [...line].sort((a, b) => rank(a.stop) - rank(b.stop))) {
      if (taken.some(([a, b]) => from < b + NEAR && from + wide > a - NEAR)) continue;
      taken.push([from, from + wide]);
      shown.add(stop);
    }
    for (const { stop, tick, name } of this.#marks) {
      const branch = this.#stops[stop].branch;
      const passed =
        branch === undefined
          ? stop <= this.#at + 1e-6
          : this.#ends[this.#branch] === stop && this.#at >= this.#last - 1e-6;
      tick.classList.toggle('passed', passed);
      tick.classList.toggle('off', branch !== undefined && this.#ends[this.#branch] !== stop);
      name.classList.toggle('on', stop === near);
      name.style.display = branch !== undefined || shown.has(stop) ? '' : 'none';
    }
    const stop = this.#stops[near];
    const place = this.#nearest(this.#at);
    const other = this.#at > place ? place + 1 : Math.max(0, place - 1);
    const beside = this.#stops.at(other > this.#fork ? this.#ends[this.#branch] : other);
    this.#svg.setAttribute('aria-valuenow', String(Math.round(this.#at * 100) / 100));
    this.#svg.setAttribute(
      'aria-valuetext',
      this.#listeners.say?.(this.#at, this.#branch) ??
        (Math.abs(this.#at - place) < 0.005 || !beside
          ? stop.group === ''
            ? stop.label
            : `${stop.label} (${stop.group})`
          : `${stop.label}, towards ${beside.label}`),
    );
  }
}

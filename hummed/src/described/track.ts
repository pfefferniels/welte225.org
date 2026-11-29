// The fader's track: a line with a stop for each row it is given, their groups named above it, a
// thumb to drag. It knows where its stops stand and what they are called, and nothing of what the
// page shows at them: it says where the thumb is as it moves, and where it has come to rest.
//
// Where the stops say so the track forks after its last stop in a line: the upper branch goes
// straight on, the lower leaves it by a short kink downwards, and each ends in a stop. The thumb
// is on one branch at a time. A stop's name sets the branch when clicked; dragged past the fork,
// the pointer's height chooses it; the arrow keys up and down choose it. Going from one branch to
// the other the thumb goes back through the fork: there is no way across.
//
// A stop's name is a place to click. With many stops the names crowd: the groups that have names
// are always named, the stop the thumb is nearest always, and the others as there is room for them, those
// nearest the thumb first.
import { clamp } from './geometry.ts';
import { ease, GLIDE } from './motion.ts';

export interface TrackStop {
  readonly label: string;
  readonly group: string;
  /** After the fork: the branch it ends, the upper 0. */
  readonly branch?: number;
}

export interface TrackListeners {
  /** The thumb is at a place, counted in stops along its way (0 the first), on a branch: in every frame while it moves. */
  onMove(at: number, branch: number): void;
  /** It has come to rest, nearest this stop. */
  onSettle(stop: number): void;
  /** What a place is, in words for assistive technology, where there is more to it than its stop: else null. */
  say?(at: number, branch: number): string | null;
}

const SVG = 'http://www.w3.org/2000/svg';
/** Room on either side of the line, the heights of the groups' brackets, the line and the names. */
const PAD = 12;
const BRACKET = 15;
const LINE = 30;
const NAMES = 49;
/** The lower branch: how far under the line it runs, and over how wide a kink it gets there. */
const DROP = 20;
const KINK = 14;
/**
 * Let go within this of a stop, the thumb goes to it; a group's name keeps this far from the next
 * group's, and the stops' names this far from one another at the least.
 */
const SNAP = 14;
const APART = 14;
const NEAR = 9;
/** How far the arrow keys take the thumb, in stops: a step, and with Shift a larger one. */
const STEP = 0.1;
const STRIDE = 0.5;
/** Dragged past the fork, the pointer chooses a branch from this far off the middle between the two. */
const DEAD = 3;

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
  /** The stops in a line, the last of them the fork where there are branches; and the stop each branch ends in. */
  readonly #trunk: number;
  readonly #ends: readonly number[];
  readonly #places: readonly number[];
  readonly #turns: readonly number[];
  readonly #listeners: TrackListeners;
  readonly #calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  #at = 0;
  #branch = 0;
  #width = 0;
  #frame = 0;
  #dragging = false;
  /** Where the pointer has the thumb go while it crosses from one branch to the other. */
  #wanted: number | null = null;
  #fill: SVGPathElement | null = null;
  #thumb: SVGCircleElement | null = null;
  #rails: SVGElement[] = [];
  #marks: {
    readonly stop: number;
    readonly tick: SVGCircleElement;
    readonly name: SVGTextElement;
    readonly wide: number;
    /** Where its name begins, as wide as it gets. */
    from: number;
  }[] = [];

  /**
   * `places` are where the stops stand along the line, from 0 to 1, ascending: those in a line,
   * and one for the ends of the branches, which stand one over the other. `turns` are, for each
   * way from a stop to the next, how far along it the thumb is nearer the next: half way where
   * none is given.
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
      // on its way through the fork, it comes to rest when it is there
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
  /** The stop it is nearest. */
  get stop(): number {
    const place = this.#nearest(this.#at);
    return place > this.#fork ? this.#ends[this.#branch] : place;
  }

  /** The place of the stop a place is nearest along the way taken, by where each way turns. */
  #nearest(at: number): number {
    const first = clamp(Math.floor(at), 0, Math.max(0, this.#last - 1));
    return clamp(at - first >= (this.#turns[first] ?? 0.5) ? first + 1 : first, 0, this.#last);
  }

  /** Go to a stop: gliding there, or at once (always at once for a reader who asks for less motion). */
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
   * Go to a place on a branch, by the way there is: straight along the way taken, or, to the
   * other branch from past the fork, back to the fork and out again.
   */
  #travel(to: number, branch: number, glide: boolean): void {
    cancelAnimationFrame(this.#frame);
    this.#wanted = null;
    const across = branch !== this.#branch && this.#at > this.#fork;
    const legs = across ? [this.#fork, to] : [to];
    if (!across) this.#branch = branch;
    if (!glide || this.#calm.matches) {
      this.#branch = branch;
      this.#set(to);
      this.#listeners.onSettle(this.stop);
      return;
    }
    const leg = (k: number): void => {
      const [from, end] = [this.#at, legs[k]];
      const far = Math.abs(this.#place(end) - this.#place(from));
      const start = performance.now();
      const lasts = far === 0 ? 0 : GLIDE + 520 * far;
      const frame = (now: number): void => {
        const t = lasts === 0 ? 1 : Math.min(1, (now - start) / lasts);
        this.#set(from + (end - from) * ease(t));
        if (t < 1) this.#frame = requestAnimationFrame(frame);
        else if (k + 1 < legs.length) {
          // at the fork: the other branch is taken from here on
          this.#branch = branch;
          leg(k + 1);
        } else this.#listeners.onSettle(this.stop);
      };
      this.#frame = requestAnimationFrame(frame);
    };
    // the branch taken is known at once, though the thumb has yet to move
    this.#set(this.#at);
    leg(0);
  }

  /** Where a place counted in stops is along the line, from 0 to 1: straight from one stop to the next. */
  #place(at: number): number {
    const first = clamp(Math.floor(at), 0, this.#places.length - 2);
    return this.#places[first] + (at - first) * (this.#places[first + 1] - this.#places[first]);
  }
  #x(at: number): number {
    return PAD + this.#place(at) * (this.#width - 2 * PAD);
  }
  /** How far under the line a branch runs at a place: the lower one, past its kink. */
  #y(at: number, branch: number): number {
    if (branch === 0 || at <= this.#fork) return LINE;
    return LINE + DROP * clamp((this.#x(at) - this.#x(this.#fork)) / KINK, 0, 1);
  }

  #set(at: number): void {
    this.#at = clamp(at, 0, this.#last);
    this.#paint();
    this.#listeners.onMove(this.#at, this.#branch);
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
    // by tenths of the way: a stop is reached exactly
    this.#set(Math.round((this.#at + by) * 100) / 100);
    this.#listeners.onSettle(this.stop);
  }

  #drag(event: PointerEvent): void {
    const box = this.#svg.getBoundingClientRect();
    const share = clamp((event.clientX - box.left - PAD) / (this.#width - 2 * PAD), 0, 1);
    const next = this.#places.findIndex((place) => place >= share);
    const first = clamp(next - 1, 0, this.#places.length - 2);
    const to = first + (share - this.#places[first]) / (this.#places[first + 1] - this.#places[first]);
    // past the fork the pointer's height chooses the branch: above or below the middle between the two
    const off = event.clientY - box.top - (LINE + DROP / 2);
    const branch =
      to <= this.#fork || Math.abs(off) < DEAD ? this.#branch : off > 0 ? this.#ends.length - 1 : 0;
    if (this.#wanted !== null) {
      // on its way through the fork already: it goes on to where the pointer now is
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

  /**
   * Dragged to the other branch: the thumb goes back to the fork and out again to where the
   * pointer is by then, quickly, and from there follows it as before.
   */
  #across(branch: number, to: number): void {
    if (this.#calm.matches) {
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

  /** The line, its stops and their names, as wide as there is room. */
  #build(): void {
    const svg = this.#svg;
    this.#width = svg.clientWidth;
    svg.replaceChildren();
    if (this.#width <= 2 * PAD) return;
    const [fork, last] = [this.#x(Math.min(this.#fork, this.#last)), this.#x(this.#last)];
    // each group's name over its stops in the line, with a bracket where it has more than one; a
    // group of one stop that is called as the stop is has its name there, and one without a name
    // neither. A name that has not the room up to the next group's is cut short. The branches'
    // ends are named each by itself.
    let first = 0;
    for (let i = 0; i < this.#trunk; i++) {
      const stop = this.#stops[i];
      if (i + 1 < this.#trunk && this.#stops[i + 1].group === stop.group) continue;
      const [xa, xb] = [this.#x(first), this.#x(i)];
      const room = (i + 1 < this.#trunk ? this.#x(i + 1) : this.#width) - xa - APART;
      if (i > first && stop.group !== '')
        make('path', svg, { class: 'bracket', d: `M${xa} ${BRACKET + 4}V${BRACKET}H${xb}V${BRACKET + 4}` });
      if ((i > first || stop.group !== stop.label) && stop.group !== '') {
        const name = make('text', svg, { class: 'group', x: first === 0 ? xa - 4 : xa, y: BRACKET - 5 });
        name.textContent = stop.group;
        for (let cut = stop.group.length - 1; cut > 0 && name.getComputedTextLength() > room; cut--)
          name.textContent = `${stop.group.slice(0, cut).trimEnd()}…`;
      }
      first = i + 1;
    }
    // the rails: the line to the fork, the upper branch straight on, the lower by its kink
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
      const tick = make('circle', svg, { class: 'tick', cx: x, cy: y, r: 3.2 });
      // a branch's end has its name on its own side of the track; the fork's name ends at the
      // fork, clear of the kink
      const side = i === 0 ? 'start' : end || i === this.#fork || i === this.#trunk - 1 ? 'end' : 'middle';
      const name = make('text', svg, {
        class: 'stop',
        x: side === 'start' ? x - 4 : side === 'end' ? x + 4 : x,
        y: !end ? NAMES : stop.branch === 0 ? LINE - 10 : LINE + DROP + 19,
        'text-anchor': side,
      });
      name.textContent = stop.label;
      name.addEventListener('pointerdown', (event) => {
        event.stopPropagation();
        svg.focus({ preventScroll: true });
        this.go(i);
      });
      // measured as the name of the stop the thumb is at, which is the widest it gets
      name.classList.add('on');
      const wide = name.getComputedTextLength();
      name.classList.remove('on');
      const from = side === 'start' ? x - 4 : side === 'end' ? x + 4 - wide : x - wide / 2;
      return { stop: i, tick, name, wide, from };
    });
    // a name in the line's middle that would touch the next one stands a little to the left of
    // its stop, as far as it still stands over it
    for (let i = this.#trunk - 2; i > 0; i--) {
      const [mark, next] = [this.#marks[i], this.#marks[i + 1]];
      const short = mark.from + mark.wide + NEAR - next.from;
      if (short <= 0) continue;
      const aside = Math.min(short + 0.5, mark.wide / 2 - 8);
      mark.from -= aside;
      mark.name.setAttribute('x', String(this.#x(i) - aside));
    }
    this.#thumb = make('circle', svg, { class: 'thumb', r: 7.5 });
    this.#paint();
  }

  #paint(): void {
    if (!this.#fill || !this.#thumb) return;
    const [x, y] = [this.#x(this.#at), this.#y(this.#at, this.#branch)];
    const near = this.stop;
    const fork = this.#x(Math.min(this.#fork, this.#last));
    // filled as far as the thumb has come, along the way it took
    const past = this.#at > this.#fork;
    const out = !past ? '' : y === LINE ? `H${x}` : `L${Math.min(x, fork + KINK)} ${y}H${x}`;
    this.#fill.setAttribute('d', `M${this.#x(0)} ${LINE}H${past ? fork : x}${out}`);
    this.#thumb.setAttribute('cx', String(x));
    this.#thumb.setAttribute('cy', String(y));
    this.#rails.forEach((rail, k) => {
      rail.classList.toggle('off', k > 0 && k - 1 !== this.#branch);
    });
    // the names in the line that have room: the one the thumb is nearest first, then the two
    // ends, then the others outwards from the thumb
    const taken: (readonly [number, number])[] = [];
    const line = this.#marks.filter(({ stop }) => stop < this.#trunk);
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

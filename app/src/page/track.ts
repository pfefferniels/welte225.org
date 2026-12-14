// The fader's track, an SVG slider: a line with a tick for each stop given, their groups named
// above it, and a thumb to drag. It knows where its stops stand and what they are called, not what
// the page shows at them; it reports where the thumb is as it moves, and where it comes to rest.
//
// Only the groups are named on the line, each over a bracket where it has more than one stop (a name
// longer than its bracket runs on, and the next one moves aside), and a click on a name goes to its
// first stop; a group of one stop is named over its tick, and so is a stop that is to be named in its
// group, over where it stands, a click on its name going to it. A group can be a region rather than
// a row of stops: its bracket is as long as the stretch where the thumb is nearest one of its stops,
// and they have no tick. Under the thumb a word the page gives can stand in a bubble that points at it,
// and goes with it: the stops are named there, if at all.
import { clamp } from './geometry.ts';
import { ease, GLIDE, glideTime } from './motion.ts';

export interface TrackStop {
  readonly label: string;
  readonly group: string;
  /** Whether its group is a region, and it a place in it rather than a stop to be seen. */
  readonly region?: boolean;
  /** Whether it is named over where it stands, within its group's bracket. */
  readonly named?: boolean;
}

export interface TrackListeners {
  /** The thumb is at a place, counted in stops along the line: in every frame while it moves. */
  onMove(at: number): void;
  /** It has come to rest, nearest this stop. */
  onSettle(stop: number): void;
  /** The place in words for assistive technology, where there is more to it than its stop; else null. */
  say?(at: number): string | null;
}

const SVG = 'http://www.w3.org/2000/svg';
/**
 * Room on either side of the line; the heights of the groups' brackets and of the line, close under
 * them: the bubble stands under the thumb.
 */
const PAD = 12;
const BRACKET = 15;
const LINE = 30;
/** Let go within this of a stop, the thumb snaps to it; the least room between groups' names. */
const SNAP = 14;
const APART = 14;
/** How far the arrow keys move the thumb, in stops; with Shift, the stride. */
const STEP = 0.1;
const STRIDE = 0.5;
/** A glide takes `GLIDE` and, in proportion, this long more for the whole length of the track. */
const GLIDE_PER_TRACK = 520;
/** The radii of a stop's tick and of the thumb. */
const TICK = 3.2;
const THUMB = 7.5;
/** How far a region's bracket keeps from where the next one's begins. */
const INSET = 3;
/**
 * The bubble under the thumb: its height, the room on either side of its word, the radius of its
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
  readonly #places: readonly number[];
  readonly #turns: readonly number[];
  readonly #listeners: TrackListeners;
  #at = 0;
  #width = 0;
  #frame = 0;
  #dragging = false;
  #fill: SVGPathElement | null = null;
  #thumb: SVGCircleElement | null = null;
  /** The word under the thumb, if any, and its bubble: its shape, its text and how wide that is. */
  #note: string | null = null;
  #bubble: {
    readonly group: SVGGElement;
    readonly shape: SVGPathElement;
    readonly word: SVGTextElement;
    wide: number;
  } | null = null;
  #ticks: { readonly stop: number; readonly tick: SVGCircleElement }[] = [];

  /**
   * `places` are where the stops stand along the line, from 0 to 1. `turns` are, for each way between
   * two stops, how far along it the thumb is nearer the next (half way where none is given).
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
      this.#rest();
    };
    svg.addEventListener('pointerup', release);
    svg.addEventListener('pointercancel', release);
    svg.addEventListener('keydown', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const by = event.shiftKey ? STRIDE : STEP;
      const near = this.stop;
      if (event.key === 'ArrowRight') this.#step(by);
      else if (event.key === 'ArrowLeft') this.#step(-by);
      else if (event.key === 'PageUp' || event.key === ']') this.#to(this.#at < near ? near : near + 1);
      else if (event.key === 'PageDown' || event.key === '[') this.#to(this.#at > near ? near : near - 1);
      else if (event.key === 'Home') this.#to(0);
      else if (event.key === 'End') this.#to(this.#last);
      else return;
      event.preventDefault();
    });
  }

  /** The last stop's place. */
  get #last(): number {
    return this.#stops.length - 1;
  }

  /** Where the thumb is, in stops along the line. */
  get at(): number {
    return this.#at;
  }
  /** A word to stand under the thumb, in a bubble that points up at it; null for none. */
  set note(word: string | null) {
    if (word === this.#note) return;
    this.#note = word;
    this.#word();
    this.#placeNote();
  }

  /** The stop it is nearest. */
  get stop(): number {
    const at = this.#at;
    const first = clamp(Math.floor(at), 0, Math.max(0, this.#last - 1));
    return clamp(at - first >= (this.#turns[first] ?? 0.5) ? first + 1 : first, 0, this.#last);
  }

  /** Go to a stop: gliding, or at once (always at once where less motion is asked for). */
  go(stop: number, glide = true): void {
    this.#travel(clamp(Math.round(stop), 0, this.#last), glide);
  }

  /** Go to a place along the line, gliding. */
  #to(place: number): void {
    this.#travel(clamp(place, 0, this.#last), true);
  }

  #travel(to: number, glide: boolean): void {
    cancelAnimationFrame(this.#frame);
    if (!glide || glideTime() === 0) {
      this.#set(to);
      this.#listeners.onSettle(this.stop);
      return;
    }
    const from = this.#at;
    const far = Math.abs(this.#place(to) - this.#place(from));
    const start = performance.now();
    const lasts = far === 0 ? 0 : GLIDE + GLIDE_PER_TRACK * far;
    const frame = (now: number): void => {
      const t = lasts === 0 ? 1 : Math.min(1, (now - start) / lasts);
      this.#set(from + (to - from) * ease(t));
      if (t < 1) this.#frame = requestAnimationFrame(frame);
      else this.#listeners.onSettle(this.stop);
    };
    this.#frame = requestAnimationFrame(frame);
  }

  /** Where a place counted in stops is along the line, from 0 to 1. */
  #place(at: number): number {
    const first = clamp(Math.floor(at), 0, this.#places.length - 2);
    return this.#places[first] + (at - first) * (this.#places[first + 1] - this.#places[first]);
  }
  #x(at: number): number {
    return PAD + this.#place(at) * (this.#width - 2 * PAD);
  }

  #set(at: number): void {
    this.#at = clamp(at, 0, this.#last);
    this.#paint();
    this.#listeners.onMove(this.#at);
  }

  #rest(): void {
    const stop = this.stop;
    if (Math.abs(this.#x(this.#at) - this.#x(stop)) < SNAP) this.go(stop);
    else this.#listeners.onSettle(stop);
  }

  #step(by: number): void {
    cancelAnimationFrame(this.#frame);
    // rounded, so that steps reach a stop exactly
    this.#set(Math.round((this.#at + by) * 100) / 100);
    this.#listeners.onSettle(this.stop);
  }

  #drag(event: PointerEvent): void {
    const box = this.#svg.getBoundingClientRect();
    const share = clamp((event.clientX - box.left - PAD) / (this.#width - 2 * PAD), 0, 1);
    const next = this.#places.findIndex((place) => place >= share);
    const first = clamp(next - 1, 0, this.#places.length - 2);
    this.#set(first + (share - this.#places[first]) / (this.#places[first + 1] - this.#places[first]));
  }

  /**
   * Where a region of the stops from `first` to `last` reaches along the line: from where the thumb
   * comes to be nearest the first to where it is no longer nearest the last, a little short of either.
   */
  #reach(first: number, last: number): [number, number] {
    const from = first === 0 ? 0 : first - 1 + (this.#turns[first - 1] ?? 0.5);
    const to = last >= this.#last ? last : last + (this.#turns[last] ?? 0.5);
    return [this.#x(from) + (first === 0 ? 0 : INSET), this.#x(to) - (to === last ? 0 : INSET)];
  }

  /** Build the line, its ticks and the groups' names, as wide as the element. */
  #build(): void {
    const svg = this.#svg;
    this.#width = svg.clientWidth;
    svg.replaceChildren();
    if (this.#width <= 2 * PAD) return;
    // each named group over its stops: a bracket where it has more than one or is a region (a region's
    // over where the thumb is nearest its stops), and its name where the bracket begins, a click on it
    // going to its first stop
    const groups: {
      readonly label: string;
      readonly name: SVGTextElement;
      readonly wide: number;
      /** Where its name begins, and where it is to end at the latest. */
      readonly xa: number;
      readonly xb: number;
    }[] = [];
    let first = 0;
    for (let i = 0; i < this.#stops.length; i++) {
      const stop = this.#stops[i];
      if (i < this.#last && this.#stops[i + 1].group === stop.group) continue;
      const from = first;
      first = i + 1;
      if (stop.group === '') continue;
      const region = stop.region === true;
      const lastGroup = i === this.#last;
      const [xa, xb] = region ? this.#reach(from, i) : [this.#x(from), this.#x(i)];
      if (i > from || region)
        make('path', svg, { class: 'bracket', d: `M${xa} ${BRACKET + 4}V${BRACKET}H${xb}V${BRACKET + 4}` });
      const name = make('text', svg, { class: 'group', y: BRACKET - 5 });
      name.textContent = stop.group;
      name.addEventListener('pointerdown', (event) => {
        event.stopPropagation();
        svg.focus({ preventScroll: true });
        this.go(from);
      });
      const wide = name.getComputedTextLength();
      // a group of one stop is named over its tick, within the track
      const alone = i === from && !region;
      const at = alone ? clamp(xa - wide / 2, 0, this.#width - wide) : xa;
      groups.push({
        label: stop.group,
        name,
        wide,
        xa: at,
        xb: lastGroup ? this.#width : alone ? at + wide : xb,
      });
      // the stops of it named over their ticks, after its name
      for (let k = alone ? i + 1 : from; k <= i; k++) {
        if (this.#stops[k].named !== true) continue;
        const own = make('text', svg, { class: 'group', y: BRACKET - 5 });
        own.textContent = this.#stops[k].label;
        own.addEventListener('pointerdown', (event) => {
          event.stopPropagation();
          svg.focus({ preventScroll: true });
          this.go(k);
        });
        const its = own.getComputedTextLength();
        const x = clamp(this.#x(k) - its / 2, 0, this.#width - its);
        groups.push({
          label: this.#stops[k].label,
          name: own,
          wide: its,
          xa: x,
          xb: k === this.#last ? this.#width : x + its,
        });
      }
    }
    // a name longer than its bracket runs on over the next group's, whose name then begins after it, as
    // far on as it still ends over its own bracket; a name is cut short where there is no more room
    let end = -Infinity;
    groups.forEach(({ label, name, xa }, k) => {
      const next = groups.at(k + 1);
      const x = Math.max(xa, end + APART);
      const room = (next ? Math.max(next.xa, next.xb - next.wide) - APART : this.#width) - x;
      name.setAttribute('x', String(x));
      for (let cut = label.length - 1; cut > 0 && name.getComputedTextLength() > room; cut--)
        name.textContent = `${label.slice(0, cut).trimEnd()}…`;
      end = x + name.getComputedTextLength();
    });
    make('path', svg, { class: 'rail', d: `M${this.#x(0)} ${LINE}H${this.#x(this.#last)}` });
    this.#fill = make('path', svg, { class: 'fill' });
    // a place in a region has no tick
    this.#ticks = this.#stops.map((stop, i) => ({
      stop: i,
      tick: make('circle', svg, {
        class: 'tick',
        cx: this.#x(i),
        cy: LINE,
        r: TICK,
        ...(stop.region === true && { display: 'none' }),
      }),
    }));
    this.#thumb = make('circle', svg, { class: 'thumb', r: THUMB, cy: LINE });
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

  /** The bubble's word, measured, and cut short where it is wider than the track; hidden where there is none. */
  #word(): void {
    const bubble = this.#bubble;
    if (!bubble) return;
    const note = this.#note ?? '';
    // measured once shown: hidden, it has no length
    bubble.group.style.display = this.#note === null ? 'none' : '';
    bubble.word.textContent = note;
    const room = this.#width - 2 * BUBBLE_PAD;
    for (let cut = note.length - 1; cut > 0 && bubble.word.getComputedTextLength() > room; cut--)
      bubble.word.textContent = `${note.slice(0, cut).trimEnd()}…`;
    bubble.wide = this.#note === null ? 0 : bubble.word.getComputedTextLength();
  }

  /** The bubble under the thumb, its point at it, as wide as its word and kept within the line's ends. */
  #placeNote(): void {
    const bubble = this.#bubble;
    if (!bubble || this.#note === null) return;
    const x = this.#x(this.#at);
    const wide = Math.min(bubble.wide + 2 * BUBBLE_PAD, this.#width);
    const left = clamp(x - wide / 2, 0, this.#width - wide);
    const right = left + wide;
    const tip = LINE + THUMB + OVER;
    const top = tip + POINT_HIGH;
    const bottom = top + BUBBLE;
    // the point clear of the corners
    const at = clamp(x, left + ROUND + POINT, right - ROUND - POINT);
    const corner = (to: string): string => `A${ROUND} ${ROUND} 0 0 1 ${to}`;
    bubble.shape.setAttribute(
      'd',
      `M${left + ROUND} ${top}H${at - POINT}L${at} ${tip}L${at + POINT} ${top}H${right - ROUND}` +
        `${corner(`${right} ${top + ROUND}`)}V${bottom - ROUND}${corner(`${right - ROUND} ${bottom}`)}` +
        `H${left + ROUND}${corner(`${left} ${bottom - ROUND}`)}V${top + ROUND}${corner(`${left + ROUND} ${top}`)}Z`,
    );
    bubble.word.setAttribute('x', String((left + right) / 2));
    bubble.word.setAttribute('y', String(bottom - 4));
  }

  #paint(): void {
    if (!this.#fill || !this.#thumb) return;
    const x = this.#x(this.#at);
    this.#fill.setAttribute('d', `M${this.#x(0)} ${LINE}H${x}`);
    this.#thumb.setAttribute('cx', String(x));
    this.#placeNote();
    for (const { stop, tick } of this.#ticks) tick.classList.toggle('passed', stop <= this.#at + 1e-6);
    const place = this.stop;
    const stop = this.#stops[place];
    const other = this.#at > place ? place + 1 : Math.max(0, place - 1);
    const beside = this.#stops.at(other);
    this.#svg.setAttribute('aria-valuenow', String(Math.round(this.#at * 100) / 100));
    this.#svg.setAttribute(
      'aria-valuetext',
      this.#listeners.say?.(this.#at) ??
        (Math.abs(this.#at - place) < 0.005 || !beside
          ? stop.group === '' || stop.group === stop.label
            ? stop.label
            : `${stop.label} (${stop.group})`
          : `${stop.label}, towards ${beside.label}`),
    );
  }
}

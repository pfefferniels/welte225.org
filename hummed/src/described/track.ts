// The fader's track: a line with a stop for each row it is given, their groups named above it, a
// thumb to drag. It knows where its stops stand and what they are called, and nothing of what the
// page shows at them: it says where the thumb is as it moves, and where it has come to rest.
//
// A stop's name is a place to click. With many stops the names crowd: the groups are always
// named, the stop the thumb is nearest always, and the others as there is room for them, those
// nearest the thumb first.
import { clamp } from './geometry.ts';
import { ease, GLIDE } from './motion.ts';

export interface TrackStop {
  readonly label: string;
  readonly group: string;
}

export interface TrackListeners {
  /** The thumb is at a place, counted in stops (0 the first): in every frame while it moves. */
  onMove(at: number): void;
  /** It has come to rest, nearest this stop. */
  onSettle(stop: number): void;
}

const SVG = 'http://www.w3.org/2000/svg';
/** Room on either side of the line, the heights of the groups' brackets, the line and the names. */
const PAD = 12;
const BRACKET = 15;
const LINE = 30;
const NAMES = 49;
/** Let go within this of a stop, the thumb goes to it; names stand this far apart at the least. */
const SNAP = 14;
const APART = 14;
/** How far the arrow keys take the thumb, in stops: a step, and with Shift a larger one. */
const STEP = 0.1;
const STRIDE = 0.5;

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
  readonly #listeners: TrackListeners;
  readonly #calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  #at = 0;
  #width = 0;
  #frame = 0;
  #dragging = false;
  #fill: SVGLineElement | null = null;
  #thumb: SVGCircleElement | null = null;
  #marks: { readonly tick: SVGCircleElement; readonly name: SVGTextElement; readonly wide: number }[] = [];

  /** `places` are where the stops stand along the line, from 0 to 1, ascending. */
  constructor(
    svg: SVGSVGElement,
    stops: readonly TrackStop[],
    places: readonly number[],
    listeners: TrackListeners,
  ) {
    this.#svg = svg;
    this.#stops = stops;
    this.#places = places;
    this.#listeners = listeners;
    svg.setAttribute('role', 'slider');
    svg.setAttribute('tabindex', '0');
    svg.setAttribute('aria-orientation', 'horizontal');
    svg.setAttribute('aria-valuemin', '0');
    svg.setAttribute('aria-valuemax', String(stops.length - 1));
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
      const stop = this.#nearest;
      if (Math.abs(this.#x(this.#at) - this.#x(stop)) < SNAP) this.go(stop);
      else this.#listeners.onSettle(stop);
    };
    svg.addEventListener('pointerup', release);
    svg.addEventListener('pointercancel', release);
    svg.addEventListener('keydown', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const stop = this.#nearest;
      const by = event.shiftKey ? STRIDE : STEP;
      if (event.key === 'ArrowRight' || event.key === 'ArrowUp') this.#step(by);
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') this.#step(-by);
      else if (event.key === 'PageUp' || event.key === ']') this.go(this.#at < stop ? stop : stop + 1);
      else if (event.key === 'PageDown' || event.key === '[') this.go(this.#at > stop ? stop : stop - 1);
      else if (event.key === 'Home') this.go(0);
      else if (event.key === 'End') this.go(stops.length - 1);
      else return;
      event.preventDefault();
    });
  }

  /** Where the thumb is, in stops. */
  get at(): number {
    return this.#at;
  }

  /** Go to a stop: gliding there, or at once (always at once for a reader who asks for less motion). */
  go(stop: number, glide = true): void {
    cancelAnimationFrame(this.#frame);
    const to = clamp(Math.round(stop), 0, this.#stops.length - 1);
    const from = this.#at;
    const far = Math.abs(this.#place(to) - this.#place(from));
    if (!glide || this.#calm.matches || far === 0) {
      this.#set(to);
      this.#listeners.onSettle(to);
      return;
    }
    const start = performance.now();
    const lasts = GLIDE + 520 * far;
    const frame = (now: number): void => {
      const t = Math.min(1, (now - start) / lasts);
      this.#set(from + (to - from) * ease(t));
      if (t < 1) this.#frame = requestAnimationFrame(frame);
      else this.#listeners.onSettle(to);
    };
    this.#frame = requestAnimationFrame(frame);
  }

  get #nearest(): number {
    return clamp(Math.round(this.#at), 0, this.#stops.length - 1);
  }

  /** Where a place counted in stops is along the line, from 0 to 1: straight from one stop to the next. */
  #place(at: number): number {
    const first = clamp(Math.floor(at), 0, this.#stops.length - 2);
    return this.#places[first] + (at - first) * (this.#places[first + 1] - this.#places[first]);
  }
  #x(at: number): number {
    return PAD + this.#place(at) * (this.#width - 2 * PAD);
  }

  #set(at: number): void {
    this.#at = clamp(at, 0, this.#stops.length - 1);
    this.#paint();
    this.#listeners.onMove(this.#at);
  }

  #step(by: number): void {
    cancelAnimationFrame(this.#frame);
    // by tenths of the way: a stop is reached exactly
    this.#set(Math.round((this.#at + by) * 100) / 100);
    this.#listeners.onSettle(this.#nearest);
  }

  #drag(event: PointerEvent): void {
    const share = clamp(
      (event.clientX - this.#svg.getBoundingClientRect().left - PAD) / (this.#width - 2 * PAD),
      0,
      1,
    );
    const next = this.#places.findIndex((place) => place >= share);
    const first = clamp(next - 1, 0, this.#stops.length - 2);
    this.#set(first + (share - this.#places[first]) / (this.#places[first + 1] - this.#places[first]));
  }

  /** The line, its stops and their names, as wide as there is room. */
  #build(): void {
    const svg = this.#svg;
    this.#width = svg.clientWidth;
    svg.replaceChildren();
    if (this.#width <= 2 * PAD) return;
    // each group's name over its stops, with a bracket where it has more than one; a group of one
    // stop that is called as the stop is has its name there. A name that has not the room up to
    // the next group's is cut short.
    let first = 0;
    this.#stops.forEach((stop, i) => {
      if (this.#stops.at(i + 1)?.group === stop.group) return;
      const [xa, xb] = [this.#x(first), this.#x(i)];
      const room = (i + 1 < this.#stops.length ? this.#x(i + 1) : this.#width) - xa - APART;
      if (i > first)
        make('path', svg, { class: 'bracket', d: `M${xa} ${BRACKET + 4}V${BRACKET}H${xb}V${BRACKET + 4}` });
      if (i > first || stop.group !== stop.label) {
        const name = make('text', svg, { class: 'group', x: first === 0 ? xa - 4 : xa, y: BRACKET - 5 });
        name.textContent = stop.group;
        for (let cut = stop.group.length - 1; cut > 0 && name.getComputedTextLength() > room; cut--)
          name.textContent = `${stop.group.slice(0, cut).trimEnd()}…`;
      }
      first = i + 1;
    });
    make('line', svg, {
      class: 'rail',
      x1: this.#x(0),
      x2: this.#x(this.#stops.length - 1),
      y1: LINE,
      y2: LINE,
    });
    this.#fill = make('line', svg, { class: 'fill', x1: this.#x(0), y1: LINE, y2: LINE });
    this.#marks = this.#stops.map((stop, i) => {
      const x = this.#x(i);
      const tick = make('circle', svg, { class: 'tick', cx: x, cy: LINE, r: 3.2 });
      const last = i === this.#stops.length - 1;
      const name = make('text', svg, {
        class: 'stop',
        x: i === 0 ? x - 4 : last ? x + 4 : x,
        y: NAMES,
        'text-anchor': i === 0 ? 'start' : last ? 'end' : 'middle',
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
      return { tick, name, wide };
    });
    this.#thumb = make('circle', svg, { class: 'thumb', cy: LINE, r: 7.5 });
    this.#paint();
  }

  #paint(): void {
    if (!this.#fill || !this.#thumb) return;
    const x = this.#x(this.#at);
    const near = this.#nearest;
    this.#fill.setAttribute('x2', String(x));
    this.#thumb.setAttribute('cx', String(x));
    // the names that have room: the one the thumb is nearest first, then the two ends, then the
    // others outwards from the thumb
    const taken: (readonly [number, number])[] = [];
    const last = this.#marks.length - 1;
    const rank = (i: number): number => (i === near ? -2 : i === 0 || i === last ? -1 : Math.abs(i - near));
    const order = this.#marks.map((_, i) => i).sort((a, b) => rank(a) - rank(b));
    const shown = new Set<number>();
    for (const i of order) {
      const { wide } = this.#marks[i];
      const at = this.#x(i);
      const from = i === 0 ? at - 4 : i === this.#marks.length - 1 ? at + 4 - wide : at - wide / 2;
      if (taken.some(([a, b]) => from < b + APART && from + wide > a - APART)) continue;
      taken.push([from, from + wide]);
      shown.add(i);
    }
    this.#marks.forEach(({ tick, name }, i) => {
      tick.classList.toggle('passed', i <= this.#at + 1e-6);
      name.classList.toggle('on', i === near);
      name.style.display = shown.has(i) ? '' : 'none';
    });
    const stop = this.#stops[near];
    const beside = this.#stops.at(this.#at > near ? near + 1 : Math.max(0, near - 1));
    this.#svg.setAttribute('aria-valuenow', String(Math.round(this.#at * 100) / 100));
    this.#svg.setAttribute(
      'aria-valuetext',
      Math.abs(this.#at - near) < 0.005 || !beside
        ? `${stop.label} (${stop.group})`
        : `${stop.label}, towards ${beside.label}`,
    );
  }
}

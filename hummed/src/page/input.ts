// The pointer and the keys on the roll. At the ideas the pointer points at an idea's words and a
// click chooses it; past them it points at a note, a hole or a correction's hull, which the roll
// brings out, and a correction pointed at is heard (on touch, a tap on a hull or a note in one). A
// click on a hole of a version, or on a note the takes read, opens it in Roll Desk; a click elsewhere
// leaves the line there. The arrow keys go from idea to idea, Space plays and pauses.
import type { Ms } from '../shared/units.ts';
import type { Described } from './assemble.ts';
import { WORDS_SHOWN } from './fader.ts';
import type { RollView } from './roll.ts';
import type { Marked } from './types.ts';
import type { Pointed } from './under.ts';

/**
 * Inside the passage of an idea that is lit, another's words take the pointer once it has rested on
 * them this long, this still.
 */
const REST: Ms = 300;
const STILL = 4;
/** A touch that moves this far scrolls the roll rather than clicking it. */
const TAP = 8;
/** How far a step of the wheel zooms, with Ctrl or Cmd. */
const WHEEL_ZOOM = 1.15;

/** What the roll's input does on the page. */
export interface RollHandlers {
  described(): Described | null;
  /** Choose an idea, or with null let go of the one chosen. */
  choose(marked: Marked | null): void;
  /** Point at an idea, or with null at none. */
  point(marked: Marked | null): void;
  /** Leave the line at a place, on the roll's clock. */
  leaveLine(ms: Ms): void;
  /** What the pointer is on past the ideas as it moves, or nothing: it has left that, or the roll. */
  over(on: Pointed | null): void;
  /** Whether a tap on it past the ideas points at it as the pointer does: a correction's hull, or a note in one. */
  tapped(on: Pointed): boolean;
  /** Where a click on it past the ideas opens, in a tab of its own: a hole or a note read, in Roll Desk; null for nowhere. */
  opens(on: Pointed): string | null;
  /** Escape: let go of what is pointed at past the ideas, or of the chosen idea. */
  escape(): void;
  toggle(): void;
}

export class RollInput {
  readonly #view: RollView;
  readonly #handlers: RollHandlers;
  readonly #roll: HTMLCanvasElement;
  #pressed: { readonly x: number; readonly y: number } | null = null;
  /** Another idea's words the pointer is on, inside a lit idea's passage, and what waits for it to rest. */
  #crossing: {
    readonly on: Marked;
    readonly x: number;
    readonly y: number;
    readonly timer: ReturnType<typeof setTimeout>;
  } | null = null;

  constructor(
    ui: {
      readonly roll: HTMLCanvasElement;
      readonly fader: Element;
    },
    view: RollView,
    handlers: RollHandlers,
  ) {
    this.#view = view;
    this.#handlers = handlers;
    this.#roll = ui.roll;
    const { roll } = ui;
    roll.addEventListener('pointerdown', (event) => {
      if (event.button > 0) return;
      this.#pressed = this.#local(event);
    });
    roll.addEventListener('pointerup', (event) => {
      this.#up(event);
    });
    roll.addEventListener('pointercancel', () => {
      this.#pressed = null;
    });
    roll.addEventListener('pointermove', (event) => {
      this.#move(event);
    });
    roll.addEventListener('pointerleave', (event) => {
      // a finger leaves as it lifts: what its tap brought out stays till another tap
      if (event.pointerType !== 'touch') handlers.over(null);
      this.letGo();
    });
    roll.addEventListener(
      'wheel',
      (event) => {
        if (!(event.ctrlKey || event.metaKey)) return;
        event.preventDefault();
        // a wheel turns in small steps of its own: each is taken at once
        view.zoom(event.deltaY < 0 ? WHEEL_ZOOM : 1 / WHEEL_ZOOM, this.#local(event).x, false);
      },
      { passive: false },
    );
    document.addEventListener('keydown', (event) => {
      this.#key(event, ui.fader);
    });
  }

  /** Let go of the idea pointed at, and of words the pointer was crossing. */
  letGo(): void {
    this.#settle(null);
    this.#handlers.point(null);
  }

  get #wordsShown(): boolean {
    return this.#view.stage.words >= WORDS_SHOWN;
  }

  #local(event: MouseEvent): { x: number; y: number } {
    const box = this.#roll.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  #up(event: PointerEvent): void {
    const view = this.#view;
    const handlers = this.#handlers;
    const down = this.#pressed;
    this.#pressed = null;
    if (!down || !handlers.described()) return;
    const { x, y } = this.#local(event);
    if (Math.hypot(x - down.x, y - down.y) >= TAP) return;
    const hit = view.hit(x, y);
    this.#settle(null);
    if (x < view.gutter) return;
    const leaveLine = (): void => {
      handlers.leaveLine(view.msOf(x));
    };
    // past the ideas there is no idea to choose
    if (!this.#wordsShown) {
      const on = hit.note ?? hit.thing;
      const link = on && handlers.opens(on);
      if (link) {
        window.open(link, '_blank', 'noopener');
        return;
      }
      if (event.pointerType !== 'touch') leaveLine();
      else if (on && handlers.tapped(on)) {
        // a tap points anew: a correction tapped again is heard again
        handlers.over(null);
        handlers.over(on);
      } else {
        handlers.over(null);
        leaveLine();
      }
      return;
    }
    const marked = hit.direct ?? hit.held;
    // a click takes the pointer along, also to words it had only crossed
    if (marked && event.pointerType !== 'touch') handlers.point(marked);
    if (marked) handlers.choose(marked);
    else if (hit.above) leaveLine();
    else if (view.chosen) handlers.choose(null);
    else leaveLine();
  }

  #move(event: PointerEvent): void {
    if (event.pointerType === 'touch') return;
    const view = this.#view;
    const handlers = this.#handlers;
    const { x, y } = this.#local(event);
    const hit = view.hit(x, y);
    const { direct, held } = hit;
    if (!this.#wordsShown) {
      const on = hit.note ?? hit.thing;
      this.#roll.style.cursor = on && handlers.opens(on) ? 'pointer' : 'default';
      handlers.over(on);
      return;
    }
    // the pointer stays with a lit idea over its passage: another's words there are only crossed
    const crossed = direct && held && direct !== held && direct !== view.pointed ? direct : null;
    const marked = crossed ? held : (direct ?? held);
    this.#settle(crossed, x, y);
    handlers.point(marked);
    this.#roll.style.cursor = (direct ?? marked) ? 'pointer' : 'default';
  }

  /** The pointer is on another idea's words at a place, or with null on none: rested on, they take it. */
  #settle(on: Marked | null, x = 0, y = 0): void {
    const crossing = this.#crossing;
    if (crossing?.on === on && Math.hypot(x - crossing.x, y - crossing.y) < STILL) return;
    clearTimeout(crossing?.timer);
    this.#crossing = on && {
      on,
      x,
      y,
      timer: setTimeout(() => {
        this.#crossing = null;
        this.#handlers.point(on);
      }, REST),
    };
  }

  #key(event: KeyboardEvent, fader: Element): void {
    const { target } = event;
    const handlers = this.#handlers;
    if (!handlers.described() || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'Escape') {
      // an open card takes it, and closes
      if (!document.querySelector(':popover-open')) handlers.escape();
      return;
    }
    if (target instanceof HTMLInputElement) return;
    if (
      event.key === ' ' &&
      !(target instanceof HTMLButtonElement) &&
      !(target instanceof HTMLAnchorElement)
    ) {
      event.preventDefault();
      handlers.toggle();
      return;
    }
    // the fader has the arrow keys for itself
    if (target === fader || !this.#wordsShown || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft'))
      return;
    const order = this.#inOrder();
    if (order.length === 0) return;
    event.preventDefault();
    const index = this.#view.chosen ? order.indexOf(this.#view.chosen) : -1;
    handlers.choose(
      event.key === 'ArrowRight'
        ? order[Math.min(order.length - 1, index + 1)]
        : order[Math.max(0, index < 0 ? 0 : index - 1)],
    );
  }

  /** The ideas readable at this zoom, in the order of the score. */
  #inOrder(): Marked[] {
    return (this.#handlers.described()?.marked ?? [])
      .filter((marked) => this.#view.readable(marked))
      .sort((a, b) => a.remark.about.from - b.remark.about.from || a.remark.about.to - b.remark.about.to);
  }
}

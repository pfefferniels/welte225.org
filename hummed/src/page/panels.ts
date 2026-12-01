// What stands over the roll: the chosen idea's buttons, between its words and its notes (the roll
// says where that is), and the stop's panel, at the top left. The buttons stand in one row,
// scrolled where there are more than it has room for.
import { GLIDE } from './motion.ts';
import type { RollView } from './roll.ts';
import { putSaid, type Said } from './said.ts';

/**
 * Keep a row of buttons in one line, scrolled by hand or with the wheel, faded out at its end where
 * there is more. Returns what marks whether there is.
 */
function inOneRow(calls: HTMLElement): () => void {
  const more = (): void => {
    const { scrollLeft, scrollWidth, clientWidth } = calls;
    calls.classList.toggle('more', scrollLeft + clientWidth < scrollWidth - 1);
  };
  calls.addEventListener('scroll', more);
  calls.addEventListener(
    'wheel',
    (event) => {
      if (event.deltaX !== 0 || calls.scrollWidth <= calls.clientWidth) return;
      calls.scrollLeft += event.deltaY;
      event.preventDefault();
    },
    { passive: false },
  );
  new ResizeObserver(more).observe(calls);
  return more;
}

/** A panel's elements: the panel, the name in it, and its row of buttons. */
export interface IdeaPanel {
  readonly panel: HTMLElement;
  readonly said: HTMLElement;
  readonly calls: HTMLElement;
}
/** The stop's panel has room for a sentence as well. */
export interface StopPanel extends IdeaPanel {
  readonly where: HTMLElement;
}

export class Panels {
  readonly #idea: IdeaPanel;
  readonly #stop: StopPanel;
  readonly #moreOfIdea: () => void;
  readonly #moreOfStop: () => void;
  #going: ReturnType<typeof setTimeout> | undefined;

  constructor(idea: IdeaPanel, stop: StopPanel, view: Pick<RollView, 'line' | 'lineAt' | 'chosen'>) {
    this.#idea = idea;
    this.#stop = stop;
    this.#moreOfIdea = inOneRow(idea.calls);
    this.#moreOfStop = inOneRow(stop.calls);
    const { panel } = idea;
    // the roll is told how large the idea's panel is, and says where it is to stand
    new ResizeObserver(() => {
      view.line = panel.hidden ? null : { w: panel.offsetWidth, h: panel.offsetHeight };
      if (panel.hidden) panel.classList.add('unplaced');
    }).observe(panel);
    view.lineAt = (at) => {
      // an idea about the whole piece has no place: its panel stands where the stop's would
      const apart = !at && view.chosen?.remark.about.kind === 'piece';
      panel.classList.toggle('apart', apart);
      panel.classList.toggle('unplaced', !at && !apart);
      // let go, it stays where it stood while it fades
      if (at) panel.style.transform = `translate(${at.x}px, ${at.y}px)`;
      else if (apart) panel.style.transform = '';
    };
  }

  /** Show what is said of the chosen idea; with null, the panel fades as the roll lets the idea go. */
  showIdea(said: Said | null): void {
    const { panel } = this.#idea;
    clearTimeout(this.#going);
    if (said) {
      panel.hidden = false;
      putSaid(this.#idea, said);
      this.#moreOfIdea();
    } else if (!panel.hidden) {
      panel.classList.add('unplaced');
      this.#going = setTimeout(() => {
        panel.hidden = true;
      }, GLIDE);
    }
  }

  /** Show what is said of the stop, or of what is pointed at there; with null, nothing. */
  showStop(said: Said | null): void {
    this.#stop.panel.hidden = !said;
    if (!said) return;
    putSaid(this.#stop, said);
    this.#moreOfStop();
  }
}

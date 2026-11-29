// The fader's branch for those who do not see its track or cannot drag on it: a group of radio
// buttons, one for the copy at each branch's end. Choosing one takes the fader there, or from one
// branch to the other where it is; the arrow keys go from one to the other.
import type { TrackStop } from './track.ts';

/** Fill the group with a button for each branch's end. Returns what shows which branch is taken. */
export function branchChoice(
  group: HTMLElement,
  stops: readonly TrackStop[],
  choose: (branch: number) => void,
): (branch: number) => void {
  const choices = stops.flatMap((stop) => {
    const branch = stop.branch;
    if (branch === undefined) return [];
    const choice = document.createElement('button');
    choice.type = 'button';
    choice.setAttribute('role', 'radio');
    choice.textContent = stop.label;
    choice.addEventListener('click', () => {
      choose(branch);
    });
    return [choice];
  });
  group.replaceChildren(...choices);
  group.addEventListener('keydown', (event) => {
    const to = { ArrowUp: 0, ArrowLeft: 0, ArrowDown: 1, ArrowRight: 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    choices.at(to)?.focus();
    choices.at(to)?.click();
  });
  return (branch) => {
    choices.forEach((choice, index) => {
      choice.setAttribute('aria-checked', String(index === branch));
      choice.tabIndex = index === branch ? 0 : -1;
    });
  };
}

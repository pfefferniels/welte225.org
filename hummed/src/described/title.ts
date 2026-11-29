// The page is titled as the reconstruction is: the MPM's own title, read from it.
import { mpmTitle } from '../shared/mpm.ts';

/** The tab's title and the heading's, where the MPM has one. */
export function showMpmTitle(heading: HTMLElement, mpm: Document): void {
  const title = mpmTitle(mpm);
  if (!title) return;
  document.title = title;
  heading.textContent = title;
}

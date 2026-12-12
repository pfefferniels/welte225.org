// The front page's start: the edition's work file first, as the fader's stops are the corrections it
// names (fader.ts, work.ts), read whenever the page opens rather than when it was built; then the
// page itself (main.ts), whose modules take the file as kept.
import { element } from '../shared/dom.ts';
import { fetchedText } from '../shared/files.ts';
import { keepWork } from './work.ts';

fetchedText('../mpm/work.json').then(
  async (text) => {
    keepWork(JSON.parse(text) as unknown);
    await import('./main.ts');
  },
  (error: unknown) => {
    console.error(error);
    const loading = element('loading', HTMLElement);
    loading.hidden = false;
    loading.textContent = 'The roll could not be loaded. Reload the page to try again.';
  },
);

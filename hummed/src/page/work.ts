// The edition's work file (../mpm/work.json): its corrections, their reasons and the choices of
// take. The page reads it before anything else (start.ts), as the fader's stops are the corrections
// it names (fader.ts), and everything after takes it from here rather than reading it again.

let file: unknown;
let kept = false;

/** Keep the work file, as read. */
export function keepWork(read: unknown): void {
  file = read;
  kept = true;
}

/** The work file, as read: it is kept before the page starts. */
export function work(): unknown {
  if (!kept) throw new Error('The work file is read before the page starts (start.ts).');
  return file;
}

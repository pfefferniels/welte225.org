// A shape's inexactness, applied to a performance's notes.
import { seededRandom } from '../shared/math.ts';
import { repaired, type Note } from '../shared/performance.ts';
import { IMPRECISION, type Shape } from '../shared/shape.ts';

/** A standard normal number for a key: the same every time. */
const normal = (...key: number[]): number =>
  seededRandom(key.reduce((h, k) => Math.imul(h ^ k, 0x9e3779b1) >>> 0, 0x2545f491)).normal(0, 1);

/** The first part of a key, which keeps timing apart from loudness. */
const TIMING = 1;
const LOUDNESS = 2;
/** The least of its length a note keeps when its key is let go early and struck late. */
const LEAST_LENGTH = 0.5;

/**
 * The notes, their strays put right (`repaired`), struck as inexactly as the shape has it: each score
 * date a little early or late, wherever a key is struck or let go there, so that chords stay together
 * and legato legato; each note a little louder or softer. The same every time.
 */
// [knowledge] Seeded by the score so that the piano's parts and the voice are off by the same in every
// worker; espressivo's own imprecision differs between notes that share a date. The strays are put
// right before the shift too: moved off its tick, a stray is no longer recognised.
export function imprecise(
  performed: readonly Note[],
  { inexactMs }: Pick<Shape, 'inexactMs'>,
): readonly Note[] {
  const notes = repaired(performed);
  if (inexactMs === 0) return notes;
  const share = inexactMs / IMPRECISION.timingMs;
  const timing = IMPRECISION.timingMs * share;
  const dynamics = IMPRECISION.dynamics * share;
  return repaired(
    notes.map((note) => {
      const onMs = note.onMs + Math.max(0 - note.onMs, timing * normal(TIMING, note.date));
      const release = timing * normal(TIMING, note.date + note.duration);
      const velocity = note.velocity * (1 + dynamics * normal(LOUDNESS, note.date, note.pitch));
      return {
        ...note,
        velocity: Math.min(127, Math.max(1, velocity)),
        onMs,
        endMs: Math.max(note.endMs + release, onMs + LEAST_LENGTH * (note.endMs - note.onMs)),
      };
    }),
  );
}

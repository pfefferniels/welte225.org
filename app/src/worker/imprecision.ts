// A shape's inexactness, applied to a performance: each score date a little early or late, each note
// a little louder or softer, seeded by the score so that the piano's parts and the voice are off by
// the same in every worker (espressivo's own imprecision is not reproducible where notes share a
// date). A date moves alike wherever a key is struck or let go there: chords stay together, legato legato.
import type { Midi7Bit, Milliseconds, PerformanceData } from 'espressivo';
import { repaired } from '../hummer/performance.ts';
import { seededRandom } from '../shared/math.ts';
import { IMPRECISION, type Shape } from '../shared/shape.ts';

/** A standard normal number for a key: the same every time. */
const normal = (...key: number[]): number =>
  seededRandom(key.reduce((h, k) => Math.imul(h ^ k, 0x9e3779b1) >>> 0, 0x2545f491)).normal(0, 1);

/** The first part of a key, which keeps timing apart from loudness. */
const TIMING = 1;
const LOUDNESS = 2;
/** The least of its length a note keeps when its key is let go early and struck late. */
const LEAST_LENGTH = 0.5;

/** The performance struck as inexactly as the shape has it. */
export function imprecise(data: PerformanceData, shape: Pick<Shape, 'inexactMs'>): PerformanceData {
  const f = shape.inexactMs / IMPRECISION.timingMs;
  if (f === 0) return data;
  const timing = IMPRECISION.timingMs * f;
  const dynamics = IMPRECISION.dynamics * f;
  // espressivo's strays first: moved off its tick, a stray is no longer recognised
  const exact = repaired(data);
  return {
    ...exact,
    parts: exact.parts.map((part) => ({
      ...part,
      notes: part.notes.map((n) => {
        const on = n.milliseconds.date;
        const end = n.milliseconds.end;
        const shift = Math.max(0 - on, timing * normal(TIMING, n.date));
        // let go as inexactly as the date it ends at, where the next note may be struck
        const release = timing * normal(TIMING, n.date + n.duration);
        const velocity = n.velocity * (1 + dynamics * normal(LOUDNESS, n.date, n.pitch));
        return {
          ...n,
          // espressivo's units are branded numbers it gives no constructors for
          velocity: Math.min(127, Math.max(1, velocity)) as Midi7Bit,
          milliseconds: {
            date: (on + shift) as Milliseconds,
            end: Math.max(end + release, on + shift + LEAST_LENGTH * (end - on)) as Milliseconds,
          },
        };
      }),
    })),
  };
}

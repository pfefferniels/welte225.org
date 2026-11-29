// The places lit remarks take on the sheet, which other words keep out of (words.ts), and where the
// chosen idea's panel stands: over its words.
import { clamp, type Rect } from './geometry.ts';
import type { LevelAt } from './level-shown.ts';
import { reachOfLaid, type Laid } from './level-voice.ts';
import type { Level } from './levels.ts';
import { bothReaches, mixReach, reachOf, type Reach } from './reach.ts';
import type { Sounded } from './rendering.ts';
import type { Sheet } from './sheet.ts';
import type { Marked, RollNote } from './types.ts';
import type { Place } from './words.ts';

/** A place starts this far before its notes (room for the first one's accidental) and ends this far after them (a hull's margin). */
const LEAD = 20;
const TAIL = 16;
/** The margin a place keeps above and below its notes. */
const PAD = 8;

const levelReaches = new WeakMap<Level, Reach | null>();

/** What a level takes of the roll: its notes and its voice's line. */
function reachOfLevel(level: Level | null): Reach | null {
  if (!level) return null;
  let reach = levelReaches.get(level);
  if (reach === undefined) {
    reach = reachOf([...level.notes.map((note) => note.sounded), ...level.voice]);
    levelReaches.set(level, reach);
  }
  return reach;
}

/** The chosen idea's passage shown at a level: the transition, and the voice's sound laid on it. */
export interface ChosenAt {
  readonly marked: Marked;
  readonly level: Pick<LevelAt, 'between' | 'move' | 'share'>;
  readonly sounding: readonly Laid[];
}

/**
 * The time a remark's place spans: its notes and those played around them; for the chosen idea at
 * a level, blended into what the level plays there and its voice's sound, which may start before
 * the first written note.
 */
function reachFor(
  marked: Marked,
  chosen: ChosenAt | null,
  sounded: (note: RollNote) => Sounded,
  now: number,
): Reach | null {
  const own = reachOf([...marked.around, ...marked.own].map(sounded));
  if (marked !== chosen?.marked) return own;
  const { between, move, share } = chosen.level;
  const sung = (level: Level | null): Reach | null => {
    const reach = reachOfLevel(level);
    let [both, there] = [reach, 0];
    for (const one of chosen.sounding) {
      if (one.level !== level) continue;
      both = bothReaches(both, reachOfLaid(one));
      there = Math.max(there, one.sung.there.at(now));
    }
    return there > 0 ? mixReach(reach, both, there) : reach;
  };
  const { left, right } = between;
  const level = left && right ? mixReach(sung(left), sung(right), move) : sung(left ?? right);
  return mixReach(own, level, share);
}

/**
 * The places the `held` remarks take: across the time their notes and those around them sound, a
 * little before and after, and from above the highest to below the lowest. Remarks about the whole
 * piece take none.
 */
export function placesOf(
  sheet: Sheet,
  held: readonly (Marked | null)[],
  chosen: ChosenAt | null,
  sounded: (note: RollNote) => Sounded,
  now: number,
): Place[] {
  return [...new Set(held)].flatMap((marked): Place[] => {
    if (!marked || marked.remark.about.kind === 'piece' || marked.own.length === 0) return [];
    const reach = reachFor(marked, chosen, sounded, now);
    if (!reach) return [];
    const rects: Pick<Rect, 'y' | 'h'>[] = [...marked.own, ...marked.around].map((note) =>
      sheet.rect(note, sounded(note)),
    );
    // and what a level plays in their place, with the voice's line
    if (marked === chosen?.marked)
      for (const level of [chosen.level.between.left, chosen.level.between.right])
        for (const note of [...(level?.notes ?? []), ...(level?.voice ?? [])])
          rects.push({ y: sheet.y(note.step) - sheet.rows.unit, h: 2 * sheet.rows.unit });
    return [
      {
        marked,
        xa: sheet.x(reach.from) - LEAD,
        xb: sheet.x(reach.to) + TAIL,
        top: Math.min(...rects.map((r) => r.y)) - PAD,
        bottom: Math.max(...rects.map((r) => r.y + r.h)) + PAD,
      },
    ];
  });
}

/** The room between the chosen idea's panel and its words, or its place. */
const GAP = 4;

/** The chosen idea's panel, and where its lit words stand with it. */
export interface Beside {
  readonly panel: Rect;
  readonly words: Rect;
}

/**
 * Where the chosen idea's panel (`size`) stands: just above its lit `words`, centred on them, the
 * two over all of its place, so that they read as one above its notes; where the ruler leaves no
 * room, below its place; where neither fits, at the top or bottom, whichever hides less of it. The
 * words stand right under the panel wherever it is over them. It stays within the visible roll,
 * so it remains in view when the idea is scrolled away.
 */
export function panelBeside(
  sheet: Pick<Sheet, 'top' | 'floor' | 'width' | 'gutter'>,
  place: Place,
  words: Rect | null,
  size: { readonly w: number; readonly h: number },
): Beside | null {
  if (!words) return null;
  const [highest, lowest] = [sheet.top + 4, sheet.floor - size.h - 4];
  const over = Math.min(words.y, place.top - words.h) - GAP - size.h;
  const under = place.bottom + GAP;
  const least = highest + size.h - place.top <= place.bottom - lowest ? highest : lowest;
  const y = over >= highest ? over : under <= lowest ? under : least;
  // clear of the window's edges as the other panels are where there is room, and never outside it
  const right = Math.max((sheet.width - size.w) / 2, sheet.width - size.w - 16);
  const left = Math.min(sheet.gutter + 8, Math.max(0, (sheet.width - size.w) / 2));
  return {
    panel: { x: clamp(words.x + (words.w - size.w) / 2, left, Math.max(left, right)), y, ...size },
    words: y < words.y ? { ...words, y: y + size.h + GAP } : words,
  };
}

// The fader under the roll, as a table: its stops in their groups, and what the roll shows on the
// way from each stop to the next. It runs from the ideas, what was said of the playing, through the
// reconstructed performance as it is built up, level by level of the front page's table
// (shared/shape.ts), to the piece; then to what the piece rests on, the roll as it was read and
// corrected and every take's reading of it (base.ts); and on to the paper rolls themselves, the
// versions of the roll in the order they came from one another, each over the copy that shows it
// (paper.ts). A further stop is a row of `STOPS` and a row of `WAYS`; the track that is drawn of
// them (track.ts) knows of neither what they show.
import { ELABORATION, pianoPlays, voiceDb } from '../shared/shape.ts';
import { clamp, smoothstep } from './geometry.ts';

/**
 * The seven levels of elaboration, as the front page's fader has them, each named by what the
 * piano plays there; the quarters come twice, the second time at Grünfeld's tempo.
 */
export const LEVELS = ELABORATION.points.map((elaboration, i) => {
  const plays = pianoPlays(elaboration);
  const again = i > 0 && pianoPlays(ELABORATION.points[i - 1]) === plays;
  return {
    elaboration,
    name: again ? `${plays}, at Grünfeld’s tempo` : plays,
    key: (again ? `${plays} in tempo` : plays).replaceAll(' ', '-'),
    /** How much of the voice there is to hear, 0 to 1: its line is drawn as strongly. */
    voiced: clamp(1.25 * 10 ** (voiceDb(elaboration) / 40), 0, 1),
  };
});
/** The piece itself: what is played where the fader is at the ideas. */
export const PIECE = LEVELS.length - 1;

/**
 * What a stop shows of its own: the ideas (the words on the roll, the roll's own notes); a level
 * of elaboration, which is also what is played there; what the roll gave, as the reconstruction
 * corrects it; every take's reading of each note; a version of the paper roll by its siglum, with
 * the copy whose scan lies under it, where one shows that version.
 */
export type Shows =
  | { readonly the: 'ideas' }
  | { readonly the: 'level'; readonly level: number }
  | { readonly the: 'corrected' }
  | { readonly the: 'readings' }
  | { readonly the: 'paper'; readonly version: string; readonly copy: string | null };

export interface Stop {
  /** Its name in the page's address. */
  readonly key: string;
  readonly label: string;
  readonly group: string;
  readonly shows: Shows;
}

const PERFORMED = 'The performance, reconstructed';
const RESTS_ON = 'What it rests on';
const PAPER = 'The paper rolls';

export const STOPS: readonly Stop[] = [
  { key: 'ideas', label: 'Ideas', group: 'Ideas', shows: { the: 'ideas' } },
  ...LEVELS.map(({ key, name }, level): Stop => ({
    key,
    label: name,
    group: PERFORMED,
    shows: { the: 'level', level },
  })),
  { key: 'corrections', label: 'Corrections', group: RESTS_ON, shows: { the: 'corrected' } },
  { key: 'base-text', label: 'Base Text', group: RESTS_ON, shows: { the: 'readings' } },
  { key: 'r1', label: 'r1', group: PAPER, shows: { the: 'paper', version: 'r1', copy: null } },
  { key: 'r2-st1', label: 'R2 · St1', group: PAPER, shows: { the: 'paper', version: 'R2', copy: 'St1' } },
  { key: 'r4-st2', label: 'R4 · St2', group: PAPER, shows: { the: 'paper', version: 'R4', copy: 'St2' } },
];

/** The stops on the paper, in their order: the first of them, and what each shows. */
export const PAPER_FROM = STOPS.findIndex(({ shows }) => shows.the === 'paper');
export const PAPER_STOPS = STOPS.flatMap(({ shows }) => (shows.the === 'paper' ? [shows] : []));

/** The level of elaboration a stop shows and plays, if it is one. */
export const levelAt = (stop: number): number | undefined => {
  const { shows } = STOPS[stop];
  return shows.the === 'level' ? shows.level : undefined;
};

/** How much of something there is along the way between two stops: from one amount to another, over a part of the way. */
export interface Ramp {
  readonly from: number;
  readonly to: number;
  readonly over: readonly [number, number];
  /** Whether it goes evenly, as the thumb does; otherwise slowly out of where it was and into where it goes. */
  readonly evenly?: boolean;
}

/**
 * What the roll shows on the way from one stop to the next, by kind: the words and arrows of the
 * remarks that are not chosen; the roll's own notes (what the MPM renders, with the shadows); what
 * only the stop on the left shows, and what only the one on the right does; and how far what both
 * show has moved from where the left has it to where the right does.
 */
export interface Way {
  readonly words: Ramp;
  readonly roll: Ramp;
  readonly left: Ramp;
  readonly right: Ramp;
  readonly move: Ramp;
}

const held = (amount: number): Ramp => ({ from: amount, to: amount, over: [0, 1] });
const ALL_THE_WAY = [0, 1] as const;

/** Leaving the ideas: the words go first and the roll's notes with them, the first level comes in behind. */
const FROM_IDEAS: Way = {
  words: { from: 1, to: 0, over: [0, 0.5] },
  roll: { from: 1, to: 0, over: [0.05, 0.6] },
  left: held(0),
  right: { from: 0, to: 1, over: [0.3, 1] },
  move: held(1),
};
/**
 * From a stop to the next that shows the same things otherwise (a level to a level, the piece to
 * what the roll gave, a note to its readings): what both show stays and moves to its new place,
 * the rest goes and comes.
 */
const ONE_TO_THE_NEXT: Way = {
  words: held(0),
  roll: held(0),
  left: { from: 1, to: 0, over: ALL_THE_WAY },
  right: { from: 0, to: 1, over: ALL_THE_WAY },
  move: { from: 0, to: 1, over: ALL_THE_WAY },
};

/**
 * To a stop on the paper and from one to the next: `move` is how far the way is gone, evenly, for
 * the edits of the versions between them come in one after another along it (paper.ts).
 */
const ALONG_THE_PAPER: Way = {
  ...ONE_TO_THE_NEXT,
  move: { from: 0, to: 1, over: ALL_THE_WAY, evenly: true },
};

/** The ways, from each stop to the next: one fewer than there are stops. */
export const WAYS: readonly Way[] = [
  FROM_IDEAS,
  ...LEVELS.slice(1).map(() => ONE_TO_THE_NEXT),
  // the piece to what the roll gave, and that to the takes' readings
  ONE_TO_THE_NEXT,
  ONE_TO_THE_NEXT,
  // the readings to the first version's holes; then from version to version
  ...PAPER_STOPS.map(() => ALONG_THE_PAPER),
];

/** The stop a place of the fader is nearest: places are counted in stops, 0 the first. */
export const nearest = (at: number): number => clamp(Math.round(at), 0, STOPS.length - 1);

/** How much wider than the others the way from one group to the next is on the track. */
const APART = 1.35;

/** Where the stops stand on the track, from 0 to 1. */
export function placesOf(stops: readonly Pick<Stop, 'group'>[]): number[] {
  const ways = stops.slice(1).map((stop, i) => (stop.group === stops[i].group ? 1 : APART));
  const whole = ways.reduce((sum, way) => sum + way, 0) || 1;
  let gone = 0;
  return stops.map((_, i) => (i === 0 ? 0 : (gone += ways[i - 1]) / whole));
}

const along = ({ from, to, over, evenly }: Ramp, way: number): number =>
  from +
  (to - from) *
    (evenly ? clamp((way - over[0]) / (over[1] - over[0]), 0, 1) : smoothstep(over[0], over[1], way));

/** What the roll shows at a place of the fader. */
export interface Stage {
  readonly words: number;
  readonly roll: number;
  /** The stops on either side of the place, and how much there is of what only each of them shows. */
  readonly left: { readonly stop: number; readonly amount: number };
  readonly right: { readonly stop: number; readonly amount: number };
  readonly move: number;
}

/** The stage at a place, read off the table. */
export function stageAt(at: number, ways: readonly Way[] = WAYS): Stage {
  const place = clamp(at, 0, ways.length);
  const first = Math.min(Math.floor(place), ways.length - 1);
  const gone = place - first;
  const way = ways[first];
  return {
    words: along(way.words, gone),
    roll: along(way.roll, gone),
    left: { stop: first, amount: along(way.left, gone) },
    right: { stop: first + 1, amount: along(way.right, gone) },
    move: along(way.move, gone),
  };
}

/** How much of the voice's line there is at a stage: as the levels it lies between have it. */
export function voicedAt({ left, right, move }: Stage): number {
  const of = (stop: number): number | null => {
    const level = levelAt(stop);
    return level === undefined ? null : LEVELS[level].voiced;
  };
  const [a, b] = [of(left.stop), of(right.stop)];
  return a === null ? (b ?? 0) : b === null ? a : a + (b - a) * move;
}

// The fader under the roll: where it stops, and what the roll shows at any place of it. At the far
// left the ideas, what was said of the playing; then the levels of elaboration of the front page's
// table (shared/shape.ts), from the barest to the piece. More is to follow on the right (the
// corrections, the base text, the roll's versions, the copy): a stop is a row of the table here,
// and what happens between two stops a row of the other.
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

export interface Stop {
  /** Its name in the page's address. */
  readonly key: string;
  readonly label: string;
  readonly group: string;
  /** The level that is drawn and played there; null at the ideas, where the piece is played. */
  readonly level: number | null;
}

export const STOPS: readonly Stop[] = [
  { key: 'ideas', label: 'Ideas', group: 'Described', level: null },
  ...LEVELS.map(({ key, name }, level): Stop => ({ key, label: name, group: 'Hummed', level })),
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

/** How much of something there is along the way between two stops: from one amount to another, over a part of the way. */
export interface Ramp {
  readonly from: number;
  readonly to: number;
  readonly over: readonly [number, number];
}

/**
 * What the roll shows on the way from one stop to the next, by kind: the words and arrows of the
 * remarks that are not chosen; the roll's own notes (what the MPM renders, with the shadows); what
 * only the level on the left plays, and what only the one on the right does; and how far what both
 * play has moved from where the left has it to where the right does.
 */
export interface Phase {
  readonly words: Ramp;
  readonly roll: Ramp;
  readonly left: Ramp;
  readonly right: Ramp;
  readonly move: Ramp;
}

const held = (amount: number): Ramp => ({ from: amount, to: amount, over: [0, 1] });
const WHOLE_WAY = [0, 1] as const;

/** Leaving the ideas: the words go first and the roll's notes with them, the first level comes in behind. */
const FROM_IDEAS: Phase = {
  words: { from: 1, to: 0, over: [0, 0.5] },
  roll: { from: 1, to: 0, over: [0.05, 0.6] },
  left: held(0),
  right: { from: 0, to: 1, over: [0.3, 1] },
  move: held(1),
};
/** From a level to the next: what both play stays and moves to its new place, the rest goes and comes. */
const BETWEEN_LEVELS: Phase = {
  words: held(0),
  roll: held(0),
  left: { from: 1, to: 0, over: WHOLE_WAY },
  right: { from: 0, to: 1, over: WHOLE_WAY },
  move: { from: 0, to: 1, over: WHOLE_WAY },
};

/** The table: the way from each stop to the next. */
export const PHASES: readonly Phase[] = STOPS.slice(1).map((_, i) =>
  STOPS[i].level === null ? FROM_IDEAS : BETWEEN_LEVELS,
);

const along = ({ from, to, over }: Ramp, way: number): number =>
  from + (to - from) * smoothstep(over[0], over[1], way);

/** What the roll shows at a place of the fader. */
export interface Stage {
  readonly words: number;
  readonly roll: number;
  /** The level on either side of the place, and how much of what only it plays; null where none is. */
  readonly left: { readonly level: number; readonly amount: number } | null;
  readonly right: { readonly level: number; readonly amount: number } | null;
  readonly move: number;
  /** How much of the voice's line, as the two levels have it. */
  readonly voiced: number;
}

export function stageAt(at: number): Stage {
  const place = clamp(at, 0, STOPS.length - 1);
  const first = Math.min(Math.floor(place), STOPS.length - 2);
  const way = place - first;
  const phase = PHASES[first];
  const side = (stop: Stop, ramp: Ramp): Stage['left'] =>
    stop.level === null ? null : { level: stop.level, amount: along(ramp, way) };
  const left = side(STOPS[first], phase.left);
  const right = side(STOPS[first + 1], phase.right);
  const move = along(phase.move, way);
  const voiceOf = (one: Stage['left']): number | null => (one ? LEVELS[one.level].voiced : null);
  const [a, b] = [voiceOf(left), voiceOf(right)];
  return {
    words: along(phase.words, way),
    roll: along(phase.roll, way),
    left,
    right,
    move,
    voiced: a === null ? (b ?? 0) : b === null ? a : a + (b - a) * move,
  };
}

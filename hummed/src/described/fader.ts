// The fader, as a table: its stops in their groups, and what the roll shows on the way from each
// stop to the next. It runs from the inner voice, the melody sung over the accompaniment, by the
// ideas, what was said of the playing, to what the reconstruction rests on: the roll as it was read and corrected, and every take's reading of it
// (base.ts). There it forks, a branch for each of the two takes, and at the end of each stands a
// copy of the roll on paper: the copy that shows the version the take emulates, or the nearest
// there is (paper.ts). A further stop on the way is a row of `STOPS` and a row of `WAYS`; the
// track that is drawn of them (track.ts) knows of neither what they show.
//
// And what is played from the line at each place (`Played`): at the inner voice the elaboration
// table's setting of the accompaniment with the melody sung over it (shared/shape.ts); from the ideas on
// the piece, with every instruction exaggerated (shared/emphasis.ts) and the inner voice humming
// over it, both the less the further the way goes, until at `GIVING_WAY` it is the piece as
// Grünfeld plays it. The ideas stay over all of that, and give way to what the roll gave only past
// that point. That way is the widest on the track, and the thumb is at the ideas until their words
// are half gone.
import { EMPHASIS } from '../shared/emphasis.ts';
import { ELABORATION, voiceDb } from '../shared/shape.ts';
import { clamp, smoothstep } from './geometry.ts';

/**
 * A copy of the roll at the end of a branch: its siglum, the version its paper shows, and the
 * version it stands for there, which a take emulates. The two are one where a copy shows that
 * version at first hand.
 */
export interface CopyNamed {
  readonly copy: string;
  readonly shows: string;
  readonly for: string;
}

/**
 * The copies after the fork, the upper branch's first. St2 shows R4, the preferred take's
 * version. No copy shows r1, the other take's: Wi1 shows R1.1, which is nine edits from it, and
 * is the nearest paper there is.
 */
export const COPIES: readonly CopyNamed[] = [
  { copy: 'St2', shows: 'R4', for: 'R4' },
  { copy: 'Wi1', shows: 'R1.1', for: 'r1' },
];

/**
 * What a stop shows of its own: the inner voice (its sound, the melody's spectrogram, and nothing
 * of the accompaniment); the ideas (the words on the roll, and the notes of the remark that is
 * lit); what the roll gave, as the reconstruction corrects it; every take's reading of each note;
 * a copy's paper under the holes of its version.
 */
export type Shows =
  | { readonly the: 'inner' }
  | { readonly the: 'ideas' }
  | { readonly the: 'corrected' }
  | { readonly the: 'readings' }
  | ({ readonly the: 'copy' } & CopyNamed);

export interface Stop {
  /** Its name in the page's address. */
  readonly key: string;
  readonly label: string;
  /** The group it stands in on the track; one that goes without saying has no name (''). */
  readonly group: string;
  readonly shows: Shows;
  /** After the fork: which branch it ends, the upper 0. */
  readonly branch?: number;
}

// what the reconstruction rests on goes without saying: its stops are a group without a name
const RESTS_ON = '';
const ON_PAPER = 'On paper';

export const STOPS: readonly Stop[] = [
  { key: 'inner-voice', label: 'Inner voice', group: 'Inner voice', shows: { the: 'inner' } },
  { key: 'ideas', label: 'Ideas', group: 'Ideas', shows: { the: 'ideas' } },
  { key: 'corrections', label: 'Corrections', group: RESTS_ON, shows: { the: 'corrected' } },
  { key: 'base-text', label: 'Base Text', group: RESTS_ON, shows: { the: 'readings' } },
  ...COPIES.map((copy, branch): Stop => ({
    key: copy.copy.toLowerCase(),
    label: `${copy.for} · ${copy.copy}`,
    group: ON_PAPER,
    shows: { the: 'copy', ...copy },
    branch,
  })),
];

/** The stop the track forks at, and the place of a branch's end: places are counted in stops along the way taken. */
export const FORK = STOPS.findIndex((stop) => stop.branch !== undefined) - 1;
export const END = FORK + 1;
/** The ideas' stop, where the page opens. */
export const IDEAS = STOPS.findIndex(({ shows }) => shows.the === 'ideas');
/** The stop at the end of a branch. */
export const endOf = (branch: number): number =>
  STOPS.findIndex((stop, index) => index > FORK && stop.branch === branch);
/** The place a stop stands at, and the branch it is on, if it is on one. */
export const placeOf = (stop: number): { readonly at: number; readonly branch: number | null } =>
  stop <= FORK ? { at: stop, branch: null } : { at: END, branch: STOPS[stop].branch ?? 0 };

/** How much of something there is along the way between two stops: from one amount to another, over a part of the way. */
export interface Ramp {
  readonly from: number;
  readonly to: number;
  readonly over: readonly [number, number];
}

/**
 * The way from a stop to the next: how much there is of the words and arrows of the remarks that
 * are not chosen, of the roll's own notes, of what only the stop on the left shows and of what
 * only the one on the right does, and how far what both show has moved from the one's place to
 * the other's.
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

/**
 * Where on the way from the ideas the piece has come to be played as Grünfeld plays it, nothing
 * exaggerated and the humming gone, and the ideas begin to give way. Before it the way is theirs.
 */
export const GIVING_WAY = 0.86;
/** A part of what is left of the way after that point, as a place along the whole way. */
const late = (part: number): number => GIVING_WAY + (1 - GIVING_WAY) * part;

/**
 * From the inner voice to the ideas: its picture, what only it shows, goes; the words come, and
 * the notes of the remark that is lit with them, slowly.
 */
const FROM_INNER_VOICE: Way = {
  words: { from: 0, to: 1, over: [0.25, 1] },
  roll: { from: 0, to: 1, over: [0.25, 1] },
  left: { from: 1, to: 0, over: [0, 0.75] },
  right: held(0),
  move: held(1),
};

/**
 * Leaving the ideas, past the elaboration table's last point: the words give way first, and the notes of
 * the remark that is lit with them; what the roll gave, as it is corrected, comes in behind.
 */
const FROM_IDEAS: Way = {
  words: { from: 1, to: 0, over: [late(0), late(0.5)] },
  roll: { from: 1, to: 0, over: [late(0.05), late(0.6)] },
  left: held(0),
  right: { from: 0, to: 1, over: [late(0.3), 1] },
  move: held(1),
};
/**
 * From a stop to the next that shows the same things otherwise (a note to its readings): what
 * both show stays and moves to its new place, the rest goes and comes.
 */
const ONE_TO_THE_NEXT: Way = {
  words: held(0),
  roll: held(0),
  left: { from: 1, to: 0, over: ALL_THE_WAY },
  right: { from: 0, to: 1, over: ALL_THE_WAY },
  move: { from: 0, to: 1, over: ALL_THE_WAY },
};

/**
 * The ways, from each stop to the next along the trunk, and last the way out of the fork, which
 * is the same along either branch: the readings of the take followed become the holes of its
 * version, the other take's go, and the paper comes.
 */
export const WAYS: readonly Way[] = [FROM_INNER_VOICE, FROM_IDEAS, ONE_TO_THE_NEXT, ONE_TO_THE_NEXT];

/**
 * For each way, how far along it a place is nearer the stop after it than the one before: half
 * way, and on the way from the ideas where their words are half gone.
 */
export const TURNS: readonly number[] = [0.5, late(0.25), 0.5, 0.5];

/** The stop a place of the fader is nearest, on the branch taken: places are counted in stops, 0 the first. */
export const nearest = (at: number, branch = 0): number => {
  const first = clamp(Math.floor(at), 0, END - 1);
  const place = clamp(at - first >= TURNS[first] ? first + 1 : first, 0, END);
  return place <= FORK ? place : endOf(branch);
};

/**
 * How much wider than the others the way from one group to the next is on the track; the way from
 * the inner voice, wider, for the two names; and the way from the ideas, along which the piece is
 * played ever less exaggerated, wider still.
 */
const APART = 1.35;
const WIDE: Readonly<Partial<Record<Shows['the'], number>>> = { inner: APART, ideas: 2 };

/**
 * Where the stops stand on the track, from 0 to 1: the stops of the trunk and one end of a
 * branch, the ends of the branches standing one over the other.
 */
export function placesOf(all: readonly Pick<Stop, 'group' | 'branch' | 'shows'>[]): number[] {
  const stops = all.filter((stop) => (stop.branch ?? 0) === 0);
  const ways = stops
    .slice(1)
    .map((stop, i) => WIDE[stops[i].shows.the] ?? (stop.group === stops[i].group ? 1 : APART));
  const whole = ways.reduce((sum, way) => sum + way, 0) || 1;
  let gone = 0;
  return stops.map((_, i) => (i === 0 ? 0 : (gone += ways[i - 1]) / whole));
}

const along = ({ from, to, over }: Ramp, way: number): number =>
  from + (to - from) * smoothstep(over[0], over[1], way);

/**
 * What is played from the line: a setting of the elaboration table (0 to 1), every instruction of the
 * MPM exaggerated by a factor (×1: as it is), and the humming as loud as a gain (null: as the
 * setting has it).
 */
export interface Played {
  readonly elaboration: number;
  readonly factor: number;
  readonly hum: number | null;
}

/** The elaboration table's settings: the accompaniment with the melody sung over it, and the piece with the voice humming along. */
export const INNER = ELABORATION.points[ELABORATION.piano.plays.indexOf('accompaniment')];
export const PIECE = ELABORATION.points[ELABORATION.piano.plays.indexOf('piece')];
/** How loud the voice sings at the inner voice: at the ideas it hums over the piece as loud. */
const SUNG = 10 ** (voiceDb(INNER) / 20);
/** The piece as Grünfeld plays it, as the elaboration table has it, the humming all but gone. */
const HIS: Played = { elaboration: PIECE, factor: 1, hum: null };

/**
 * What is played at a place: the inner voice's own up to half way from it; from there to where the
 * ideas give way the piece, every instruction exaggerated from as much as there is (×1.9) to not at
 * all, and hummed over from as loud as the inner voice sings to not at all; after that, his.
 */
export function playedAt(way: number, gone: number): Played {
  const inner = STOPS[way].shows.the === 'inner';
  if (inner && gone < TURNS[way]) return { elaboration: INNER, factor: 1, hum: null };
  const fromIdeas = inner ? 0 : STOPS[way].shows.the === 'ideas' ? gone : null;
  const left = fromIdeas === null ? 0 : 1 - clamp(fromIdeas / GIVING_WAY, 0, 1);
  const factor = Math.round((1 + (EMPHASIS.factor[1] - 1) * left) * 100) / 100;
  // exaggerated by nothing, it is his: the humming has gone with it
  if (factor <= 1) return HIS;
  return { elaboration: PIECE, factor, hum: Math.round(SUNG * left * 1000) / 1000 };
}

/** What the roll shows at a place of the fader, and what is played from the line there. */
export interface Stage {
  readonly played: Played;
  readonly words: number;
  readonly roll: number;
  /** The stops on either side of the place, and how much there is of what only each of them shows. */
  readonly left: { readonly stop: number; readonly amount: number };
  readonly right: { readonly stop: number; readonly amount: number };
  readonly move: number;
}

/** The stage at a place on the way taken, read off the table: past the fork, on a branch. */
export function stageAt(at: number, branch = 0, ways: readonly Way[] = WAYS): Stage {
  const place = clamp(at, 0, ways.length);
  const first = Math.min(Math.floor(place), ways.length - 1);
  const gone = place - first;
  const way = ways[first];
  return {
    played: playedAt(first, gone),
    words: along(way.words, gone),
    roll: along(way.roll, gone),
    left: { stop: first, amount: along(way.left, gone) },
    right: { stop: first < FORK ? first + 1 : endOf(branch), amount: along(way.right, gone) },
    move: along(way.move, gone),
  };
}

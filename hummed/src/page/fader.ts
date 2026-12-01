// The fader as a table: its stops and their groups, what the roll shows on the way from each stop
// to the next (`WAYS`), and what is played from the line at each place (`playedAt`). It runs from
// the inner voice by the ideas to what the reconstruction rests on (base.ts), then forks into a
// branch for each take, each ending at the copy of the roll its version is on (paper.ts). The
// track drawn of it (track.ts) knows nothing of what the stops show.
import { EMPHASIS, type Emphasis } from '../shared/emphasis.ts';
import { voiceElaboration } from '../shared/mix.ts';
import { ELABORATION, voiceDb } from '../shared/shape.ts';
import { clamp, smoothstep } from './geometry.ts';

/**
 * A copy of the roll at the end of a branch: its siglum, the version its paper shows, and the
 * version it stands for there, which a take emulates (the same where it shows that one).
 */
export interface CopyNamed {
  readonly copy: string;
  readonly shows: string;
  readonly for: string;
}

/**
 * The copies after the fork, the upper branch's first. St2 shows R4, the preferred take's version.
 * No copy shows r1, the other take's: Wi1 shows R1.1, nine edits from it, the nearest there is.
 */
export const COPIES: readonly CopyNamed[] = [
  { copy: 'St2', shows: 'R4', for: 'R4' },
  { copy: 'Wi1', shows: 'R1.1', for: 'r1' },
];

/**
 * What a stop shows of its own: the inner voice (its voice alone); the ideas (their words, and the
 * notes of the idea that is lit); the roll's loudness where its corrections shift it; every take's
 * reading of each note; a copy's paper under the holes of its version.
 */
export type Shows =
  | { readonly the: 'inner' }
  | { readonly the: 'ideas' }
  | { readonly the: 'dynamics' }
  | { readonly the: 'readings' }
  | ({ readonly the: 'copy' } & CopyNamed);

export interface Stop {
  /** Its name in the page's address. */
  readonly key: string;
  readonly label: string;
  /** The group it stands in on the track; '' for one without a name. */
  readonly group: string;
  readonly shows: Shows;
  /** After the fork: the branch it ends, the upper 0. */
  readonly branch?: number;
}

/**
 * The corrections of the roll as it was read, of which there are only those of its loudness; and the
 * base text, which goes without saying: its group has no name.
 */
const CORRECTIONS = 'Corrections';
const RESTS_ON = '';
const ON_PAPER = 'On paper';

export const STOPS: readonly Stop[] = [
  { key: 'inner-voice', label: 'Inner voice', group: 'Inner voice', shows: { the: 'inner' } },
  { key: 'ideas', label: 'Ideas', group: 'Ideas', shows: { the: 'ideas' } },
  { key: 'dynamics', label: 'Dynamics', group: CORRECTIONS, shows: { the: 'dynamics' } },
  { key: 'base-text', label: 'Base Text', group: RESTS_ON, shows: { the: 'readings' } },
  ...COPIES.map((copy, branch): Stop => ({
    key: copy.copy.toLowerCase(),
    label: `${copy.for} · ${copy.copy}`,
    group: ON_PAPER,
    shows: { the: 'copy', ...copy },
    branch,
  })),
];

/**
 * The stop the track forks at, and the place of a branch's end. Places are counted in stops along
 * the way taken.
 */
export const FORK = STOPS.findIndex((stop) => stop.branch !== undefined) - 1;
export const END = FORK + 1;
/** The ideas' stop, where the page opens, and the corrections'. */
export const IDEAS = STOPS.findIndex(({ shows }) => shows.the === 'ideas');
const DYNAMICS = STOPS.findIndex(({ shows }) => shows.the === 'dynamics');
/** The stop at the end of a branch. */
export const endOf = (branch: number): number =>
  STOPS.findIndex((stop, index) => index > FORK && stop.branch === branch);

/**
 * How much wider than the others the way between two groups is on the track; the way from the inner
 * voice, for its two names; and the way from the ideas, wider still: a third of the track and more.
 */
const APART = 1.35;
const WIDE: Readonly<Partial<Record<Shows['the'], number>>> = { inner: APART, ideas: 2.2 };

/** Where the stops of the trunk and the branches' ends stand on the track, from 0 to 1. */
export function placesOf(all: readonly Pick<Stop, 'group' | 'branch' | 'shows'>[]): number[] {
  const stops = all.filter((stop) => (stop.branch ?? 0) === 0);
  const ways = stops
    .slice(1)
    .map((stop, i) => WIDE[stops[i].shows.the] ?? (stop.group === stops[i].group ? 1 : APART));
  const whole = ways.reduce((sum, way) => sum + way, 0) || 1;
  let gone = 0;
  return stops.map((_, i) => (i === 0 ? 0 : (gone += ways[i - 1]) / whole));
}

const PLACES = placesOf(STOPS);
/** A share of the track as a part of the way from a stop to the next. */
const partOf = (share: number, stop: number): number => share / (PLACES[stop + 1] - PLACES[stop]);

/**
 * How much of something there is along the way between two stops: from one amount to another, over
 * a part of the way.
 */
interface Ramp {
  readonly from: number;
  readonly to: number;
  readonly over: readonly [number, number];
}

/**
 * The way from a stop to the next: how much there is of the words of the ideas not chosen, of the
 * roll's own notes (`roll`: wherever they show, lit or around the line; `notes`: everywhere, unlit),
 * of the inner voice's sound, of what else only the stop on the left shows and of what only the one
 * on the right does, and how far what both show has moved from the one's place to the other's.
 */
export interface Way {
  readonly words: Ramp;
  readonly roll: Ramp;
  readonly notes: Ramp;
  readonly voice: Ramp;
  readonly left: Ramp;
  readonly right: Ramp;
  readonly move: Ramp;
}

const held = (amount: number): Ramp => ({ from: amount, to: amount, over: [0, 1] });
const ALL_THE_WAY = [0, 1] as const;

/**
 * Where on the way from the ideas the piece comes to be played as Grünfeld plays it, and the ideas
 * begin to give way. Before it the way is theirs, and it is the widest on the track.
 */
export const GIVING_WAY = 0.86;

/**
 * How much of the track on either side of the dynamics shows them alone: nothing of the ideas
 * before them, nothing of the base text after.
 */
const ALONE = 0.02;
/** The shortest part of a way over which something comes or goes whole without a leap. */
const QUICK = 0.055;

/**
 * How much of the inner voice's sound shows at the ideas: it is still sung there, as loud as at the
 * inner voice, and goes as the humming does.
 */
const VOICE_AT_IDEAS = 0.4;

/**
 * From the inner voice to the ideas: the words come, and the roll's notes with them, while its
 * voice is still there.
 */
const FROM_INNER_VOICE: Way = {
  words: { from: 0, to: 1, over: [0.1, 0.85] },
  roll: { from: 0, to: 1, over: [0.1, 0.85] },
  notes: held(0),
  voice: { from: 1, to: VOICE_AT_IDEAS, over: [0.15, 1] },
  left: held(0),
  right: held(0),
  move: held(1),
};

/** How much of the roll's notes shows unlit where the piece comes to be played as Grünfeld plays it. */
const UNLIT = 0.5;

/** Where on the way from the ideas the roll's notes begin to come in unlit: a little before `GIVING_WAY`. */
const NOTES_COME = 0.7;
/**
 * Where on the way from the ideas the dynamics stand alone, and where they begin to come: once the
 * ideas are gone.
 */
const ALONE_FROM = 1 - partOf(ALONE, IDEAS);
const IDEAS_GONE = ALONE_FROM - QUICK;
/** Over which part of the way from the ideas their words go: from a little before `GIVING_WAY`. */
const WORDS_GO = [0.76, IDEAS_GONE] as const;

/**
 * From the ideas: as the piece is played less and less exaggerated the inner voice goes, as slowly
 * as its humming; a little before `GIVING_WAY` the roll's notes come in unlit under the words, to
 * `UNLIT` by it, and move from where the MPM renders them to where they were played. Around it the
 * words go, slowly, and with them those of the roll's notes the dynamics do not show; only then do
 * the dynamics come, the notes they show moving from their staff rows to their loudness, and they
 * stand alone from `ALONE_FROM`.
 */
const FROM_IDEAS: Way = {
  words: { from: 1, to: 0, over: WORDS_GO },
  roll: { from: 1, to: 0, over: [IDEAS_GONE - QUICK, IDEAS_GONE] },
  notes: { from: 0, to: UNLIT, over: [NOTES_COME, GIVING_WAY] },
  voice: { from: VOICE_AT_IDEAS, to: 0, over: [0, GIVING_WAY] },
  left: held(0),
  right: { from: 0, to: 1, over: [IDEAS_GONE, ALONE_FROM] },
  move: { from: 0, to: 1, over: [NOTES_COME, GIVING_WAY] },
};

/**
 * Where on the way from the dynamics to the base text they stop standing alone, and where the
 * notes are back in their staff rows.
 */
const ALONE_TO = partOf(ALONE, DYNAMICS);
const BACK = 0.5;

/**
 * From the dynamics to the base text: once they have stood alone, the notes shown go back from their
 * loudness to their staff rows while the rest come back, and only then does each come apart into
 * its readings.
 */
const FROM_DYNAMICS: Way = {
  words: held(0),
  roll: held(0),
  notes: held(0),
  voice: held(0),
  left: { from: 1, to: 0, over: [ALONE_TO, BACK] },
  right: { from: 0, to: 1, over: [BACK, 1] },
  move: { from: 0, to: 1, over: [BACK, 1] },
};

/**
 * From a stop to the next that shows the same things otherwise: what both show moves, the rest goes
 * and comes.
 */
const ONE_TO_THE_NEXT: Way = {
  words: held(0),
  roll: held(0),
  notes: held(0),
  voice: held(0),
  left: { from: 1, to: 0, over: ALL_THE_WAY },
  right: { from: 0, to: 1, over: ALL_THE_WAY },
  move: { from: 0, to: 1, over: ALL_THE_WAY },
};

/**
 * The ways from each stop to the next, the last the way out of the fork along either branch: the
 * readings of the take followed become the holes of its version, and the paper comes.
 */
export const WAYS: readonly Way[] = [FROM_INNER_VOICE, FROM_IDEAS, FROM_DYNAMICS, ONE_TO_THE_NEXT];

/** The ideas' words can be pointed at, and an idea chosen, while at least this much of them is shown. */
export const WORDS_SHOWN = 0.5;

/**
 * For each way, how far along it a place is nearer the next stop: half way, and on the way from the
 * ideas where they are gone and the corrections begin to come.
 */
export const TURNS: readonly number[] = [0.5, IDEAS_GONE, 0.5, 0.5];

/** The stop a place is nearest, on the branch taken. */
export const nearest = (at: number, branch = 0): number => {
  const first = clamp(Math.floor(at), 0, END - 1);
  const place = clamp(at - first >= TURNS[first] ? first + 1 : first, 0, END);
  return place <= FORK ? place : endOf(branch);
};

const along = ({ from, to, over }: Ramp, way: number): number =>
  from + (to - from) * smoothstep(over[0], over[1], way);

/**
 * What is played from the line: a setting of the elaboration table, every instruction exaggerated
 * by the exaggeration factor (×1: as it is), and the humming as loud as a gain (null: as the
 * setting has it).
 */
export interface Played {
  readonly elaboration: number;
  readonly factor: number;
  readonly hum: number | null;
}

/** The table's settings of the accompaniment with the melody sung over it, and of the piece. */
export const INNER = ELABORATION.points[ELABORATION.piano.plays.indexOf('accompaniment')];
export const PIECE = ELABORATION.points[ELABORATION.piano.plays.indexOf('piece')];
/** How loud the voice sings at the inner voice: at the ideas it hums over the piece as loud. */
const SUNG = 10 ** (voiceDb(INNER) / 20);
/** The piece as Grünfeld plays it, nothing exaggerated and the humming as the table has it. */
const HIS: Played = { elaboration: PIECE, factor: 1, hum: null };

/**
 * How much of the exaggeration is left at a place, from 1 (×1.9) to 0 (none): all of it on the way
 * from the inner voice, then less and less to none at `GIVING_WAY`.
 */
function exaggerationLeft(way: number, gone: number): number {
  const shows = STOPS[way].shows.the;
  if (shows === 'inner') return 1;
  return shows === 'ideas' ? 1 - clamp(gone / GIVING_WAY, 0, 1) : 0;
}

/**
 * What is played at a place: the inner voice up to half way from it; from there to `GIVING_WAY`
 * the piece, exaggerated from ×1.9 down to ×1 and hummed over from as loud as the inner voice sings
 * down to nothing; after that, his.
 */
function playedAt(way: number, gone: number): Played {
  if (STOPS[way].shows.the === 'inner' && gone < TURNS[way])
    return { elaboration: INNER, factor: 1, hum: null };
  const left = exaggerationLeft(way, gone);
  const factor = Math.round((1 + (EMPHASIS.base[1] - 1) * left) * 100) / 100;
  if (factor <= 1) return HIS;
  return { elaboration: PIECE, factor, hum: Math.round(SUNG * left * 1000) / 1000 };
}

/** What tells one `Played` from another, as the player takes it. */
export const playedKey = ({ elaboration, factor, hum }: Played): string =>
  `${voiceElaboration(elaboration)}×${factor}~${hum ?? ''}`;

/** The emphasis of what is played: everything exaggerated by its factor, nothing named; none at ×1. */
export const exaggeration = ({ elaboration, factor }: Played): Emphasis | undefined =>
  elaboration === PIECE && factor > 1 ? { ids: [], factor: 1, attenuation: 1, base: factor } : undefined;

/** What the roll shows at a place of the fader, and what is played from the line there. */
export interface Stage {
  readonly played: Played;
  /**
   * How exaggerated the ideas' words are drawn: from 1 where the piece is played ×1.9 to 0 where it
   * is played as it is; on the way from the inner voice, as at the ideas.
   */
  readonly exaggerated: number;
  readonly words: number;
  readonly roll: number;
  readonly notes: number;
  /** How much of the inner voice's sound shows. */
  readonly voice: number;
  /** The stops on either side of the place, and how much there is of what only each of them shows. */
  readonly left: { readonly stop: number; readonly amount: number };
  readonly right: { readonly stop: number; readonly amount: number };
  readonly move: number;
}

/** The stage at a place on the way taken; past the fork, on a branch. */
export function stageAt(at: number, branch = 0): Stage {
  const place = clamp(at, 0, WAYS.length);
  const first = Math.min(Math.floor(place), WAYS.length - 1);
  const gone = place - first;
  const way = WAYS[first];
  return {
    played: playedAt(first, gone),
    exaggerated: exaggerationLeft(first, gone),
    words: along(way.words, gone),
    roll: along(way.roll, gone),
    notes: along(way.notes, gone),
    voice: along(way.voice, gone),
    left: { stop: first, amount: along(way.left, gone) },
    right: { stop: first < FORK ? first + 1 : endOf(branch), amount: along(way.right, gone) },
    move: along(way.move, gone),
  };
}

/**
 * How much there is of the dynamics at a stage: how far the notes they show are at their loudness
 * rather than in their staff rows, and how much of what goes with them is drawn.
 */
export const dynamicsOf = ({ left, right }: Pick<Stage, 'left' | 'right'>): number =>
  [left, right].find(({ stop }) => STOPS[stop].shows.the === 'dynamics')?.amount ?? 0;

/** The stops that show the pedals: those of the takes' readings. No pedal is corrected. */
const PEDALLED: ReadonlySet<Shows['the']> = new Set(['readings', 'copy']);

/** How much of the pedals the stops show at a stage: from the way to the base text on. */
export const pedalsOf = ({ left, right }: Pick<Stage, 'left' | 'right'>): number =>
  PEDALLED.has(STOPS[left.stop].shows.the) ? 1 : PEDALLED.has(STOPS[right.stop].shows.the) ? right.amount : 0;

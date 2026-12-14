// The fader as a table: its stops and their groups, what the roll shows on the way from each stop
// to the next (`WAYS`), and what is played from the line at each place (`playedAt`). It runs from
// the inner voice by the ideas to what the reconstruction rests on (base.ts), one step of the chain
// undone on each way: the corrections one by one, a stop each in a group of their own, the choice
// of take, the emulation; then on along one line of time through the versions of the roll, from the
// earliest to the latest, each version's changes made in turn (versions.ts). The track drawn of it
// (track.ts) knows nothing of what the stops show.
import { EMPHASIS, type Emphasis } from '../shared/emphasis.ts';
import { voiceElaboration } from '../shared/mix.ts';
import { ELABORATION, voiceDb } from '../shared/shape.ts';
import { clamp, smoothstep } from './geometry.ts';
import { correctionsIn, velocitiesIn } from './layers/corrections.ts';
import { remarksOf } from './remarks.ts';
import { work } from './work.ts';

/**
 * The takes' versions, the preferred take's first, as their sigla: the copies whose takes emulate
 * them (St2 R4, Wi1 R1.1) are coloured as MPM Desk colours them, and so are the notes' holes of their
 * versions. Each has a stop after the emulation.
 */
export const TAKEN: readonly string[] = ['R4', 'R1.1'];

/**
 * The versions of the roll after the emulation, by their sigla, the earliest first: one line in time,
 * from the earliest any copy shows, the other take's, to the preferred take's, the latest. Each is
 * shown as its holes; what a version changed since the one before it is seen only as it is made, the
 * holes it added fading in, those it took away fading out, those it moved going along their tracks.
 * Only the takes' versions have stops: the way from one to the other goes through those between, a
 * step each. Copies and their scans are left to Roll Desk.
 */
export const VERSIONS: readonly string[] = ['R1.1', 'R2', 'r3', 'R4'];

/**
 * What a stop shows of its own: the inner voice (its voice alone); the ideas (their words, and the
 * notes of the idea that is lit); the roll with the corrections made as far as one of them, its
 * `step` (the id of the text in the work file that describes it and points to its calls); the
 * roll as it was read, the base text; every take's emulation of its version, coloured by the copy it
 * stands for; a version's holes, `place` its place on the line of versions (`VERSIONS`).
 */
export type Shows =
  | { readonly the: 'inner' }
  | { readonly the: 'ideas' }
  | { readonly the: 'corrected'; readonly step: string }
  | { readonly the: 'base' }
  | { readonly the: 'emulated' }
  | { readonly the: 'version'; readonly siglum: string; readonly place: number };

export interface Stop {
  /** Its name in the page's address. */
  readonly key: string;
  readonly label: string;
  /** The group it stands in on the track; '' for one without a name. */
  readonly group: string;
  /**
   * Whether its group is a region of the track rather than a row of stops: the inner voice, the
   * ideas, along whose way the piece comes to be played as it is, the corrections, made one after
   * the other, and the roll text. Its stops are places in it, without a tick.
   */
  readonly region?: boolean;
  /** Whether it is named on the track over its place, within its group: the versions, by their sigla. */
  readonly named?: boolean;
  readonly shows: Shows;
}

/**
 * What the reconstruction rests on: the roll's text, as it was read, as each take emulates it, and as
 * each version of the roll has it, on to the right end of the track.
 */
const ROLL_TEXT = 'Roll Text';
const MODIFICATIONS = 'Editorial Modifications';

/** A correction's stop: its name in the address, its label, and the id of its text in the work file. */
export interface StepNamed {
  readonly key: string;
  readonly label: string;
  readonly step: string;
}

/** A stop's name in the address, of its label: lower case, ASCII, words joined by hyphens. */
const keyOf = (label: string): string =>
  label
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/[äöü]/g, (vowel) => `${vowel.normalize('NFD')[0]}e`)
    .normalize('NFD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/**
 * The corrections of a work file, a stop each: every one of its corrections' texts (remarks.ts) that
 * names a correction of the velocities, labelled with its words, in the order the file has them; one
 * that names a mapping last, as the mapping is made before every shift. Coming from the base text,
 * the further left the thumb, the more of them are made, the one of the last stop first. A name
 * that would not do in the address, or that another stop has, is the stop's text's id instead.
 */
export function stepsOf(file: unknown): StepNamed[] {
  const velocities = velocitiesIn(file);
  const texts = remarksOf(file, correctionsIn(file)).corrections.filter(({ calls }) =>
    calls.some((call) => velocities.has(call)),
  );
  const maps = ({ calls }: { calls: readonly string[] }): boolean =>
    calls.some((call) => velocities.get(call) === 'mapping');
  const keys = new Set<string>();
  return [...texts.filter((text) => !maps(text)), ...texts.filter(maps)].map(({ id, text }) => {
    const named = keyOf(text);
    const key = /^[a-z]/.test(named) && !keys.has(named) ? named : `step-${keyOf(id)}`;
    keys.add(key);
    return { key, label: text.trim(), step: id };
  });
}

/** The corrections of the reconstruction as the work file has them when the page opens, a stop each. */
export const STEPS: readonly StepNamed[] = stepsOf(work());

/**
 * The names the corrections' stops had in the address while they were written here by hand, each
 * with the id of its text: an address with one still names its stop, as long as the text is there.
 */
const FORMER: Readonly<Record<string, string>> = {
  recording: 'f1985597-6fca-4e22-91c3-cfcc123163c4',
  parallel: '035af18b-7d98-479f-b5a4-ee6a0740c9a2',
  'below-pp': '87782f88-8087-47a7-a6ed-5d62a6239a13',
  rescaling: '0269e652-579f-4a69-9b37-658483c21b41',
};

/** The names the copies' stops had in the address while the copies had stops: their versions. */
const COPIED: Readonly<Record<string, string>> = { st2: 'R4', wi1: 'R1.1' };

export const STOPS: readonly Stop[] = [
  { key: 'inner-voice', label: 'Inner voice', group: 'Inner voice', shows: { the: 'inner' }, region: true },
  { key: 'ideas', label: 'Ideas', group: 'Ideas', shows: { the: 'ideas' }, region: true },
  ...STEPS.map(({ key, label, step }): Stop => ({
    key,
    label,
    group: MODIFICATIONS,
    shows: { the: 'corrected', step },
    region: true,
  })),
  { key: 'base-text', label: 'Base Text', group: ROLL_TEXT, shows: { the: 'base' }, region: true },
  { key: 'emulation', label: 'Emulation', group: ROLL_TEXT, shows: { the: 'emulated' }, region: true },
  // each take's version, of the roll's text too, named on the track by its siglum
  ...VERSIONS.flatMap((siglum, place): Stop[] =>
    TAKEN.includes(siglum)
      ? [
          {
            key: keyOf(siglum),
            label: siglum,
            group: ROLL_TEXT,
            region: true,
            named: true,
            shows: { the: 'version', siglum, place },
          },
        ]
      : [],
  ),
];

/** The last stop, where the page opens: the latest version. Places are counted in stops along the track. */
export const LAST = STOPS.length - 1;
/** The ideas' stop. */
export const IDEAS = STOPS.findIndex(({ shows }) => shows.the === 'ideas');
/** The emulation's stop, and the first version's after it, the earliest. */
export const EMULATION = STOPS.findIndex(({ shows }) => shows.the === 'emulated');
export const FIRST_VERSION = EMULATION + 1;
/** The first correction's stop: a correction's place among them is its stop's after this one. */
export const CORRECTED = STOPS.findIndex(({ shows }) => shows.the === 'corrected');

/**
 * The stop a name in the page's address names: a stop's key, a name a correction's stop had
 * (`FORMER`) or a copy's (`COPIED`), or the name of the corrections' region
 * (editorial-modifications, once modifications and corrections) for the first of them, where every
 * one is made; −1 for none.
 */
export const stopNamed = (name: string): number => {
  if ([keyOf(MODIFICATIONS), 'modifications', 'corrections'].includes(name)) return CORRECTED;
  const named = STOPS.findIndex(({ key }) => key === name);
  if (named !== -1) return named;
  if (Object.hasOwn(COPIED, name))
    return STOPS.findIndex(({ shows }) => shows.the === 'version' && shows.siglum === COPIED[name]);
  if (!Object.hasOwn(FORMER, name)) return -1;
  return STOPS.findIndex(({ shows }) => shows.the === 'corrected' && shows.step === FORMER[name]);
};

/**
 * How much wider than the others the way between two groups is on the track; the way from the inner
 * voice, wider still for its region to have room for its name; the way from the ideas, wider still:
 * a quarter of the track and more; the way from the emulation to the paper, as wide as between two
 * groups; and the way on in time from the earliest version to the latest, as wide as a way for each
 * step of it.
 * The corrections stand closer together than other stops of a group: they are steps of one thing.
 */
const APART = 1.35;
const WIDE: Readonly<Partial<Record<Shows['the'], number>>> = {
  inner: 2.2,
  ideas: 4,
  emulated: APART,
  version: VERSIONS.length - 1,
};
const STEPPED = 0.6;

/** Where the stops stand on the track, from 0 to 1. */
export function placesOf(stops: readonly Pick<Stop, 'group' | 'shows'>[]): number[] {
  const ways = stops
    .slice(1)
    .map(
      (stop, i) =>
        WIDE[stops[i].shows.the] ??
        (stop.group !== stops[i].group ? APART : stop.shows.the === 'corrected' ? STEPPED : 1),
    );
  const whole = ways.reduce((sum, way) => sum + way, 0) || 1;
  let gone = 0;
  return stops.map((_, i) => (i === 0 ? 0 : (gone += ways[i - 1]) / whole));
}

const PLACES = placesOf(STOPS);
/** A share of the track as a part of the way from a stop to the next. */
const partOf = (share: number, stop: number): number => share / (PLACES[stop + 1] - PLACES[stop]);

/** How much of something there is along the way between two stops: from one amount to another, over a part of the way. */
interface Ramp {
  readonly from: number;
  readonly to: number;
  readonly over: readonly [number, number];
}

/**
 * What the stops after the ideas show, each on the piano roll, and how far: the roll's notes, all of
 * them; how far each correction is undone, in the order of their stops (0 made, 1 undone: a shift's
 * notes grow back to as loud as they were before it, the mapping's every note shrinks or grows to
 * as loud as it was read) and the takes have come apart (each reading in the colour of the copy its
 * take stands for); after the emulation, how far the take of the earliest version stands alone
 * (`alone`: only its readings, every one in its copy's colour, nothing of the other take's and nothing
 * of the choice between them), how far its readings have turned into the holes of its version
 * (`holes`), and where on the line of versions the holes are (`line`: 0 the earliest, R1.1, 1 the one
 * after it, and so on); how far the roll is narrowed to the places each correction changes, the rest
 * of it hidden (`narrowed`, by the order of their stops: from one correction's stop to the next the
 * one gives way to the other, so that the two add up to the whole); and how much of each one's reason
 * is shown meanwhile: each correction's (its shifts' hulls and texts over their notes, or the
 * mapping's caption) and the choice's with the copies' colours.
 */
export interface Rests {
  readonly shown: number;
  readonly undone: readonly number[];
  readonly apart: number;
  readonly alone: number;
  readonly holes: number;
  readonly line: number;
  readonly narrowed: readonly number[];
  readonly said: {
    readonly steps: readonly number[];
    readonly choice: number;
  };
}

/** The same along a way: each amount as a ramp. */
interface RestsWay {
  readonly shown: Ramp;
  readonly undone: readonly Ramp[];
  readonly apart: Ramp;
  readonly alone: Ramp;
  readonly holes: Ramp;
  /** The steps along the line, added up. */
  readonly line: readonly Ramp[];
  readonly narrowed: readonly Ramp[];
  readonly said: {
    readonly steps: readonly Ramp[];
    readonly choice: Ramp;
  };
}

/**
 * The way from a stop to the next: how much there is of the words of the ideas not chosen, of the
 * roll's own notes (`roll`: wherever they show, lit or around the line; `notes`: everywhere, unlit),
 * of the inner voice's sound, of what else only the stop on the left shows and of what only the one
 * on the right does, how far what both show has moved from the one's place to the other's, and of
 * what the stops after the ideas show.
 */
export interface Way {
  readonly words: Ramp;
  readonly roll: Ramp;
  readonly notes: Ramp;
  readonly voice: Ramp;
  readonly left: Ramp;
  readonly right: Ramp;
  readonly move: Ramp;
  readonly rests: RestsWay;
}

const held = (amount: number): Ramp => ({ from: amount, to: amount, over: [0, 1] });
const ALL_THE_WAY = [0, 1] as const;

/** Each correction's amount, by its place among them. */
const eachStep = (ramp: (step: number) => Ramp): readonly Ramp[] => STEPS.map((_, step) => ramp(step));

/** Nothing of what the stops after the ideas show. */
const NOTHING_RESTS: RestsWay = {
  shown: held(0),
  undone: eachStep(() => held(0)),
  apart: held(0),
  alone: held(0),
  holes: held(0),
  line: [held(0)],
  narrowed: eachStep(() => held(0)),
  said: { steps: eachStep(() => held(0)), choice: held(0) },
};
/** Every correction undone, and nothing said of any. */
const ALL_UNDONE = { undone: eachStep(() => held(1)), steps: eachStep(() => held(0)) };

/**
 * Where on the way from the ideas the piece comes to be played as Grünfeld plays it, and the ideas
 * begin to give way. Before it the way is theirs, and it is the widest on the track.
 */
export const GIVING_WAY = 0.86;

/**
 * How much of the track on either side of a stop after the ideas shows it as it is: nothing of the
 * ideas before the corrections, nothing undone after a stop until the thumb has left it so far.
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
  rests: NOTHING_RESTS,
};

/** How much of the roll's notes shows unlit where the piece comes to be played as Grünfeld plays it. */
const UNLIT = 0.5;

/** Where on the way from the ideas the roll's notes begin to come in unlit: a little before `GIVING_WAY`. */
const NOTES_COME = 0.7;
/**
 * Where on the way from the ideas the corrections stand alone, and where they begin to come: once
 * the ideas are gone.
 */
const ALONE_FROM = 1 - partOf(ALONE, IDEAS);
const IDEAS_GONE = ALONE_FROM - QUICK;
/** Over which part of the way from the ideas their words go: from a little before `GIVING_WAY`. */
const WORDS_GO = [0.75, IDEAS_GONE] as const;

/**
 * From the ideas: as the piece is played less and less exaggerated the inner voice goes, as slowly
 * as its humming; a little before `GIVING_WAY` the roll's notes come in unlit under the words, to
 * `UNLIT` by it, and move from where the MPM renders them to where they were played. Around it the
 * words go, slowly; only then do the corrections come, every note of the roll whole and the reason
 * of the one made last over it, and they stand alone from `ALONE_FROM`.
 */
const FROM_IDEAS: Way = {
  words: { from: 1, to: 0, over: WORDS_GO },
  roll: { from: 1, to: 0, over: [IDEAS_GONE - QUICK, IDEAS_GONE] },
  notes: { from: 0, to: UNLIT, over: [NOTES_COME, GIVING_WAY] },
  voice: { from: VOICE_AT_IDEAS, to: 0, over: [0, GIVING_WAY] },
  left: held(0),
  right: { from: 0, to: 1, over: [IDEAS_GONE, ALONE_FROM] },
  move: { from: 0, to: 1, over: [NOTES_COME, GIVING_WAY] },
  rests: {
    ...NOTHING_RESTS,
    shown: { from: 0, to: 1, over: [IDEAS_GONE, ALONE_FROM] },
    narrowed: eachStep((step) => (step === 0 ? { from: 0, to: 1, over: [IDEAS_GONE, ALONE_FROM] } : held(0))),
    said: {
      ...NOTHING_RESTS.said,
      steps: eachStep((step) => (step === 0 ? { from: 0, to: 1, over: [IDEAS_GONE, ALONE_FROM] } : held(0))),
    },
  },
};

/** From a stop to the next: what only the one shows goes, what only the other does comes. */
const ACROSS: Pick<Way, 'words' | 'roll' | 'notes' | 'voice' | 'left' | 'right' | 'move'> = {
  words: held(0),
  roll: held(0),
  notes: held(0),
  voice: held(0),
  left: { from: 1, to: 0, over: ALL_THE_WAY },
  right: { from: 0, to: 1, over: ALL_THE_WAY },
  move: { from: 0, to: 1, over: ALL_THE_WAY },
};

/**
 * How much of a way after the corrections the thumb leaves a stop, or comes to the next, before
 * anything on the roll changes: a stop is shown as it is a little to either side of it.
 */
const STILL = 0.06;
/**
 * Where on the way from a correction's stop to the next one's it is undone; its reason goes once it
 * is, and the next one's comes.
 */
const UNDONE = 0.45;
/** Where on the way from the last correction's stop to the base text it is undone. */
const LAST_UNDONE = 1 - STILL - QUICK;

/**
 * From a correction's stop to the next, once the thumb has left it a little: the correction is
 * undone under its reason, each note a shift of it softened growing back to as loud as it was
 * before it, or, the mapping, every note shrinking or growing to as loud as it was read; then its
 * reason goes and the next one's comes, and the roll, narrowed to the places of the one, widens or
 * narrows to those of the other. From the last of them to the base text its reason goes at the end,
 * and the whole roll comes back: the base text shows the roll as read and says nothing over it.
 */
function fromStep(step: number): Way {
  const last = step === STEPS.length - 1;
  const handing = [UNDONE, UNDONE + 2 * QUICK] as const;
  return {
    ...ACROSS,
    rests: {
      shown: held(1),
      undone: eachStep((other) =>
        other < step
          ? held(1)
          : other > step
            ? held(0)
            : { from: 0, to: 1, over: [STILL, last ? LAST_UNDONE : UNDONE] },
      ),
      apart: held(0),
      alone: held(0),
      holes: held(0),
      line: [held(0)],
      narrowed: eachStep((other) =>
        other === step
          ? { from: 1, to: 0, over: last ? [LAST_UNDONE, 1 - STILL] : handing }
          : other === step + 1
            ? { from: 0, to: 1, over: handing }
            : held(0),
      ),
      said: {
        steps: eachStep((other) =>
          other === step
            ? { from: 1, to: 0, over: last ? [LAST_UNDONE, 1 - STILL] : [UNDONE, UNDONE + QUICK] }
            : other === step + 1
              ? { from: 0, to: 1, over: [UNDONE + QUICK, UNDONE + 2 * QUICK] }
              : held(0),
        ),
        choice: held(0),
      },
    },
  };
}

/**
 * From the base text to the emulation: the choice between the takes is undone. Each note the takes
 * read alike turns the colour of both, each they read otherwise that of the copy whose take the
 * base text follows, and the reading set aside comes out of it in the other copy's colour, as long,
 * as late and as loud as that take has it; the choice's text and the copies' colours say why.
 */
const FROM_BASE: Way = {
  ...ACROSS,
  rests: {
    shown: held(1),
    undone: ALL_UNDONE.undone,
    apart: { from: 0, to: 1, over: [STILL + QUICK, 1 - STILL] },
    alone: held(0),
    holes: held(0),
    line: [held(0)],
    narrowed: NOTHING_RESTS.narrowed,
    said: {
      steps: ALL_UNDONE.steps,
      choice: { from: 0, to: 1, over: [STILL, STILL + QUICK] },
    },
  },
};

/** Where on the way from the emulation the earliest version's take stands alone, and its version is nearer. */
const ALONE_OUT = STILL + 1.5 * QUICK;
/** Where on that way its readings have become the holes. */
const HOLES_IN = 1 - STILL;

/**
 * From the emulation to the earliest version, R1.1: once the thumb has left the emulation a little,
 * the choice's text goes, and with it the other take's readings and the colour of both; every
 * reading of the take that emulates R1.1 is drawn whole in its copy's colour. Then the emulation is
 * undone: those readings become the holes of its version, as long as the holes and none louder than
 * another, on the roll's tracks.
 */
const FROM_EMULATION: Way = {
  ...ACROSS,
  rests: {
    shown: held(1),
    undone: ALL_UNDONE.undone,
    apart: held(1),
    alone: { from: 0, to: 1, over: [STILL, ALONE_OUT] },
    holes: { from: 0, to: 1, over: [ALONE_OUT, HOLES_IN] },
    line: [held(0)],
    narrowed: NOTHING_RESTS.narrowed,
    said: {
      steps: ALL_UNDONE.steps,
      choice: { from: 1, to: 0, over: [STILL, ALONE_OUT] },
    },
  },
};

/** How many steps the way on in time from the earliest version to the latest takes: a version's changes each. */
const STEPS_IN_TIME = VERSIONS.length - 1;
/** Each step's part of that way, between the still stretches at either end. */
const PART = (1 - 2 * STILL) / STEPS_IN_TIME;
/**
 * Where in its part a step is made, between a while at the version before it as it is and a while at
 * the version it makes, so that a version between the stops can be seen as it is, and let rest at.
 */
const MADE = [0.2, 0.8] as const;

/**
 * From the earliest version on in time to the latest, along the line: a step for each version after
 * the first, through those between, which have no stop. Once the thumb has left a version a little,
 * the next one's changes are made: the holes it took away fade out, those it moved go along their
 * tracks to where it has them, those it added fade in (holes.ts). Back towards the earliest, each is
 * undone, the latest first.
 */
const ON_IN_TIME: Way = {
  ...ACROSS,
  rests: {
    shown: held(1),
    undone: ALL_UNDONE.undone,
    apart: held(1),
    alone: held(1),
    holes: held(1),
    line: Array.from({ length: STEPS_IN_TIME }, (_, step) => ({
      from: 0,
      to: 1,
      over: [STILL + (step + MADE[0]) * PART, STILL + (step + MADE[1]) * PART] as const,
    })),
    narrowed: NOTHING_RESTS.narrowed,
    said: { steps: ALL_UNDONE.steps, choice: held(0) },
  },
};

/** The ways from each stop to the next, the last on in time from the earliest version to the latest. */
export const WAYS: readonly Way[] = [
  FROM_INNER_VOICE,
  FROM_IDEAS,
  ...STEPS.map((_, step) => fromStep(step)),
  FROM_BASE,
  FROM_EMULATION,
  ON_IN_TIME,
];

/** The ideas' words can be pointed at, and an idea chosen, while at least this much of them is shown. */
export const WORDS_SHOWN = 0.5;

/**
 * For each way, how far along it a place is nearer the next stop: half way; on the way from the
 * ideas where they are gone and the corrections begin to come; from the emulation where the
 * earliest version's take stands alone.
 */
export const TURNS: readonly number[] = WAYS.map((way) =>
  way === FROM_IDEAS ? IDEAS_GONE : way === FROM_EMULATION ? ALONE_OUT : 0.5,
);

/** The stop a place is nearest. */
export const nearest = (at: number): number => {
  const first = clamp(Math.floor(at), 0, LAST - 1);
  return clamp(at - first >= TURNS[first] ? first + 1 : first, 0, LAST);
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
  elaboration === PIECE && factor > 1 ? { ids: [], attenuation: 1, base: factor } : undefined;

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
  /** What the stops after the ideas show there. */
  readonly rests: Rests;
}

/** The stage at a place along the track. */
export function stageAt(at: number): Stage {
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
    right: { stop: first + 1, amount: along(way.right, gone) },
    move: along(way.move, gone),
    rests: {
      shown: along(way.rests.shown, gone),
      undone: way.rests.undone.map((ramp) => along(ramp, gone)),
      apart: along(way.rests.apart, gone),
      alone: along(way.rests.alone, gone),
      holes: along(way.rests.holes, gone),
      line: way.rests.line.reduce((sum, ramp) => sum + along(ramp, gone), 0),
      narrowed: way.rests.narrowed.map((ramp) => along(ramp, gone)),
      said: {
        steps: way.rests.said.steps.map((ramp) => along(ramp, gone)),
        choice: along(way.rests.said.choice, gone),
      },
    },
  };
}

/**
 * The stops that show the pedals in their rows: those after the ideas, each take's as it was read
 * (no pedal is corrected), up to the emulation. A version's pedals are holes on its tracks.
 */
const PEDALLED: ReadonlySet<Shows['the']> = new Set(['corrected', 'base', 'emulated']);

/**
 * The place on the line of versions whose changes are being made at a stage, or were made last: of
 * the version the holes are at or on their way to; null at the earliest, which changed nothing here,
 * and before the holes.
 */
export function changedAt({ holes, line }: Pick<Rests, 'holes' | 'line'>): number | null {
  if (holes <= 0) return null;
  const place = Math.ceil(line - 1e-6);
  return place > 0 ? place : null;
}

/**
 * The version the roll shows most at a stage on the line of versions, by its siglum: the one whose
 * changes are half made or more, the latest such, and the earliest before any.
 */
export const versionShown = ({ line }: Pick<Rests, 'line'>): string =>
  VERSIONS[clamp(Math.round(line), 0, VERSIONS.length - 1)];

/**
 * How much of the pedals the stops show at a stage: from the way to the corrections on, until the
 * readings turn into holes.
 */
export const pedalsOf = ({ left, right, rests }: Pick<Stage, 'left' | 'right' | 'rests'>): number =>
  PEDALLED.has(STOPS[left.stop].shows.the)
    ? 1 - rests.holes
    : PEDALLED.has(STOPS[right.stop].shows.the)
      ? right.amount
      : 0;

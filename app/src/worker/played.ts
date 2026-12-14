// What is played at a setting, note by note (shared/played.ts), made as a worker prepares the setting
// (the same scores, performances and sung line) but short of the voice's gestures and sound. It needs
// no worker: a page may call `pictureOf` on its own thread.
import { computeMillisecondsAt } from 'espressivo';
import {
  Clock,
  effortOf,
  presenceAt,
  readDynamics,
  readPerformance,
  repair,
  sungLine,
  turningPoints,
} from '../hummer/index.ts';
import type { Reduction } from '../reduction/types.ts';
import { emphasisOf, type Emphasis } from '../shared/emphasis.ts';
import { interp } from '../shared/math.ts';
import { mix, voiceElaboration } from '../shared/mix.ts';
import { temposOf, type Tempo } from '../shared/mpm.ts';
import { attribute } from '../shared/parse.ts';
import type { Picture, PictureClock, PictureMove, PictureNote, PictureVoice } from '../shared/played.ts';
import type { Setting } from '../shared/protocol.ts';
import { shapeOf, threshold } from '../shared/shape.ts';
import { QUARTER, type Ms, type Ticks } from '../shared/units.ts';
import { emphasised, voiceEmphasised, voiceOwn } from './emphasis.ts';
import { materials, type Materials, type Sources } from './materials.ts';
import { performedParts, pianoDynamics, pianoMpm } from './piano.ts';
import { performDynamics, performNotes, voiceMpm } from './prepare.ts';

/** What pictures are made from. */
export interface PictureTexts {
  /** The materials of the MPM as it is. */
  readonly materials: Materials;
  /** The reconstruction's MPM as it is. */
  readonly mpm: string;
  /** What is hummed (reduction/reduction.mei, read). */
  readonly melodic: Reduction;
}

/** The texts pictures are made from, for a page that makes them on its own thread. */
export const pictureTexts = (sources: Sources, melodic: Reduction): PictureTexts => ({
  materials: materials(sources),
  mpm: sources.mpm,
  melodic,
});

/** The tempo clock has a point at least this often, more where it bends. */
const CLOCK_STEP: Ticks = 60;
/** Where it bends: where a straight line strays further than this from the tempo, down to points this close. */
const CLOCK_WITHIN: Ms = 2;
const CLOCK_CLOSEST: Ticks = 7.5;
/**
 * A note's effort, and a key's loudness, is given about this often: how much of the voice is heard,
 * and the dynamics, move over seconds.
 */
const EFFORT_STEP: Ms = 100;

/** `at` of a note's time from `on` to `off` at even steps about `EFFORT_STEP` apart, both ends included. */
function stepsOver(on: Ms, off: Ms, at: (ms: Ms) => number): number[] {
  const steps = Math.max(1, Math.round((off - on) / EFFORT_STEP));
  return Array.from({ length: steps + 1 }, (_, j) => at(on + ((off - on) * j) / steps));
}

/**
 * Where an MPM's tempo map alone has a score date, in ms from the beginning, by espressivo's own
 * arithmetic (`computeMillisecondsAt`, summed over the instructions).
 */
export function tempoAt(mpm: string): (date: Ticks) => Ms {
  const tempos = temposOf(mpm);
  const ppq = Number(/\bpulsesPerQuarter="(\d+)"/.exec(mpm)?.[1] ?? QUARTER);
  // without a tempo espressivo goes at 100 quarters a minute
  if (tempos.length === 0) return (date) => (date * 60000) / (100 * ppq);
  const span = (i: number): Tempo & { endDate: number } => ({
    ...tempos[i],
    endDate: tempos.at(i + 1)?.date ?? Number.MAX_VALUE,
  });
  const starts = [0];
  for (let i = 0; i + 1 < tempos.length; i++)
    starts.push(starts[i] + computeMillisecondsAt(tempos[i + 1].date, span(i), ppq));
  return (date) => {
    const i = Math.max(
      0,
      tempos.findLastIndex((tempo) => tempo.date <= date),
    );
    return starts[i] + computeMillisecondsAt(date, span(i), ppq);
  };
}

/** An MPM's tempo clock (`Picture.clock`) from `first` to `last`, with a point on each of `dates`. */
export function tempoClock(mpm: string, first: Ticks, last: Ticks, dates: Iterable<Ticks>): PictureClock {
  const at = tempoAt(mpm);
  const wanted = new Set<Ticks>([first, last]);
  for (const tempo of temposOf(mpm)) wanted.add(tempo.date);
  for (const date of dates) wanted.add(date);
  for (let date = first; date < last; date += CLOCK_STEP) wanted.add(date);
  const points: [Ticks, Ms][] = [];
  /** The points between two where the tempo strays from the straight line between them. */
  const between = (a: Ticks, ma: Ms, b: Ticks, mb: Ms): void => {
    if (b - a < 2 * CLOCK_CLOSEST) return;
    const strays = (share: number): boolean =>
      Math.abs(at(a + share * (b - a)) - (ma + share * (mb - ma))) > CLOCK_WITHIN;
    if (![0.25, 0.5, 0.75].some(strays)) return;
    const middle = (a + b) / 2;
    const ms = at(middle);
    between(a, ma, middle, ms);
    points.push([middle, ms]);
    between(middle, ms, b, mb);
  };
  let before: readonly [Ticks, Ms] | null = null;
  for (const date of [...wanted].filter((d) => d >= first && d <= last).sort((a, b) => a - b)) {
    const ms = at(date);
    if (before) between(before[0], before[1], date, ms);
    points.push([date, ms]);
    before = [date, ms];
  }
  // only points ascending from the last one kept, in both
  const clock: [Ticks, Ms][] = [];
  for (const point of points) {
    const kept = clock.at(-1);
    if (!kept || (point[0] > kept[0] && point[1] > kept[1])) clock.push(point);
  }
  return clock;
}

/** A note's spelling, as an MSM note carries it. */
interface Spelling {
  readonly letter: string;
  readonly alter: number;
}

/**
 * Where each note of a score is written, by its id, how it is spelled where the score says, and
 * the last date any of them sounds on.
 */
function written(msm: string): {
  readonly dates: ReadonlyMap<string, Ticks>;
  readonly spellings: ReadonlyMap<string, Spelling>;
  readonly end: Ticks;
} {
  const dates = new Map<string, Ticks>();
  const spellings = new Map<string, Spelling>();
  let end = 0;
  for (const [tag] of msm.matchAll(/<note\b[^>]*>/g)) {
    const id = attribute(tag, 'xml:id');
    const date = Number(attribute(tag, 'date') ?? NaN);
    const duration = Number(attribute(tag, 'duration') ?? NaN);
    if (!Number.isFinite(date + duration)) continue;
    if (id) dates.set(id, date);
    const letter = attribute(tag, 'pitchname');
    const alter = Number(attribute(tag, 'accidentals') ?? NaN);
    if (id && letter !== null && Number.isFinite(alter)) spellings.set(id, { letter, alter });
    end = Math.max(end, date + duration);
  }
  return { dates, spellings, end };
}

/**
 * What is played over the whole piece at an elaboration (taken to `voiceElaboration`'s), with an
 * emphasis (taken within its bounds) or none.
 */
export function pictureOf(texts: PictureTexts, elaboration: number, emphasis?: Emphasis): Picture {
  const at = voiceElaboration(elaboration);
  const brought = emphasisOf(emphasis);
  const setting: Setting = brought ? { elaboration: at, emphasis: brought } : { elaboration: at };
  const shape = shapeOf(setting);
  const made = brought ? texts.materials.withMpm(emphasised(texts.mpm, brought)) : texts.materials;
  // the voice's own, timed as the piano's but far less exaggerated (worker/emphasis.ts)
  const sings = voiceOwn(brought) ? texts.materials.withMpm(voiceEmphasised(texts.mpm, brought)) : made;
  const piece = made.piece('piece');
  const score = written(piece.msm);
  const heard = mix(at);

  // the piano: the part that sounds, each key with the note it is and where that is written (where an
  // ornament plays grace notes in a note's place, espressivo performs the note under another date)
  const played = made.pianoScore(at).score;
  const performed = performedParts(played, shape);
  const sounding = (['piece', 'harmonies'] as const)
    .filter((part) => heard[part] > 0)
    .map((part) => ({ part, performance: performed[part]() }));
  // how loud the piece's keys go on: their velocity moving with the dynamics after they are struck
  const dynamics = heard.piece > 0 ? pianoDynamics(played, shape) : null;
  const level = (ms: Ms): number => (dynamics ? interp(ms / 1000, dynamics.times, dynamics.values) : 0);
  const again = /^(.*)-r(\d+)$/;
  const piano = sounding.flatMap(({ part, performance }): PictureNote[] => {
    const { dates: where, spellings } = written(part === 'piece' ? played.msm : played.harmonies);
    return performance.notes.map((n): PictureNote => {
      const struck = again.exec(n.id);
      const id = score.dates.has(n.id) ? n.id : struck && score.dates.has(struck[1]) ? struck[1] : undefined;
      return {
        ...(part === 'piece' && id !== undefined && { id }),
        ...(part === 'piece' && id !== undefined && id !== n.id && struck && { again: Number(struck[2]) }),
        pitch: n.pitch,
        date: where.get(n.id) ?? n.date,
        on: n.onMs,
        off: n.endMs,
        // as the piano strikes it (piano.ts)
        velocity: Math.max(1, n.velocity),
        ...(part === 'piece' &&
          dynamics && {
            loudness: stepsOver(n.onMs, n.endMs, (ms) =>
              Math.max(1, n.velocity + (level(ms) - level(n.onMs))),
            ),
          }),
        part,
        ...spellings.get(n.id),
      };
    });
  });
  piano.sort((a, b) => a.on - b.on);
  // the pedals of the part that sounds
  const moves = (pedal: 'sustain' | 'soft'): PictureMove[] =>
    sounding
      .flatMap(({ performance }) =>
        performance[pedal].map(({ date, ms, value }) => ({ date, at: ms, value })),
      )
      .sort((a, b) => a.at - b.at);

  // the voice: what it follows performed as for the humming, and the line the hummer sings over it
  const followed = sings.voiceScore(at);
  const mpm = voiceMpm(followed, shape);
  const { notes, sustain } = readPerformance(performNotes(followed, mpm, shape));
  repair(notes);
  const playhead = new Clock(notes, sustain);
  let voice: PictureVoice[] = [];
  if (heard.hum > 0) {
    const sung = sings.sung(at, texts.melodic);
    const dynamics = readDynamics(performDynamics(followed, mpm));
    const line = sungLine({
      reduction: sung,
      notes,
      sustain,
      clock: playhead,
      dynamics,
      turns: turningPoints(texts.mpm),
      threshold: threshold(shape),
    });
    const presence = line.heard;
    /** The dynamics at a time of the performance. */
    const curve = (ms: Ms): number => interp(ms / 1000, dynamics.times, dynamics.values);
    /**
     * How hard a note is sung at a time: its velocity moving with the dynamics from its onset on,
     * as the hummer has it, where so much of the voice is heard.
     */
    const effortAt = ({ velocity, onsetMs }: (typeof line.melody)[number], ms: Ms): number =>
      effortOf(velocity + curve(ms) - curve(onsetMs), presence ? presenceAt(presence, ms) : 1);
    // the line has a note for each the reduction writes, in its order
    voice = sung.events
      .filter((event) => event.kind === 'note')
      .map((event, k) => {
        const note = line.melody[k];
        const off = line.voice[k].off * 1000;
        return {
          pitch: note.pitch,
          date: event.start,
          end: event.end,
          on: note.onsetMs,
          off,
          effort: stepsOver(note.onsetMs, off, (ms) => effortAt(note, ms)),
        };
      });
  }

  return {
    elaboration: at,
    piano,
    voice,
    pedals: { sustain: moves('sustain'), soft: moves('soft') },
    clock: tempoClock(pianoMpm(piece.mpm, shape), 0, score.end, [
      ...piano.map((note) => note.date),
      ...voice.flatMap((note) => [note.date, note.end]),
    ]),
    playhead: playhead.ticks.map((tick, k) => [tick, playhead.ms[k]] as const),
  };
}

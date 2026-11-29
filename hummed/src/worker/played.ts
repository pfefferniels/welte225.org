// What is played at a setting, note by note (shared/played.ts): the piano's keys with where they are
// written, the line the voice hums with when it sings each note, the pedals' moves, and the clocks
// to lay them out by.
// It is made as a voice worker makes a setting it prepares: the same scores (materials.ts), the same
// performances (piano.ts, prepare.ts), the same line (the hummer's `sungLine`), so that the picture
// is of what `play()` plays there; it stops short of the voice's gestures and their sound.
//
// `pictureOf` needs no worker: a worker answers a request with it (worker.ts), and a page may call
// it on its own thread with the same texts (the first picture takes it half a second or so).
import { computeMillisecondsAt } from 'espressivo';
import { Clock, readDynamics, readPerformance, repair, sungLine, turningPoints } from '../hummer/index.ts';
import { mix, voiceElaboration } from '../playback/mix.ts';
import type { Reduction } from '../reduction/types.ts';
import { emphasisOf, type Emphasis } from '../shared/emphasis.ts';
import type { Picture, PictureClock, PictureMove, PictureNote, PictureVoice } from '../shared/played.ts';
import type { Setting } from '../shared/protocol.ts';
import type { Ms, Ticks } from '../shared/units.ts';
import { emphasised } from './emphasis.ts';
import { shapeOf, threshold } from './levels.ts';
import { materials, type Materials, type Sources } from './materials.ts';
import { performedParts, pianoMpm } from './piano.ts';
import { performDynamics, performNotes, voiceMpm } from './prepare.ts';

/** What pictures are made from. */
export interface PictureTexts {
  /** What the piano plays and the voice follows, of the MPM as it is (materials.ts). */
  readonly materials: Materials;
  /** The reconstruction's MPM as it is. */
  readonly mpm: string;
  /** What is hummed (reduction/reduction.mei, read). */
  readonly melodic: Reduction;
}

/**
 * The texts as files hold them, for a page that makes pictures on its own thread: the score and the
 * MPM (mpm/), the three reductions as MEI (reduction/halves.mei, quarters.mei, harmonies.mei), the
 * ids of the piece's top voice (data/melody.json), and what is hummed.
 */
export const pictureTexts = (sources: Sources, melodic: Reduction): PictureTexts => ({
  materials: materials(sources),
  mpm: sources.mpm,
  melodic,
});

/** A `<tempo>` as espressivo is handed it. */
interface Tempo {
  readonly date: Ticks;
  readonly bpm: number;
  readonly beatLength: number;
  readonly transitionTo?: number;
  readonly meanTempoAt?: number;
}

function temposOf(mpm: string): Tempo[] {
  const number = (tag: string, name: string): number | undefined => {
    const value = new RegExp(`\\s${name.replace('.', '\\.')}="([^"]*)"`).exec(tag)?.[1];
    return value === undefined || value === '' || !Number.isFinite(Number(value)) ? undefined : Number(value);
  };
  return [...mpm.matchAll(/<tempo\b[^>]*>/g)]
    .flatMap(([tag]): Tempo[] => {
      const date = number(tag, 'date');
      const bpm = number(tag, 'bpm');
      if (date === undefined || bpm === undefined) return [];
      const transitionTo = number(tag, 'transition.to');
      const meanTempoAt = number(tag, 'meanTempoAt');
      return [
        {
          date,
          bpm,
          beatLength: number(tag, 'beatLength') ?? 0.25,
          ...(transitionTo !== undefined && { transitionTo }),
          ...(meanTempoAt !== undefined && { meanTempoAt }),
        },
      ];
    })
    .sort((a, b) => a.date - b.date);
}

/** Between the dates asked for, the tempo clock has a point this often, and more where it bends. */
const CLOCK_STEP: Ticks = 60;
/** A straight line between two of its points is no further from the tempo than this, as far as points this close help. */
const CLOCK_WITHIN: Ms = 2;
const CLOCK_CLOSEST: Ticks = 7.5;

/**
 * Where an MPM's tempo map alone has a score date, in ms from the piece's beginning, as espressivo
 * reckons it when it performs (its own arithmetic, `computeMillisecondsAt`, summed over the
 * instructions): the time a note written there is struck at if nothing but the tempo moves it.
 */
export function tempoAt(mpm: string): (date: Ticks) => Ms {
  const tempos = temposOf(mpm);
  const ppq = Number(/\bpulsesPerQuarter="(\d+)"/.exec(mpm)?.[1] ?? 720);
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

/**
 * The tempo's clock of an MPM as it is performed (shared/played.ts, `Picture.clock`, says what it
 * is and is not), from `first` to `last`, with a point on each of `dates`.
 */
export function tempoClock(mpm: string, first: Ticks, last: Ticks, dates: Iterable<Ticks>): PictureClock {
  const at = tempoAt(mpm);
  const wanted = new Set<Ticks>([first, last]);
  for (const tempo of temposOf(mpm)) wanted.add(tempo.date);
  for (const date of dates) wanted.add(date);
  for (let date = first; date < last; date += CLOCK_STEP) wanted.add(date);
  const points: [Ticks, Ms][] = [];
  /** The points between two, where the tempo strays from the straight line between them. */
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
  // only points that go on from the last one kept, in both
  const clock: [Ticks, Ms][] = [];
  for (const point of points) {
    const kept = clock.at(-1);
    if (!kept || (point[0] > kept[0] && point[1] > kept[1])) clock.push(point);
  }
  return clock;
}

/** Where each note of a score is written, by its id, and the last date any of them sounds on. */
function written(msm: string): { readonly dates: ReadonlyMap<string, Ticks>; readonly end: Ticks } {
  const dates = new Map<string, Ticks>();
  let end = 0;
  for (const [tag] of msm.matchAll(/<note\b[^>]*>/g)) {
    const id = /\sxml:id="([^"]*)"/.exec(tag)?.[1];
    const date = Number(/\sdate="([^"]*)"/.exec(tag)?.[1]);
    const duration = Number(/\sduration="([^"]*)"/.exec(tag)?.[1]);
    if (!Number.isFinite(date + duration)) continue;
    if (id) dates.set(id, date);
    end = Math.max(end, date + duration);
  }
  return { dates, end };
}

/**
 * What is played at an elaboration, with an emphasis' instructions brought out or as the MPM is:
 * the picture of the whole piece there. The elaboration is taken to the setting the voice is
 * rendered for and the emphasis within its bounds, as `play()` takes them.
 */
export function pictureOf(texts: PictureTexts, elaboration: number, emphasis?: Emphasis): Picture {
  const at = voiceElaboration(elaboration);
  const brought = emphasisOf(emphasis);
  const setting: Setting = brought ? { elaboration: at, emphasis: brought } : { elaboration: at };
  const shape = shapeOf(setting);
  const made = brought ? texts.materials.withMpm(emphasised(texts.mpm, brought)) : texts.materials;
  const piece = made.piece('piece');
  const score = written(piece.msm);
  const heard = mix(at);

  // the piano: the part that sounds, each key with the note it is and where that is written. (Where
  // an ornament of the MPM plays a figure of grace notes in a note's place, espressivo performs
  // the note under another date, struck early; it is written where the score has it.)
  const played = made.pianoScore(at).score;
  const performed = performedParts(played, shape);
  const sounding = (['piece', 'harmonies'] as const)
    .filter((part) => heard[part] > 0)
    .map((part) => ({ part, performance: performed[part]() }));
  const again = /^(.*)-r(\d+)$/;
  const piano = sounding.flatMap(({ part, performance }): PictureNote[] => {
    const where = written(part === 'piece' ? played.msm : played.harmonies).dates;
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
        // a key is struck at 1 at the least (piano.ts)
        velocity: Math.max(1, n.velocity),
        part,
      };
    });
  });
  piano.sort((a, b) => a.on - b.on);
  // the pedals, as that part is played with them
  const moves = (pedal: 'sustain' | 'soft'): PictureMove[] =>
    sounding
      .flatMap(({ performance }) =>
        performance[pedal].map(({ date, ms, value }) => ({ date, at: ms, value })),
      )
      .sort((a, b) => a.at - b.at);

  // the voice: what it follows performed as for the humming, and the line the hummer sings of it
  const followed = made.voiceScore(at);
  const mpm = voiceMpm(followed, shape);
  const { notes, sustain } = readPerformance(performNotes(followed, mpm, shape));
  repair(notes);
  const playhead = new Clock(notes, sustain);
  let voice: PictureVoice[] = [];
  if (heard.hum > 0) {
    const sung = made.sung(at, texts.melodic);
    const line = sungLine({
      reduction: sung,
      notes,
      sustain,
      clock: playhead,
      dynamics: readDynamics(performDynamics(followed, mpm)),
      turns: turningPoints(texts.mpm),
      threshold: threshold(shape),
    });
    // the line has a note for each the reduction writes, in its order: taken up where the melody
    // has it, held as the voice holds it
    voice = sung.events
      .filter((event) => event.kind === 'note')
      .map((event, k) => ({
        pitch: line.melody[k].pitch,
        date: event.start,
        end: event.end,
        on: line.melody[k].onsetMs,
        off: line.voice[k].off * 1000,
      }));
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

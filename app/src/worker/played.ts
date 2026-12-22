// What is played at a setting, note by note (shared/played.ts), made as a worker prepares the setting
// (the same scores, performances and sung line) but short of the voice's gestures and sound. It needs
// no worker: a page may call `pictureOf` on its own thread.
import { pairwise, type MpmRecord } from 'espressivo';
import { Clock, effortOf, presenceAt, sungLine, turningPoints, type DynamicsCurve } from '../hummer/index.ts';
import type { Reduction } from '../reduction/types.ts';
import { emphasisOf, type Emphasis } from '../shared/emphasis.ts';
import { interp } from '../shared/math.ts';
import { mix, voiceElaboration } from '../shared/mix.ts';
import type { Note, Performance } from '../shared/performance.ts';
import type { Picture, PictureClock, PictureMove, PictureNote, PictureVoice } from '../shared/played.ts';
import type { Setting } from '../shared/protocol.ts';
import { scoreNotes, type ScoreNote } from '../shared/score.ts';
import { shapeOf, threshold, type Shape } from '../shared/shape.ts';
import { tempoAt, temposOf } from '../shared/tempo.ts';
import type { Ms, Ticks } from '../shared/units.ts';
import { emphasised, voiceEmphasised, voiceOwn } from './emphasis.ts';
import { materials, type Materials, type Sources } from './materials.ts';
import { performedParts, pianoDynamics, pianoMpm } from './piano.ts';
import { performDynamics, performNotes, voiceMpm, type VoicePerformance } from './prepare.ts';
import { strikeOf } from './repeats.ts';

/** What pictures are made from. */
export interface PictureTexts {
  /** The materials of the MPM as it is. */
  readonly materials: Materials;
  /** The reconstruction's MPM as it is. */
  readonly mpm: MpmRecord;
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

/** A point of a clock: a score date, and when it comes. */
type ClockPoint = PictureClock[number];

/**
 * The points between two of them where the clock `at` strays from the straight line between them, in
 * order, down to points `CLOCK_CLOSEST` apart.
 */
function bends(at: (date: Ticks) => Ms, from: ClockPoint, to: ClockPoint): ClockPoint[] {
  const [a, startMs] = from;
  const [b, endMs] = to;
  if (b - a < 2 * CLOCK_CLOSEST) return [];
  const strays = (share: number): boolean =>
    Math.abs(at(a + share * (b - a)) - (startMs + share * (endMs - startMs))) > CLOCK_WITHIN;
  if (![0.25, 0.5, 0.75].some(strays)) return [];
  const date = (a + b) / 2;
  const middle: ClockPoint = [date, at(date)];
  return [...bends(at, from, middle), middle, ...bends(at, middle, to)];
}

/**
 * An MPM's tempo clock (`Picture.clock`) from `first` to `last`, with a point on each of `dates`, and
 * no point that does not come after the one before it.
 */
export function tempoClock(mpm: MpmRecord, first: Ticks, last: Ticks, dates: Iterable<Ticks>): PictureClock {
  const at = tempoAt(mpm);
  const steps = Array.from(
    { length: Math.ceil((last - first) / CLOCK_STEP) },
    (_, k) => first + k * CLOCK_STEP,
  );
  const wanted = new Set([first, last, ...temposOf(mpm).map((tempo) => tempo.startDate), ...dates, ...steps]);
  const points = [...wanted]
    .filter((date) => date >= first && date <= last)
    .sort((a, b) => a - b)
    .map((date): ClockPoint => [date, at(date)]);
  const clock: ClockPoint[] = [];
  for (const point of [
    ...points.slice(0, 1),
    ...pairwise(points).flatMap(([from, to]) => [...bends(at, from, to), to]),
  ]) {
    const kept = clock.at(-1);
    if (!kept || (point[0] > kept[0] && point[1] > kept[1])) clock.push(point);
  }
  return clock;
}

/** The notes of a score by their ids. */
const byId = (notes: readonly ScoreNote[]): ReadonlyMap<string, ScoreNote> =>
  new Map(notes.filter((note) => note.id !== '').map((note) => [note.id, note]));

/** The keys of a reduction's chords: each where the reduction (`written`) has it. */
const harmoniesNotes = (performance: Performance, written: ReadonlyMap<string, ScoreNote>): PictureNote[] =>
  performance.notes.map((note) => keyOf(note, 'harmonies', written));

/**
 * The keys of the piece, as it is or struck again (`written`): each with the note of the piece it is,
 * and which strike again, and how loud it goes on, moving with the dynamics after it is struck.
 */
function pieceNotes(
  performance: Performance,
  written: ReadonlyMap<string, ScoreNote>,
  piece: ReadonlyMap<string, ScoreNote>,
  dynamics: DynamicsCurve,
): PictureNote[] {
  const level = (ms: Ms): number => interp(ms / 1000, dynamics.times, dynamics.values);
  const nameOf = (id: string): { readonly id?: string; readonly again?: number } => {
    if (piece.has(id)) return { id };
    const strike = strikeOf(id);
    return strike.k > 0 && piece.has(strike.id) ? { id: strike.id, again: strike.k } : {};
  };
  return performance.notes.map((note) => ({
    ...nameOf(note.id),
    ...keyOf(note, 'piece', written),
    loudness: stepsOver(note.onMs, note.endMs, (ms) =>
      Math.max(1, note.velocity + (level(ms) - level(note.onMs))),
    ),
  }));
}

/** A key of the piano as it is pressed, where it is written, and how it is spelled where the score says. */
// [knowledge] Where an ornament plays grace notes in a note's place, espressivo performs the note under
// another date than the one it is written at.
const keyOf = (
  { id, pitch, date, onMs, endMs, velocity }: Note,
  part: PictureNote['part'],
  written: ReadonlyMap<string, ScoreNote>,
): PictureNote => ({
  pitch,
  date: written.get(id)?.date ?? date,
  on: onMs,
  off: endMs,
  velocity: Math.max(1, velocity),
  part,
  ...written.get(id)?.spelling,
});

/** The voice's notes over what it follows as it is performed: one for each the reduction writes. */
function voiceNotes(
  sung: Reduction,
  { performance, dynamics }: VoicePerformance,
  clock: Clock,
  mpm: MpmRecord,
  shape: Shape,
): PictureVoice[] {
  const { melody, voice, heard } = sungLine({
    reduction: sung,
    notes: performance.notes,
    sustain: performance.sustain,
    clock,
    dynamics,
    turns: turningPoints(mpm),
    threshold: threshold(shape),
  });
  const level = (ms: Ms): number => interp(ms / 1000, dynamics.times, dynamics.values);
  return sung.events
    .filter((event) => event.kind === 'note')
    .map(({ start, end }, k) => {
      const { pitch, velocity, onsetMs } = melody[k];
      const off = voice[k].off * 1000;
      return {
        pitch,
        date: start,
        end,
        on: onsetMs,
        off,
        effort: stepsOver(onsetMs, off, (ms) =>
          effortOf(velocity + level(ms) - level(onsetMs), heard ? presenceAt(heard, ms) : 1),
        ),
      };
    });
}

/**
 * What is played over the whole piece at an elaboration (taken to `voiceElaboration`'s), with an
 * emphasis (taken within its bounds) or none: the parts of the piano that sound, and the voice.
 */
export function pictureOf(
  { materials: plain, mpm, melodic }: PictureTexts,
  elaboration: number,
  emphasis?: Emphasis,
): Picture {
  const at = voiceElaboration(elaboration);
  const brought = emphasisOf(emphasis);
  const setting: Setting = brought ? { elaboration: at, emphasis: brought } : { elaboration: at };
  const shape = shapeOf(setting);
  const made = brought ? plain.withMpm(emphasised(mpm, brought)) : plain;
  const sings = voiceOwn(brought) ? plain.withMpm(voiceEmphasised(mpm, brought)) : made;
  const heard = mix(at);

  const piece = made.piece('piece');
  const pieceScore = scoreNotes(piece.msm);
  const { score } = made.pianoScore(at);
  const performed = performedParts(score, shape);
  const pieceKeys = heard.piece > 0 ? performed.piece() : null;
  const harmoniesKeys = heard.harmonies > 0 ? performed.harmonies() : null;
  const piano = [
    ...(pieceKeys
      ? pieceNotes(
          pieceKeys,
          byId(scoreNotes(score.piece.msm)),
          byId(pieceScore),
          pianoDynamics(score, shape),
        )
      : []),
    ...(harmoniesKeys ? harmoniesNotes(harmoniesKeys, byId(scoreNotes(score.harmonies.msm))) : []),
  ].sort((a, b) => a.on - b.on);
  const moves = (pedal: 'sustain' | 'soft'): PictureMove[] =>
    [pieceKeys, harmoniesKeys]
      .flatMap((part) => part?.[pedal] ?? [])
      .map(({ date, ms, value }) => ({ date, at: ms, value }))
      .sort((a, b) => a.at - b.at);

  const followed = sings.voiceScore(at);
  const followedMpm = voiceMpm(followed, shape);
  const performance = performNotes(followed, followedMpm, shape);
  const playhead = new Clock(performance.notes, performance.sustain);
  const voice =
    heard.hum > 0
      ? voiceNotes(
          sings.sung(at, melodic),
          { performance, dynamics: performDynamics(followed, followedMpm) },
          playhead,
          mpm,
          shape,
        )
      : [];

  const end = pieceScore.reduce((latest, note) => Math.max(latest, note.date + note.duration), 0);
  return {
    elaboration: at,
    piano,
    voice,
    pedals: { sustain: moves('sustain'), soft: moves('soft') },
    clock: tempoClock(pianoMpm(piece.mpm, shape), 0, end, [
      ...piano.map((note) => note.date),
      ...voice.flatMap((note) => [note.date, note.end]),
    ]),
    playhead: playhead.ticks.map((tick, k) => [tick, playhead.ms[k]] as const),
  };
}

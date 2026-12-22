// The player without sound (the page with `?silent`): it performs the piece with espressivo on the
// page's own thread and keeps a passage's time by that performance, reporting where it is for as
// long as the passage lasts; what is played at a setting it pictures as the workers do
// (worker/played.ts). No worker is started.
import type { MsmRecord } from 'espressivo';
import { readReduction } from '../reduction/mei.ts';
import type { Score } from '../shared/documents.ts';
import { emphasisKey, type Emphasis } from '../shared/emphasis.ts';
import { fetchedText } from '../shared/files.ts';
import { groupBy } from '../shared/math.ts';
import { scoreNotes } from '../shared/score.ts';
import type { Ms, Ticks } from '../shared/units.ts';
import { emphasised } from '../worker/emphasis.ts';
import { pictureOf, pictureTexts, type PictureTexts } from '../worker/played.ts';
import { along } from './geometry.ts';
import { keptOr, type Kept } from './kept.ts';
import type { PassageListeners, PassagePlayer, PerformedNote, Picture } from './passage.ts';
import { perform } from './rendering.ts';

/** How many performances and pictures with something brought out are kept. */
const KEPT = 12;
/** How often the playhead is reported. */
const TICK: Ms = 30;

const keyOf = (emphasis?: Emphasis): string => (emphasis ? emphasisKey(emphasis) : '');

/** When the first note of each date of the score is struck in a performance, as time goes on. */
// [knowledge] A chord rolled ahead of its beat can begin before the one before it, so not every date
// has a point.
function clockOf(
  msm: MsmRecord,
  performed: ReadonlyMap<string, PerformedNote>,
): { readonly ticks: readonly Ticks[]; readonly ms: readonly Ms[] } {
  const struck = scoreNotes(msm).flatMap(({ id, date }) => {
    const note = performed.get(id);
    return note ? [{ date, on: note.on }] : [];
  });
  const firsts = [...groupBy(struck, ({ date }) => date)]
    .map(([date, chord]) => ({ date, on: Math.min(...chord.map(({ on }) => on)) }))
    .sort((a, b) => a.date - b.date);
  const kept: { readonly date: Ticks; readonly on: Ms }[] = [];
  for (const first of firsts) if (first.on > (kept.at(-1)?.on ?? -Infinity)) kept.push(first);
  return { ticks: kept.map(({ date }) => date), ms: kept.map(({ on }) => on) };
}

/** The player; `sources` are the score and the MPM, once the page has loaded them. */
export function silentPlayer(sources: Promise<Score>): PassagePlayer {
  const performances: Kept<ReadonlyMap<string, PerformedNote>> = new Map();
  const pictures: Kept<Picture> = new Map();
  let texts: Promise<PictureTexts> | null = null;
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let heard: PassageListeners | null = null;

  const notes = (emphasis?: Emphasis): Promise<ReadonlyMap<string, PerformedNote>> =>
    keptOr(performances, keyOf(emphasis), !emphasis, KEPT, async () => {
      const { msm, mpm } = await sources;
      return perform({ msm, mpm: emphasised(mpm, emphasis) }).notes;
    });

  /** What the pictures are made from: the score and the MPM, the reductions, what is hummed. */
  const load = async (): Promise<PictureTexts> => {
    const [{ msm, mpm }, halves, quarters, accompaniment, melody, melodic] = await Promise.all([
      sources,
      fetchedText('reduction/halves.mei'),
      fetchedText('reduction/quarters.mei'),
      fetchedText('reduction/harmonies.mei'),
      fetchedText('data/melody.json'),
      fetchedText('reduction/reduction.mei'),
    ]);
    return pictureTexts(
      { msm, mpm, halves, quarters, accompaniment, melody: JSON.parse(melody) as string[] },
      readReduction(new DOMParser().parseFromString(melodic, 'application/xml').documentElement),
    );
  };

  const picture = (elaboration: number, emphasis?: Emphasis): Promise<Picture> =>
    keptOr(pictures, `${elaboration} ${keyOf(emphasis)}`, !emphasis, KEPT, async () => {
      const made = await (texts ??= load());
      return pictureOf(made, elaboration, emphasis);
    });

  const stop = (): void => {
    turn += 1;
    clearTimeout(timer);
    const listeners = heard;
    heard = null;
    listeners?.onState?.('stopped');
  };

  return {
    notes,
    picture,
    stop,
    // nothing sounds, so there is no voice to draw
    voice: () => undefined,
    unlock: () => undefined,
    sampled: () => null,
    play: async (request, listeners = {}) => {
      stop();
      const mine = ++turn;
      heard = listeners;
      listeners.onState?.('preparing');
      const [performed, { msm }] = await Promise.all([notes(request.emphasis), sources]);
      if (mine !== turn) return;
      const clock = clockOf(msm, performed);
      const from = along(clock.ticks, clock.ms, request.from);
      const until = along(clock.ticks, clock.ms, request.to);
      const began = performance.now();
      listeners.onState?.('playing');
      const step = (): void => {
        if (mine !== turn) return;
        const ms = from + performance.now() - began;
        if (ms >= until) {
          stop();
          return;
        }
        listeners.onTick?.(along(clock.ms, clock.ticks, ms));
        timer = setTimeout(step, TICK);
      };
      step();
    },
  };
}

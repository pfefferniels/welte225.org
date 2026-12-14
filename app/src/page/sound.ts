// The player without sound (the page with `?silent`): it performs the piece with espressivo on the
// page's own thread and keeps a passage's time by that performance, reporting where it is for as
// long as the passage lasts; what is played at a setting it pictures as the workers do
// (worker/played.ts). No worker is started.
import { readReduction } from '../reduction/mei.ts';
import { emphasisKey, type Emphasis } from '../shared/emphasis.ts';
import { fetchedText } from '../shared/files.ts';
import { attribute } from '../shared/parse.ts';
import type { Ms, Ticks } from '../shared/units.ts';
import { emphasised } from '../worker/emphasis.ts';
import { pictureOf, pictureTexts, type PictureTexts } from '../worker/played.ts';
import { along } from './geometry.ts';
import { keptOr, type Kept } from './kept.ts';
import type { PassageListeners, PassagePlayer, PerformedNote, Picture } from './passage.ts';
import { perform, quietly } from './rendering.ts';

/** How many performances and pictures with something brought out are kept. */
const KEPT = 12;
/** How often the playhead is reported. */
const TICK: Ms = 30;

const keyOf = (emphasis?: Emphasis): string => (emphasis ? emphasisKey(emphasis) : '');

/** When the first note of each date of the score is struck in a performance. */
function clockOf(msm: string, performed: ReadonlyMap<string, PerformedNote>): { ticks: Ticks[]; ms: Ms[] } {
  const struck = new Map<Ticks, Ms>();
  for (const [tag] of msm.matchAll(/<note\b[^>]*>/g)) {
    const id = attribute(tag, 'xml:id');
    const date = Number(attribute(tag, 'date') ?? NaN);
    const note = id === null ? undefined : performed.get(id);
    if (note && Number.isFinite(date)) struck.set(date, Math.min(struck.get(date) ?? Infinity, note.on));
  }
  const ticks: Ticks[] = [];
  const ms: Ms[] = [];
  for (const [date, on] of [...struck].sort((a, b) => a[0] - b[0])) {
    // a chord rolled ahead of its beat can begin before the one before it: time only goes on
    if (ms.length > 0 && on <= ms[ms.length - 1]) continue;
    ticks.push(date);
    ms.push(on);
  }
  return { ticks, ms };
}

/** The player; `sources` are the score and the MPM, once the page has loaded them. */
export function silentPlayer(
  sources: Promise<{ readonly msm: string; readonly mpm: string }>,
): PassagePlayer {
  const performances: Kept<ReadonlyMap<string, PerformedNote>> = new Map();
  const pictures: Kept<Picture> = new Map();
  let texts: Promise<PictureTexts> | null = null;
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let heard: PassageListeners | null = null;

  const notes = (emphasis?: Emphasis): Promise<ReadonlyMap<string, PerformedNote>> =>
    keptOr(performances, keyOf(emphasis), !emphasis, KEPT, async () => {
      const { msm, mpm } = await sources;
      return perform(
        msm,
        quietly(() => emphasised(mpm, emphasis)),
      ).notes;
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
      return quietly(() => pictureOf(made, elaboration, emphasis));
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

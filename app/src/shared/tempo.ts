// An MPM's tempo map as espressivo reckons with it.
import {
  millisecondsAt,
  pulsesPerQuarterOf,
  scanl,
  TEMPO_MAP,
  tempoReadingsOf,
  type MpmRecord,
  type Tempo,
} from 'espressivo';
import { performanceOf } from './documents.ts';
import type { Ms, Ticks } from './units.ts';

/** The MPM's global tempos in score order, each up to where the next begins. */
export function temposOf(mpm: MpmRecord): Tempo[] {
  const { global } = performanceOf(mpm);
  const map = global.maps.get(TEMPO_MAP);
  return map ? tempoReadingsOf(map, global, global).filter((tempo) => tempo !== null) : [];
}

/** When each of the tempos begins, in ms from the first, by the tempos alone. */
export function startsOf(tempos: readonly Tempo[], pulsesPerQuarter: number): readonly Ms[] {
  const lengths = tempos.slice(0, -1).map((tempo) => millisecondsAt(tempo.endDate, tempo, pulsesPerQuarter));
  return tempos.length === 0 ? [] : scanl(lengths, 0, (start, length) => start + length);
}

/** The bpm, in quarters, espressivo goes at without a tempo. */
const DEFAULT_BPM = 100;

/** When a score date comes by the MPM's tempo map alone, in ms from the beginning. */
export function tempoAt(mpm: MpmRecord): (date: Ticks) => Ms {
  const tempos = temposOf(mpm);
  const pulsesPerQuarter = pulsesPerQuarterOf(performanceOf(mpm).performance);
  if (tempos.length === 0) return (date) => (date * 60000) / (DEFAULT_BPM * pulsesPerQuarter);
  const starts = startsOf(tempos, pulsesPerQuarter);
  return (date) => {
    const i = Math.max(
      0,
      tempos.findLastIndex((tempo) => tempo.startDate <= date),
    );
    return starts[i] + millisecondsAt(date, tempos[i], pulsesPerQuarter);
  };
}

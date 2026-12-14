// Articulators moved in the tract states themselves. VocalTractLab's consonant gestures set every
// tract parameter to a vowel context's prototype (the jaw down, the lips apart), which inside a hum
// sounds like an 'Ä'; here only the articulator's own parameters move, towards the /u/ context's
// values (nearest the hum), and the rest keeps the hum's shape.
import { ease } from '../shared/math.ts';
import type { Ms } from '../shared/units.ts';

/** VocalTractLab's tract parameters, in the speaker's order (data/hummer.speaker.xml). */
export const TRACT_PARAMS = [
  'HX',
  'HY',
  'JX',
  'JA',
  'LP',
  'LD',
  'VS',
  'VO',
  'TCX',
  'TCY',
  'TTX',
  'TTY',
  'TBX',
  'TBY',
  'TRX',
  'TRY',
  'TS1',
  'TS2',
  'TS3',
] as const;
export type TractParam = (typeof TRACT_PARAMS)[number];
export type ArticulatorTarget = Readonly<Partial<Record<TractParam, number>>>;

/** The tongue tip closed at the ridge behind the teeth: the speaker's tt-alveolar-closure(u). */
export const TONGUE_TIP_CLOSURE: ArticulatorTarget = { TTX: 4.57, TTY: -0.02, TS3: 0 };

/** How far the velum is open while the voice hums (cm²): the hum goes out through the nose. */
export const HUM_VELUM = 0.3;

/**
 * The velum open as the hum has it, for an 'n' where the lips are open: there the open score keeps
 * the nose shut (the vowel is an "a", not a nasal one), and the tongue's closure would stop the voice
 * as a 'd' does; through the nose it sounds on.
 */
export const VELUM_NASAL: ArticulatorTarget = { VO: HUM_VELUM };

/**
 * The velum shut, as VocalTractLab's neutral has it: behind the closed lips the voice stops at once,
 * and starts again through the nose as the velum opens (its gestures would take some 85 ms to close it).
 */
export const VELUM_SHUT: ArticulatorTarget = { VO: -0.1 };

/**
 * The tongue, the jaw and the hyoid as the speaker's "a" has them: where they go behind the closed
 * lips before the mouth opens, so that the lips part on an "a" and not on the hum's forward tongue.
 */
export const TONGUE_A: ArticulatorTarget = {
  HX: 0.1667,
  HY: -3.9392,
  JX: 0,
  JA: -4.1498,
  TCX: 0.1524,
  TCY: -1.8333,
  TTX: 4.2474,
  TTY: -1.694,
  TBX: 2.5488,
  TBY: -0.675,
  TRX: -2.8371,
  TRY: -2.9034,
  TS1: 0.2064,
  TS2: 0.0384,
  TS3: 0.1488,
};

/**
 * An articulator held at a target from `from` until `until` (ms of the rendering), coming in over
 * `inMs` before and going out over `outMs` after (`IN` and `OUT` if not given).
 */
export interface ArticulatorMove {
  readonly to: ArticulatorTarget;
  readonly from: Ms;
  readonly until: Ms;
  readonly inMs?: Ms;
  readonly outMs?: Ms;
}

/** How long a move takes to come in (before `from`) and to go out (after `until`), by default. */
const IN: Ms = 25;
const OUT: Ms = 30;
/** A move begins going out this long before its `until`, so that a consonant lets go as the note begins. */
const LET_GO: Ms = 5;

/**
 * Apply moves to tract states, in place and in order: `tract` holds `count` states of `params` values
 * each, `msPerState` apart.
 */
export function moveArticulators(
  tract: Float64Array,
  count: number,
  params: number,
  msPerState: number,
  moves: readonly ArticulatorMove[],
): void {
  for (const m of moves) {
    const coming = m.inMs ?? IN;
    const going = m.outMs ?? OUT;
    const first = Math.max(0, Math.floor((m.from - coming) / msPerState));
    const last = Math.min(count - 1, Math.ceil((m.until + going) / msPerState));
    for (let i = first; i <= last; i++) {
      const t = i * msPerState;
      const e = Math.min(
        ease((t - (m.from - coming)) / coming),
        ease((m.until + going - LET_GO - t) / going),
      );
      for (const [name, value] of Object.entries(m.to)) {
        const k = i * params + TRACT_PARAMS.indexOf(name as TractParam);
        tract[k] += e * (value - tract[k]);
      }
    }
  }
}

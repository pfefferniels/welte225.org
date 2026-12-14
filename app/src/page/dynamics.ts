// The dynamics a version of the roll plays: what the Welte-Mignon T-100's nuancing bellows make of
// its expression holes, the treble's and the bass's, as welte-mignon-emulator models them with the
// regulated instrument: the consensus of the fitted instruments' shapes, regulated to the timings
// of Welte's own control roll, the Skalarolle T 100. That is how Roll Desk's emulation
// (linked-rolls, `welteT100System`) plays a version unless told otherwise. The paper runs under
// the tracker bar as Welte's spool takes it up; each scan row of it has a velocity for either half
// of the keyboard, mapped from the bellows' travel between the rails as linked-rolls maps it:
// piano at the bottom rail, mezzoforte at the Mezzoforte hook, forte at the top rail.
import {
  clamp,
  DEFAULT_PUNCH_MM,
  geometryInMm,
  Grid,
  mezzoforteTravel,
  paperSeconds,
  ROWS_PER_MM,
  TRACKER_BORE_MM,
  travelBetweenRails,
  WELTE_SPOOL,
} from 'welte-mignon-emulator';
import {
  aperturePorts,
  pneumaticModel,
  REGULATED,
  type Action,
  type Control,
  type Half,
  type Punch,
} from 'welte-mignon-emulator/t100';
import type { AxisMm, RollSymbol } from './layers/types.ts';
import type { Timeline } from './versions.ts';

/** The velocities at the rails and the hook, as linked-rolls has them by default. */
export const LEVELS = { piano: 35, mezzoforte: 60, forte: 90 } as const;

/** The halves of the keyboard the expression works on, the treble first. */
export const HALVES: readonly Half[] = ['treble', 'bass'];

/** Paper the curves run on past the last hole, so that a last swell or fall completes. */
const RUN_OUT: AxisMm = 100;

/** What each expression hole works, in the emulator's terms, as linked-rolls reads the T-100's codes. */
const CODES: Readonly<Record<string, readonly [Control, Action]>> = {
  MezzoforteOn: ['mezzoforte', 'on'],
  MezzoforteOff: ['mezzoforte', 'off'],
  SlowCrescendoOn: ['crescendo', 'on'],
  SlowCrescendoOff: ['crescendo', 'off'],
  ForzandoOn: ['sforzando', 'on'],
  ForzandoOff: ['sforzando', 'off'],
  SustainPedalOn: ['sustainPedal', 'on'],
  SustainPedalOff: ['sustainPedal', 'off'],
  SoftPedalOn: ['hammerRail', 'on'],
  SoftPedalOff: ['hammerRail', 'off'],
  MotorOn: ['windResistance', 'on'],
  MotorOff: ['windResistance', 'off'],
  Rewind: ['rewind', 'on'],
  ElectricCutOff: ['electricCutoff', 'on'],
};

const isHalf = (scope: string | undefined): scope is Half => scope === 'treble' || scope === 'bass';

/**
 * The velocity at a travel of the bellows between the rails (0 bottom, 1 top), the Mezzoforte hook
 * at `hook`: straight from piano to mezzoforte below it, from mezzoforte to forte above.
 */
export const velocityOf = (travel: number, hook: number): number => {
  const at = clamp(travel, 0, 1);
  return at <= hook
    ? LEVELS.piano + (at / hook) * (LEVELS.mezzoforte - LEVELS.piano)
    : LEVELS.mezzoforte + ((at - hook) / (1 - hook)) * (LEVELS.forte - LEVELS.mezzoforte);
};

/** Where the rows of the curves lie on the roll's axis: the first row's place and how many there are. */
export interface Paper {
  readonly origin: AxisMm;
  readonly rows: number;
}

/** The paper under every symbol of the roll, and run out past the last. */
export const paperOf = (symbols: readonly Pick<RollSymbol, 'from' | 'to'>[]): Paper => {
  const origin = Math.min(0, ...symbols.map(({ from }) => from));
  const end = Math.max(origin, ...symbols.map(({ to }) => to));
  return { origin, rows: Math.ceil((end + RUN_OUT - origin) * ROWS_PER_MM) + 1 };
};

/** The row of paper at a place on the roll's axis, fractional between rows. */
export const rowAtMm = (paper: Paper, mm: AxisMm): number => (mm - paper.origin) * ROWS_PER_MM;

/** The punches the expression holes among `symbols` are read as: their control, latched on or off. */
export const punchesOf = (
  symbols: readonly Pick<RollSymbol, 'kind' | 'type' | 'scope' | 'from' | 'to'>[],
  paper: Paper,
): Punch[] =>
  symbols.flatMap(({ kind, type, scope, from, to }): Punch[] => {
    const code = type === undefined ? undefined : CODES[type];
    if (kind !== 'expression' || !code || !isHalf(scope)) return [];
    const [control, action] = code;
    return [{ half: scope, control, action, rowOn: rowAtMm(paper, from), rowOff: rowAtMm(paper, to) }];
  });

/** A version's velocities, a row of paper each, for either half. */
export type Dynamics = Readonly<Record<Half, Float32Array>>;

/** What the regulated instrument plays from the expression holes among `symbols`, over `paper`. */
export function dynamicsOf(
  symbols: readonly Pick<RollSymbol, 'kind' | 'type' | 'scope' | 'from' | 'to'>[],
  paper: Paper,
): Dynamics {
  const times = new Float64Array(paper.rows).map((_, row) =>
    paperSeconds(WELTE_SPOOL, row / ROWS_PER_MM / 10),
  );
  const grid = new Grid(0, times);
  const ports = aperturePorts(
    grid,
    punchesOf(symbols, paper),
    geometryInMm(DEFAULT_PUNCH_MM, TRACKER_BORE_MM),
  );
  const curveOf = (half: Half): Float32Array => {
    const params = REGULATED[half];
    const travel = travelBetweenRails(pneumaticModel.run({ grid, half, ports }, params), params);
    const hook = clamp(mezzoforteTravel(params), 0.01, 0.99);
    return Float32Array.from(travel, (one) => velocityOf(one, hook));
  };
  return { treble: curveOf('treble'), bass: curveOf('bass') };
}

/** The velocity a curve has at a place on the roll's axis: that of the row there, the nearest at either end. */
export const velocityAt = (curve: Float32Array, paper: Paper, mm: AxisMm): number =>
  curve[clamp(Math.round(rowAtMm(paper, mm)), 0, curve.length - 1)];

/**
 * The dynamics of the versions on the line, each worked out when first asked for (a version's take
 * a tenth of a second or so), over the paper under all their holes.
 */
export class Curves {
  readonly paper: Paper;
  readonly #symbols: readonly (readonly RollSymbol[])[];
  readonly #made: (Dynamics | undefined)[];

  constructor(timeline: Pick<Timeline, 'holes' | 'versions'>) {
    this.paper = paperOf(timeline.holes.map(({ symbol }) => symbol));
    this.#symbols = timeline.versions.map(({ place }) =>
      timeline.holes.flatMap(({ symbol, in: inn }) => (inn[place] ? [symbol] : [])),
    );
    this.#made = this.#symbols.map(() => undefined);
  }

  /** The dynamics of the version at `place` on the line. */
  at(place: number): Dynamics {
    return (this.#made[place] ??= dynamicsOf(this.#symbols[place], this.paper));
  }

  /** The place of the first version not yet worked out; null once all are. */
  get pending(): number | null {
    const place = this.#made.indexOf(undefined);
    return place < 0 ? null : place;
  }
}

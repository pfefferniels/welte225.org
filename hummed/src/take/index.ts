// A take's whole analysis: its sound inverted into the body's tracks (inversion.ts), read as
// movements (movements.ts) and against the roll (reading.ts). Used by the worker and the tools.
import type { VtlEngine } from '../vtl/engine.ts';
import type { Body } from './body.ts';
import { invert, type Inversion, type InversionOptions } from './inversion.ts';
import { movementsOf, type MovementOptions, type Movements } from './movements.ts';
import { read, type Reading, type ReadingOptions, type TakeTiming } from './reading.ts';
import type { Roll } from './roll.ts';

export interface TakeOptions {
  readonly inversion?: InversionOptions;
  readonly movements?: MovementOptions;
  readonly reading?: ReadingOptions;
}

export interface TakeReading {
  readonly movements: Movements;
  readonly reading: Reading;
}

export interface TakeAnalysis extends TakeReading {
  readonly inversion: Inversion;
}

/** An inverted take's movements, read against the roll. */
export function readTake(
  inversion: Inversion,
  roll: Roll,
  timing: TakeTiming,
  options: Omit<TakeOptions, 'inversion'> = {},
): TakeReading {
  const movements = movementsOf(inversion.tracks, inversion.voiced, options.movements);
  return { movements, reading: read(roll, timing, movements, options.reading) };
}

/** A take's sound (mono, 44.1 kHz) and timing, analysed. */
export function analyseTake(
  engine: VtlEngine,
  body: Body,
  roll: Roll,
  samples: Float32Array,
  timing: TakeTiming,
  options: TakeOptions = {},
): TakeAnalysis {
  const inversion = invert(engine, body, samples, options.inversion);
  return { inversion, ...readTake(inversion, roll, timing, options) };
}

export { readBody, type Body } from './body.ts';
export {
  readRoll,
  withCorrections,
  sectionOf,
  timeAt,
  type Correction,
  type Roll,
  type Section,
} from './roll.ts';
export type { TakeTiming } from './reading.ts';

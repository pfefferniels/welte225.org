// The hummer's data files, checked as they are read.
import { isObject } from '../shared/parse.ts';
import type { Calibration, HumStyle } from './style.ts';

class DataError extends Error {
  override name = 'DataError';
}

const finite = (x: unknown, what: string): number => {
  if (typeof x !== 'number' || !Number.isFinite(x)) throw new DataError(`${what} is not a number`);
  return x;
};

export function parseHumStyle(json: unknown): HumStyle {
  if (!isObject(json)) throw new DataError('the hum style is not an object');
  const scoops = json['scoops'];
  if (!Array.isArray(scoops) || scoops.length === 0) throw new DataError('the hum style has no scoops');
  return {
    scoops: scoops.map((s, i) => finite(s, `scoop ${i}`)),
    releaseS: finite(json['releaseS'], 'releaseS'),
    wobbleCents: finite(json['wobbleCents'], 'wobbleCents'),
  };
}

export function parseCalibration(json: unknown): Calibration {
  if (!isObject(json)) throw new DataError('the calibration is not an object');
  const notes = json['notes'];
  if (!isObject(notes)) throw new DataError('the calibration has no notes');
  return {
    gain: finite(json['gain'], 'gain'),
    notes: Object.fromEntries(
      Object.entries(notes).map(([id, db]) => [id, finite(db, `the calibration of ${id}`)]),
    ),
  };
}

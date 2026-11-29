// The Pianoteq recordings of the piano (`npm run pianoteq`): their manifest, piano/pianoteq/manifest.json,
// and whether a recording is of the performance as it is now.
import { field, isNumber, isObject, isString, ManifestError } from './parse.ts';
import { fingerprint, midiEvents, type PianoPart } from './piano.ts';

/** One part of one setting, as it was rendered. */
export interface RecordedPart {
  /** The MP3, beside the manifest. */
  readonly file: string;
  /** How many keys the part had, and the fingerprint of its MIDI messages. */
  readonly keys: number;
  readonly fingerprint: string;
  readonly seconds: number;
  /** How late the renderer's sound came against the messages (ms) before it was moved into place, and how much that drifted. */
  readonly lagMs: number;
  readonly driftMs: number;
}

export interface RecordedSetting {
  readonly elaboration: number;
  /** The piano's exaggeration it was rendered at. */
  readonly pianoLevel: number;
  readonly piece: RecordedPart;
  readonly harmonies: RecordedPart;
}

export interface RecordingsManifest {
  /** The instrument as the page names it, and its credit line. */
  readonly instrument: string;
  readonly credit: string;
  /** The program, its version and preset; and the day it rendered. */
  readonly renderer: string;
  readonly rendered: string;
  /** The elaboration step rendered, and the gain every recording was given (dB). */
  readonly step: number;
  readonly gainDb: number;
  readonly settings: readonly RecordedSetting[];
}

/**
 * Whether a recording is of a part as it is performed now: the same number of keys and the same
 * messages to the millisecond (the keys alone match a performance at another tempo too).
 */
export const recordingOf = (recorded: RecordedPart, part: PianoPart): boolean =>
  recorded.keys === part.keys.length && recorded.fingerprint === fingerprint(midiEvents(part));

/** A setting's name in file names: 0.65 is e065, 1 is e100. */
export const settingName = (elaboration: number): string =>
  `e${String(Math.round(elaboration * 100)).padStart(3, '0')}`;

function part(x: unknown): RecordedPart {
  if (!isObject(x)) throw new ManifestError('a part is not an object');
  return {
    file: field(x, 'file', isString, 'a string'),
    keys: field(x, 'keys', isNumber, 'a number'),
    fingerprint: field(x, 'fingerprint', isString, 'a string'),
    seconds: field(x, 'seconds', isNumber, 'a number'),
    lagMs: field(x, 'lagMs', isNumber, 'a number'),
    driftMs: field(x, 'driftMs', isNumber, 'a number'),
  };
}

/** The manifest as `npm run pianoteq` writes it; null while it lists no settings. */
export function parseManifest(json: unknown): RecordingsManifest | null {
  if (!isObject(json)) throw new ManifestError('the manifest is not an object');
  const settings = field(json, 'settings', Array.isArray, 'a list');
  if (settings.length === 0) return null;
  return {
    instrument: field(json, 'instrument', isString, 'a string'),
    credit: field(json, 'credit', isString, 'a string'),
    renderer: field(json, 'renderer', isString, 'a string'),
    rendered: field(json, 'rendered', isString, 'a string'),
    step: field(json, 'step', isNumber, 'a number'),
    gainDb: field(json, 'gainDb', isNumber, 'a number'),
    settings: settings.map((x: unknown): RecordedSetting => {
      if (!isObject(x)) throw new ManifestError('a setting is not an object');
      return {
        elaboration: field(x, 'elaboration', isNumber, 'a number'),
        pianoLevel: field(x, 'pianoLevel', isNumber, 'a number'),
        piece: part(x['piece']),
        harmonies: part(x['harmonies']),
      };
    }),
  };
}

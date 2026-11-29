// The Pianoteq recordings on the page: each part of a setting is fetched and decoded when it is
// first wanted. A decoded part of three minutes is some 30 MB; the page keeps those of the setting
// that plays.
import { parseManifest, type RecordedSetting, type RecordingsManifest } from '../shared/recordings.ts';
import type { PianoPartName } from './rendering.ts';

const BASE = 'piano/pianoteq/';

const keyOf = (elaboration: number): number => Math.round(elaboration * 100);

interface Part {
  /** The MP3, once fetched; kept, since decoding takes it. */
  bytes: ArrayBuffer | null;
  fetching: Promise<ArrayBuffer> | null;
  buffer: AudioBuffer | null;
  decoding: boolean;
}

export class Recordings {
  readonly manifest: RecordingsManifest;
  readonly #context: AudioContext;
  readonly #directory: string;
  readonly #parts = new Map<string, Part>();
  readonly #failed = new Set<number>();

  constructor(context: AudioContext, manifest: RecordingsManifest, directory = '') {
    this.#context = context;
    this.manifest = manifest;
    this.#directory = directory + BASE;
  }

  /**
   * The recordings listed in piano/pianoteq/manifest.json; null where there are none. `directory`:
   * where piano/ lies, for a page that is not beside it.
   */
  static async load(context: AudioContext, directory = ''): Promise<Recordings | null> {
    const response = await fetch(`${directory}${BASE}manifest.json`);
    if (!response.ok) return null;
    const manifest = parseManifest(await response.json());
    return manifest && new Recordings(context, manifest, directory);
  }

  /** The setting's entry in the manifest, if it was rendered. */
  setting(elaboration: number): RecordedSetting | null {
    return this.manifest.settings.find((s) => keyOf(s.elaboration) === keyOf(elaboration)) ?? null;
  }

  failed(elaboration: number): boolean {
    return this.#failed.has(keyOf(elaboration));
  }

  #part(elaboration: number, part: PianoPartName): Part {
    const key = `${keyOf(elaboration)}:${part}`;
    let entry = this.#parts.get(key);
    if (!entry) {
      entry = { bytes: null, fetching: null, buffer: null, decoding: false };
      this.#parts.set(key, entry);
    }
    return entry;
  }

  #bytes(elaboration: number, part: PianoPartName, entry: RecordedSetting): Promise<ArrayBuffer> {
    const held = this.#part(elaboration, part);
    if (held.bytes) return Promise.resolve(held.bytes);
    held.fetching ??= (async () => {
      const file = entry[part].file;
      const response = await fetch(this.#directory + file);
      if (!response.ok) throw new Error(`${file}: ${response.status}`);
      return response.arrayBuffer();
    })().then(
      (bytes) => {
        held.bytes = bytes;
        held.fetching = null;
        return bytes;
      },
      (error: unknown) => {
        held.fetching = null;
        this.#fail(elaboration, error);
        throw error;
      },
    );
    return held.fetching;
  }

  #fail(elaboration: number, error: unknown): void {
    if (this.#failed.has(keyOf(elaboration))) return;
    this.#failed.add(keyOf(elaboration));
    console.warn(`The Pianoteq recording of ${elaboration} did not load; the sampled grand plays it.`, error);
  }

  /** A part's sound, null while it loads (the first ask starts it) or where it failed. */
  part(elaboration: number, part: PianoPartName): AudioBuffer | null {
    const entry = this.setting(elaboration);
    if (!entry || this.failed(elaboration)) return null;
    const held = this.#part(elaboration, part);
    if (held.buffer) return held.buffer;
    if (held.decoding) return null;
    held.decoding = true;
    this.#bytes(elaboration, part, entry)
      .then((bytes) => this.#context.decodeAudioData(bytes.slice(0)))
      .then(
        (buffer) => {
          held.decoding = false;
          held.buffer = buffer;
        },
        (error: unknown) => {
          held.decoding = false;
          this.#fail(elaboration, error);
        },
      );
    return null;
  }

  /** Let go of the decoded parts of every setting but these (their files are kept). */
  keep(elaborations: Iterable<number>): void {
    const keys = new Set([...elaborations].map(keyOf));
    for (const [key, held] of this.#parts) if (!keys.has(Number(key.split(':')[0]))) held.buffer = null;
  }
}

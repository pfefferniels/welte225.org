// The voice rendered ahead (voice/): a recording of each setting the manifest lists, decoded at the
// rate it was rendered at, with where its rendering's first sample lies. One is kept decoded at a
// time; a passage plays from it where nothing is brought out.
import { Rendering, renderingId } from '../playback/rendering.ts';
import { fetched } from '../shared/files.ts';
import {
  findLead,
  ofThisTable,
  parsePlan,
  parseVoiceManifest,
  VOICE_DIRECTORY,
  type VoiceManifest,
} from '../shared/voice-recordings.ts';

/** A setting's recording, decoded or on its way. */
export interface Recorded {
  readonly elaboration: number;
  readonly loading: Promise<Rendering | null>;
  /** Once decoded; null before, and where there is none. */
  rendering: Rendering | null;
}

export class RecordedVoices {
  /** Where the site's files lie (hummed/). */
  readonly #base: string;
  #manifest: Promise<VoiceManifest | null> | null = null;
  #kept: Recorded | null = null;

  constructor(base: string) {
    this.#base = base;
  }

  /** Whether a recording is kept. */
  get keeping(): boolean {
    return this.#kept !== null;
  }

  /** The recording of a setting, decoded and kept; another setting's is let go of. */
  keep(elaboration: number): Recorded {
    if (this.#kept?.elaboration === elaboration) return this.#kept;
    const recorded: Recorded = { elaboration, loading: this.#decode(elaboration), rendering: null };
    void recorded.loading.then((rendering) => {
      recorded.rendering = rendering;
    });
    this.#kept = recorded;
    return recorded;
  }

  /** The recording of a setting: the one kept where it is that one, else decoded for the asker alone. */
  async of(elaboration: number): Promise<Rendering | null> {
    const kept = this.#kept?.elaboration === elaboration ? await this.#kept.loading : null;
    return kept ?? this.#decode(elaboration);
  }

  /** The manifest, where it is of the elaboration table the page has. */
  #manifestOf(): Promise<VoiceManifest | null> {
    this.#manifest ??= fetched(`${this.#base}${VOICE_DIRECTORY}manifest.json`)
      .then(async (response) => {
        const manifest = parseVoiceManifest(await response.json());
        return manifest && ofThisTable(manifest) ? manifest : null;
      })
      .catch((error: unknown) => {
        console.warn('The voice rendered ahead could not be read; it is rendered as you listen.', error);
        return null;
      });
    return this.#manifest;
  }

  /** A setting's recording, decoded; null where there is none or it does not load. */
  async #decode(elaboration: number): Promise<Rendering | null> {
    const manifest = await this.#manifestOf();
    const voice = manifest?.settings.find(
      (s) => Math.round(s.elaboration * 100) === Math.round(elaboration * 100),
    );
    if (!manifest || !voice) return null;
    try {
      const directory = this.#base + VOICE_DIRECTORY;
      const [sound, plan] = await Promise.all([
        fetched(directory + voice.file).then((response) => response.arrayBuffer()),
        fetched(directory + voice.plan).then((response) => response.json() as Promise<unknown>),
      ]);
      const whole = await new OfflineAudioContext(1, 1, manifest.sampleRate).decodeAudioData(sound);
      const measured = voice.align['lead'];
      const lead =
        findLead(whole.getChannelData(0), voice)?.lead ??
        (typeof measured === 'number' ? Math.round(measured) : 0);
      return new Rendering(
        { ...parsePlan(plan), id: renderingId(), startSeconds: 0, startState: 0 },
        whole,
        lead,
      );
    } catch (error) {
      console.warn(`The voice rendered ahead at ${elaboration} did not load; it is rendered.`, error);
      return null;
    }
  }
}

// The voice of a passage as it sounds, drawn: the columns of its spectrogram in the melodic range
// (shared/spectrogram.ts), of the very samples that are played. The workers that render a passage
// send its columns with its sound (passage.ts); a recording's are drawn by the performer from its
// decoded sound (`VoiceDrawings`), for the passage that plays and for voices asked for apart.
import type { Rendering } from '../playback/rendering.ts';
import type { PictureColumns, PictureRequest, PictureSamples } from '../shared/protocol.ts';
import { SPECTROGRAM, SPECTROGRAM_STYLES, type SpectrogramStyleName } from '../shared/spectrogram.ts';
import type { Seconds, Ticks } from '../shared/units.ts';
import { stretchOf } from './passage-lane.ts';
import type { Performer } from './performer.ts';

/** The spectrogram's style: the melodic range, as the workers that render are set up with. */
export const VOICE_STYLE: SpectrogramStyleName = 'melodic';
/** A recording is handed to the performer in pieces of two seconds, four to a task. */
const PIECE_HANDED: Seconds = 2;
const PIECES_AT_ONCE = 4;

/** The voice of a passage as it sounds, drawn; its columns come in order, from the passage's first. */
export interface PassageVoice {
  /** The passage and the setting it is the voice of (`passageKey`). */
  readonly key: string;
  /** Rows to a column, log-spaced from `fmax` (a column's first) down to `fmin` (its last), in Hz. */
  readonly rows: number;
  readonly fmin: number;
  readonly fmax: number;
  /** How many columns the passage has, a hundredth of a second apart; and how many have come. */
  readonly columns: number;
  readonly come: number;
  /** The score position of each column's middle, by the clock `onTick` reports the playhead by. */
  readonly ticks: Float64Array;
  /** The columns one after another, a byte to a row: 0 at full ink, 255 where there is nothing. */
  readonly greys: Uint8Array;
}

/** A passage's voice as its columns come: a rendering's columns from `first` up to `end`. */
export class Voiced implements PassageVoice {
  readonly key: string;
  readonly rows = SPECTROGRAM.rows;
  readonly fmin = SPECTROGRAM_STYLES[VOICE_STYLE].fmin;
  readonly fmax = SPECTROGRAM_STYLES[VOICE_STYLE].fmax;
  readonly first: number;
  readonly columns: number;
  readonly ticks: Float64Array;
  readonly greys: Uint8Array;
  #come = 0;

  constructor(key: string, rendering: Pick<Rendering, 'toTick'>, first: number, end: number) {
    this.key = key;
    this.first = first;
    this.columns = Math.max(0, end - first);
    this.ticks = Float64Array.from({ length: this.columns }, (_, k) =>
      rendering.toTick((first + k) / SPECTROGRAM.columnsPerSecond),
    );
    this.greys = new Uint8Array(this.columns * this.rows).fill(255);
  }

  get come(): number {
    return this.#come;
  }

  /**
   * Take a rendering's columns from `column` on, as a worker sends them; those that follow on what
   * has come are kept. Whether any were.
   */
  take(column: number, count: number, pixels: Uint8Array): boolean {
    const at = column - this.first;
    const a = Math.max(0, at);
    const b = Math.min(this.columns, at + count);
    if (b <= a || a > this.#come) return false;
    this.greys.set(pixels.subarray((a - at) * this.rows, (b - at) * this.rows), a * this.rows);
    this.#come = Math.max(this.#come, b);
    return true;
  }
}

/** The samples [start, end) of a whole rendering; silence where it has none. */
function excerpt(rendering: Rendering, start: number, end: number): Float32Array {
  const samples = new Float32Array(Math.max(0, end - start));
  const { whole, lead } = rendering;
  if (!whole) return samples;
  // the rendering's first sample lies `lead` into the decoded sound
  const from = lead + start;
  if (from >= 0) {
    if (from < whole.length) whole.copyFromChannel(samples, 0, from);
  } else if (end + lead > 0) whole.copyFromChannel(samples.subarray(-from), 0, 0);
  return samples;
}

/** The columns of a passage in a rendering: its first, and the one after its last. */
function columnsOf(
  rendering: Rendering,
  { from, to }: { readonly from: Ticks; readonly to: Ticks },
): [number, number] {
  const stretch = stretchOf(rendering, from, to);
  const first = Math.max(0, Math.floor(stretch.begin * SPECTROGRAM.columnsPerSecond));
  return [first, Math.max(first, Math.ceil(stretch.to * SPECTROGRAM.columnsPerSecond) + 1)];
}

/** A request for a recording's columns from the performer. */
interface Drawing {
  readonly id: number;
  /** Columns before the voice's first that are handed over too: room for that one's window. */
  readonly margin: number;
  readonly voice: Voiced;
  /** The voice's columns that had come before: it goes on after them. */
  readonly offset: number;
}

/** A voice drawn apart from what plays, as far as it has come, and who is told of it. */
interface Apart {
  readonly key: string;
  readonly request: { readonly from: Ticks; readonly to: Ticks; readonly elaboration: number };
  voice: Voiced | null;
  drawing: Drawing | null;
  told: (voice: PassageVoice) => void;
}

const whole = (apart: Apart): boolean => apart.voice !== null && apart.voice.come >= apart.voice.columns;

/**
 * The voices the performer draws from recordings, one at a time: it goes on only with the drawing
 * asked for last. The passage that plays comes first; then the voices apart, the one asked for last
 * first. One cut short goes on from the columns it had once its turn comes again.
 */
export class VoiceDrawings {
  readonly #performer: Performer;
  readonly #recording: (elaboration: number) => Promise<Rendering | null>;
  readonly #told: (voice: Voiced) => void;
  /** The drawing of the passage that plays. */
  #passage: Drawing | null = null;
  /** The voices apart by key, the one asked for last last; and the one being drawn. */
  readonly #aparts = new Map<string, Apart>();
  #apart: Apart | null = null;
  /** The id of the drawing the performer goes on with. */
  #newest = 0;

  /**
   * `recording` is the recording of a setting, for voices apart; `told` is told of the passage's
   * voice as its columns come.
   */
  constructor(
    performer: Performer,
    recording: (elaboration: number) => Promise<Rendering | null>,
    told: (voice: Voiced) => void,
  ) {
    this.#performer = performer;
    this.#recording = recording;
    this.#told = told;
  }

  /** Have the voice of a passage played from a recording drawn; the same again tells what has come. */
  passage(key: string, stretch: { readonly from: Ticks; readonly to: Ticks }, rendering: Rendering): void {
    if (!rendering.whole) return;
    if (this.#passage?.voice.key === key) {
      if (this.#passage.voice.come > 0) this.#told(this.#passage.voice);
      return;
    }
    const drawing = this.#drawing(new Voiced(key, rendering, ...columnsOf(rendering, stretch)), rendering);
    this.#passage = drawing;
    this.#hand(drawing, rendering, () => this.#passage === drawing).catch((error: unknown) => {
      // without its picture a passage is heard all the same
      console.warn('The voice of the passage could not be drawn.', error);
      if (this.#passage === drawing) this.#passage = null;
    });
  }

  /** Have the voice of a stretch at a setting rendered ahead drawn apart, for `told`. */
  apart(
    key: string,
    request: { readonly from: Ticks; readonly to: Ticks; readonly elaboration: number },
    told: (voice: PassageVoice) => void,
  ): void {
    const apart = this.#aparts.get(key) ?? { key, request, voice: null, drawing: null, told };
    apart.told = told;
    // the one asked for last is drawn first: another being drawn is cut short
    this.#aparts.delete(key);
    this.#aparts.set(key, apart);
    if (apart.voice && apart.voice.come > 0) told(apart.voice);
    if (!whole(apart) && this.#apart !== apart) this.#apart = null;
    this.#drawApart();
  }

  /** Columns from the performer. */
  columns({ id, column, count, pixels }: PictureColumns): void {
    const passage = this.#passage;
    if (passage?.id === id) {
      if (passage.voice.take(passage.voice.first + passage.offset - passage.margin + column, count, pixels))
        this.#told(passage.voice);
      // the passage's voice is whole: the voices apart go on
      if (passage.voice.come >= passage.voice.columns) this.#drawApart();
      return;
    }
    const apart = this.#apart;
    const drawing = apart?.drawing?.id === id ? apart.drawing : null;
    if (!apart || !drawing) return;
    if (drawing.voice.take(drawing.voice.first + drawing.offset - drawing.margin + column, count, pixels))
      apart.told(drawing.voice);
    if (whole(apart)) this.#drawApart();
  }

  /** Draw the voice apart asked for last that is not whole, unless something else is being drawn. */
  #drawApart(): void {
    const going = this.#apart;
    if (going && !whole(going) && (!going.drawing || going.drawing.id === this.#newest)) return;
    const passage = this.#passage;
    if (passage?.id === this.#newest && passage.voice.come < passage.voice.columns) return;
    const next = [...this.#aparts.values()].reverse().find((apart) => !whole(apart)) ?? null;
    this.#apart = next;
    if (!next) return;
    void (async () => {
      const rendering = await this.#recording(next.request.elaboration);
      if (this.#apart !== next || !rendering?.whole) return;
      next.voice ??= new Voiced(next.key, rendering, ...columnsOf(rendering, next.request));
      const drawing = this.#drawing(next.voice, rendering, next.voice.come);
      next.drawing = drawing;
      await this.#hand(drawing, rendering, () => this.#apart === next && this.#newest === drawing.id);
    })().catch((error: unknown) => {
      console.warn('The voice could not be drawn.', error);
      if (this.#apart === next) this.#apart = null;
    });
  }

  /** A new drawing of a voice's columns, from its column `offset` on. */
  #drawing(voice: Voiced, rendering: Rendering, offset = 0): Drawing {
    const hop = (rendering.whole?.sampleRate ?? 1) / SPECTROGRAM.columnsPerSecond;
    return {
      id: this.#performer.nextId(),
      margin: Math.ceil(SPECTROGRAM_STYLES[VOICE_STYLE].window / 2 / hop) + 1,
      voice,
      offset,
    };
  }

  /**
   * Hand a drawing's sound to the performer for as long as it is `still` wanted: from `margin`
   * columns before its first to as many after its last.
   */
  async #hand(drawing: Drawing, rendering: Rendering, still: () => boolean): Promise<void> {
    const { voice, margin } = drawing;
    const rate = rendering.whole?.sampleRate ?? 1;
    const hop = rate / SPECTROGRAM.columnsPerSecond;
    const first = voice.first + drawing.offset;
    const end = voice.first + voice.columns;
    const start = Math.round((first - margin) * hop);
    const length = Math.round((end - first + 2 * margin) * hop);
    const request: PictureRequest = {
      type: 'picture',
      id: drawing.id,
      length,
      first: 0,
      sampleRate: rate,
      spectrogram: VOICE_STYLE,
      scale: SPECTROGRAM_STYLES[VOICE_STYLE].scale,
      // the margins' columns are not sent back
      from: margin,
    };
    const worker = this.#performer.worker();
    worker.postMessage(request);
    this.#newest = drawing.id;
    const piece = Math.round(PIECE_HANDED * rate);
    for (let at = 0, n = 1; at < length && still(); at += piece, n++) {
      const samples = excerpt(rendering, start + at, start + Math.min(length, at + piece));
      const message: PictureSamples = { type: 'picture-samples', id: drawing.id, start: at, samples };
      worker.postMessage(message, [samples.buffer]);
      if (n % PIECES_AT_ONCE === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
}

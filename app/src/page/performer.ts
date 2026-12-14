// The worker that performs the piece for whoever shows it, beside those that render the voice: it
// loads the score and the MPM and no VocalTractLab. It performs the piece note by note (`notes`),
// pictures what is played at a setting (`picture`, shared/played.ts) and draws the spectrogram of a
// recorded voice (passage-voice.ts). It is sent one request at a time, the latest first: a page asks
// faster than it performs, and wants the latest.
import type { Reduction } from '../reduction/types.ts';
import { emphasisKey, emphasisOf, type Emphasis } from '../shared/emphasis.ts';
import { messageOf } from '../shared/files.ts';
import { voiceElaboration } from '../shared/mix.ts';
import type { Picture } from '../shared/played.ts';
import {
  settingKey,
  type NotesAnswer,
  type NotesRequest,
  type PerformedNote,
  type PictureColumns,
  type PlayedAnswer,
  type PlayedRequest,
  type Setting,
} from '../shared/protocol.ts';
import { keptOr, type Kept } from './kept.ts';

/** How many performances with something brought out are kept, beside the piece as it is. */
const NOTES_KEPT = 12;
/**
 * How many pictures with something brought out are kept, beside those of the MPM as it is, which
 * all stay. A picture is some 0.1 to 0.25 MB.
 */
const PICTURES_KEPT = 8;

type Request = NotesRequest | PlayedRequest;
type Answer = NotesAnswer | PlayedAnswer;

export class Performer {
  readonly #url: string;
  readonly #reduction: () => Promise<Reduction>;
  readonly #columns: (columns: PictureColumns) => void;
  #worker: Worker | null = null;
  readonly #asked = new Map<number, { answer: (answer: Answer) => void; reject: (error: Error) => void }>();
  readonly #queue: Request[] = [];
  #busy = false;
  #lastId = 0;
  readonly #notes: Kept<ReadonlyMap<string, PerformedNote>> = new Map();
  readonly #pictures: Kept<Picture> = new Map();

  /**
   * `url` is the worker's script, `reduction` what is hummed (for the pictures), and `columns` is
   * told of the columns the worker draws of a recording.
   */
  constructor(url: string, reduction: () => Promise<Reduction>, columns: (columns: PictureColumns) => void) {
    this.#url = url;
    this.#reduction = reduction;
    this.#columns = columns;
  }

  /** An id for a request to the worker, unlike any other's. */
  nextId(): number {
    return ++this.#lastId;
  }

  /** The whole piece as espressivo performs the MPM, as it is or brought out, by note id. */
  notes(emphasis?: Emphasis): Promise<ReadonlyMap<string, PerformedNote>> {
    const brought = emphasisOf(emphasis);
    return keptOr(this.#notes, brought ? emphasisKey(brought) : '', !brought, NOTES_KEPT, () =>
      this.#ask({ type: 'notes', id: this.nextId(), ...(brought && { emphasis: brought }) }, (answer) =>
        answer.type === 'notes' ? new Map(answer.notes) : null,
      ),
    );
  }

  /**
   * What is played at an elaboration, over the whole piece; every elaboration of one setting has
   * its picture.
   */
  async picture(elaboration: number, emphasis?: Emphasis): Promise<Picture> {
    if (!Number.isFinite(elaboration)) throw new RangeError('a picture is of an elaboration from 0 to 1');
    const at = voiceElaboration(elaboration);
    const brought = emphasisOf(emphasis);
    const setting: Setting = brought ? { elaboration: at, emphasis: brought } : { elaboration: at };
    return keptOr(this.#pictures, settingKey(setting), !brought, PICTURES_KEPT, async () => {
      const reduction = await this.#reduction();
      const request: PlayedRequest = {
        type: 'played',
        id: this.nextId(),
        elaboration: at,
        ...(brought && { emphasis: brought }),
        reduction,
      };
      return this.#ask(request, (answer) => (answer.type === 'played' ? answer.picture : null));
    });
  }

  /** The worker, started where it is not yet. */
  worker(): Worker {
    if (this.#worker) return this.#worker;
    const worker = new Worker(this.#url);
    worker.onmessage = ({ data }: MessageEvent<Answer | PictureColumns>) => {
      // a drawing's columns come beside the answers, which come one at a time
      if (data.type === 'columns') {
        this.#columns(data);
        return;
      }
      const asked = this.#asked.get(data.id);
      this.#asked.delete(data.id);
      asked?.answer(data);
      this.#busy = false;
      this.#next();
    };
    worker.onerror = (event) => {
      if (this.#worker === worker)
        this.#failed(event.message || 'the worker that performs the piece could not start');
    };
    this.#worker = worker;
    return worker;
  }

  /** Ask the worker; `read` takes what was asked for out of its answer, null where it failed. */
  #ask<T>(request: Request, read: (answer: Answer) => T | null): Promise<T> {
    return new Promise((resolve, reject) => {
      this.#asked.set(request.id, {
        answer: (answer) => {
          const made = read(answer);
          if (made !== null) resolve(made);
          else reject(new Error('message' in answer ? answer.message : 'the worker answered something else'));
        },
        reject,
      });
      this.#queue.push(request);
      this.#next();
    });
  }

  /** Send the worker the latest request, once it is free. */
  #next(): void {
    if (this.#busy) return;
    const request = this.#queue.pop();
    if (!request) return;
    this.#busy = true;
    try {
      this.worker().postMessage(request);
    } catch (error) {
      this.#failed(messageOf(error));
    }
  }

  /** The worker is gone or cannot start: every request fails. */
  #failed(reason: string): void {
    this.#worker?.terminate();
    this.#worker = null;
    this.#busy = false;
    this.#queue.length = 0;
    for (const [id, asked] of [...this.#asked]) {
      this.#asked.delete(id);
      asked.reject(new Error(reason));
    }
  }
}

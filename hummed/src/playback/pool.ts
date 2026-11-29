// The voice workers side by side: the first prepares a setting with its helpers and answers with the
// plan; then each is handed chunks in the order they are needed, the next shortly before it finishes
// the one it is on (shared/protocol.ts).
import type { Reduction } from '../reduction/types.ts';
import { chunkOrder, type Chunk } from '../shared/chunks.ts';
import {
  settingKey,
  type AudioMessage,
  type FromWorker,
  type Plan,
  type Setting,
  type StartAt,
  type ToWorker,
} from '../shared/protocol.ts';
import type { SpectrogramStyleName } from '../shared/spectrogram.ts';
import { SAMPLE_RATE, STATE_STEP, type Seconds } from '../shared/units.ts';

/** What the pool tells its listener: the plan, the sound, a failure, and that a rendering is complete. */
export type VoiceEvent =
  | Plan
  | AudioMessage
  | Extract<FromWorker, { readonly type: 'error' }>
  | { readonly type: 'done'; readonly id: number };

/** What the pool needs of a worker (the tests put stand-ins in their place). */
export interface PoolWorker {
  postMessage(message: ToWorker, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null;
  terminate(): void;
}

/**
 * A worker is handed its next chunk when it has this much sound left of the one it is on (some 0.7 s
 * of work), so that it need not wait for the page's busy thread. Not while fewer chunks are left
 * than workers: those go to whichever worker is free first.
 */
const HAND_AHEAD: Seconds = 2;
/** How many workers help the first to prepare a setting. */
const HELPERS = 2;
/** At most this many workers, and this many where the device has less than `SHORT_MEMORY` GB. */
const MOST_WORKERS = 4;
const MOST_WORKERS_SHORT = 2;
const SHORT_MEMORY = 4;

/** As many workers as there are cores to spare, within the bounds. */
export function workerCount(): number {
  const cores = navigator.hardwareConcurrency || 2;
  const memory = (navigator as Navigator & { readonly deviceMemory?: number }).deviceMemory;
  const count = Math.max(1, Math.min(MOST_WORKERS, cores - 1));
  return memory !== undefined && memory < SHORT_MEMORY ? Math.min(count, MOST_WORKERS_SHORT) : count;
}

interface Job {
  readonly id: number;
  readonly setting: Setting;
  readonly start: StartAt;
  /** Where it ends, where a passage alone is rendered. */
  readonly until: StartAt | undefined;
  /** The worker asked for the plan. */
  readonly planner: PoolWorker;
  /** Whether the plan has come: only then are there chunks to hand out. */
  planned: boolean;
  queue: Chunk[];
  /** The chunk each busy worker is rendering, and the one it has been handed to go on with. */
  readonly busy: Map<PoolWorker, Chunk>;
  readonly next: Map<PoolWorker, Chunk>;
  /** The workers without a level of the setting: each waits for the planner's copy. */
  readonly waiting: Set<PoolWorker>;
}

export class VoicePool {
  readonly #workers: PoolWorker[];
  readonly #listener: (event: VoiceEvent) => void;
  /** The setting of the level each worker was last handed (`settingKey`). */
  readonly #levels = new Map<PoolWorker, string>();
  #job: Job | null = null;

  /** `create` makes a worker (named `VOICE_WORKER`). */
  constructor(count: number, listener: (event: VoiceEvent) => void, create: () => PoolWorker) {
    this.#listener = listener;
    this.#workers = Array.from({ length: count }, () => {
      const worker = create();
      worker.onmessage = (event) => {
        this.#receive(worker, event.data);
      };
      return worker;
    });
    this.#link();
  }

  get size(): number {
    return this.#workers.length;
  }

  /** What every worker needs before it prepares anything; `keep`: how many prepared settings the planner holds. */
  setup(reduction: Reduction, spectrogram: SpectrogramStyleName, keep: number): void {
    for (const worker of this.#workers) worker.postMessage({ type: 'setup', reduction, spectrogram, keep });
  }

  /**
   * Render a setting from a place, instead of whatever was being rendered. With `until`, a passage
   * alone up to there: the planner renders it in one chunk, and no other worker is handed its level.
   */
  request(id: number, setting: Setting, start: StartAt, until?: StartAt): void {
    const planner = this.#workers.at(0);
    if (!planner) return;
    const others = this.#workers.slice(1);
    const waiting = new Set(others.filter((worker) => this.#levels.get(worker) !== settingKey(setting)));
    this.#job = {
      id,
      setting,
      start,
      until,
      planner,
      planned: false,
      queue: [],
      busy: new Map(),
      next: new Map(),
      waiting,
    };
    // the others stop, leaving the processor to the planner and the helpers it asks
    planner.postMessage({
      type: 'plan',
      id,
      setting,
      start,
      ...(until && { until }),
      helped: others.length > 0,
      share: until ? 0 : waiting.size,
    });
    for (const worker of others) worker.postMessage({ type: 'stop', id });
  }

  /** Stop whatever is being rendered: `id` is a new request's, which the workers give way to. They keep their levels. */
  stop(id: number): void {
    this.#job = null;
    for (const worker of this.#workers) worker.postMessage({ type: 'stop', id });
  }

  /** Give the planner and its helpers channels to each other. */
  #link(): void {
    const planner = this.#workers.at(0);
    const helpers = this.#workers.slice(1, 1 + HELPERS);
    if (!planner || helpers.length === 0) return;
    const channels = helpers.map(() => new MessageChannel());
    const ports = channels.map((channel) => channel.port1);
    planner.postMessage({ type: 'link', ports }, ports);
    helpers.forEach((helper, i) => {
      const port = channels[i].port2;
      helper.postMessage({ type: 'link', ports: [port] }, [port]);
    });
  }

  #receive(worker: PoolWorker, message: FromWorker): void {
    const job = this.#job;
    switch (message.type) {
      case 'plan': {
        if (job?.id !== message.id) return;
        job.queue = chunkOrder(message);
        job.planned = true;
        // the planner has gone on to the first chunk by itself
        const first = job.queue.shift();
        if (first) job.busy.set(worker, first);
        this.#listener(message);
        for (const w of this.#workers) this.#assign(w, job);
        return;
      }
      case 'audio': {
        this.#listener(message);
        if (job?.id !== message.id) return;
        // nearly through its chunk: hand it the next
        const chunk = job.busy.get(worker);
        if (!chunk || job.next.has(worker) || message.samples.length === 0) return;
        const left = chunk[1] * STATE_STEP - (message.start + message.samples.length);
        if (left <= HAND_AHEAD * SAMPLE_RATE && job.queue.length >= this.#workers.length)
          this.#hand(worker, job, job.next);
        return;
      }
      case 'chunkDone': {
        if (job?.id !== message.id) return;
        // on to the chunk it was handed already, or the next in the queue
        const next = job.next.get(worker);
        job.next.delete(worker);
        if (next) job.busy.set(worker, next);
        else job.busy.delete(worker);
        this.#assign(worker, job);
        if (job.queue.length === 0 && job.busy.size === 0) this.#listener({ type: 'done', id: job.id });
        return;
      }
      case 'level': {
        // the planner's copy of the level, for a worker without it, and that worker's first chunk
        if (job?.id !== message.id) return;
        const next = [...job.waiting].at(0);
        if (!next) return;
        job.waiting.delete(next);
        this.#levels.set(next, settingKey(job.setting));
        const { closed, glottis, open, weight } = message.level;
        next.postMessage(message, [closed.buffer, glottis.buffer, open.buffer, weight.buffer]);
        this.#assign(next, job);
        return;
      }
      case 'error':
        this.#failed(worker, message);
        return;
    }
  }

  /** Let a failed worker go; what it was doing goes to the others, unless none is left. */
  #failed(worker: PoolWorker, message: Extract<FromWorker, { readonly type: 'error' }>): void {
    const index = this.#workers.indexOf(worker);
    if (index < 0) return;
    this.#workers.splice(index, 1);
    this.#levels.delete(worker);
    worker.terminate();
    if (this.#workers.length === 0) {
      this.#listener(message);
      return;
    }
    // the planner or a helper: the first workers left prepare together from now on
    if (index <= HELPERS) this.#link();
    const job = this.#job;
    if (!job) return;
    const chunks = [job.busy.get(worker), job.next.get(worker)].filter((chunk) => chunk !== undefined);
    job.busy.delete(worker);
    job.next.delete(worker);
    job.waiting.delete(worker);
    if (!job.planned) {
      // before the plan: without the planner, the next worker plans; without a helper, the planner
      // does its part itself
      if (worker === job.planner) this.request(job.id, job.setting, job.start, job.until);
      else if (index <= HELPERS) job.planner.postMessage({ type: 'alone', id: job.id });
      return;
    }
    job.queue.unshift(...chunks);
    // a planner that is gone sends no copies of the level: the others prepare it themselves
    if (worker === job.planner) job.waiting.clear();
    for (const w of this.#workers) this.#assign(w, job);
  }

  /** Hand a free worker the next chunk. */
  #assign(worker: PoolWorker, job: Job): void {
    if (job.planned && !job.waiting.has(worker) && !job.busy.has(worker)) this.#hand(worker, job, job.busy);
  }

  #hand(worker: PoolWorker, job: Job, as: Map<PoolWorker, Chunk>): void {
    const chunk = job.queue.shift();
    if (!chunk) return;
    as.set(worker, chunk);
    worker.postMessage({
      type: 'chunk',
      id: job.id,
      setting: job.setting,
      from: chunk[0],
      to: chunk[1],
    });
  }
}

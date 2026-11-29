// The messages between the take's page and its worker.
import type { HeldNote } from '../shared/piano.ts';
import type { Seconds } from '../shared/units.ts';
import type { Tracks } from './body.ts';
import type { Misfit } from './inversion.ts';
import type { MovementOptions, Movements } from './movements.ts';
import type { Reading, ReadingOptions, TakeTiming } from './reading.ts';
import type { Roll } from './roll.ts';

/** The reading options the page sets. */
export type ReadingChoices = Pick<ReadingOptions, 'between' | 'tapLead'>;

/** The page to the worker. */
export type TakeRequest =
  | {
      readonly type: 'analyse';
      /** Numbers the take, so that the page can ignore answers about an earlier one. */
      readonly take: number;
      /** Mono, 44.1 kHz. */
      readonly samples: Float32Array;
      readonly timing: TakeTiming;
      readonly roll: Roll;
      /** Whether the sound is a real voice's (`InversionOptions.equalize`). */
      readonly equalize: boolean;
      readonly movements: MovementOptions;
      readonly reading: ReadingChoices;
    }
  /** The last take's movements read again with other options, without inverting it again. */
  | {
      readonly type: 'reread';
      readonly movements: MovementOptions;
      readonly reading: ReadingChoices;
    }
  /** The last take's MPM performed, its expression scaled by `factor` (1 as read). */
  | { readonly type: 'perform'; readonly factor: number };

/** A take inverted and read, as the page shows it. */
export interface TakeResult {
  readonly tracks: Tracks;
  readonly voiced: Uint8Array;
  /** The model's copy of the voice: mono, 44.1 kHz. */
  readonly copy: Float32Array;
  readonly misfits: readonly Misfit[];
  readonly movements: Movements;
  readonly reading: Reading;
  /** The take as MPM (mpm.ts). */
  readonly mpm: string;
}

/** The worker to the page; `take` is the number of the take an answer is about. */
export type TakeResponse =
  | {
      readonly type: 'round';
      readonly take: number;
      readonly pass: number;
      readonly passes: number;
      readonly misfit: Misfit;
    }
  | { readonly type: 'done'; readonly take: number; readonly result: TakeResult }
  | {
      readonly type: 'reread';
      readonly take: number;
      readonly movements: Movements;
      readonly reading: Reading;
      readonly mpm: string;
    }
  /** The MPM as performed: the section's notes as the sampler plays them, from 0. */
  | { readonly type: 'performed'; readonly notes: readonly HeldNote[]; readonly length: Seconds }
  | { readonly type: 'failed'; readonly message: string };

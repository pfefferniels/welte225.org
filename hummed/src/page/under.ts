// What the stops past the ideas show, as the page comes to have it, the work file's texts and desk
// buttons there, where a click opens, and what is heard of a shift of the corrections. The layers (layers/) are made of the texts the page has, when
// it is idle or the fader leaves the ideas, whichever comes first; the rolls' file is fetched when
// the fader first goes past the corrections, or at once where the page opens past them, for the
// names of the takes' versions and for the versions' holes (versions.ts). Nothing is waited for: a
// stop shows what there is.
import { fetched } from '../shared/files.ts';
import type { Ms } from '../shared/units.ts';
import type { Described } from './assemble.ts';
import { choiceIdle, correctionIdle, type TextOf } from './base-said.ts';
import { baseOf, callsOfSteps, heardOf, innermost, type Base, type Hulled, type Struck } from './base.ts';
import { CORRECTED, STEPS, STOPS, VERSIONS, type Shows } from './fader.ts';
import { layersOf } from './layers/layers.ts';
import { rollsFrom } from './layers/read.ts';
import { rollDeskUrl } from './layers/scan.ts';
import type { LayerNote, Layers, Rolls } from './layers/types.ts';
import type { RollView } from './roll.ts';
import type { Said } from './said.ts';
import type { RollNote, Thing } from './types.ts';
import { timelineOf, type Change, type Timeline } from './versions.ts';

/** What is pointed at past the ideas: a note of the roll, or something else drawn there. */
export type Pointed = RollNote | Thing;

const isThing = (pointed: Pointed): pointed is Thing => 'kind' in pointed;

/** How long after a failed fetch the rolls are asked for again, if still wanted. */
const AGAIN: Ms = 15000;
const ROLLS = 'data/rolls.json';
/**
 * Idle time is waited for at most this long before the layers are made; without idle callbacks,
 * this long.
 */
const IDLE_AT_MOST: Ms = 4000;
const IDLE_GUESS: Ms = 1500;

export class Under {
  readonly #view: Pick<RollView, 'base' | 'timeline'>;
  readonly #changed: () => void;
  readonly #labelOf: (call: string) => string | undefined;
  #described: Described | null = null;
  #texts: { readonly msm: string; readonly mei: string; readonly work: unknown } | null = null;
  #layers: { readonly all: Layers; readonly notes: ReadonlyMap<string, LayerNote> } | null = null;
  #base: Base | null = null;
  /** The calls of each correction's step, in the order of their stops. */
  #steps: readonly (readonly string[])[] = [];
  #rolls: Rolls | null = null;
  /**
   * The versions after the emulation; and for each, by its place on the line, the changes it made,
   * by their edits' ids and by the ids of the holes in them.
   */
  #timeline: {
    readonly all: Timeline;
    readonly changes: readonly ReadonlyMap<string, Change>[];
    readonly holes: readonly ReadonlyMap<string, Change>[];
  } | null = null;
  /** When the rolls were asked for, and whether that failed. */
  #asked: number | null = null;
  /** The place on the line of versions whose changes are made, or being made, where the fader is (fader.ts, `changedAt`). */
  changed: number | null = null;
  #failed = false;
  /** A correction's text, by its call. */
  readonly #textOf: TextOf = (call) => this.#described?.corrections.get(call);

  /**
   * `changed` is told when what a stop shows may have changed; `labelOf` is a call's label, where the
   * page has one.
   */
  constructor(
    view: Pick<RollView, 'base' | 'timeline'>,
    changed: () => void,
    labelOf: (call: string) => string | undefined,
  ) {
    this.#view = view;
    this.#changed = changed;
    this.#labelOf = labelOf;
  }

  /** The page has loaded: the layers are made of its texts once it is idle. */
  given(
    described: Described,
    texts: { readonly msm: string; readonly mei: string; readonly work: unknown },
  ): void {
    this.#described = described;
    this.#steps = callsOfSteps(STEPS, described.corrections);
    this.#texts = texts;
    const make = (): void => {
      this.#wantLayers();
    };
    if ('requestIdleCallback' in window) window.requestIdleCallback(make, { timeout: IDLE_AT_MOST });
    else setTimeout(make, IDLE_GUESS);
  }

  /** The fader is on its way to a stop that shows this: what it needs is made or fetched. */
  want(shows: Shows): void {
    if (shows.the !== 'ideas' && shows.the !== 'inner') this.#wantLayers();
    if (shows.the === 'base' || shows.the === 'emulated' || shows.the === 'version') this.#wantRolls();
  }

  #wantLayers(): void {
    const d = this.#described;
    if (this.#layers || !d || !this.#texts) return;
    try {
      const all = layersOf(this.#texts);
      this.#layers = { all, notes: new Map(all.notes.map((note) => [note.id, note])) };
      this.#base = baseOf(d.roll, all, d.laid.dateAt, this.#steps);
      this.#view.base = this.#base;
      this.#wantTimeline();
      this.#changed();
    } catch (error) {
      console.warn('What the piece rests on could not be read.', error);
      this.#texts = null;
    }
  }

  /** Fetch the rolls, once; until they have come the takes go without their versions' names. */
  #wantRolls(): void {
    const now = performance.now();
    if (this.#rolls || (this.#asked !== null && !(this.#failed && now - this.#asked > AGAIN))) return;
    this.#asked = now;
    this.#failed = false;
    fetched(ROLLS)
      .then(async (response) => {
        this.#rolls = rollsFrom(await response.json());
        this.#wantTimeline();
        this.#changed();
      })
      .catch((error: unknown) => {
        console.warn('The rolls could not be fetched.', error);
        this.#failed = true;
        this.#changed();
      });
  }

  /** Make the versions' line, once the rolls and the layers are there. */
  #wantTimeline(): void {
    const d = this.#described;
    if (this.#timeline || !this.#rolls || !this.#layers || !d) return;
    const all = timelineOf(this.#rolls, this.#layers.all, VERSIONS, d.laid.dateAt);
    if (!all) {
      console.warn('The rolls do not have the versions the fader names.');
      this.#failed = true;
      return;
    }
    this.#timeline = {
      all,
      changes: all.versions.map(({ changes }) => new Map(changes.map((change) => [change.edit.id, change]))),
      holes: all.versions.map(
        ({ changes }) =>
          new Map(
            changes.flatMap((change) =>
              [...change.added, ...change.removed].map((hole) => [hole.symbol.id, change] as const),
            ),
          ),
      ),
    };
    this.#view.timeline = all;
  }

  /**
   * The change spoken of with what is pointed at, by its edit's id: at a version's stop or on the way
   * between, the one of the version made there (`changed`) that a hole pointed at is in.
   */
  changeOf(stop: number, pointed: Pointed | null): string | null {
    const place = this.changed;
    if (STOPS[stop].shows.the !== 'version' || place === null || !pointed || !isThing(pointed)) return null;
    if (pointed.kind !== 'hole') return null;
    return this.#timeline?.holes.at(place)?.get(pointed.id)?.edit.id ?? null;
  }

  /**
   * Where what is clicked opens: Roll Desk, at a hole of a version, or at the hole a note or a grace
   * note of the base text or the emulation is read from; anything else nowhere.
   */
  linkOf(stop: number, pointed: Pointed | null): string | null {
    const { the } = STOPS[stop].shows;
    if (!pointed) return null;
    if (the === 'version')
      return isThing(pointed) && pointed.kind === 'hole' ? rollDeskUrl(pointed.id) : null;
    if ((the !== 'base' && the !== 'emulated') || (isThing(pointed) && pointed.kind !== 'grace')) return null;
    const layer = this.#layers?.notes.get(pointed.id);
    const base = layer?.base ?? null;
    const symbol = layer && base !== null ? layer.readings[base]?.symbol : undefined;
    return symbol ? rollDeskUrl(symbol) : null;
  }

  /** A shift's stretch, by its call, each note without the shift and with it; null until it is drawn. */
  heard(call: string): Struck[] | null {
    const layers = this.#layers;
    const corrected = this.#base?.corrected;
    const hull = corrected?.shifts.find(({ shift }) => shift.call === call);
    const around = corrected?.around.get(call);
    if (!layers || !hull || !around) return null;
    return heardOf(hull.shift, around, layers.notes, layers.all.corrections.shifts);
  }

  /** The hulls a correction's stop draws: its shifts'. None at any other stop. */
  #hullsAt(stop: number): readonly Hulled[] | null {
    return STOPS[stop].shows.the === 'corrected'
      ? (this.#base?.corrected.steps[stop - CORRECTED]?.shifts ?? null)
      : null;
  }

  /**
   * The shift spoken of with what is pointed at, by its call: at a correction's stop, a hull or its
   * text, or the innermost of its hulls round a note.
   */
  shiftOf(stop: number, pointed: Pointed | null): string | null {
    const hulls = this.#hullsAt(stop);
    if (!pointed || !hulls) return null;
    if (isThing(pointed)) return pointed.kind === 'shift' ? pointed.id : null;
    return innermost(hulls, pointed.id)?.shift.call ?? null;
  }

  /**
   * What a stop's panel holds: at a correction's stop its buttons into MPM Desk, at the Base Text and
   * the Emulation the choice of take's text and button; nothing elsewhere, nor where there is none.
   */
  said(stop: number): Said | null {
    const layers = this.#layers;
    const { the } = STOPS[stop].shows;
    if (!layers) return null;
    if (the === 'corrected')
      return correctionIdle(layers.all, this.#steps[stop - CORRECTED] ?? [], {
        bars: this.#described?.piece.bars ?? [],
        labelOf: this.#labelOf,
      });
    return the === 'base' || the === 'emulated' ? choiceIdle(layers.all, this.#textOf) : null;
  }
}

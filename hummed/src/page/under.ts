// What the stops past the ideas show, as the page comes to have it, what is said there, and what is
// heard of a shift of the corrections. The layers (layers/) are made of the texts the page has, when
// it is idle or the fader leaves the ideas, whichever comes first; the rolls' file is fetched when
// the fader first goes past the corrections, for the names of the takes' versions and for the copies'
// paper (paper.ts). Nothing is waited for: a stop shows what there is.
import { fetched } from '../shared/files.ts';
import type { Ms } from '../shared/units.ts';
import type { Described } from './assemble.ts';
import {
  baseIdle,
  correctedShift,
  correctionIdle,
  named,
  namedGrace,
  readingsIdle,
  readNote,
  takeNames,
  unplayedNote,
  type TextOf,
} from './base-said.ts';
import {
  baseOf,
  callsOfSteps,
  heardOf,
  innermost,
  shiftedNotes,
  type Base,
  type Hulled,
  type Struck,
} from './base.ts';
import { COPIES, CORRECTED, STEPS, STOPS, type Shows } from './fader.ts';
import { layersOf } from './layers/layers.ts';
import { rollsFrom } from './layers/read.ts';
import type { LayerNote, Layers, Rolls } from './layers/types.ts';
import { copyIdle, creditButton, holeSaid } from './paper-said.ts';
import { paperOf, type Hole, type Paper } from './paper.ts';
import { where } from './piece.ts';
import type { RollView } from './roll.ts';
import type { Said } from './said.ts';
import { nameOf } from './staff.ts';
import type { RollNote, Thing } from './types.ts';

/** What is pointed at past the ideas: a note of the roll, or something else drawn there. */
export type Pointed = RollNote | Thing;

const isThing = (pointed: Pointed): pointed is Thing => 'kind' in pointed;

/**
 * Whether a note is other than the rest at a stop, and so spoken of: at the base text where it is
 * not as the preferred take reads it, at the emulation where the takes read it otherwise or one
 * alone plays it. Of a note like the rest nothing is said.
 */
function otherwise(layer: LayerNote, shows: Shows['the'], preferred: number): boolean {
  const played = layer.readings.filter((reading) => reading !== null).length;
  if (shows === 'emulated') return played < 2 || layer.differs.length > 0;
  return played < 2 || layer.base !== preferred || layer.velocityFrom !== preferred;
}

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
  readonly #view: Pick<RollView, 'base' | 'paper' | 'scanFailed'>;
  readonly #changed: () => void;
  readonly #labelOf: (call: string) => string | undefined;
  #described: Described | null = null;
  #texts: { readonly msm: string; readonly mei: string; readonly work: unknown } | null = null;
  #layers: { readonly all: Layers; readonly notes: ReadonlyMap<string, LayerNote> } | null = null;
  #base: Base | null = null;
  /** The calls of each correction's step, in the order of their stops. */
  #steps: readonly (readonly string[])[] = [];
  #rolls: Rolls | null = null;
  /** The copies' paper, and each copy's holes by their symbols' ids. */
  #paper: { readonly all: Paper; readonly holes: readonly ReadonlyMap<string, Hole>[] } | null = null;
  /** When the rolls were asked for, and whether that failed. */
  #asked: number | null = null;
  #failed = false;
  /** A correction's text, by its call. */
  readonly #textOf: TextOf = (call) => this.#described?.corrections.get(call);

  /**
   * `changed` is told when what is said may have changed; `labelOf` is a call's label, where the
   * page has one.
   */
  constructor(
    view: Pick<RollView, 'base' | 'paper' | 'scanFailed'>,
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
    if (shows.the === 'base' || shows.the === 'emulated' || shows.the === 'copy') this.#wantRolls();
  }

  #wantLayers(): void {
    const d = this.#described;
    if (this.#layers || !d || !this.#texts) return;
    try {
      const all = layersOf(this.#texts);
      this.#layers = { all, notes: new Map(all.notes.map((note) => [note.id, note])) };
      this.#base = baseOf(d.roll, all, d.laid.dateAt, this.#steps);
      this.#view.base = this.#base;
      this.#wantPaper();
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
        this.#wantPaper();
        this.#changed();
      })
      .catch((error: unknown) => {
        console.warn('The rolls could not be fetched.', error);
        this.#failed = true;
        this.#changed();
      });
  }

  /** Make the copies' paper, once the rolls and the layers are there. */
  #wantPaper(): void {
    const d = this.#described;
    if (this.#paper || !this.#rolls || !this.#layers || !d) return;
    const all = paperOf(this.#rolls, this.#layers.all, COPIES, d.laid.dateAt);
    if (!all) {
      console.warn('The rolls do not have the versions and the copies the fader names.');
      this.#failed = true;
      return;
    }
    this.#paper = {
      all,
      holes: all.copies.map((copy) => new Map(copy.holes.map((hole) => [hole.symbol.id, hole]))),
    };
    this.#view.paper = all;
  }

  /** What a shift did, of its hull, the note `pointed` at in it marked. */
  #shiftSaid(hull: Hulled, pointed: string | null): Said | null {
    const layers = this.#layers;
    const d = this.#described;
    if (!layers || !d) return null;
    const notes = shiftedNotes(hull, layers.notes, layers.all.corrections.shifts);
    return correctedShift(hull.shift, notes, d.piece.bars, {
      labelOf: this.#labelOf,
      textOf: this.#textOf,
      pointed,
      mapped: layers.all.corrections.mappings.some(({ reach }) => reach.kind === 'piece'),
    });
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

  /** Whose the copies' scans are; none until the rolls are read. */
  get credits(): { readonly siglum: string; readonly label: string; readonly href: string }[] {
    return (this.#paper?.all.copies ?? []).map((copy) => {
      const { label, href } = creditButton(copy);
      return { siglum: copy.copy.siglum, label: label.replace(/^Scan: /, ''), href };
    });
  }

  /**
   * What is said at a stop past the ideas, of the stop or of what is pointed at there; null at the
   * inner voice and the ideas, and where nothing is said of what is pointed at.
   */
  said(stop: number, pointed: Pointed | null): Said | null {
    const d = this.#described;
    const { shows } = STOPS[stop];
    const layers = this.#layers;
    if (!d || !layers || shows.the === 'ideas' || shows.the === 'inner') return null;
    const { bars } = d.piece;
    if (shows.the === 'copy') {
      const branch = STOPS[stop].branch ?? 0;
      const copy = this.#paper?.all.copies.at(branch);
      if (!this.#paper || !copy) {
        const waits = this.#failed
          ? 'The rolls could not be fetched: the takes’ readings stay where the paper would be.'
          : 'Reading the rolls …';
        return pointed ? null : { said: STOPS[stop].label, where: waits, buttons: [], tip: [] };
      }
      if (!pointed) return copyIdle(copy, this.#view.scanFailed(stop));
      const hole =
        isThing(pointed) && pointed.kind === 'hole' ? this.#paper.holes[branch].get(pointed.id) : undefined;
      return hole ? holeSaid(hole, copy, this.#paper.all, bars, d.roll.spelledAt) : null;
    }
    const names = takeNames(layers.all, this.#rolls);
    const preferred = Math.max(
      0,
      layers.all.takes.findIndex((take) => take.preferred),
    );
    if (!pointed)
      return shows.the === 'corrected'
        ? correctionIdle(layers.all, this.#steps[stop - CORRECTED] ?? [], {
            bars,
            first: stop === CORRECTED,
            textOf: this.#textOf,
            labelOf: this.#labelOf,
          })
        : shows.the === 'base'
          ? baseIdle(layers.all, names, this.#textOf)
          : readingsIdle(layers.all, names, this.#textOf);
    const layer = layers.notes.get(pointed.id);
    if (!isThing(pointed)) {
      if (!layer) return null;
      // at a correction's stop a note it changed speaks of its shift, the note marked; another says nothing
      if (shows.the === 'corrected') {
        const hulls = this.#hullsAt(stop);
        const hull = hulls && innermost(hulls, pointed.id);
        return hull ? this.#shiftSaid(hull, pointed.id) : null;
      }
      return otherwise(layer, shows.the, preferred) ? readNote(named(pointed, bars), layer, names) : null;
    }
    if (pointed.kind === 'shift') {
      const hull = this.#base?.corrected.shifts.find(({ shift }) => shift.call === pointed.id);
      return shows.the === 'corrected' && hull ? this.#shiftSaid(hull, null) : null;
    }
    if (pointed.kind === 'grace') {
      // no correction names a grace note: what is said of it is how the takes read it
      const grace = this.#base?.readings.notes.find((one) => one.id === pointed.id);
      return grace && layer && otherwise(layer, shows.the, preferred)
        ? readNote(namedGrace(grace.written, grace.date, bars), layer, names)
        : null;
    }
    if (pointed.kind !== 'unplayed') return null;
    const unplayed = this.#base?.readings.unplayed.find((one) => one.id === pointed.id);
    if (!unplayed) return null;
    const twin = d.roll.notes.find((note) => note.id === unplayed.double);
    return unplayedNote(
      { name: nameOf(unplayed.written), place: where(bars, unplayed.date) },
      twin ? named(twin, bars) : null,
    );
  }
}

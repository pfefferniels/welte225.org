// What lies under the piece, as the page comes to have it: the layers under the reconstruction,
// made in the page of the texts it has (in idle time once it has loaded, or the moment the fader
// leaves the ideas, whichever is first); what the two stops after the ideas show of them
// (base.ts); and the rolls' file, fetched when the fader first goes right of Corrections: for the
// names of the versions the takes emulate, and for the paper of the copies at the ends of the
// branches (paper.ts). None of it is waited for: a stop shows what there is. And what the page
// says there: of the stop the fader is at, or of what is pointed at.
import type { Described } from './assemble.ts';
import {
  correctedNote,
  correctionsIdle,
  named,
  namedGrace,
  readingsIdle,
  readNote,
  takeNames,
  unplayedNote,
} from './base-said.ts';
import { baseOf, type Base } from './base.ts';
import { COPIES, STOPS, type Shows } from './fader.ts';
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

/** What is pointed at at a stop after the ideas: a note of the roll, or what else is drawn there. */
export type Pointed = RollNote | Thing;

const isThing = (pointed: Pointed): pointed is Thing => 'kind' in pointed;

/** The rolls are asked for again this long after they could not be fetched, if they are still wanted. */
const AGAIN = 15000;
const ROLLS = '../described/rolls.json';

export class Under {
  readonly #view: Pick<RollView, 'base' | 'paper' | 'scanFailed'>;
  readonly #changed: () => void;
  readonly #labelOf: (call: string) => string | undefined;
  #described: Described | null = null;
  #texts: { readonly msm: string; readonly mei: string; readonly work: unknown } | null = null;
  #layers: { readonly all: Layers; readonly notes: ReadonlyMap<string, LayerNote> } | null = null;
  #base: Base | null = null;
  #rolls: Rolls | null = null;
  /** The copies' paper, and each copy's holes by their symbols' ids. */
  #paper: { readonly all: Paper; readonly holes: readonly ReadonlyMap<string, Hole>[] } | null = null;
  /** When the rolls were asked for, and whether that failed. */
  #asked: number | null = null;
  #failed = false;

  /**
   * `changed` is called when something has come that changes what is said; `labelOf` is what the
   * page calls a call of the reconstruction, where it has read it.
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

  /** The page has loaded: the layers are made of its texts when it next has nothing to do. */
  given(
    described: Described,
    texts: { readonly msm: string; readonly mei: string; readonly work: unknown },
  ): void {
    this.#described = described;
    this.#texts = texts;
    const make = (): void => {
      this.#wantLayers();
    };
    if ('requestIdleCallback' in window) window.requestIdleCallback(make, { timeout: 4000 });
    else setTimeout(make, 1500);
  }

  /** The fader is at a place where a stop shows this: what it needs is made or asked for. */
  want(shows: Shows): void {
    if (shows.the !== 'ideas' && shows.the !== 'inner') this.#wantLayers();
    if (shows.the === 'readings' || shows.the === 'copy') this.#wantRolls();
  }

  #wantLayers(): void {
    const d = this.#described;
    if (this.#layers || !d || !this.#texts) return;
    try {
      const all = layersOf(this.#texts);
      this.#layers = { all, notes: new Map(all.notes.map((note) => [note.id, note])) };
      this.#base = baseOf(d.roll, all, d.laid.dateAt);
      this.#view.base = this.#base;
      this.#wantPaper();
    } catch (error) {
      console.warn('What the piece rests on could not be read.', error);
      this.#texts = null;
    }
  }

  /** The rolls, fetched once: until they have come, and if they do not, the takes go without their versions' names. */
  #wantRolls(): void {
    const now = performance.now();
    if (this.#rolls || (this.#asked !== null && !(this.#failed && now - this.#asked > AGAIN))) return;
    this.#asked = now;
    this.#failed = false;
    fetch(ROLLS)
      .then(async (response) => {
        if (!response.ok) throw new Error(`rolls.json: ${response.status}`);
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

  /** The copies' paper, made once the rolls and the layers are there. */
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

  /** Whose the scans under the copies' paper are, each as a button; none until the rolls are read. */
  get credits(): { readonly siglum: string; readonly label: string; readonly href: string }[] {
    return (this.#paper?.all.copies ?? []).map((copy) => {
      const { label, href } = creditButton(copy);
      return { siglum: copy.copy.siglum, label: label.replace(/^Scan: /, ''), href };
    });
  }

  /**
   * What is said at a stop after the ideas: of the stop, or of what is pointed at there; null at
   * the ideas, and where nothing is said of what is pointed at.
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
      return hole ? holeSaid(hole, copy, this.#paper.all, bars, d.roll.signature) : null;
    }
    const names = takeNames(layers.all, this.#rolls);
    if (!pointed)
      return shows.the === 'corrected' ? correctionsIdle(layers.all) : readingsIdle(layers.all, names);
    const layer = layers.notes.get(pointed.id);
    if (!isThing(pointed)) {
      if (!layer) return null;
      return shows.the === 'corrected'
        ? correctedNote(named(pointed, bars), layer, layers.all, bars, this.#labelOf)
        : readNote(named(pointed, bars), layer, names);
    }
    if (pointed.kind === 'grace') {
      const grace = this.#base?.corrected.graces.find((one) => one.grace.id === pointed.id);
      if (!grace || !layer) return null;
      const of = namedGrace(grace.grace, grace.date, bars);
      return shows.the === 'corrected'
        ? correctedNote(of, layer, layers.all, bars, this.#labelOf)
        : readNote(of, layer, names);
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

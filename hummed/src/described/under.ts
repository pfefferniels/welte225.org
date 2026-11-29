// What lies under the piece, as the page comes to have it: the layers under the reconstruction,
// made in the page of the texts it has (in idle time once it has loaded, or the moment the fader
// goes right of the piece, whichever is first); what the two stops after the piece show of them
// (base.ts); the rolls, fetched when the fader first goes right of Corrections; and the paper,
// made of both (paper.ts). None of it is waited for: a stop shows what there is. And what the page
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
import { PAPER_FROM, PAPER_STOPS, STOPS, type Shows } from './fader.ts';
import { layersOf } from './layers/layers.ts';
import { rollsFrom } from './layers/read.ts';
import type { LayerNote, Layers, Rolls } from './layers/types.ts';
import { holeSaid, paperHint, paperIdle } from './paper-said.ts';
import { paperOf, type Hole, type Paper } from './paper.ts';
import { where } from './piece.ts';
import type { RollView } from './roll.ts';
import type { Said } from './said.ts';
import { creditOf } from './scans.ts';
import { nameOf } from './staff.ts';
import type { RollNote, Thing } from './types.ts';

/** What is pointed at right of the piece: a note of the roll, or what else is drawn there. */
export type Pointed = RollNote | Thing;

const isThing = (pointed: Pointed): pointed is Thing => 'kind' in pointed;
const sentence = (where: string): Said => ({ said: '', where, links: [], tip: [] });

/** The rolls are asked for again this long after they could not be fetched, if they are still wanted. */
const AGAIN = 15000;
const ROLLS = '../described/rolls.json';

export class Under {
  readonly #view: RollView;
  readonly #changed: () => void;
  #described: Described | null = null;
  #texts: { readonly msm: string; readonly mei: string; readonly work: unknown } | null = null;
  #layers: { readonly all: Layers; readonly notes: ReadonlyMap<string, LayerNote> } | null = null;
  #base: Base | null = null;
  #rolls: Rolls | null = null;
  /** When the rolls were asked for, and whether that failed. */
  #asked: number | null = null;
  #failed = false;
  #paper: { readonly all: Paper; readonly holes: ReadonlyMap<string, Hole> } | null = null;

  /** `changed` is called when something has come that changes what is said. */
  constructor(view: RollView, changed: () => void) {
    this.#view = view;
    this.#changed = changed;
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
    if (shows.the === 'corrected' || shows.the === 'readings' || shows.the === 'paper') this.#wantLayers();
    if (shows.the === 'readings' || shows.the === 'paper') this.#wantRolls();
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

  /** The rolls, fetched once: until they have come, and if they do not, the takes go without their versions' names and the paper's stops without their paper. */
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

  #wantPaper(): void {
    const d = this.#described;
    if (this.#paper || !this.#rolls || !this.#layers || !d) return;
    const all = paperOf(this.#rolls, this.#layers.all, PAPER_STOPS, d.laid.dateAt);
    if (!all) {
      console.warn('The rolls do not have the versions the fader names.');
      this.#failed = true;
      return;
    }
    this.#paper = { all, holes: new Map(all.holes.map((hole) => [hole.symbol.id, hole])) };
    this.#view.paper = all;
  }

  /** What is said at a stop right of the piece: of the stop, or of what is pointed at there; null left of them, and where nothing is said of what is pointed at. */
  said(stop: number, pointed: Pointed | null): Said | null {
    const d = this.#described;
    const { shows } = STOPS[stop];
    const layers = this.#layers;
    if (!d || !layers || shows.the === 'ideas' || shows.the === 'level') return null;
    const { bars } = d.piece;
    if (shows.the === 'paper') {
      const paper = this.#paper;
      if (!paper)
        return pointed
          ? null
          : sentence(
              this.#failed
                ? 'The rolls could not be fetched: the takes’ readings stay where the paper would be.'
                : 'Reading the rolls …',
            );
      if (!pointed) return paperIdle(paper.all, stop - PAPER_FROM, this.#view.scanFailed(stop));
      const hole = isThing(pointed) && pointed.kind === 'hole' ? paper.holes.get(pointed.id) : undefined;
      return hole ? holeSaid(hole, paper.all, bars, d.roll.signature) : null;
    }
    const names = takeNames(layers.all, this.#rolls);
    if (!pointed)
      return shows.the === 'corrected' ? correctionsIdle(layers.all) : readingsIdle(layers.all, names);
    const layer = layers.notes.get(pointed.id);
    if (!isThing(pointed)) {
      if (!layer) return null;
      return shows.the === 'corrected'
        ? correctedNote(named(pointed, bars), layer, layers.all, bars)
        : readNote(named(pointed, bars), layer, names);
    }
    if (pointed.kind === 'grace') {
      const grace = this.#base?.corrected.graces.find((one) => one.grace.id === pointed.id);
      if (!grace || !layer) return null;
      const of = namedGrace(grace.grace, grace.date, bars);
      return shows.the === 'corrected'
        ? correctedNote(of, layer, layers.all, bars)
        : readNote(of, layer, names);
    }
    if (pointed.kind === 'unplayed') {
      const unplayed = this.#base?.readings.unplayed.find((one) => one.id === pointed.id);
      if (!unplayed) return null;
      const twin = d.roll.notes.find((note) => note.id === unplayed.double);
      return unplayedNote(
        { name: nameOf(unplayed.written), place: where(bars, unplayed.date) },
        twin ? named(twin, bars) : null,
      );
    }
    return null;
  }

  /** What a stop on the paper draws, said in a line; null until the paper is there. */
  hint(stop: number): string | null {
    return this.#paper ? paperHint(this.#paper.all, stop - PAPER_FROM, this.#view.scanFailed(stop)) : null;
  }

  /** Whose the scans under the paper are: each copy with who keeps its scan and where that is described; none until the rolls are read. */
  get credits(): { readonly siglum: string; readonly holder: string; readonly href: string }[] {
    return (this.#paper?.all.stops ?? []).flatMap(({ copy }) => {
      const credit = copy && creditOf(copy.scan);
      return copy && credit ? [{ siglum: copy.siglum, ...credit }] : [];
    });
  }
}

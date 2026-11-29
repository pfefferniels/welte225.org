// The harmonic reductions (reduction/: in half notes, in quarter notes, the accompaniment; the first
// two also struck again), performed with the MPM's tempo and dynamics alone, each chord rolled as the
// piece rolls it where it stands there; and the line the voice holds over them.
import { Msm } from 'espressivo';
import type { Reduction, SungNote } from '../reduction/types.ts';
import { groupBy } from '../shared/math.ts';
import type { Roll } from '../shared/protocol.ts';
import type { Follows, Reduced as ReducedName } from '../shared/shape.ts';
import { QUARTER, type Ticks } from '../shared/units.ts';
import { isGrace } from './harmonies.ts';
import { notesOf, restruck, type ScoreNote } from './msm.ts';
import { gridRepeat } from './repeats.ts';

const EIGHTH: Ticks = QUARTER / 2;
/** How far from its place in the half notes a chord is looked for in the piece: two bars. */
const REACH: Ticks = 2 * 4 * QUARTER;

/** A chord: the notes struck together at a date. */
export interface Chord {
  readonly date: Ticks;
  readonly notes: readonly ScoreNote[];
}

/** The chords of a score, every part together, in order; grace notes are left out. */
export function chordsOf(msm: string): Chord[] {
  const notes = new Msm(msm)
    .getPartsArray()
    .flatMap(notesOf)
    .filter((n) => !isGrace(n));
  return [...groupBy(notes, (n) => n.date).entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([date, chord]) => ({ date, notes: chord }));
}

/** How alike two chords are: the share of their pitches they have in common. */
function likeness(a: Chord, b: Chord): number {
  const x = new Set(a.notes.map((n) => n.pitch));
  const y = new Set(b.notes.map((n) => n.pitch));
  const both = [...x].filter((p) => y.has(p)).length;
  return both / new Set([...x, ...y]).size;
}

/**
 * Where each chord of a written reduction stands in the piece: the accompaniment's chord most like
 * it within `REACH` (an appoggiatura is written out there), no earlier than where the chord before
 * stands, the nearest of equals; a chord found nowhere stands where it is.
 */
function placesInPiece(chords: readonly Chord[], accompaniment: readonly Chord[]): Map<Ticks, Ticks> {
  const places = new Map<Ticks, Ticks>();
  let after = -Infinity;
  for (const chord of chords) {
    let best: { readonly date: Ticks; readonly like: number } | null = null;
    for (const other of accompaniment) {
      if (other.date < after || Math.abs(other.date - chord.date) > REACH) continue;
      const like = likeness(chord, other);
      if (
        like > 0 &&
        (!best ||
          like > best.like ||
          (like === best.like && Math.abs(other.date - chord.date) < Math.abs(best.date - chord.date)))
      )
        best = { date: other.date, like };
    }
    const place = best?.date ?? chord.date;
    places.set(chord.date, place);
    after = place;
  }
  return places;
}

/**
 * The half notes struck again on every quarter from each note's own date (`<id>-q<k>`); grace notes
 * as they are.
 */
function quartersScore(halvesMsm: string): string {
  return restruck(halvesMsm, (n) => {
    if (isGrace(n)) return [n];
    const struck: ScoreNote[] = [];
    for (let q = n.date, k = 0; q < n.date + n.duration; q += QUARTER, k++)
      struck.push({
        id: k === 0 ? n.id : `${n.id}-q${k}`,
        date: q,
        duration: Math.min(QUARTER, n.date + n.duration - q),
        pitch: n.pitch,
      });
    return struck;
  });
}

/** The maps of the MPM the reductions leave out; and the pedals' moves, unless pedalled. */
const LEFT_OUT = ['rubatoMap', 'articulationMap', 'metricalAccentuationMap'] as const;
const PEDALLING = 'movementMap';

/**
 * For each strike of a reduction struck again, the place in the piece whose arpeggio rolls it: that
 * of the written chord it strikes again.
 */
function strikesInPiece(
  written: readonly Chord[],
  struck: readonly Chord[],
  places: ReadonlyMap<Ticks, Ticks>,
): Map<Ticks, Ticks> {
  const strikes = new Map(places);
  let i = -1;
  for (const { date } of struck) {
    while (i + 1 < written.length && written[i + 1].date <= date) i++;
    const chord = written.at(i);
    if (chord && !strikes.has(date)) strikes.set(date, places.get(chord.date) ?? chord.date);
  }
  return strikes;
}

/**
 * The MPM a reduction is performed with: its tempo and dynamics, its pedalling only where `pedalled`,
 * and at each strike the arpeggio the piece has where the chord stands (`strikes`: strike date to
 * place in the piece; one naming its notes in ascending pitch instead). With it, where each chord is
 * rolled and as which arpeggio.
 */
export function reductionMpm(
  mpm: string,
  strikes: ReadonlyMap<Ticks, Ticks>,
  pedalled = false,
): { readonly mpm: string; readonly rolls: readonly Roll[] } {
  let out = mpm;
  for (const name of pedalled ? LEFT_OUT : [...LEFT_OUT, PEDALLING])
    out = out.replace(new RegExp(`<${name}\\b[^>]*/>|<${name}\\b[^>]*>[\\s\\S]*?</${name}>`, 'g'), '');
  const rolls: Roll[] = [];
  out = out.replace(
    /(<ornamentationMap\b[^>]*>)([\s\S]*?)(<\/ornamentationMap>)/,
    (_, open: string, body: string, close: string) => {
      const arpeggios = new Map<Ticks, string>();
      for (const m of body.matchAll(/<ornament\b[^>]*\/>/g)) {
        const tag = m[0];
        if (/\snoteid=/.test(tag)) continue;
        const date = Number(/\sdate="([^"]+)"/.exec(tag)?.[1]);
        if (!arpeggios.has(date)) arpeggios.set(date, tag);
      }
      const kept = body.replace(/<ornament\b[^>]*\/>|<ornament\b[^>]*>[\s\S]*?<\/ornament>/g, '');
      const moved = [...strikes.entries()]
        .sort((a, b) => a[0] - b[0])
        .flatMap(([date, place]) => {
          const tag = arpeggios.get(place);
          if (!tag) return [];
          const ornament = /\sxml:id="([^"]*)"/.exec(tag)?.[1];
          if (ornament) rolls.push({ date, ornament });
          return [
            tag
              .replace(/\sdate="[^"]*"/, ` date="${date}"`)
              .replace(/\sxml:id="([^"]*)"/, ` xml:id="$1-at-${date}"`)
              .replace(/\snote\.order="#[^"]*"/, ' note.order="ascending pitch"'),
          ];
        });
      return open + kept + moved.join('') + close;
    },
  );
  return { mpm: out, rolls };
}

/** The melodic reduction's note at a place in the piece; in a rest the next before `until`, else the last. */
function sungAt(melodic: Reduction, place: Ticks, until: Ticks): SungNote | null {
  const notes = melodic.events.filter((e): e is SungNote => e.kind === 'note');
  return (
    notes.find((n) => n.start <= place && place < n.end) ??
    notes.find((n) => n.start > place && n.start < until) ??
    notes.filter((n) => n.start <= place).at(-1) ??
    null
  );
}

/**
 * What the voice sings over a reduction: for each written chord, held until the next, the melodic
 * reduction's note where it stands in the piece (the same note again is held on). Each follows the
 * lowest note of its chord, which a roll strikes first.
 */
function harmonicLine(
  chords: readonly Chord[],
  places: ReadonlyMap<Ticks, Ticks>,
  melodic: Reduction,
): Reduction {
  const events: SungNote[] = [];
  chords.forEach((chord, i) => {
    const next = chords.at(i + 1);
    const end = next?.date ?? Math.max(...chord.notes.map((n) => n.date + n.duration));
    const place = places.get(chord.date) ?? chord.date;
    const nextPlace = next ? (places.get(next.date) ?? next.date) : Infinity;
    const sung = sungAt(melodic, place, nextPlace);
    if (!sung) return;
    const last = events.at(-1);
    if (last?.pitch === sung.pitch && last.end === chord.date) {
      events[events.length - 1] = { ...last, end, pedal: true };
      return;
    }
    const lowest = chord.notes.reduce((a, b) => (b.pitch < a.pitch ? b : a));
    events.push({
      kind: 'note',
      id: `l${chord.date}`,
      ref: lowest.id,
      pitch: sung.pitch,
      start: chord.date,
      end,
      pedal: false,
    });
  });
  return { events, bars: melodic.bars };
}

/** A harmonic reduction: its score and its MPM, and where it rolls a chord as the piece rolls it. */
export interface Reduced extends Score {
  readonly rolls: readonly Roll[];
}

/** The scores the reductions are made from (MSM): the half notes, the quarters, the accompaniment. */
export interface ReductionScores {
  readonly halves: string;
  readonly quarters: string;
  readonly accompaniment: string;
}

/**
 * The reductions, each with an MPM of its own; and what the voice sings over each, from the melodic
 * reduction. Each made when first asked for.
 */
export interface Reductions {
  readonly reduced: (name: ReducedName) => Reduced;
  readonly line: (name: ReducedName, melodic: Reduction) => Reduction;
}

/** Which of the three written a reduction is, or strikes again. */
const writtenName = (name: ReducedName): 'halves' | 'quarters' | 'accompaniment' =>
  name.startsWith('halves') ? 'halves' : name.startsWith('quarters') ? 'quarters' : 'accompaniment';

/** A reduction as written, and where its chords stand in the piece (found among the accompaniment's). */
interface Written {
  readonly msm: string;
  readonly chords: readonly Chord[];
  readonly places: ReadonlyMap<Ticks, Ticks>;
}

/**
 * `pedalled`: the accompaniment keeps the MPM's pedalling (the half notes and the quarters never do:
 * their chords are not where the piece's pedal changes).
 */
export function reductions(scores: ReductionScores, mpm: string, pedalled = false): Reductions {
  const memo = <K, V>(make: (key: K) => V): ((key: K) => V) => {
    const made = new Map<K, V>();
    return (key) => {
      if (!made.has(key)) made.set(key, make(key));
      return made.get(key) as V;
    };
  };
  let placed: readonly Chord[] | null = null;
  const accompaniment = (): readonly Chord[] => (placed ??= chordsOf(scores.accompaniment));
  // each reduction is one of the three written, or strikes one of them again
  const written = memo((name: 'halves' | 'quarters' | 'accompaniment'): Written => {
    const msm = scores[name];
    const chords = chordsOf(msm);
    return { msm, chords, places: placesInPiece(chords, accompaniment()) };
  });
  const writtenOf = (name: ReducedName): Written => written(writtenName(name));
  const reduced = memo((name: ReducedName): Reduced => {
    const w = writtenOf(name);
    const pedal = pedalled && writtenName(name) === 'accompaniment';
    if (!name.includes(' on ')) return { msm: w.msm, ...reductionMpm(mpm, w.places, pedal) };
    const again = name === 'halves on quarters' ? quartersScore(w.msm) : gridRepeat(w.msm, EIGHTH);
    const strikes = strikesInPiece(w.chords, chordsOf(again), w.places);
    return { msm: again, ...reductionMpm(mpm, strikes, pedal) };
  });
  // a reduction struck again has the line of the one it is written as; kept for the melodic reduction last asked with
  let lines: { readonly of: Reduction; readonly made: Map<string, Reduction> } | null = null;
  return {
    reduced,
    line: (name, melodic) => {
      if (lines?.of !== melodic) lines = { of: melodic, made: new Map() };
      const { chords, places } = writtenOf(name);
      const line = lines.made.get(writtenName(name)) ?? harmonicLine(chords, places, melodic);
      lines.made.set(writtenName(name), line);
      return line;
    },
  };
}

/** A score (MSM) and the MPM it is performed with, as texts. */
export interface Score {
  readonly msm: string;
  readonly mpm: string;
}

/** Whether the voice follows the piece: humming the melodic reduction over it, or singing its melody. */
const ofThePiece = (follows: Follows): follows is 'piece' | 'melody' =>
  follows === 'piece' || follows === 'melody';

/**
 * What the voice follows: the piece, or a reduction with its MPM, rolled as the piano rolls it (the
 * line's notes are the written reduction's, which one struck again strikes first by the same ids).
 */
export const voiceScore = (follows: Follows, piece: Score, r: () => Reductions): Score =>
  ofThePiece(follows) ? piece : r().reduced(follows);

/** What the voice sings: over the piece the melodic reduction; the melody (`melody`); over a reduction its line. */
export const sungReduction = (
  follows: Follows,
  melodic: Reduction,
  r: () => Reductions,
  melody: () => Reduction,
): Reduction =>
  follows === 'piece' ? melodic : follows === 'melody' ? melody() : r().line(follows, melodic);

// The piece and the reductions struck again on a grid, the MPM that rolls the chords struck again,
// how the strikes of a note sound as one key, and the melody the voice sings: the piece's top voice.
import { Msm } from 'espressivo';
import type { Note } from '../hummer/performance.ts';
import type { Reduction, ReductionEvent } from '../reduction/types.ts';
import { groupBy } from '../shared/math.ts';
import type { Ms, Ticks } from '../shared/units.ts';
import { isGrace } from './harmonies.ts';
import { notesOf, restruck } from './msm.ts';

/**
 * A score with every note struck again on the grid of `unit` while it sounds: at its own date, then
 * at every multiple of `unit` after it. Grace notes, notes no longer than `unit` and notes whose id
 * `only` turns down stay as they are. The first strike keeps the note's id and its whole length, so
 * that what the MPM does to the note as a whole, an articulation above all, is done to the note
 * and not to a sixteenth of it; the others are `<id>-r<k>`, each lasting to the next or to the
 * note's end. Performed, `strikesInOrder` lets each strike sound only until the next.
 */
export function gridRepeat(text: string, unit: Ticks, only: (id: string) => boolean = () => true): string {
  return restruck(text, (n) => {
    if (isGrace(n) || n.duration <= unit || !only(n.id)) return [n];
    const end = n.date + n.duration;
    const at = [n.date];
    for (let g = (Math.floor(n.date / unit) + 1) * unit; g < end; g += unit) at.push(g);
    return at.map((date, k) => ({
      id: k === 0 ? n.id : `${n.id}-r${k}`,
      date,
      duration: k === 0 ? n.duration : (at.at(k + 1) ?? end) - date,
      pitch: n.pitch,
    }));
  });
}

/** A strike again: the note's id and which strike it is. */
const AGAIN = /^(.*)-r(\d+)$/;

/**
 * The least time a strike sounds before the next strike of its key, or before its note ends:
 * faster than this a key is not struck again but trembles.
 */
export const SHORTEST_STRIKE: Ms = 60;

/**
 * The strikes of each note struck again (`gridRepeat`), performed, as one key pressed again and
 * again: each sounds until the next is pressed, the last until the note ends, which is where its
 * first strike ends, performed as long as the whole note with what the MPM does to it. Given where
 * the first strikes come without the MPM's ornaments (`firstStrikes`, performed), the strikes again
 * follow a first strike that an ornament moves (a roll, a grace note): they divide what is left of
 * the note as they divided all of it, so that a late first strike is not cut short; but for a strike
 * the score doubles (another note strikes its key at its date), which stays to be struck with that.
 * A strike that comes sooner than `SHORTEST_STRIKE` after the one before it (a roll at its own date
 * moves a strike again, or one moves a first strike past its note's end), or later than that before
 * its note ends (an articulation that shortens the note ends it before its last strikes), is left
 * out. Onsets and ends are set in place; returned are the notes left.
 */
export function strikesInOrder(
  notes: readonly Note[],
  unornamented: ReadonlyMap<string, Pick<Note, 'onMs' | 'endMs'>> = new Map(),
): Note[] {
  const strikes = new Map<string, { readonly k: number; readonly note: Note }[]>();
  for (const note of notes) {
    const again = AGAIN.exec(note.id);
    const id = again ? again[1] : note.id;
    const list = strikes.get(id) ?? [];
    list.push({ k: again ? Number(again[2]) : 0, note });
    strikes.set(id, list);
  }
  // a strike again on a key that another note strikes at its date is struck with it, where it is
  const keyOf = (note: Note): string => `${note.pitch} ${note.date}`;
  const keys = groupBy(notes, keyOf);
  const doubled = new Set([...keys].filter(([, same]) => same.length > 1).map(([key]) => key));
  const left = new Set<Note>();
  for (const list of strikes.values()) {
    const first = list.find(({ k }) => k === 0)?.note;
    if (list.length < 2 || !first) continue;
    const end = first.endMs;
    const again = list.filter(({ k }) => k > 0).sort((a, b) => a.k - b.k);
    const plain = unornamented.get(first.id);
    if (plain && plain.endMs > plain.onMs) {
      const scale = (end - first.onMs) / (plain.endMs - plain.onMs);
      for (const { note } of again)
        if (!doubled.has(keyOf(note))) note.onMs = first.onMs + (note.onMs - plain.onMs) * scale;
    }
    const kept = [first];
    for (const { note } of again) {
      const before = kept[kept.length - 1];
      if (note.onMs - before.onMs < SHORTEST_STRIKE || end - note.onMs < SHORTEST_STRIKE) left.add(note);
      else kept.push(note);
    }
    kept.forEach((note, i) => {
      note.endMs = kept.at(i + 1)?.onMs ?? end;
    });
  }
  return notes.filter((note) => !left.has(note));
}

/**
 * The score's first strikes of its notes struck again (`gridRepeat`) alone, and the MPM without its
 * ornaments: performed, where those strikes come unmoved by a roll or a grace note, to be followed
 * (`strikesInOrder`). Null where no note is struck again.
 */
export function firstStrikes(
  msm: string,
  mpm: string,
): { readonly msm: string; readonly mpm: string } | null {
  const struck = new Set([...msm.matchAll(/\sxml:id="([^"]*)-r\d+"/g)].map((m) => m[1]));
  if (struck.size === 0) return null;
  return {
    msm: msm.replace(/<note\b[^>]*\/>/g, (tag) =>
      struck.has(/\sxml:id="([^"]*)"/.exec(tag)?.[1] ?? '') ? tag : '',
    ),
    mpm: mpm.replace(ORNAMENT, ''),
  };
}

/** A chord's roll as the MPM has it: the spread over its notes, and the velocities across them. */
interface Roll {
  readonly date: Ticks;
  /** The spread's frame, in ticks; with none, a frame of no length at the chord's date. */
  readonly offset: number;
  readonly length: number;
  readonly intensity: number;
  readonly noteoff: string | null;
  /** The velocities added to the first and the last note: the gradient's ends times the scale. */
  readonly from: number;
  readonly to: number;
}

/** The number an attribute starts with (a time value carries its unit: `12ticks`); else `otherwise`. */
const numberIn = (text: string, name: string, otherwise: number): number => {
  const value = new RegExp(`\\s${name.replace('.', '\\.')}="(-?[\\d.eE+-]+)`).exec(text)?.[1];
  return value === undefined ? otherwise : Number(value);
};

/** The roll an ornament makes with its definition, read with espressivo's defaults. */
function rollOf(ornament: string, def: string): Roll {
  const spread = /<temporalSpread\b[^>]*>/.exec(def)?.[0] ?? '';
  const gradient = /<dynamicsGradient\b[^>]*>/.exec(def)?.[0];
  const scale = numberIn(ornament, 'scale', 1);
  const from = gradient ? numberIn(gradient, 'transition.from', 0) : 0;
  const to = gradient ? numberIn(gradient, 'transition.to', from) : 0;
  return {
    date: numberIn(ornament, 'date', 0),
    offset: numberIn(spread, 'frame.offset', 0),
    length: numberIn(spread, 'frameLength', 0),
    intensity: numberIn(spread, 'intensity', 1),
    noteoff: /\snoteoff\.shift="([^"]*)"/.exec(spread)?.[1] ?? null,
    from: from * scale,
    to: to * scale,
  };
}

const ORNAMENT = /<ornament\b[^>]*\/>|<ornament\b[^>]*>[\s\S]*?<\/ornament>/g;
const dateOf = (tag: string): Ticks => Number(/\sdate="([^"]+)"/.exec(tag)?.[1]);

/**
 * The MPM for a piece struck again (`gridRepeat`): at every date where two or more notes are struck
 * again and the MPM rolls nothing, a roll of those strikes in ascending pitch whose spread and
 * velocities are morphed between the chords rolled before and after, by how far it stands from each;
 * after the last chord rolled, that chord's roll. A note struck there for the first time is not
 * rolled with them: it is played as the MPM has it, as a bass under a melody struck again is.
 */
export function repeatedMpm(mpm: string, msm: string): string {
  const defs = new Map(
    [...mpm.matchAll(/<ornamentDef name="([^"]+)">([\s\S]*?)<\/ornamentDef>/g)].map((m) => [m[1], m[2]]),
  );
  // the strikes again by date, each as its id and pitch
  const again = new Map<Ticks, { readonly id: string; readonly pitch: number }[]>();
  for (const [tag] of msm.matchAll(/<note\b[^>]*>/g)) {
    const id = /\sxml:id="([^"]*-r\d+)"/.exec(tag)?.[1];
    if (id === undefined) continue;
    const date = dateOf(tag);
    again.set(date, [...(again.get(date) ?? []), { id, pitch: numberIn(tag, 'midi.pitch', 0) }]);
  }
  const repeated = [...again.keys()]
    .filter((date) => (again.get(date)?.length ?? 0) >= 2)
    .sort((a, b) => a - b);
  const made: string[] = [];
  const out = mpm.replace(
    /(<ornamentationMap\b[^>]*>)([\s\S]*?)(<\/ornamentationMap>)/,
    (_, open: string, body: string, close: string) => {
      const ornaments = [...body.matchAll(ORNAMENT)].map((m) => m[0]);
      const rolls = ornaments
        .filter((o) => !/\snoteid=/.test(o))
        .map((o) => ({ o, def: defs.get(/name\.ref="([^"]+)"/.exec(o)?.[1] ?? '') ?? '' }))
        .filter(({ def }) => /<temporalSpread\b|<dynamicsGradient\b/.test(def))
        .map(({ o, def }) => rollOf(o, def))
        .sort((a, b) => a.date - b.date);
      const rolled = new Set(rolls.map((r) => r.date));
      const added: string[] = [];
      let k = -1;
      for (const date of repeated) {
        while (k + 1 < rolls.length && (rolls.at(k + 1)?.date ?? Infinity) < date) k++;
        const a = rolls.at(k);
        if (rolled.has(date) || k < 0 || !a) continue;
        const b = rolls.at(k + 1) ?? a;
        const t = b.date > a.date ? (date - a.date) / (b.date - a.date) : 0;
        const at = (x: number, y: number): number => Number((x + (y - x) * t).toFixed(4));
        const noteoff = (t < 0.5 ? a : b).noteoff;
        const name = `def_morph_${date}`;
        made.push(
          `<ornamentDef name="${name}"><dynamicsGradient transition.from="${at(a.from, b.from)}" transition.to="${at(a.to, b.to)}" />` +
            `<temporalSpread frame.offset="${at(a.offset, b.offset)}ticks" frameLength="${at(a.length, b.length)}ticks" intensity="${at(a.intensity, b.intensity)}"` +
            `${noteoff ? ` noteoff.shift="${noteoff}"` : ''} /></ornamentDef>`,
        );
        // named, not "ascending pitch": that rolls every note at the date, and where a part has none
        // there, espressivo takes that part's next note (a bass an eighth later) into the roll
        const order = [...(again.get(date) ?? [])]
          .sort((x, y) => x.pitch - y.pitch || (x.id < y.id ? -1 : 1))
          .map(({ id }) => `#${id}`)
          .join(' ');
        added.push(
          `<ornament date="${date}" name.ref="${name}" scale="1" note.order="${order}" xml:id="morph_${date}" />`,
        );
      }
      // what is not an ornament (the style the ornaments' definitions are found in) stays first
      const rest = body.replace(ORNAMENT, '');
      return open + rest + [...ornaments, ...added].sort((x, y) => dateOf(x) - dateOf(y)).join('') + close;
    },
  );
  // the morphed rolls' definitions, in the style the map's ornaments are found in
  return out.replace(
    /<ornamentationStyles>\s*<styleDef name="performance_style">/,
    (open) => open + made.join(''),
  );
}

/**
 * The ids of the piece's top voice in a transcription (MEI): the notes of the right hand's upper
 * layer (staff 1, layer 1), chords and grace notes among them.
 */
export function topVoiceIds(mei: string): string[] {
  const ids: string[] = [];
  for (const staff of mei.matchAll(/<staff\b[^>]*\bn="1"[^>]*>([\s\S]*?)<\/staff>/g))
    for (const layer of staff[1].matchAll(/<layer\b[^>]*\bn="1"[^>]*>([\s\S]*?)<\/layer>/g))
      for (const note of layer[1].matchAll(/<note\b[^>]*\bxml:id="([^"]+)"/g)) ids.push(note[1]);
  return ids;
}

/** A score's id without the mark of a repeat written out (the MSM's `-rend2`). */
export const written = (id: string): string => id.replace(/-rend2$/, '');

/**
 * The melody as a line to sing: the piece's top voice (`top`, its ids), the highest note of a chord;
 * each note held up to the next, which follows the note itself; a rest wherever the melody has one;
 * moved by `octaves`.
 */
export function melodyLine(
  msm: string,
  top: ReadonlySet<string>,
  bars: Reduction['bars'],
  octaves: number,
): Reduction {
  const byDate = new Map<Ticks, { id: string; date: Ticks; pitch: number; end: Ticks }>();
  for (const part of new Msm(msm).getPartsArray())
    for (const { id, date, duration, pitch } of notesOf(part)) {
      if (!top.has(written(id))) continue;
      const there = byDate.get(date);
      if (!there || pitch > there.pitch) byDate.set(date, { id, date, pitch, end: date + duration });
    }
  const line = [...byDate.values()].sort((a, b) => a.date - b.date);
  const events: ReductionEvent[] = [];
  line.forEach((n, i) => {
    const next = line.at(i + 1);
    const end = next ? Math.min(n.end, next.date) : n.end;
    events.push({
      kind: 'note',
      id: n.id,
      ref: n.id,
      pitch: n.pitch + 12 * octaves,
      start: n.date,
      end,
      pedal: false,
    });
    if (next && end < next.date) events.push({ kind: 'rest', start: end, end: next.date });
  });
  return { events, bars };
}

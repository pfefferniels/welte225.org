// The MPM with an emphasis brought out (shared/emphasis.ts), by contrast: the named instructions are
// exaggerated as far as everything is (the `base`), but for their shapes, and everything else is held
// back toward its neutral, the tempo toward one tempo and the loudness toward one loudness, around the
// performance's own (espressivo's `global` scope) - the other instructions of the dimensions they
// govern too, an arpeggio of another idea beside the one brought out. With nothing named, everything
// is exaggerated by the base but the shapes of transitions and the imprecision. The voice follows an
// MPM of its own, timed as the piano's but far less exaggerated otherwise.
import {
  EXPRESSION_DIMENSIONS,
  exaggerateMpm,
  spotlightMpm,
  type ExaggerationFactors,
  type ExpressionDimension,
} from 'espressivo';
import { emphasisOf, type Emphasis } from '../shared/emphasis.ts';
import { attribute } from '../shared/parse.ts';
import { TIMING } from './levels.ts';

/** What a base exaggerates: every dimension but the shapes of transitions and the imprecision. */
const EVERY: readonly ExpressionDimension[] = EXPRESSION_DIMENSIONS.filter(
  (dimension) => !dimension.endsWith('Shape') && !dimension.startsWith('imprecision'),
);

/**
 * What is left of a dimension held back to nothing. espressivo leaves a transition as it is rather
 * than make it constant, so not quite nothing: a thousandth, which is not heard (the tempi of 28 to 89
 * bpm all come within 0.2 % of 56).
 */
const NOTHING = 1e-3;

/**
 * How much of an emphasis's exaggeration the voice takes in its own gestures, the dimensions that do
 * not move notes in time (the dynamics, the articulation, the accents): the base to this power, ×1.9
 * becoming ×1.17. The voice hums along with the piano, so it keeps the piano's timing, but its
 * loudness swells and falls far less than the piano's.
 */
export const VOICE_SHARE = 0.25;

export interface BroughtOut {
  readonly mpm: string;
  /**
   * The instructions named that the MPM has, with the grace notes of the arpeggios among them; none
   * where it is left as it is.
   */
  readonly present: readonly string[];
  /** The dimensions they govern: exaggerated but for their shapes, and not held back. */
  readonly spared: readonly ExpressionDimension[];
}

const asItIs = (mpm: string): BroughtOut => ({ mpm, present: [], spared: [] });

/** The factors that leave out what is as it is. */
const factorsOf = (factor: (dimension: ExpressionDimension) => number): ExaggerationFactors =>
  Object.fromEntries(
    EXPRESSION_DIMENSIONS.flatMap((dimension) => {
      const f = factor(dimension);
      return f === 1 ? [] : [[dimension, f]];
    }),
  );

/**
 * Bring an emphasis out. The ids are left out where the MPM has none of them, and all of them where
 * espressivo refuses the selection (as it does an id of what governs no dimension, a style). An
 * arpeggio brings out the grace notes on its date with it (`withGraces`). The
 * dimensions that do not move notes in time are exaggerated by the base to the power `own` (the
 * voice's `VOICE_SHARE`; 1, as far as the rest, for the piano).
 */
export function bringOut(mpm: string, asked: Emphasis | undefined, own = 1): BroughtOut {
  const emphasis = emphasisOf(asked);
  if (!emphasis) return asItIs(mpm);
  const exaggerated = emphasis.base ?? 1;
  const baseOf = (dimension: ExpressionDimension): number =>
    TIMING.has(dimension) ? exaggerated : exaggerated ** own;
  let present = withGraces(
    mpm,
    emphasis.ids.filter((id) => mpm.includes(`xml:id="${id}"`)),
  );
  let selected: ReturnType<typeof spotlightMpm> | null = null;
  if (present.length > 0)
    try {
      // what the ids govern, and nothing held back yet
      selected = spotlightMpm(mpm, { ids: present, attenuation: 1 });
    } catch {
      present = [];
    }
  if (!selected) {
    if (exaggerated === 1) return asItIs(mpm);
    const factors = factorsOf((dimension) => (EVERY.includes(dimension) ? baseOf(dimension) : 1));
    return { mpm: exaggerateMpm(mpm, { factors }).mpm, present: [], spared: [] };
  }
  const { spared } = selected;
  const held = Math.max(emphasis.attenuation, NOTHING);
  // espressivo exaggerates a dimension as a whole: what the named govern, all of it, and all else held
  // back; then everything held back. The named are taken from the first, the rest from the second.
  const separate = ownDefinitions(selected.mpm, present);
  // an arpeggio's swell from its first note to its last is so many steps of velocity, not a share of
  // the loudness: where that is held back, the swell is held back as far, lest its first notes be gone
  const follows = (dimension: ExpressionDimension): boolean =>
    dimension === 'ornamentDynamics' && !spared.includes('dynamics');
  const factors = factorsOf((dimension) =>
    !spared.includes(dimension) || follows(dimension)
      ? held
      : EVERY.includes(dimension)
        ? baseOf(dimension)
        : 1,
  );
  const brought = exaggerateMpm(separate, { factors, scope: 'global' }).mpm;
  const back = exaggerateMpm(separate, { factors: factorsOf(() => held), scope: 'global' }).mpm;
  return { mpm: takenOver(back, brought, present), present, spared };
}

/**
 * The ids with the grace notes of the arpeggios among them. A grace note before a rolled chord is
 * the roll's first note, which the transcription sets apart as an ornament of its own on the chord's
 * date: held back while the arpeggio is brought out, it would land on that date, after the roll.
 */
function withGraces(mpm: string, ids: readonly string[]): string[] {
  const named = new Set(ids);
  const graces: string[] = [];
  for (const [, body] of mpm.matchAll(/<ornamentationMap\b[^>]*>([\s\S]*?)<\/ornamentationMap>/g)) {
    const ornaments = [...body.matchAll(/<ornament\b[^>]*>/g)].map(([tag]) => ({
      id: attribute(tag, 'xml:id'),
      date: attribute(tag, 'date'),
      // a grace note's ornament names the note it leads to
      grace: attribute(tag, 'noteid') !== null,
    }));
    const rolled = new Set(
      ornaments.filter(({ id }) => id !== null && named.has(id)).map(({ date }) => date),
    );
    for (const { id, date, grace } of ornaments)
      if (grace && id !== null && !named.has(id) && rolled.has(date)) graces.push(id);
  }
  return [...ids, ...graces];
}

/** An element of an MPM by its xml:id, its start tag as written; null where it has none. */
const tagOf = (mpm: string, id: string): string | null =>
  new RegExp(`<[A-Za-z][\\w.-]*\\b[^>]*\\sxml:id="${escaped(id)}"[^>]*>`).exec(mpm)?.[0] ?? null;

/** A definition in an MPM's header by its name, the whole of it as written; null where it has none. */
const definitionOf = (mpm: string, name: string): string | null =>
  new RegExp(`<(\\w+Def)\\b[^>]*\\sname="${escaped(name)}"[^>]*?(?:/>|>[\\s\\S]*?</\\1>)`).exec(mpm)?.[0] ??
  null;

/** Text as a pattern that matches it. */
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Replace the first `old` in `text` by `by`, as written: a `$` in it is no pattern. */
const replaced = (text: string, old: string, by: string): string => text.replace(old, () => by);

/**
 * The MPM with a definition of its own for each named instruction that refers to one (an arpeggio's
 * spread, an articulation's length, an accentuation's pattern), a copy beside the one it shares, so
 * that what is exaggerated of the named is theirs alone.
 */
function ownDefinitions(mpm: string, ids: readonly string[]): string {
  let text = mpm;
  for (const id of ids) {
    const tag = tagOf(text, id);
    const name = tag === null ? null : attribute(tag, 'name.ref');
    const definition = name === null ? null : definitionOf(text, name);
    if (tag === null || name === null || definition === null) continue;
    const own = `${name}.${id}`;
    text = replaced(text, definition, definition + replaced(definition, `name="${name}"`, `name="${own}"`));
    text = replaced(text, tag, replaced(tag, `name.ref="${name}"`, `name.ref="${own}"`));
  }
  return text;
}

/** `into` with the named instructions, and their own definitions, as `from` has them. */
function takenOver(into: string, from: string, ids: readonly string[]): string {
  let text = into;
  for (const id of ids) {
    const [tag, now] = [tagOf(from, id), tagOf(text, id)];
    if (tag === null || now === null) continue;
    text = replaced(text, now, tag);
    const name = attribute(tag, 'name.ref');
    const [definition, was] =
      name === null ? [null, null] : [definitionOf(from, name), definitionOf(text, name)];
    if (definition !== null && was !== null) text = replaced(text, was, definition);
  }
  return text;
}

/** The MPM with an emphasis brought out; as it is without one. */
export const emphasised = (mpm: string, emphasis: Emphasis | undefined): string =>
  bringOut(mpm, emphasis).mpm;

/**
 * Whether the voice follows an MPM of its own with an emphasis brought out: where it exaggerates
 * anything; where it only holds back, the voice holds back as much as the piano.
 */
export const voiceOwn = (emphasis: Emphasis | undefined): boolean => (emphasisOf(emphasis)?.base ?? 1) > 1;

/** The MPM the voice follows with an emphasis brought out: timed as the piano's, exaggerated only `VOICE_SHARE` as far otherwise. */
export const voiceEmphasised = (mpm: string, emphasis: Emphasis | undefined): string =>
  voiceOwn(emphasis) ? bringOut(mpm, emphasis, VOICE_SHARE).mpm : emphasised(mpm, emphasis);

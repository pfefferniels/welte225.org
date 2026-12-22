// The MPM with an emphasis brought out (shared/emphasis.ts), by contrast: the named instructions are
// exaggerated by its base, but for their shapes, and everything else is held back toward one tempo
// and one loudness. With nothing named, everything is exaggerated but the shapes and the imprecision.
// The voice follows an MPM of its own, timed as the piano's but far less exaggerated otherwise.
import {
  ARTICULATION_STYLE,
  EXPRESSION_DIMENSIONS,
  findInstruction,
  METRICAL_ACCENTUATION_STYLE,
  ORNAMENTATION_MAP,
  ORNAMENTATION_STYLE,
  replaceDef,
  replaceInstruction,
  RUBATO_STYLE,
  insertDef,
  writeMpm,
  type ExpressionDimension,
  type InstructionRecord,
  type MpmRead,
  type NamedDefRecord,
} from 'espressivo';
import { GLOBAL, idsOf, mpmFrom, must, performanceOf, revised } from '../shared/documents.ts';
import { emphasisOf, type Emphasis } from '../shared/emphasis.ts';
import { exaggerated, factorsOf, governedBy, TIMING } from './levels.ts';

/** What a base exaggerates: every dimension but the shapes of transitions and the imprecision. */
const EVERY: ReadonlySet<ExpressionDimension> = new Set(
  EXPRESSION_DIMENSIONS.filter(
    (dimension) => !dimension.endsWith('Shape') && !dimension.startsWith('imprecision'),
  ),
);

/** What is left of a dimension held back to nothing: a thousandth, which is not heard. */
// [knowledge] Not zero: espressivo leaves a transition as it is rather than make it constant.
const NOTHING = 1e-3;

/**
 * How much of an emphasis's exaggeration the voice takes in the dimensions that do not move notes in
 * time: the base to this power, ×1.9 becoming ×1.17.
 */
export const VOICE_SHARE = 0.25;

export interface BroughtOut {
  readonly mpm: MpmRead;
  /**
   * The instructions named that the MPM has, with the grace notes of the arpeggios among them; none
   * where it is left as it is.
   */
  readonly present: readonly string[];
  /** The dimensions they govern: exaggerated but for their shapes, and not held back. */
  readonly spared: readonly ExpressionDimension[];
}

/**
 * The MPM with an emphasis brought out, the same record where it has none to bring out. Ids the MPM
 * does not have are left out, and all of them where one governs nothing (`governedBy`). The
 * dimensions that do not move notes in time are exaggerated by the base to the power `own`.
 */
export function bringOut(mpm: MpmRead, asked: Emphasis | undefined, own = 1): BroughtOut {
  const emphasis = emphasisOf(asked);
  if (!emphasis) return { mpm, present: [], spared: [] };
  const { base = 1, attenuation } = emphasis;
  const baseOf = (dimension: ExpressionDimension): number =>
    !EVERY.has(dimension) ? 1 : TIMING.has(dimension) ? base : base ** own;

  const known = idsOf(mpm);
  const present = withGraces(
    mpm,
    emphasis.ids.filter((id) => known.has(id)),
  );
  const spared = present.length > 0 ? governedBy(mpm, present) : null;
  if (spared === null) return { mpm: exaggerated(mpm, factorsOf(baseOf)), present: [], spared: [] };

  // [knowledge] espressivo exaggerates a dimension as a whole, so the MPM is made twice: exaggerated in
  // what the named govern, and held back in everything; the named are taken from the first, the rest
  // from the second. An arpeggio's swell is so many steps of velocity, not a share of the loudness:
  // where the loudness is held back the swell is too, lest its first notes be gone.
  const held = Math.max(attenuation, NOTHING);
  const isHeld = (dimension: ExpressionDimension): boolean =>
    !spared.includes(dimension) || (dimension === 'ornamentDynamics' && !spared.includes('dynamics'));
  // Written and read once here, the definitions added are not laid out anew by each exaggeration.
  const { record, layout } = withOwnDefinitions(mpm, present);
  const separate = mpmFrom(writeMpm(record, layout));
  const brought = exaggerated(
    separate,
    factorsOf((dimension) => (isHeld(dimension) ? held : baseOf(dimension))),
    'global',
  );
  const back = exaggerated(
    separate,
    factorsOf(() => held),
    'global',
  );
  return { mpm: withInstructionsOf(back, brought, present), present, spared };
}

/**
 * The ids with the grace notes of the arpeggios among them: the ornaments on an arpeggio's date that
 * name the note they lead to.
 */
// [knowledge] A grace note before a rolled chord is the roll's first note, which the transcription
// sets apart on the chord's date: held back while the arpeggio is brought out, it would land on that
// date, after the roll.
function withGraces(mpm: MpmRead, ids: readonly string[]): readonly string[] {
  const named = new Set(ids);
  const ornaments = (performanceOf(mpm).global.maps.get(ORNAMENTATION_MAP)?.entries ?? []).flatMap((entry) =>
    entry.kind === 'ornament' && entry.id !== null
      ? [{ id: entry.id, date: entry.date, isGrace: entry.noteid !== null }]
      : [],
  );
  const rolled = new Set(ornaments.filter(({ id }) => named.has(id)).map(({ date }) => date));
  return [
    ...ids,
    ...ornaments
      .filter(({ id, date, isGrace }) => isGrace && !named.has(id) && rolled.has(date))
      .map(({ id }) => id),
  ];
}

/** The definition an instruction refers to: the collection it is in, and its name; null for none. */
function referenceOf(instruction: InstructionRecord): { collection: string; name: string } | null {
  const reference = (collection: string, name: string | null) =>
    name === null ? null : { collection, name };
  switch (instruction.kind) {
    case 'ornament':
      return reference(ORNAMENTATION_STYLE, instruction.nameRef);
    case 'articulation':
      return reference(ARTICULATION_STYLE, instruction.nameRef);
    case 'rubato':
      return reference(RUBATO_STYLE, instruction.nameRef);
    case 'accentuationPattern':
      return reference(METRICAL_ACCENTUATION_STYLE, instruction.accentuationPatternDefName);
    default:
      return null;
  }
}

/** The instruction referring to the definition of this name instead. */
function referringTo(instruction: InstructionRecord, name: string): InstructionRecord {
  switch (instruction.kind) {
    case 'ornament':
    case 'articulation':
    case 'rubato':
      return { ...instruction, nameRef: name };
    case 'accentuationPattern':
      return { ...instruction, accentuationPatternDefName: name };
    default:
      return instruction;
  }
}

/** A copy of a definition under another name, a node of its own: without the original's ids and refs. */
function copyOf(def: NamedDefRecord, name: string): NamedDefRecord {
  const anew = <T extends object>(node: T): T => ({ ...node, ref: null, id: null });
  switch (def.kind) {
    case 'accentuationPatternDef':
      return { ...anew(def), name, accentuations: def.accentuations.map(anew) };
    case 'ornamentDef':
      return {
        ...anew(def),
        name,
        temporalSpreads: def.temporalSpreads.map(anew),
        dynamicsGradients: def.dynamicsGradients.map(anew),
      };
    default:
      return { ...def, ref: null, name };
  }
}

/** A global definition an instruction refers to, and the style it is in. */
interface Definition {
  readonly collection: string;
  readonly style: string;
  readonly def: NamedDefRecord & { readonly name: string };
}

const isNamed = (def: { readonly kind: string }, name: string): def is Definition['def'] =>
  def.kind !== 'unmodelled' && 'name' in def && def.name === name;

/** The definition an instruction refers to; null where it refers to none the MPM has. */
function definitionOf(mpm: MpmRead, instruction: InstructionRecord): Definition | null {
  const reference = referenceOf(instruction);
  if (reference === null) return null;
  const { collection, name } = reference;
  const styles = performanceOf(mpm).global.styleCollections.get(collection)?.styleDefs ?? [];
  const found = styles.flatMap((style) => {
    const def = style.defs.find((other) => isNamed(other, name));
    return style.name !== null && def !== undefined && isNamed(def, name)
      ? [{ collection, style: style.name, def }]
      : [];
  });
  return found.at(0) ?? null;
}

/**
 * The MPM with a definition of its own for each instruction named that refers to one, a copy beside
 * the one it shares, so that what is exaggerated of it is its alone. O(ids × MPM).
 */
const withOwnDefinitions = (mpm: MpmRead, ids: readonly string[]): MpmRead =>
  ids.reduce((made, id) => {
    const { instruction } = must(findInstruction(made.record, id));
    const shared = definitionOf(made, instruction);
    if (shared === null) return made;
    const own = `${shared.def.name}.${id}`;
    return revised(made, (record) => {
      const added = must(insertDef(record, GLOBAL, shared.collection, shared.style, copyOf(shared.def, own)));
      return must(replaceInstruction(added, id, referringTo(instruction, own)));
    });
  }, mpm);

/**
 * `into` with the named instructions, and the definitions of their own, as `from` has them. Both are
 * of one MPM `withOwnDefinitions`. O(ids × MPM).
 */
const withInstructionsOf = (into: MpmRead, from: MpmRead, ids: readonly string[]): MpmRead =>
  ids.reduce((made, id) => {
    const { instruction } = must(findInstruction(from.record, id));
    const own = definitionOf(from, instruction);
    return revised(made, (record) => {
      const replaced = must(replaceInstruction(record, id, instruction));
      return own === null
        ? replaced
        : must(replaceDef(replaced, GLOBAL, own.collection, own.style, own.def.name, own.def));
    });
  }, into);

/** The MPM with an emphasis brought out; itself without one. */
export const emphasised = (mpm: MpmRead, emphasis: Emphasis | undefined): MpmRead =>
  bringOut(mpm, emphasis).mpm;

/**
 * Whether the voice follows an MPM of its own with an emphasis brought out: where it exaggerates
 * anything; where it only holds back, the voice holds back as much as the piano.
 */
export const voiceOwn = (emphasis: Emphasis | undefined): boolean => (emphasisOf(emphasis)?.base ?? 1) > 1;

/** The MPM the voice follows with an emphasis brought out: timed as the piano's, exaggerated only `VOICE_SHARE` as far otherwise. */
export const voiceEmphasised = (mpm: MpmRead, emphasis: Emphasis | undefined): MpmRead =>
  bringOut(mpm, emphasis, voiceOwn(emphasis) ? VOICE_SHARE : 1).mpm;

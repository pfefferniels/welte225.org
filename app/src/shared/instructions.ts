// The reconstruction's instructions: the calls of MPM Desk's work file (/mpm/work.json) that hold over
// a stretch of the score, each labelled from what it wrote into the MPM, and its corrections of the source.
import type { GoverningInstruction } from './documents.ts';
import { isObject, number, string, type Json } from './parse.ts';
import type { Ticks } from './units.ts';

/** The dimensions of the performance the calls speak of, in the order the page lists them. */
export const INSTRUCTION_KINDS = [
  ['tempo', 'Tempo'],
  ['rubato', 'Rubato'],
  ['dynamics', 'Dynamics'],
  ['accentuation', 'Accents'],
  ['articulation', 'Articulation'],
  ['spread', 'Arpeggio'],
  ['pedal', 'Pedal'],
] as const;

/** Corrections of the roll as it was read (a note's velocity, a pedal's line), listed apart. */
export const CORRECTIONS = ['correction', 'Corrections'] as const;

export type InstructionKind = (typeof INSTRUCTION_KINDS)[number][0] | (typeof CORRECTIONS)[0];

/** One call of the reconstruction that holds over a stretch of the score. */
export interface Instruction {
  /** The call's id: `https://welte225.org/mpm/<id>` names it. */
  readonly id: string;
  readonly kind: InstructionKind;
  /** What it says, in a few words. */
  readonly label: string;
  /** Where in the score it holds: from, and up to (the same place for a single moment). */
  readonly from: Ticks;
  readonly to: Ticks;
  /** The xml:ids of what it wrote into the MPM. */
  readonly written: readonly string[];
}

/** A number as a label shows it: `digits` decimals at most, trailing zeros dropped, a true minus sign. */
const short = (x: number, digits = 0): string => {
  const rounded = x.toFixed(digits);
  return (digits > 0 ? rounded.replace(/\.?0+$/, '') : rounded).replace('-', '−');
};
const signed = (x: number): string => (x > 0 ? `+${short(x)}` : short(x));
/** What an instruction says, where it is of this kind; undefined where it is not. */
const ofKind = <K extends GoverningInstruction['kind']>(
  instruction: GoverningInstruction | undefined,
  kind: K,
): Extract<GoverningInstruction, { kind: K }> | undefined =>
  instruction?.kind === kind ? (instruction as Extract<GoverningInstruction, { kind: K }>) : undefined;
/** A name someone gave, not one a program made up (a UUID, `pattern-034da7c8`). */
const given = (name: string | null | undefined): string | null =>
  name && !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(name) && !/^pattern-[0-9a-f]{8}$/.test(name) ? name : null;

/** From a value to the one it moves to, or the value alone where it stays. */
const transition = (from: number | null, to: number | null, digits = 0): string =>
  from === null
    ? ''
    : to === null || short(to, digits) === short(from, digits)
      ? short(from, digits)
      : `${short(from, digits)} → ${short(to, digits)}`;

const PEDALS: Readonly<Record<string, string>> = { sustain: 'Sustain', soft: 'Soft' };
/** Which pedal a call's press is of, by the press's xml:id (`sustain-36000`). */
const pedalOf = (options: Json): string => (string(options['pedal']) ?? '').split('-')[0] ?? '';

/**
 * The calls that write into a map where an instruction holds until the next begins: each holds until
 * the next of its name begins, wherever the work file says it ends.
 */
const ONE_AT_A_TIME: ReadonlySet<string> = new Set([
  'InsertTempo',
  'InsertDynamics',
  'InsertRubato',
  'InsertMetricalAccentuation',
]);

/** What a call is of, and what it says; null for calls that are not about a place in the score. */
function describe(
  name: string,
  options: Json,
  written: readonly (GoverningInstruction | undefined)[],
  until: Ticks | null,
): { readonly kind: InstructionKind; readonly label: string } | null {
  const first = written.at(0);
  switch (name) {
    case 'InsertTempo': {
      const text = transition(number(options['bpm']), number(options['transitionTo']));
      return { kind: 'tempo', label: text ? `${text} bpm` : 'Tempo' };
    }
    case 'InsertRubato': {
      const intensity = number(ofKind(first, 'rubato')?.intensity);
      return { kind: 'rubato', label: intensity === null ? 'Rubato' : `Rubato ${short(intensity, 2)}` };
    }
    case 'InsertDynamics': {
      // the curve it fitted: from its first instruction's volume to where the last one that starts
      // before its end arrives; the instruction at its end starts the curve after it
      const last =
        written.findLast((instruction) => {
          const date = number(instruction?.date);
          return date === null || until === null || date < until;
        }) ?? first;
      const [from, to] = [ofKind(first, 'dynamics'), ofKind(last, 'dynamics')];
      const text = transition(number(from?.volume), number(to?.transitionTo) ?? number(to?.volume));
      return { kind: 'dynamics', label: text || 'Dynamics' };
    }
    case 'Modify': {
      // a correction of the source: what the roll was read as, a note's velocity, before the fitting
      const change = number(options['change']);
      const aspect = string(options['aspect']) ?? 'value';
      const what = aspect.charAt(0).toUpperCase() + aspect.slice(1);
      return { kind: 'correction', label: change === null ? what : `${what} ${signed(change)}` };
    }
    case 'MakeChoice': {
      // a choice over a stretch of the score or of some of its notes; the choice of the whole piece
      // is about no place
      if (number(options['from']) === null && !Array.isArray(options['noteIDs'])) return null;
      const pedals = Array.isArray(options['pedals'])
        ? options['pedals'].flatMap((p) => string(p) ?? [])
        : [];
      // a choice of one of the three (`aspect`) says which, a choice of a take per aspect whether
      // its pedalling is another take's
      const aspect = string(options['aspect']);
      const pedalling = string(options['pedalling']);
      const only =
        pedals.length === 1 &&
        (aspect === null
          ? pedalling !== null && pedalling !== string(options['timing'])
          : aspect === 'pedalling');
      const what = aspect === null ? 'Reading' : aspect.charAt(0).toUpperCase() + aspect.slice(1);
      return {
        kind: 'correction',
        label: only ? `${PEDALS[pedals[0]] ?? 'Pedal'} pedalling chosen` : `${what} chosen`,
      };
    }
    case 'CorrectPedal': {
      // a correction of the source: a press's line redrawn, or a press added the roll lacks, or one
      // removed it has wrongly
      const pedal = PEDALS[string(options['type']) ?? pedalOf(options)] ?? 'Pedal';
      const what = 'remove' in options ? 'removed' : 'onsetMs' in options ? 'added' : 'redrawn';
      return { kind: 'correction', label: `${pedal} ${what}` };
    }
    case 'InsertMetricalAccentuation': {
      const accents = ofKind(first, 'accentuationPattern');
      const scale = number(accents?.scale);
      const pattern = given(accents?.accentuationPatternDefName);
      const parts = [pattern ?? 'Pattern', scale === null ? '' : `× ${short(scale, 1)}`];
      return { kind: 'accentuation', label: parts.filter(Boolean).join(' ') };
    }
    case 'InsertArticulation': {
      const notes = Array.isArray(options['noteIDs']) ? options['noteIDs'].length : written.length;
      const style = given(ofKind(first, 'articulation')?.nameRef);
      const count = notes === 1 ? '1 note' : `${notes} notes`;
      return { kind: 'articulation', label: style ? `${style}, ${count}` : count };
    }
    case 'InsertTemporalSpread': {
      const placement: Readonly<Record<string, string>> = {
        'before-beat': 'before the beat',
        'on-beat': 'on the beat',
      };
      const where = placement[string(options['placement']) ?? ''];
      return { kind: 'spread', label: where ? `Spread ${where}` : 'Spread' };
    }
    case 'InsertPedal': {
      const pedal = PEDALS[pedalOf(options)] ?? 'Pedal';
      const direction = string(options['direction']);
      if (direction === null) {
        // the press traced along its line, which the corrections draw: down as deep as it goes
        const positions = written.flatMap((instruction) => {
          const movement = ofKind(instruction, 'movement');
          return [number(movement?.position), number(movement?.transitionTo)];
        });
        const depth = Math.max(...positions.filter((x): x is number => x !== null));
        const how = depth > 0 && depth < 1 ? ` to ${short(depth, 2)}` : '';
        return { kind: 'pedal', label: `${pedal} down${how}` };
      }
      const depth = number(options['depth']);
      const how = direction === 'down' && depth !== null && depth < 1 ? ` to ${short(depth, 2)}` : '';
      return { kind: 'pedal', label: `${pedal} ${direction}${how}` };
    }
    default:
      // mappings and stylizations of the whole: they hold everywhere, or nowhere in particular
      return null;
  }
}

/**
 * The calls of a work file that hold over a stretch of the score, in the order they begin,
 * labelled from their options and from the MPM's instructions they wrote (`instructions`, by id).
 *
 * A call holds over its range; a pedal pressed down holds until the call that lets it up; of
 * `ONE_AT_A_TIME`, a call holds up to where the next of its name begins (nowhere where that begins at
 * the same place). A call whose elements a later call of its name wrote anew holds nowhere.
 */
export function readInstructions(
  work: unknown,
  instructions: ReadonlyMap<string, GoverningInstruction> = new Map(),
): Instruction[] {
  const calls = isObject(work) && Array.isArray(work['provenance']) ? work['provenance'] : [];
  /** A call as read: the instruction, and what the reading goes by. */
  interface Read {
    readonly instruction: Instruction;
    /** What the call is, and where it stands among the calls: the later, the more recent. */
    readonly name: string;
    readonly index: number;
    /** The xml:ids of what it wrote into the MPM. */
    readonly written: readonly string[];
    readonly pedal: string | null;
    readonly direction: string | null;
  }
  const list: Read[] = [];
  (calls as readonly unknown[]).forEach((call, index) => {
    if (!isObject(call)) return;
    const id = string(call['id']);
    const name = string(call['name']);
    const range = call['range'];
    if (!id || !name || !isObject(range)) return;
    const from = number(range['from']);
    if (from === null) return;
    const options = isObject(call['options']) ? call['options'] : {};
    const ids = Array.isArray(call['elements']) ? (call['elements'] as readonly unknown[]) : [];
    const written = ids.filter((x): x is string => typeof x === 'string');
    const described = describe(
      name,
      options,
      written.map((id) => instructions.get(id)),
      number(range['to']),
    );
    if (!described) return;
    list.push({
      instruction: { id, ...described, from, to: Math.max(from, number(range['to']) ?? from), written },
      name,
      index,
      written,
      pedal: name === 'InsertPedal' ? string(options['pedal']) : null,
      direction: name === 'InsertPedal' ? string(options['direction']) : null,
    });
  });
  // an element of the MPM is what the last call of a name to write it wrote
  const writer = new Map<string, number>();
  for (const call of list) for (const id of call.written) writer.set(`${call.name} ${id}`, call.index);
  const holding = list
    .filter(
      (call) =>
        call.written.length === 0 ||
        call.written.some((id) => writer.get(`${call.name} ${id}`) === call.index),
    )
    .sort((a, b) => a.instruction.from - b.instruction.from || a.index - b.index);
  return holding.flatMap(({ instruction, name, pedal, direction }, i) => {
    if (pedal !== null && direction === 'down') {
      const up = holding.find((other) => other.pedal === pedal && other.direction === 'up');
      const lifted = up?.instruction.from;
      return [lifted !== undefined && lifted > instruction.to ? { ...instruction, to: lifted } : instruction];
    }
    if (!ONE_AT_A_TIME.has(name)) return [instruction];
    const next = holding.slice(i + 1).find((other) => other.name === name)?.instruction.from;
    if (next === undefined) return [instruction];
    if (next === instruction.from) return [];
    return [{ ...instruction, to: Math.min(instruction.to, next) }];
  });
}

/** A call's identifier (which redirects to MPM Desk), and MPM Desk opened at it. */
export const instructionIri = (id: string): string => `https://welte225.org/mpm/${id}`;
export const mpmDeskUrl = (id: string): string => `https://mpmdesk.welte225.org/#${id}`;

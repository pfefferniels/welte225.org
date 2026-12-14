// What the panel holds at the corrections', Base Text and Emulation stops: a button into MPM Desk at
// each call it is about, and at Base Text and Emulation the work file's text of the choice of take (a
// correction's own text names its stop, in the bubble under the fader's thumb). The page says nothing
// of its own there: what the reconstruction did is drawn on the roll.
import type { Layers, Reach } from './layers/types.ts';
import { where, type Bar } from './piece.ts';
import type { Remark } from './remarks.ts';
import { callButton, plural, type Said } from './said.ts';

const CHOICE = 'The choice of take';

/** A correction's text, by its call, where it has one. */
export type TextOf = (call: string) => Remark | undefined;
const untold: TextOf = () => undefined;

const figure = (value: number): string => String(Math.round(value * 10) / 10);
const signed = (value: number): string => (value < 0 ? `−${figure(-value)}` : `+${figure(value)}`);

/** Where a call reaches, for its button's title. */
const reachOf = (reach: Reach, bars: readonly Bar[]): string =>
  reach.kind === 'named'
    ? `${plural(reach.ids.length, 'note')} named`
    : reach.kind === 'piece'
      ? 'the whole piece'
      : reach.from === reach.to
        ? where(bars, reach.from)
        : `${where(bars, reach.from)} to ${where(bars, reach.to)}`;

/** The most shifts a correction's stop has a button for each of; for more, none. */
const BUTTONED = 3;

/**
 * A correction's stop: a button for its mapping or for each of a few shifts, with the call's label
 * where the page has one (`labelOf`); null where it has none.
 */
export function correctionIdle(
  layers: Layers,
  calls: readonly string[],
  {
    bars = [],
    labelOf = () => undefined,
  }: {
    readonly bars?: readonly Bar[];
    readonly labelOf?: (call: string) => string | undefined;
  } = {},
): Said | null {
  const mappings = layers.corrections.mappings.filter(({ call }) => calls.includes(call));
  const its = layers.corrections.shifts.filter(({ call }) => calls.includes(call));
  const buttons = [
    ...mappings.map(({ call }) => callButton('', 'The mapping', call)),
    ...(its.length <= BUTTONED
      ? its.map(({ call, change, reach }) =>
          callButton('', labelOf(call) ?? `Velocity ${signed(change)}`, call, reachOf(reach, bars)),
        )
      : []),
  ];
  return buttons.length > 0 ? { said: '', buttons } : null;
}

/**
 * The base text's and the emulation's stops: the text of the choice of take, and a button into MPM
 * Desk at it; null where the reconstruction makes no choice.
 */
export function choiceIdle(layers: Layers, textOf: TextOf = untold): Said | null {
  const { choice } = layers.corrections;
  return choice
    ? {
        said: textOf(choice.call)?.text ?? '',
        buttons: [callButton('', CHOICE, choice.call)],
      }
    : null;
}

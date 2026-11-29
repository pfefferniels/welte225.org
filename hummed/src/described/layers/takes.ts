// The takes as the transcription holds them (../mpm/transcription.mei): one <recording> each, the
// emulation of one version of the roll, every note and every press of a pedal a <when> that names
// the note of the score it plays and the symbols of the edition it is read from. The site's own
// reader (take/roll.ts) reads one take against the score for its times and velocities; this reads
// them all, on their own clocks, with the symbols.
import type { Ms } from '../../shared/units.ts';

/** The address the edition's identifiers are read against. */
export const EDITION_BASE = 'https://welte225.org/';

/** What a take plays at a moment: a note of the score, a grace note, or a pedal. */
export interface When {
  /** The `xml:id` of the note it plays; null for a pedal. */
  readonly note: string | null;
  /** `sustain` or `soft` for a pedal. */
  readonly kind: string | null;
  /** On the take's own clock, from where the emulated roll begins. */
  readonly ms: Ms;
  readonly duration: Ms;
  /** NaN for a pedal. */
  readonly velocity: number;
  /** The symbols of the edition it names, by their ids. */
  readonly symbols: readonly string[];
}

export interface TakeRead {
  /** `take-<version id>`. */
  readonly id: string;
  readonly version: string;
  /** The parameters of its emulation, as the transcription's header lists them. */
  readonly emulation: readonly string[];
  readonly whens: readonly When[];
}

const attribute = (tag: string, name: string): string | null =>
  new RegExp(`(?:^|\\s)${name.replace('.', '\\.')}="([^"]*)"`).exec(tag)?.[1] ?? null;

/** The takes of the transcription, in its order. */
export function readTakes(mei: string): TakeRead[] {
  const described = new Map<string, string[]>();
  for (const [, head, body] of mei.matchAll(/<manifestation\b([^>]*)>([\s\S]*?)<\/manifestation>/g)) {
    const id = attribute(head, 'xml:id');
    if (id?.startsWith('take-'))
      described.set(
        id,
        [...body.matchAll(/<li>([^<]*)<\/li>/g)].map(([, item]) => item.trim()),
      );
  }
  return [...mei.matchAll(/<recording\b([^>]*)>([\s\S]*?)<\/recording>/g)].flatMap(([, head, body]) => {
    const id = attribute(head, 'source')?.replace(/^#/, '');
    if (!id?.startsWith('take-')) return [];
    const whens = [...body.matchAll(/<when\b([^>]*)>([\s\S]*?)<\/when>/g)].map(([, tag, data]): When => {
      const ext = (type: string): number =>
        parseFloat(new RegExp(`<extData type="${type}">([^<]*)<`).exec(data)?.[1] ?? 'NaN');
      return {
        note: attribute(tag, 'data')?.replace(/^#/, '') ?? null,
        kind: attribute(tag, 'type'),
        ms: parseFloat(attribute(tag, 'absolute') ?? 'NaN'),
        duration: ext('duration'),
        velocity: ext('velocity'),
        symbols: (attribute(tag, 'corresp') ?? '')
          .split(/\s+/)
          .filter(Boolean)
          .map((iri) => (iri.startsWith(EDITION_BASE) ? iri.slice(EDITION_BASE.length) : iri)),
      };
    });
    return [{ id, version: id.slice('take-'.length), emulation: described.get(id) ?? [], whens }];
  });
}

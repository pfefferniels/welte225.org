// Spelling and staff positions: where a spelled pitch sits on one continuous system of diatonic
// steps (no lines are drawn), and the key signature read off the notes.
import type { Midi, Ms } from '../shared/units.ts';

export type Letter = 'c' | 'd' | 'e' | 'f' | 'g' | 'a' | 'b';

/** A pitch as written: its letter and alteration (−1 a flat, 1 a sharp), and the key it sounds. */
export interface Spelled {
  readonly letter: Letter;
  readonly alter: number;
  readonly pitch: Midi;
}

const LETTERS: readonly Letter[] = ['c', 'd', 'e', 'f', 'g', 'a', 'b'];
const NATURAL: readonly number[] = [0, 2, 4, 5, 7, 9, 11];

export const isLetter = (name: string): name is Letter => (LETTERS as readonly string[]).includes(name);

/**
 * The staff position of a spelled pitch, in diatonic steps: middle C is 28, and lines are even (the
 * grand staff's are 18 to 26 and 30 to 38).
 */
export const stepOf = ({ letter, alter, pitch }: Spelled): number =>
  (Math.floor((pitch - alter) / 12) - 1) * 7 + LETTERS.indexOf(letter);

/** Whether a letter and an alteration write a pitch: a spelling that sounds another key is none. */
export const writes = ({ letter, alter, pitch }: Spelled): boolean =>
  Number.isInteger(alter) && (((NATURAL[LETTERS.indexOf(letter)] + alter - pitch) % 12) + 12) % 12 === 0;

/** A key signature: the alteration of each altered letter. */
export type Signature = ReadonlyMap<Letter, number>;

/** The order in which a key signature takes its flats, and its sharps. */
const FLATS: readonly Letter[] = ['b', 'e', 'a', 'd', 'g', 'c', 'f'];
const SHARPS: readonly Letter[] = ['f', 'c', 'g', 'd', 'a', 'e', 'b'];

/** The key signature of `count` sharps, or of as many flats where it is negative. */
const keySignature = (count: number): Map<Letter, number> =>
  new Map(
    count < 0
      ? FLATS.slice(0, -count).map((letter) => [letter, -1] as const)
      : SHARPS.slice(0, count).map((letter) => [letter, 1] as const),
  );

/**
 * The key signature read off the notes: of those from seven flats to seven sharps, the one that
 * leaves the fewest notes to be written with an accidental, and of two that leave as many, the one
 * with fewer of its own. Always one a score could have: read letter by letter, a minor key's raised
 * seventh would be one, and go unmarked.
 */
export function signatureOf(spelled: readonly Pick<Spelled, 'letter' | 'alter'>[]): Signature {
  let best = keySignature(0);
  let fewest = Infinity;
  for (const count of [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6, 6, -7, 7]) {
    const signature = keySignature(count);
    const marked = spelled.filter((note) => note.alter !== (signature.get(note.letter) ?? 0)).length;
    if (marked < fewest) [best, fewest] = [signature, marked];
  }
  return best;
}

/** Spells an unspelled pitch: a black key as a flat in a flat key, as a sharp in a sharp one. */
export function spell(pitch: Midi, signature: Signature): Spelled {
  const sharps = [...signature.values()].some((alter) => alter > 0);
  const pitchClass = ((pitch % 12) + 12) % 12;
  const natural = NATURAL.indexOf(pitchClass);
  if (natural !== -1) return { letter: LETTERS[natural], alter: 0, pitch };
  const alter = sharps ? 1 : -1;
  return { letter: LETTERS[NATURAL.indexOf(pitchClass - alter)], alter, pitch };
}

/** A note of the score as it is written, and when it sounds. */
export type Sounding = Spelled & { readonly ms: Ms };

/** How far from a note of the score a key is still spelled as that note is: about a bar of the piece. */
const SPELLED_WITHIN: Ms = 4000;

/**
 * Spells a key the score gives no spelling of its own, such as a grace note an ornament of the MPM
 * plays or a hole of a copy, as the score spells that key (in any octave) nearest the time it
 * sounds, and in the key where the score has it nowhere near: in F major a C sharp is so written
 * where the score writes one, and not as the D flat the key would make it.
 */
export function spellerOf(
  written: readonly Sounding[],
  signature: Signature,
): (pitch: Midi, ms: Ms) => Spelled {
  const byKey = new Map<number, Sounding[]>();
  for (const note of written) {
    if (!writes(note)) continue;
    const key = ((note.pitch % 12) + 12) % 12;
    byKey.set(key, [...(byKey.get(key) ?? []), note]);
  }
  return (pitch, ms) => {
    let nearest: Sounding | null = null;
    for (const note of byKey.get(((pitch % 12) + 12) % 12) ?? [])
      if (
        Math.abs(note.ms - ms) <= SPELLED_WITHIN &&
        (!nearest || Math.abs(note.ms - ms) < Math.abs(nearest.ms - ms))
      )
        nearest = note;
    return nearest ? { letter: nearest.letter, alter: nearest.alter, pitch } : spell(pitch, signature);
  };
}

/** A pitch's name: its letter, accidentals and octave (middle C is C4). */
export function nameOf({ letter, alter, pitch }: Spelled): string {
  const accidental = alter > 0 ? '♯'.repeat(alter) : '♭'.repeat(-alter);
  return `${letter.toUpperCase()}${accidental}${Math.floor((pitch - alter) / 12) - 1}`;
}

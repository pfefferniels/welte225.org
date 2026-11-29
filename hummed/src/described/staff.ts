// Spelling and staff positions: where a spelled pitch sits on one continuous system of diatonic
// steps (no lines are drawn), and the key signature read off the notes.
import type { Midi } from '../shared/units.ts';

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

/** A key signature: the alteration of each altered letter. */
export type Signature = ReadonlyMap<Letter, number>;

/** The key signature read off the notes: each letter takes the accidental most of its notes carry. */
export function signatureOf(spelled: readonly Pick<Spelled, 'letter' | 'alter'>[]): Signature {
  const signature = new Map<Letter, number>();
  for (const letter of LETTERS) {
    const alters = spelled.filter((note) => note.letter === letter).map((note) => note.alter);
    const altered = alters.filter((alter) => alter !== 0);
    if (altered.length > alters.length * 0.6) signature.set(letter, Math.sign(altered[0]));
  }
  return signature;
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

/** A pitch's name: its letter, accidentals and octave (middle C is C4). */
export function nameOf({ letter, alter, pitch }: Spelled): string {
  const accidental = alter > 0 ? '♯'.repeat(alter) : '♭'.repeat(-alter);
  return `${letter.toUpperCase()}${accidental}${Math.floor((pitch - alter) / 12) - 1}`;
}

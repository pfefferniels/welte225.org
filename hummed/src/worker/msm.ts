// Reading and rewriting the notes of a score (MSM), with espressivo's Msm.
import { Msm, type Element } from 'espressivo';
import type { Ticks } from '../shared/units.ts';

const XML_NAMESPACE = 'http://www.w3.org/XML/1998/namespace';

/** A note of a score. */
export interface ScoreNote {
  /** Its xml:id; '' where it has none. */
  readonly id: string;
  readonly date: Ticks;
  readonly duration: Ticks;
  readonly pitch: number;
}

const scoreOf = (part: Element): Element | null =>
  part.getFirstChildElement('dated')?.getFirstChildElement('score') ?? null;

/** A part's notes, in the score's order. */
export function notesOf(part: Element): ScoreNote[] {
  const score = scoreOf(part);
  if (!score) return [];
  return [...score.getChildElements('note')].map((n) => ({
    id: n.getAttributeValue('id', XML_NAMESPACE) ?? '',
    date: Number(n.getAttributeValue('date')),
    duration: Number(n.getAttributeValue('duration')),
    pitch: Number(n.getAttributeValue('midi.pitch')),
  }));
}

/** The score with every note replaced by its `strikes`, each part's in order of date, then pitch. */
export function restruck(text: string, strikes: (note: ScoreNote) => readonly ScoreNote[]): string {
  const msm = new Msm(text);
  for (const part of msm.getPartsArray()) {
    const score = scoreOf(part);
    if (!score) continue;
    const notes = notesOf(part);
    for (const n of [...score.getChildElements('note')]) score.removeChild(n);
    const struck = notes.flatMap(strikes).sort((a, b) => a.date - b.date || a.pitch - b.pitch);
    for (const n of struck)
      msm.addNote(part, { date: n.date, duration: n.duration, midiPitch: n.pitch, id: n.id });
  }
  return msm.toXML();
}

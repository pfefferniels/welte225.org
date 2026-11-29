// The take's reading written as MPM (Music Performance Markup), and performed by espressivo with
// its expression scaled. MPM Desk writes its own MPM from the reading's calls; this needs no desk.
import { exaggerateMpm, performMsmToData, weightedFactors } from 'espressivo';
import { clip, fixed } from '../shared/math.ts';
import { heldNotes, type HeldNote } from '../shared/piano.ts';
import { QUARTER, type Seconds, type Ticks } from '../shared/units.ts';
import { powerOf, type Reading } from './reading.ts';
import { dateAt, type Roll, type Section } from './roll.ts';

const STYLE = 'take';
type Attributes = Readonly<Record<string, string | number | undefined>>;
const number = (x: number): string => String(fixed(x, 4));
/** A duration as an MPM v3 time value, with its unit. */
const milliseconds = (span: Seconds): string => `${number(span * 1000)}ms`;
const attributes = (values: Attributes): string =>
  Object.entries(values)
    .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
    .map(([name, value]) => ` ${name}="${typeof value === 'number' ? number(value) : value}"`)
    .join('');
const emptyElement = (name: string, values: Attributes): string => `<${name}${attributes(values)} />`;

/**
 * How unevenly a spread's notes follow each other: the power of evenly spaced steps that their
 * positions between the first and the last note fit; undefined for fewer than three notes.
 */
function spreadIntensity(onsets: readonly number[]): number | undefined {
  const [first, last] = [onsets[0], onsets[onsets.length - 1]];
  const points = onsets
    .slice(1, -1)
    .map((onset, k): [number, number] => [
      (k + 1) / (onsets.length - 1),
      clip((onset - first) / (last - first), 0.001, 0.999),
    ]);
  return points.length > 0 ? clip(powerOf(points), 0.1, 5) : undefined;
}

/** The title of a take's MPM. */
export const TAKE_TITLE = 'A take: hummed and tapped along with the roll';

/** The take's MPM over its section; `title` goes into the metadata. Beats are counted in quarters. */
export function takeMpm(roll: Roll, section: Section, reading: Reading, title: string): string {
  const within = (date: Ticks): boolean => date >= section.from && date < section.to;

  // spread chords: their notes in the order they sound, around the beat, with a dynamics gradient
  // up (or down) to the loudest note
  const ornamentDefs: string[] = [];
  const ornaments: string[] = [];
  for (const spread of reading.spreads) {
    const chord = roll.chords.find((c) => c.date === spread.date);
    if (!chord) continue;
    const velocities = chord.notes.map((n) => n.velocity);
    const loudest = Math.max(...velocities);
    const range = loudest - Math.min(...velocities);
    const gradient = (velocity: number): number => (range > 0 ? (velocity - loudest) / range : 0);
    const name = `spread-${spread.date}`;
    ornamentDefs.push(
      `<ornamentDef name="${name}">` +
        emptyElement('dynamicsGradient', {
          'transition.from': gradient(velocities[0]),
          'transition.to': gradient(velocities[velocities.length - 1]),
        }) +
        emptyElement('temporalSpread', {
          'frame.offset': milliseconds(spread.first - spread.beat),
          frameLength: milliseconds(spread.last - spread.first),
          intensity: spreadIntensity(chord.notes.map((n) => n.onset)),
        }) +
        '</ornamentDef>',
    );
    ornaments.push(
      emptyElement('ornament', {
        date: spread.date,
        'name.ref': name,
        scale: range,
        'note.order': chord.notes.map((n) => `#${n.id}`).join(' '),
      }),
    );
  }

  // where no instruction follows, the tempo arrived at is stated, or the renderer would hold a
  // transition's beginning
  const tempos = reading.instructions.tempo.flatMap((t) => {
    const own = emptyElement('tempo', {
      date: t.date,
      bpm: t.bpm,
      'transition.to': t.transitionTo,
      meanTempoAt: t.transitionTo === undefined ? undefined : (t.meanTempoAt ?? 0.5),
      beatLength: t.beatLength,
    });
    const followed = reading.instructions.tempo.some((other) => other.date === t.endDate);
    const arrived = emptyElement('tempo', {
      date: t.endDate,
      bpm: t.transitionTo ?? t.bpm,
      beatLength: t.beatLength,
    });
    return followed ? [own] : [own, arrived];
  });

  const rubatos = reading.rubatos.map((r) =>
    emptyElement('rubato', { date: r.date, frameLength: r.length, intensity: r.intensity, loop: 'false' }),
  );

  // likewise the level arrived at where no dynamics instruction follows
  const fits = reading.instructions.dynamics.filter((d) => d.endDate > d.date);
  const dynamics = fits.flatMap((d) => {
    const own = emptyElement('dynamics', {
      date: d.date,
      volume: d.volume,
      'transition.to': d.transitionTo,
      curvature: d.transitionTo === undefined ? undefined : d.curvature,
      protraction: d.transitionTo === undefined ? undefined : d.protraction,
    });
    const followed = fits.some((other) => other.date === d.endDate);
    return followed
      ? [own]
      : [own, emptyElement('dynamics', { date: d.endDate, volume: d.transitionTo ?? d.volume })];
  });

  // each gesture's accents as a pattern of its own
  const patternDefs: string[] = [];
  const patterns: string[] = [];
  for (const accents of reading.accents) {
    const name = `accents-${accents.from}`;
    const beat = (date: Ticks): number => 1 + (date - accents.from) / QUARTER;
    patternDefs.push(
      `<accentuationPatternDef name="${name}" length="${number((accents.to - accents.from) / QUARTER)}">` +
        accents.values
          .map((v, i) =>
            emptyElement('accentuation', {
              beat: beat(v.date),
              value: v.value,
              'transition.from': v.value,
              'transition.to': accents.values.at(i + 1)?.value ?? 0,
            }),
          )
          .join('') +
        '</accentuationPatternDef>',
    );
    patterns.push(
      emptyElement('accentuationPattern', {
        date: accents.from,
        'name.ref': name,
        scale: accents.scale,
        stickToMeasures: 'false',
      }),
    );
  }

  // the roll's sustain pedal, at the score positions the roll is at
  const movements = roll.presses
    .filter((p) => p.kind === 'sustain')
    .flatMap((p) => [
      { date: dateAt(roll, p.onset), position: 1 },
      { date: dateAt(roll, p.end), position: 0 },
    ])
    .filter((m) => within(m.date) || m.position === 0)
    .sort((a, b) => a.date - b.date)
    .map((m) => emptyElement('movement', { date: m.date, position: m.position, controller: 'sustain' }));

  const style = emptyElement('style', { date: 0, 'name.ref': STYLE });
  const escaped = title.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return (
    '<?xml version="1.0"?>\n<mpm xmlns="http://www.cemfi.de/mpm/ns/1.0">' +
    `<metadata><comment>${escaped}</comment></metadata>` +
    `<performance name="take" pulsesPerQuarter="${QUARTER}"><global><header>` +
    `<ornamentationStyles><styleDef name="${STYLE}">${ornamentDefs.join('')}</styleDef></ornamentationStyles>` +
    `<metricalAccentuationStyles><styleDef name="${STYLE}">${patternDefs.join('')}</styleDef></metricalAccentuationStyles>` +
    '</header><dated>' +
    `<ornamentationMap>${style}${ornaments.join('')}</ornamentationMap>` +
    `<tempoMap>${tempos.join('')}</tempoMap>` +
    `<rubatoMap>${rubatos.join('')}</rubatoMap>` +
    `<dynamicsMap>${dynamics.join('')}</dynamicsMap>` +
    `<metricalAccentuationMap>${style}${patterns.join('')}</metricalAccentuationMap>` +
    `<movementMap>${movements.join('')}</movementMap>` +
    '</dated></global></performance></mpm>\n'
  );
}

/**
 * The MPM performed against the score, its expression scaled by `factor` (1 as written, 0 none, 2
 * doubled): the section's notes as the sampler plays them, from the first, and their length.
 */
export function performTake(
  msm: string,
  mpm: string,
  section: Section,
  factor: number,
): { readonly notes: HeldNote[]; readonly length: Seconds } {
  const text = factor === 1 ? mpm : exaggerateMpm(mpm, { factors: weightedFactors(factor, {}) }).mpm;
  const data = performMsmToData({ msm, mpm: text });
  const performed = data.parts
    .flatMap((part) => part.notes)
    .filter((n) => n.date >= section.from && n.date < section.to);
  if (performed.length === 0) return { notes: [], length: 0 };
  const origin = Math.min(...performed.map((n) => n.milliseconds.date));
  const seconds = (ms: number): Seconds => (ms - origin) / 1000;
  const keys = performed
    .map((n) => ({
      on: seconds(n.milliseconds.date),
      off: seconds(n.milliseconds.end),
      pitch: n.pitch,
      velocity: clip(n.velocity, 1, 127),
    }))
    .sort((a, b) => a.on - b.on);
  const pedal = data.parts[0]?.controlChanges.find((c) => c.controller === 'sustain');
  const sustain = (pedal?.points ?? []).map((p) => ({ at: seconds(p.milliseconds), value: p.value }));
  const notes = heldNotes({ keys, sustain, soft: [] });
  return { notes, length: Math.max(...notes.map((n) => n.on + n.duration)) };
}

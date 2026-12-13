// Pianistic standard situations, each a short score (MSM) with its performance (MPM), to be hummed
// to as a pianist's inner voice would and so to measure what the voice (src/hummer/vocal-map.ts)
// decides between notes: rolls, articulations, leaps, dynamics, timing, ornaments and pedal.
// Plain JavaScript, so that both the page in this directory and Node (with espressivo) read it.

export const PPQ = 720;

/**
 * A voice is written as tokens: a pitch (C5, F#4, Bb3) or a chord (C3+G3+E4), a colon and a length
 * in quarters (w h q e s, dotted with ., or a number); r is a rest; | is a bar line and is skipped.
 * A pitch marked * is a note of the line to hum; where none is marked, the line is voice m, the top
 * of each of its chords. Voices m (melody) and i (inner) are the right hand, b the left.
 */
const LENGTHS = { w: 4, h: 2, q: 1, e: 0.5, s: 0.25 };
const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function midiOf(name) {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) throw new Error(`not a pitch: ${name}`);
  return 12 * (Number(m[3]) + 1) + STEPS[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

function lengthOf(text) {
  const dotted = text.endsWith('.');
  const base = dotted ? text.slice(0, -1) : text;
  const q = base in LENGTHS ? LENGTHS[base] : Number(base);
  if (!(q > 0)) throw new Error(`not a length: ${text}`);
  return dotted ? q * 1.5 : q;
}

/** The notes of a voice: each event's notes, ids m1, m2 … (the other notes of a chord m3-1, m3-2 …). */
function notesOfVoice(voice, text) {
  const notes = [];
  let beat = 0;
  let event = 0;
  for (const token of text.split(/\s+/).filter((t) => t && t !== '|')) {
    const [what, length] = token.split(':');
    const q = lengthOf(length);
    if (what !== 'r') {
      event++;
      const members = what.split('+').map((p) => ({ marked: p.startsWith('*'), pitch: midiOf(p.replace('*', '')) }));
      // the line's note, or the top, takes the event's own id
      const head = members.find((p) => p.marked) ?? members.reduce((a, b) => (b.pitch > a.pitch ? b : a));
      let k = 0;
      for (const p of members.sort((a, b) => a.pitch - b.pitch)) {
        const id = p === head ? `${voice}${event}` : `${voice}${event}-${++k}`;
        notes.push({ id, voice, event, beat, quarters: q, pitch: p.pitch, marked: p.marked, head: p === head });
      }
    }
    beat += q;
  }
  return { notes, beats: beat };
}

/** Every note of a situation, the line marked (`line`), in order of onset and pitch. */
export function notesOf(s) {
  const voices = Object.entries(s.voices).map(([v, text]) => notesOfVoice(v, text));
  const notes = voices.flatMap((v) => v.notes).sort((a, b) => a.beat - b.beat || a.pitch - b.pitch);
  const anyMarked = notes.some((n) => n.marked);
  for (const n of notes) n.line = anyMarked ? n.marked : n.voice === 'm' && n.head;
  return notes;
}

/** How many quarters a situation lasts. */
export const quartersOf = (s) => Math.max(...Object.entries(s.voices).map(([v, t]) => notesOfVoice(v, t).beats));

const ticks = (beat) => Math.round(beat * PPQ);
const attrs = (o) =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => ` ${k}="${v}"`)
    .join('');
const PART_OF = { m: 1, i: 1, b: 2 };

/** The score, as MSM: two parts, the right hand (m, i) and the left (b). */
export function msmOf(s) {
  const notes = notesOf(s);
  const [num, den] = s.meter ?? [4, 4];
  const part = (number, name) => {
    const own = notes.filter((n) => PART_OF[n.voice] === number);
    const score = own
      .map((n) => `<note${attrs({ 'xml:id': n.id, date: ticks(n.beat), 'midi.pitch': n.pitch, duration: ticks(n.quarters) })}/>`)
      .join('\n        ');
    return `  <part name="${name}" number="${number}" midi.channel="0" midi.port="0">
    <header/>
    <dated>
      <timeSignatureMap><timeSignature date="0" numerator="${num}" denominator="${den}"/></timeSignatureMap>
      <score>
        ${score}
      </score>
    </dated>
  </part>`;
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<msm title="${s.id}" pulsesPerQuarter="${PPQ}">
  <global><header/><dated/></global>
${part(1, 'right hand')}
${part(2, 'left hand')}
</msm>
`;
}

/** Articulations by name: MPM articulationDef attributes. */
export const ARTICULATIONS = {
  staccatissimo: { relativeDuration: 0.15 },
  staccato: { relativeDuration: 0.3 },
  'mezzo-staccato': { relativeDuration: 0.5 },
  nonlegato: { relativeDuration: 0.88 },
  lift: { relativeDuration: 0.5 },
  'staccato-light': { relativeDuration: 0.4, absoluteVelocityChange: -4 },
  portato: { relativeDuration: 0.75, absoluteVelocityChange: -2 },
  legato: { relativeDuration: 0.98 },
  overlegato: { relativeDuration: 1.25 },
  accent: { absoluteVelocityChange: 28 },
  'sigh-on': { relativeDuration: 1.08, relativeVelocity: 1.2 },
  'sigh-off': { relativeDuration: 0.45, relativeVelocity: 0.72 },
};

/**
 * Ornaments by name: a temporalSpread (offset and length, in ms; offset -length ends the roll on
 * the beat, as the reconstruction's rolls do), an order and a dynamics gradient (from, to).
 */
export const ORNAMENTS = {
  'roll-quick': { offset: -90, length: 90, order: 'ascending pitch', gradient: [-1, 0] },
  'roll-broad': { offset: -380, length: 380, order: 'ascending pitch', gradient: [-1, 0] },
  'roll-middle': { offset: -200, length: 200, order: 'ascending pitch', gradient: [-1, 0] },
  'roll-down': { offset: 0, length: 200, order: 'descending pitch', gradient: [0, -1] },
  grace: { offset: -85, length: 85, shift: 'monophonic' },
};

/** The performance, as MPM. Every instruction has an xml:id, as MPM Desk's calls have. */
export function mpmOf(s) {
  const p = s.perf ?? {};
  const notes = notesOf(s);
  const byRef = (ref) => notes.filter((n) => n.id === ref || n.id.startsWith(`${ref}-`));
  const at = (beat) => ticks(beat);
  const lines = [];
  const push = (indent, text) => lines.push(' '.repeat(indent) + text);

  const tempos = p.tempo ?? [[0, s.bpm]];
  const dynamics = p.dynamics ?? [[0, 55]];
  const arts = p.articulations ?? [];
  const usedArts = [...new Set(arts.map(([, name]) => name))];
  const orns = p.ornaments ?? [];
  const graces = p.graces ?? [];
  const usedOrns = [...new Set([...orns.map(([, name]) => name), ...graces.map((g) => g[3] ?? 'grace')])];
  const pedal = p.pedal ?? [];

  push(0, '<?xml version="1.0" encoding="UTF-8"?>');
  push(0, '<mpm xmlns="http://www.cemfi.de/mpm/ns/1.0">');
  push(2, `<metadata><comment>${s.title}</comment></metadata>`);
  push(2, `<performance name="${s.id}" pulsesPerQuarter="${PPQ}">`);
  push(4, '<global>');
  push(6, '<header>');
  if (usedArts.length) {
    push(8, '<articulationStyles><styleDef name="situation">');
    for (const name of usedArts) push(10, `<articulationDef${attrs({ name, ...ARTICULATIONS[name] })}/>`);
    push(8, '</styleDef></articulationStyles>');
  }
  if (usedOrns.length) {
    push(8, '<ornamentationStyles><styleDef name="situation">');
    for (const name of usedOrns) {
      const o = ORNAMENTS[name];
      const gradient = o.gradient
        ? `<dynamicsGradient${attrs({ 'transition.from': o.gradient[0], 'transition.to': o.gradient[1] })}/>`
        : '';
      const spread = `<temporalSpread${attrs({
        'frame.offset': `${o.offset}ms`,
        frameLength: `${o.length}ms`,
        'noteoff.shift': o.shift,
      })}/>`;
      push(10, `<ornamentDef name="${name}">${gradient}${spread}</ornamentDef>`);
    }
    push(8, '</styleDef></ornamentationStyles>');
  }
  push(6, '</header>');
  push(6, '<dated>');

  push(8, '<tempoMap>');
  tempos.forEach(([beat, bpm, to, mean], k) =>
    push(10, `<tempo${attrs({ date: at(beat), bpm, 'transition.to': to, meanTempoAt: to === undefined ? undefined : (mean ?? 0.5), beatLength: 0.25, 'xml:id': `tempo_${k}` })}/>`),
  );
  push(8, '</tempoMap>');

  push(8, '<dynamicsMap>');
  dynamics.forEach(([beat, volume, to, curvature], k) =>
    push(10, `<dynamics${attrs({ date: at(beat), volume, 'transition.to': to, curvature: to === undefined ? undefined : (curvature ?? 0.5), protraction: to === undefined ? undefined : 0, 'xml:id': `dynamics_${k}` })}/>`),
  );
  push(8, '</dynamicsMap>');

  if (arts.length) {
    push(8, '<articulationMap>');
    push(10, '<style date="0" name.ref="situation" xml:id="style_articulation"/>');
    let k = 0;
    for (const [refs, name] of arts)
      for (const ref of refs.split(/\s+/))
        for (const n of byRef(ref))
          push(10, `<articulation${attrs({ date: at(n.beat), 'name.ref': name, noteid: `#${n.id}`, 'xml:id': `articulation_${k++}` })}/>`);
    push(8, '</articulationMap>');
  }

  if (orns.length || graces.length) {
    push(8, '<ornamentationMap>');
    push(10, '<style date="0" name.ref="situation" xml:id="style_ornament"/>');
    orns.forEach(([beat, name], k) =>
      push(10, `<ornament${attrs({ date: at(beat), 'name.ref': name, scale: 12, 'note.order': ORNAMENTS[name].order, 'xml:id': `ornament_${k}` })}/>`),
    );
    graces.forEach(([beat, ref, pitches, name], k) => {
      const ids = pitches.map((_, j) => `g${k + 1}${String.fromCharCode(97 + j)}`);
      push(10, `<ornament${attrs({ date: at(beat), 'name.ref': name ?? 'grace', noteid: `#${ref}`, scale: 0, 'note.order': [...ids.map((i) => `#${i}`), `#${ref}`].join(' '), 'xml:id': `grace_${k}` })}>`);
      pitches.forEach((pitch, j) => push(12, `<note xml:id="${ids[j]}" midi.pitch="${midiOf(pitch)}"/>`));
      push(10, '</ornament>');
    });
    push(8, '</ornamentationMap>');
  }

  if (pedal.length) {
    push(8, '<movementMap>');
    pedal.forEach(([beat, position], k) =>
      push(10, `<movement${attrs({ date: at(beat), controller: 'sustain', position, 'xml:id': `sustain_${k}` })}/>`),
    );
    push(8, '</movementMap>');
  }
  push(6, '</dated>');
  push(4, '</global>');

  // the hands as parts, so that each MSM part has its own; the right hand's asynchrony, if any
  push(4, '<part name="right hand" number="1" midi.channel="0" midi.port="0">');
  push(6, '<header/>');
  if (p.asynchrony) {
    push(6, '<dated><asynchronyMap>');
    p.asynchrony.forEach(([beat, ms], k) =>
      push(8, `<asynchrony${attrs({ date: at(beat), 'milliseconds.offset': ms, 'xml:id': `asynchrony_${k}` })}/>`),
    );
    push(6, '</asynchronyMap></dated>');
  } else push(6, '<dated/>');
  push(4, '</part>');
  push(4, '<part name="left hand" number="2" midi.channel="0" midi.port="0"><header/><dated/></part>');
  push(2, '</performance>');
  push(0, '</mpm>');
  return lines.join('\n') + '\n';
}

// The articulation set: one melody, four touches, so that only the touch differs between them.
const TOUCH = {
  m: 'C5:q D5:q E5:q G5:q | F5:q E5:q D5:h',
  i: 'G3+E4:w | B3+F4:w',
  b: 'C3:w | G2:w',
};
const TOUCH_ALL = 'm1 m2 m3 m4 m5 m6';

// The roll set: one phrase whose last chord is rolled, quick or broad, up or down.
const ROLL = {
  m: 'C5:q D5:q E5:q F5:q | G5:h. r:q',
  i: 'r:h B3+F4:h | G3+E4+C5:h. r:q',
  b: 'C3:h G2:h | C3:h. r:q',
};

/**
 * The situations, by group, the transitions between notes first: they are what the consonants are
 * fitted to. `asks`: what a hum of it tells; `now`: what the voice does there now
 * (src/hummer/vocal-map.ts), so that a hum can be held against it.
 */
const touch = (id, title, art, asks, now) => ({
  id,
  group: 'Touch',
  title,
  asks,
  now,
  bpm: 72,
  voices: TOUCH,
  perf: { articulations: [[TOUCH_ALL, art]] },
});

// repeated notes: one line, several touches
const REPEATED = {
  m: 'G4:q G4:q G4:q G4:q | A4:q A4:q G4:h',
  i: 'E4:h D4:h | C4+F4:h B3+D4:h',
  b: 'C3:h B2:h | A2:h G2:h',
};
const REPEATED_ALL = 'm1 m2 m3 m4 m5 m6';
const repeated = (id, title, art, asks, now) => ({
  id,
  group: 'Repeated notes',
  title,
  asks,
  now,
  bpm: 76,
  voices: REPEATED,
  perf: { articulations: [[REPEATED_ALL, art]] },
});

export const SITUATIONS = [
  touch(
    'staccatissimo',
    'Staccatissimo',
    'staccatissimo',
    'The shortest touch, 15 % of each quarter: what closes the voice off and what opens it again.',
    'A stop before each note and a ‘d’, the tongue closed 80 ms, the lungs pushing 50 ms.',
  ),
  touch(
    'staccato',
    'Staccato',
    'staccato',
    'Detached quarters, 30 %: stop, consonant or breath between them, and how long each is sounded.',
    'A stop before each detached note (from a 110 ms gap) and a ‘d’, the tongue closed 80 ms before.',
  ),
  touch(
    'mezzo-staccato',
    'Mezzo-staccato',
    'mezzo-staccato',
    'Half the length: a gap of about 400 ms, between staccato and portato.',
    'As staccato: a stop and a ‘d’.',
  ),
  touch(
    'portato',
    'Portato',
    'portato',
    'Three quarters of the length under a slur: whether the voice separates the notes, and with what.',
    'An ‘n’ before each note, the voice going on through the nose.',
  ),
  touch(
    'nonlegato',
    'Non legato',
    'nonlegato',
    'Keys let go a little early, a gap of about 100 ms: the edge between a consonant and none.',
    'Gaps under 110 ms are no stop; within 15 ms, legato.',
  ),
  touch(
    'legato',
    'Legato',
    'legato',
    'Notes joined just so: how the voice goes from pitch to pitch, with or without a consonant.',
    'Legato within a 15 ms gap: the pitch steps over, no consonant.',
  ),
  touch(
    'overlegato',
    'Overlapping legato',
    'overlegato',
    'Each key held into the next: whether the voice slides, and how long.',
    'Slides across an overlap of 30 ms or more.',
  ),
  {
    id: 'pedal-staccato',
    group: 'Touch',
    title: 'Detached fingers, pedal down',
    asks: 'The staccato line under the sustain pedal: the keys are short, the sound is joined.',
    now: 'Reads the keys: stops and ‘d’s as in staccato.',
    bpm: 72,
    voices: TOUCH,
    perf: {
      articulations: [[TOUCH_ALL, 'staccato']],
      pedal: [[0.05, 1], [3.95, 0], [4.05, 1], [7.9, 0]],
    },
  },
  {
    id: 'staccato-eighths',
    group: 'Touch',
    title: 'Staccato eighths',
    asks: 'Detached notes too quick for a stop each: where the voice gives up separating.',
    now: 'Stops and ‘d’s as long as the gaps reach 110 ms.',
    bpm: 84,
    voices: {
      m: 'G4:e A4:e B4:e C5:e D5:e E5:e F5:e G5:e | E5:e C5:e r:q C5:h',
      b: 'C3:h G2:h | C3:h C3:h',
    },
    perf: { articulations: [['m1 m2 m3 m4 m5 m6 m7 m8 m9 m10', 'staccato-light']] },
  },

  repeated(
    'repeated',
    'Repeated notes, legato',
    'legato',
    'One pitch struck again and again, the keys held to the next: how each strike shows in the voice.',
    'An ‘n’ before each repeated note.',
  ),
  repeated(
    'repeated-portato',
    'Repeated notes, portato',
    'portato',
    'The same with a small gap before each strike.',
    'An ‘n’ before each repeated note.',
  ),
  repeated(
    'repeated-staccato',
    'Repeated notes, staccato',
    'staccato',
    'The same, detached: whether a repeated pitch is separated as a new one is.',
    'A stop and a ‘d’ before each.',
  ),
  {
    id: 'repeated-eighths',
    group: 'Repeated notes',
    title: 'Repeated eighths',
    asks: 'A pitch repeated in quick eighths, then moving on: a pulse in the voice, or a consonant each.',
    now: 'An ‘n’ before each repeated note, 80 ms of closure even when the notes are 350 ms apart.',
    bpm: 84,
    voices: {
      m: 'E5:e E5:e E5:e E5:e F5:e F5:e F5:e F5:e | G5:e G5:e G5:e G5:e E5:h',
      i: 'C4+G4:h C4+A4:h | C4+G4:h C4+G4:h',
      b: 'C3:h F2:h | E2:h C3:h',
    },
    perf: { articulations: [['m1 m2 m3 m4 m5 m6 m7 m8 m9 m10 m11 m12', 'nonlegato']] },
  },

  {
    id: 'onsets',
    group: 'Onsets and breaths',
    title: 'Notes after rests',
    asks: 'Each note begun from silence after a quarter rest: how the voice starts a note, and how it ends one.',
    now: 'A breath before each note after a rest; the onset scoops up from below.',
    bpm: 72,
    voices: {
      m: 'C5:q r:q E5:q r:q | G5:h r:q E5:q | C5:h r:h',
      i: 'G3+E4:w | G3+E4:h. B3+D4:q | G3+E4:h r:h',
      b: 'C3:w | C3:h. G2:q | C3:h r:h',
    },
  },
  {
    id: 'ritardando',
    group: 'Onsets and breaths',
    title: 'Ritardando, breath, a tempo',
    asks: 'A phrase slowing into a rest, then going on: how the voice lets go, breathes, starts again.',
    now: 'Fades the note before a breath (0.46 s); a breath-led onset scoops up from below.',
    bpm: 80,
    voices: {
      m: 'G5:q F5:q E5:q D5:q | C5:h. r:q | E5:q F5:q G5:h',
      i: 'C4+E4:h B3+D4:h | G3+E4:h. r:q | C4+G4:h D4+B4:h',
      b: 'C3:h G2:h | C3:h. r:q | C3:h G2:h',
    },
    perf: { tempo: [[0, 80], [2, 80, 48, 0.5], [7, 80]] },
  },
  {
    id: 'slur-groups',
    group: 'Onsets and breaths',
    title: 'Slurred fours, lifted between',
    asks: 'Eighths slurred in fours, the hand lifted at the end of each: what the voice does at a lift.',
    now: 'Legato within the groups; at a lift, a stop or a ‘d’ where the gap reaches 110 ms.',
    bpm: 69,
    voices: {
      m: 'C5:e D5:e E5:e F5:e G5:e F5:e E5:e D5:e | E5:e F5:e G5:e A5:e G5:h',
      i: 'G3+E4:h B3+F4:h | C4+G4:h B3+D4:h',
      b: 'C3:h G2:h | C3:h G2:h',
    },
    perf: {
      articulations: [
        ['m1 m2 m3 m5 m6 m7 m9 m10 m11', 'legato'],
        ['m4 m8 m12', 'lift'],
      ],
    },
  },
  {
    id: 'sighs',
    group: 'Onsets and breaths',
    title: 'Sighs',
    asks: 'Two-note slurs, the first leaned on, the second short and soft.',
    now: 'Reads each pair’s gap: legato within the pair, a stop or ‘d’ after the short note.',
    bpm: 63,
    voices: {
      m: 'E5:q D5:q F5:q E5:q | D5:q C5:q C5:h',
      i: 'C4+G4:h D4+A4:h | G3+F4:h G3+E4:h',
      b: 'C3:h F2:h | G2:h C3:h',
    },
    perf: {
      articulations: [
        ['m1 m3 m5', 'sigh-on'],
        ['m2 m4 m6', 'sigh-off'],
      ],
    },
  },

  {
    id: 'accents',
    group: 'Accents',
    title: 'Accents in a soft legato line',
    asks: 'Two accented off-beats in a piano line: whether the voice pushes, and how.',
    now: 'An accented note is where the voice is heard, with a pulse of breath.',
    bpm: 69,
    voices: {
      m: 'G4:q A4:q B4:q C5:q | D5:q C5:q B4:h',
      i: 'E4:h F4:h | F4:h D4:h',
      b: 'C3:h A2:h | G2:h G2:h',
    },
    perf: { dynamics: [[0, 38]], articulations: [['m1 m2 m3 m4 m5 m6', 'legato'], ['m2 m4', 'accent']] },
  },
  {
    id: 'marcato',
    group: 'Accents',
    title: 'Accented and detached',
    asks: 'Every other note accented in a detached line: a harder consonant, more breath, or only louder.',
    now: 'A ‘d’ with the lungs pushing behind it; the accent changes how loud, not the consonant.',
    bpm: 72,
    voices: TOUCH,
    perf: { articulations: [[TOUCH_ALL, 'staccato'], ['m1 m3 m5', 'accent']] },
  },
  {
    id: 'subito',
    group: 'Accents',
    title: 'Forte, then subito piano',
    asks: 'A loud chord and the line going on at once softly: how the voice falls back.',
    now: 'Heard where the dynamics move; the loud chord is a turn back down.',
    bpm: 72,
    voices: {
      m: 'G5:q r:q E5:q F5:q | G5:q E5:q C5:h',
      i: 'C5+E5:q r:q C4:h | B3+D4:h G3+E4:h',
      b: 'C2+C3:q r:q C3:h | G2:h C3:h',
    },
    perf: { dynamics: [[0, 108], [2, 34]] },
  },

  {
    id: 'roll-quick',
    group: 'Arpeggio',
    title: 'Rolled up, quick',
    asks: 'How the voice comes into a note at the top of a quick roll: scoop, strike, consonant.',
    now: 'Scoops up into the note from 3 semitones per second of roll (here about a quarter of a semitone), strikes it again with breath alone.',
    bpm: 72,
    voices: ROLL,
    perf: { ornaments: [[4, 'roll-quick']] },
  },
  {
    id: 'roll-broad',
    group: 'Arpeggio',
    title: 'Rolled up, broad',
    asks: 'The same chord rolled over 380 ms: whether the scoop grows with the roll, or the voice waits.',
    now: 'Scoops from about 1.1 semitones below, sliding up as the roll goes up (at most 1.5).',
    bpm: 72,
    voices: ROLL,
    perf: { ornaments: [[4, 'roll-broad']] },
  },
  {
    id: 'roll-down',
    group: 'Arpeggio',
    title: 'Rolled down from the top',
    asks: 'A roll from above: whether the voice takes the top note as it is struck, first, or comes in with the bass.',
    now: 'Goes on sliding down to the note (portamento) from the chord’s first note.',
    bpm: 72,
    voices: ROLL,
    perf: { ornaments: [[4, 'roll-down']] },
  },
  {
    id: 'roll-same',
    group: 'Arpeggio',
    title: 'Rolled onto the same pitch',
    asks: 'A rolled chord whose top note repeats the note before: dip, re-strike or hold.',
    now: 'Holds the note before and dips a little into the rolled one, striking it again with breath alone, no ‘n’.',
    bpm: 72,
    voices: {
      m: 'E5:q F5:q G5:h | G5:h. r:q',
      i: 'G4:q A4:q B3+D4:h | G3+E4+C5:h. r:q',
      b: 'C3:h G2:h | C3:h. r:q',
    },
    perf: { ornaments: [[4, 'roll-middle']] },
  },
  {
    id: 'bass-first',
    group: 'Arpeggio',
    title: 'Bass before the melody',
    asks: 'The left hand 80 ms ahead of the right throughout: which onset the voice follows.',
    now: 'Follows the sung note’s own piano onset.',
    bpm: 66,
    voices: {
      m: 'C5:q F5:q E5:q D5:q | C5:h A4:h',
      i: 'A3+C4:h Bb3+D4:h | G3+Bb3:h A3+C4:h',
      b: 'F2:h Bb2:h | C3:h F2:h',
    },
    perf: { asynchrony: [[0, 80]], dynamics: [[0, 48]] },
  },

  {
    id: 'leaps',
    group: 'Line',
    title: 'Steps, a fourth, a sixth, an octave',
    asks: 'Legato leaps of growing size: where the voice stops sliding and breaks.',
    now: 'Slides up to a fourth; wider, it breaks, silent before the note (at most 90 ms).',
    bpm: 72,
    voices: {
      m: 'C5:q D5:q G5:q F5:q | A4:q B4:q B5:q A5:q | G5:w',
      i: 'G3+E4:h B3+F4:h | C4+F4:h D4+G4:h | B3+D4:w',
      b: 'C3:h G2:h | F2:h E2:h | G2:w',
    },
    perf: { articulations: [['m1 m2 m3 m4 m5 m6 m7 m8', 'legato']] },
  },
  {
    id: 'bass-melody',
    group: 'Line',
    title: 'Melody in the left hand',
    asks: 'The tune low, with off-beat chords above it: whether the voice keeps to the low line.',
    now: 'Hums the line it is given, here the bass.',
    bpm: 66,
    voices: {
      b: '*C3:q *D3:q *E3:q *G3:q | *F3:q *E3:q *D3:h',
      i: 'r:e G4+C5:e r:e G4+C5:e r:e G4+C5:e r:e G4+C5:e | r:e A4+C5:e r:e G4+C5:e r:e F4+B4:e r:e F4+B4:e',
    },
    perf: { dynamics: [[0, 52]], articulations: [['b1 b2 b3 b4 b5 b6', 'legato']] },
  },
  {
    id: 'grace',
    group: 'Line',
    title: 'Grace notes',
    asks: 'An acciaccatura from below into G5 and from above into C5: sung, scooped or left out.',
    now: 'Not sung: the line is the principal notes.',
    bpm: 69,
    voices: {
      m: 'E5:q F5:q G5:h | E5:q D5:q C5:h',
      i: 'G3+C4:h B3+D4:h | G3+C4:h G3+B3:h',
      b: 'C3:h G2:h | C3:h G2:h',
    },
    perf: {
      graces: [
        [2, 'm3', ['F#5']],
        [6, 'm6', ['D5']],
      ],
    },
  },

  {
    id: 'crescendo',
    group: 'Dynamics and time',
    title: 'Crescendo to forte',
    asks: 'A rising line growing from piano to forte: loudness, brightness, whether the mouth opens.',
    now: 'The mouth opens a little only past dynamics of 46 at the piece’s loudest moments.',
    bpm: 76,
    voices: {
      m: 'G4:q A4:q B4:q C5:q | D5:q E5:q F5:q G5:q | E5+G5+C6:w',
      i: 'E4:h D4+F4:h | B3+F4:h B3+D4:h | C4+G4:w',
      b: 'C3:h G2:h | G2:h G2:h | C2+C3:w',
    },
    perf: { dynamics: [[0, 32, 100, 0.5], [8, 100]] },
  },
  {
    id: 'decay',
    group: 'Dynamics and time',
    title: 'A long note dying away',
    asks: 'A melody note held a bar as the piano fades under a diminuendo: sustain, swell or fade.',
    now: 'Where the playing holds still, the voice sinks back towards silence.',
    bpm: 60,
    voices: {
      m: 'G5:h F5:q E5:q | D5:w | C5:w',
      i: 'B3+D4:h C4:h | r:h F4:q B3:q | E4:w',
      b: 'G2:w | G2:e D3:e G3:e B3:e r:h | C3:w',
    },
    perf: { dynamics: [[0, 64, 34, 0.5], [8, 34]] },
  },
  {
    id: 'agogic',
    group: 'Dynamics and time',
    title: 'Held back at the top',
    asks: 'The phrase broadening into its highest note and moving on: does the voice lead or follow.',
    now: 'Heard where the tempo moves.',
    bpm: 76,
    voices: {
      m: 'C5:q D5:q E5:q F5:q | G5:h. F5:q | E5:w',
      i: 'G3+E4:h A3+F4:h | B3+D4:h. B3:q | G3+C4:w',
      b: 'C3:h F2:h | G2:h. G2:q | C3:w',
    },
    perf: { tempo: [[0, 76, 56, 0.6], [4, 54, 76, 0.4], [7, 76]] },
  },
  {
    id: 'fermata',
    group: 'Dynamics and time',
    title: 'Fermata',
    asks: 'A note held about four times its length, then a tempo: how the voice holds and leaves it.',
    now: 'Holds the note with its wobble; sinks back where the playing holds still.',
    bpm: 80,
    voices: {
      m: 'E5:q F5:q G5:q A5:q | G5:q F5:q E5:h',
      i: 'C4+G4:h C4+A4:h | B3+D4:h G3+C4:h',
      b: 'C3:h F2:h | G2:h C3:h',
    },
    perf: { tempo: [[0, 80], [3, 21], [4, 80]] },
  },
];

export const GROUPS = [...new Set(SITUATIONS.map((s) => s.group))];

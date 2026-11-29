// The take's page: plays a few bars of the roll, records the listener humming and tapping along,
// sends the take to the worker, and draws and plays what comes back.
import { PianoSampler } from '../playback/piano.ts';
import { element } from '../shared/dom.ts';
import { heldNotes, type HeldNote } from '../shared/piano.ts';
import { SAMPLE_RATE, type Seconds, type Ticks } from '../shared/units.ts';
import { Recorder } from './capture.ts';
import { draw, VIEW_HEIGHT } from './draw.ts';
import type { MovementOptions } from './movements.ts';
import type { ReadingChoices, TakeRequest, TakeResponse, TakeResult } from './protocol.ts';
import type { Between, Gesture, Placement, Reading, TakeTiming } from './reading.ts';
import {
  readRoll,
  sectionOf,
  timeAt,
  withCorrections,
  type Correction,
  type Roll,
  type Section,
} from './roll.ts';
import { decodeWav, encodeWav, resample } from './wav.ts';

/** Heard before the bars: the bar before them, or this much silence before the first. */
const LEAD_IN: Seconds = 1.5;
/** Heard, and recorded, after the bars. */
const TAIL: Seconds = 1;
/** How far ahead playback is scheduled. */
const AHEAD: Seconds = 0.25;
/** How often to check whether the piano's samples have loaded, ms. */
const SAMPLER_POLL = 100;

/** MPM Desk's work file, as far as the page reads it. */
interface Work {
  readonly provenance: readonly (Correction & { readonly options: { readonly prefer?: string } })[];
}

/** A take as saved beside its .wav. */
interface SavedTake {
  readonly firstBar: number;
  readonly lastBar: number;
  readonly start: Seconds;
  readonly taps: readonly Seconds[];
  readonly pulse: Ticks;
}

const ui = {
  first: element('first', HTMLInputElement),
  last: element('last', HTMLInputElement),
  pulse: element('pulse', HTMLSelectElement),
  listen: element('listen', HTMLButtonElement),
  record: element('record', HTMLButtonElement),
  stop: element('stop', HTMLButtonElement),
  status: element('status', HTMLElement),
  view: element('view', HTMLCanvasElement),
  after: element('after', HTMLElement),
  performance: element('performance', HTMLElement),
  playTake: element('play-take', HTMLButtonElement),
  playCopy: element('play-copy', HTMLButtonElement),
  withRoll: element('with-roll', HTMLInputElement),
  smoothing: element('smoothing', HTMLInputElement),
  prominence: element('prominence', HTMLInputElement),
  between: element('between', HTMLInputElement),
  exaggeration: element('exaggeration', HTMLInputElement),
  exaggerationValue: element('exaggeration-value', HTMLOutputElement),
  playMpm: element('play-mpm', HTMLButtonElement),
  saveMpm: element('save-mpm', HTMLButtonElement),
  save: element('save', HTMLButtonElement),
  saveCalls: element('save-calls', HTMLButtonElement),
  open: element('open', HTMLInputElement),
  report: element('report', HTMLElement),
};

/** The roll as recorded, as the sampler plays it. */
let rollPiano: readonly HeldNote[] = [];
/** The roll with the reconstruction's velocity corrections: what a take is read against and drawn over. */
let roll: Roll | null = null;
let context: AudioContext | null = null;
let sampler: PianoSampler | null = null;
let recorder: Recorder | null = null;
let worker: Worker | null = null;
/** The number of the latest take; the worker's answers name the take they are about. */
let takes = 0;
/** The take on the page: its sound (mono, 44.1 kHz), timing, and what the worker made of it. */
let take: { id: number; timing: TakeTiming; samples: Float32Array; result: TakeResult | null } | null = null;
/** The tapper's lead, from the last take that could tell. */
let tapLead: Seconds | undefined;
/** What is playing: its sources, the context time at which `from` sounds, and the timer that ends it. */
let sounding: {
  sources: AudioScheduledSourceNode[];
  at: number;
  from: Seconds;
  timer: number;
  /** Whether `from` is in the roll's time, so that the playhead can follow. */
  inRollTime: boolean;
} | null = null;

const say = (text: string): void => {
  ui.status.textContent = text;
};
const fail = (error: unknown): void => {
  say(error instanceof Error ? error.message : String(error));
};

function section(): Section {
  if (!roll) throw new Error('the roll is not loaded yet');
  return sectionOf(roll, Number(ui.first.value), Number(ui.last.value));
}

/** The stretch of the roll's time played and shown for a section. */
function span(r: Roll, s: Section): { from: Seconds; to: Seconds } {
  const begin = timeAt(r, s.from);
  const before = r.bars.findLast((b) => b.date < s.from && b.number > 0);
  return { from: before ? timeAt(r, before.date) : begin - LEAD_IN, to: timeAt(r, s.to) + TAIL };
}

function redraw(): void {
  if (!roll) return;
  const s = take?.timing.section ?? section();
  const playhead =
    sounding?.inRollTime && context
      ? context.currentTime - context.outputLatency - sounding.at + sounding.from
      : null;
  draw(ui.view, {
    roll,
    section: s,
    ...span(roll, s),
    timing: take?.timing ?? null,
    result: take?.result ?? null,
    playhead,
  });
}

function animate(): void {
  redraw();
  if (sounding) requestAnimationFrame(animate);
}

/** Shows the controls and the report for a result, or hides them. */
function show(result: TakeResult | null): void {
  ui.after.hidden = ui.performance.hidden = result === null;
  ui.report.textContent = result ? report(result) : '';
}

async function audio(): Promise<{ context: AudioContext; sampler: PianoSampler }> {
  context ??= new AudioContext({ latencyHint: 'interactive' });
  await context.resume();
  sampler ??= new PianoSampler(context, fail);
  const piano = sampler;
  if (!piano.ready()) {
    say('loading the piano …');
    await new Promise<void>((resolve) => {
      const poll = setInterval(() => {
        if (!piano.ready()) return;
        clearInterval(poll);
        resolve();
      }, SAMPLER_POLL);
    });
    say('');
  }
  return { context, sampler: piano };
}

/** A roll's notes as the sampler plays them, held by its sustain pedal. */
function pianoOf(r: Roll): HeldNote[] {
  const sustain = r.presses
    .filter((p) => p.kind === 'sustain')
    .flatMap((p) => [
      { at: p.onset, value: 127 },
      { at: p.end, value: 0 },
    ])
    .sort((a, b) => a.at - b.at);
  const keys = r.notes.map((n) => ({ on: n.onset, off: n.end, pitch: n.pitch, velocity: n.velocity }));
  return heldNotes({ keys, sustain, soft: [] });
}

/** The recorded roll's notes that begin within a span of its time. */
const rollNotes = (from: Seconds, to: Seconds): HeldNote[] =>
  rollPiano.filter((n) => n.on >= from && n.on < to);

function silence(): void {
  if (!sounding) return;
  clearTimeout(sounding.timer);
  for (const source of sounding.sources) {
    try {
      source.stop();
    } catch {
      // not started yet, or already over
    }
  }
  sounding = null;
  ui.stop.disabled = true;
  redraw();
}

interface Playback {
  readonly from: Seconds;
  readonly to: Seconds;
  readonly piano: readonly HeldNote[];
  /** A voice whose first sample lies at `start`. */
  readonly voice?: { readonly samples: Float32Array; readonly start: Seconds };
  /** Called when the span is over, not when playback is stopped. */
  readonly ended?: () => void;
  /** Whether `from` and `to` are in the roll's time (false for the performed MPM, from 0). */
  readonly inRollTime?: boolean;
}

/** Plays piano notes and a voice over a span, stopping whatever was playing. */
async function play({ from, to, piano, voice, ended, inRollTime = true }: Playback): Promise<void> {
  const { context: c, sampler: s } = await audio();
  silence();
  const at = c.currentTime + AHEAD;
  const sources: AudioScheduledSourceNode[] = [];
  for (const note of piano) {
    const source = s.play(note, c.destination, at + note.on - from, 0);
    if (source) sources.push(source);
  }
  if (voice) {
    const buffer = c.createBuffer(1, voice.samples.length, SAMPLE_RATE);
    buffer.getChannelData(0).set(voice.samples);
    const source = c.createBufferSource();
    source.buffer = buffer;
    source.connect(c.destination);
    const offset = voice.start - from;
    source.start(at + Math.max(0, offset), Math.max(0, -offset));
    sources.push(source);
  }
  const timer = window.setTimeout(
    () => {
      ended?.();
      silence();
    },
    (to - from + AHEAD) * 1000,
  );
  sounding = { sources, at, from, timer, inRollTime };
  ui.stop.disabled = false;
  animate();
}

/** The movement and reading options as the page sets them. */
function options(): { movements: MovementOptions; reading: ReadingChoices } {
  return {
    movements: { smoothing: Number(ui.smoothing.value), prominence: Number(ui.prominence.value) },
    reading: { between: Number(ui.between.value), ...(tapLead === undefined ? {} : { tapLead }) },
  };
}

function receive(message: TakeResponse): void {
  if (message.type === 'failed') {
    say(message.message);
    return;
  }
  if (message.type === 'performed') {
    say('');
    play({ from: 0, to: message.length + TAIL, piano: message.notes, inRollTime: false }).catch(fail);
    return;
  }
  if (message.take !== take?.id) return;
  if (message.type === 'round') {
    say(
      `analysing: round ${message.pass} of ${message.passes}, ` +
        `${message.misfit.level.toFixed(1)} dB off in level`,
    );
    return;
  }
  const result =
    message.type === 'done'
      ? message.result
      : take.result && {
          ...take.result,
          movements: message.movements,
          reading: message.reading,
          mpm: message.mpm,
        };
  if (!result) return;
  take.result = result;
  if (result.reading.tapLeadFrom === 'take') tapLead = result.reading.tapLead;
  show(result);
  say('');
  redraw();
}

function analyser(): Worker {
  if (worker) return worker;
  worker = new Worker('take-worker.js', { name: 'take' });
  worker.addEventListener('message', (event: MessageEvent<TakeResponse>) => {
    receive(event.data);
  });
  worker.addEventListener('error', (event) => {
    say(event.message);
  });
  return worker;
}

/** Sends a take to the worker; `equalize` for a real voice (`InversionOptions.equalize`). */
function analyse(samples: Float32Array, timing: TakeTiming, equalize: boolean): void {
  if (!roll) return;
  take = { id: ++takes, timing, samples, result: null };
  show(null);
  say('analysing the take …');
  const request: TakeRequest = {
    type: 'analyse',
    take: take.id,
    samples,
    timing,
    roll,
    equalize,
    ...options(),
  };
  analyser().postMessage(request);
  redraw();
}

const ms = (t: Seconds): string => `${Math.round(t * 1000)} ms`;

function tapsLine(r: Reading): string {
  const tapped = `${r.beats.filter((b) => b.tap !== null).length} of ${r.beats.length} beats tapped`;
  switch (r.tapLeadFrom) {
    case 'take':
      return `${tapped}, ${ms(r.tapLead)} against the chords struck at once, scattered by ${ms(r.tapScatter)}.`;
    case 'earlier':
      return `${tapped}; too few on chords struck at once here, so the lead of an earlier take is used (${ms(r.tapLead)}).`;
    case 'none':
      return `${tapped}; too few on chords struck at once to say how early or late you tap: the spreads are placed by the taps as they are.`;
  }
}

function betweenLine(v: Between): string {
  const off = v.velocity - v.line;
  const said = !v.voiced
    ? 'the voice is silent: a straight line between the chords'
    : Math.abs(off) < 0.5
      ? 'as a straight line between the chords'
      : `${Math.abs(off).toFixed(1)} ${off > 0 ? 'above' : 'below'} a straight line between the chords`;
  return `  ${String(v.date).padStart(6)}  velocity ${String(v.velocity).padStart(3)}  ${said}`;
}

function gestureLine(r: Reading, g: Gesture): string {
  const dynamics = r.calls.find((c) => c.name === 'InsertDynamics' && c.range.from === g.from);
  const guides = (dynamics?.options['guides'] as { value: unknown[] } | undefined)?.value.length ?? 0;
  const tempo = r.calls.find((c) => c.name === 'InsertTempo' && c.range.from === g.from)?.options;
  const bpm = (v: unknown): string => (typeof v === 'number' ? v.toFixed(1) : '?');
  const pace = tempo
    ? tempo['transitionTo'] === undefined
      ? `${bpm(tempo['bpm'])} bpm`
      : `${bpm(tempo['bpm'])} → ${bpm(tempo['transitionTo'])} bpm`
    : 'no tempo (too few notes)';
  return (
    `  ${String(g.from).padStart(6)}–${String(g.to).padEnd(6)} ${g.kind.padEnd(6)} ${pace}` +
    (guides ? `, ${guides} ${guides === 1 ? 'value' : 'values'} between the notes` : '')
  );
}

/** What the worker made of a take, as text. */
function report(result: TakeResult): string {
  const { movements: m, reading: r } = result;
  const last = result.misfits.at(-1);
  const placed = (placement: Placement): number => r.spreads.filter((s) => s.placement === placement).length;
  return [
    `The model's copy lies ${last ? last.level.toFixed(1) : '?'} dB (median) from the take in level.`,
    `The body: ${m.phrases.length} phrases, ${m.breaths.length} breaths between them, ${m.notes.length} notes, ` +
      `${m.turns.length} turns of the effort, the lips parted ${m.openings.length} times.`,
    `Against the roll the voice's notes lie ${ms(r.lag)} behind.`,
    tapsLine(r),
    `Between the notes, in time: ${r.silentOnsets.length} beats tapped where no note sounds` +
      (r.silentOnsets.length
        ? ` (${r.silentOnsets.map((o) => `${o.date} at ${o.onset.toFixed(2)} s`).join(', ')}).`
        : '.'),
    `Between the notes, in dynamics: ${r.betweens.length} values, ${r.betweens.filter((v) => v.voiced).length} of them the voice's ` +
      `(a dB of its effort counted as ${r.velocity.scale.toFixed(2)} velocity steps):`,
    ...r.betweens.map(betweenLine),
    `Within the beats, against the tempo: ${r.rubatos.length} rubatos` +
      (r.rubatos.length
        ? ` (${r.rubatos.map((x) => `${x.date}: ${x.intensity.toFixed(2)}`).join(', ')}; under 1 later than written, over 1 sooner).`
        : '.'),
    `At the chords, against the dynamics: accents in ${r.accents.length} movements` +
      (r.accents.length
        ? `, up to ${Math.max(...r.accents.map((a) => a.scale)).toFixed(1)} velocity steps.`
        : '.'),
    `Spread chords: ${placed('before-beat')} tapped on the last note, ${placed('on-beat')} on the first, ` +
      `${placed('estimate')} between or not tapped.`,
    `The voice's effort and the roll's dynamics at the chords go together by r = ${r.velocity.r.toFixed(2)}.`,
    '',
    `${r.gestures.length} movements, each a tempo and a dynamics instruction:`,
    ...r.gestures.map((g) => gestureLine(r, g)),
  ].join('\n');
}

async function record(): Promise<void> {
  if (!roll) return;
  const r = roll;
  const s = section();
  const { context: c } = await audio();
  recorder ??= new Recorder(c);
  await recorder.open();
  const mic = recorder;
  const { from, to } = span(r, s);
  take = null;
  show(null);
  say('recording: hum along, and tap the beat on any key. Escape stops.');
  // so that a tap does not press the focused control
  (document.activeElement as HTMLElement | null)?.blur();
  await play({
    from,
    to,
    piano: rollNotes(from, to),
    ended: () => {
      finish(mic, s, from);
    },
  });
  mic.start();
}

/** Ends a recording: its sound and taps placed in the roll's time, and sent to the worker. */
function finish(mic: Recorder, s: Section, from: Seconds): void {
  if (!context || !sounding || !mic.recording) return;
  const capture = mic.stop();
  if (capture.samples.length === 0) {
    say('nothing was recorded');
    return;
  }
  const at = sounding.at;
  /** The roll's time of what was heard at a context time. */
  const heard = (time: number): Seconds => time - at + from;
  // the first sample was sung `inputLatency` before it arrived, to what had been played
  // `outputLatency` before that
  const start = heard(capture.startedAt - mic.inputLatency - context.outputLatency);
  const timing: TakeTiming = {
    section: s,
    start,
    taps: capture.taps.map((t) => heard(t) - start),
    pulse: Number(ui.pulse.value),
  };
  analyse(resample(capture.samples, capture.sampleRate, SAMPLE_RATE), timing, true);
}

function download(name: string, data: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

async function open(files: FileList): Promise<void> {
  if (!roll) return;
  const all = [...files];
  const wav = all.find((f) => f.name.endsWith('.wav'));
  const json = all.find((f) => f.name.endsWith('.json'));
  if (!wav || !json) throw new Error('a take is two files: its .wav and its .json');
  const saved = JSON.parse(await json.text()) as SavedTake;
  const sound = decodeWav(new Uint8Array(await wav.arrayBuffer()));
  ui.first.value = String(saved.firstBar);
  ui.last.value = String(saved.lastBar);
  ui.pulse.value = String(saved.pulse);
  const timing: TakeTiming = {
    section: sectionOf(roll, saved.firstBar, saved.lastBar),
    start: saved.start,
    taps: saved.taps,
    pulse: saved.pulse,
  };
  analyse(resample(sound.samples, sound.sampleRate, SAMPLE_RATE), timing, true);
}

async function load(): Promise<void> {
  const text = async (name: string): Promise<string> => {
    const response = await fetch(`../mpm/${name}`);
    if (!response.ok) throw new Error(`${name}: ${response.status}`);
    return response.text();
  };
  const [mei, msm, workJson] = await Promise.all([
    text('transcription.mei'),
    text('score.msm'),
    text('work.json'),
  ]);
  const work = JSON.parse(workJson) as Work;
  const played = readRoll(mei, msm, work.provenance.find((p) => p.name === 'MakeChoice')?.options.prefer);
  rollPiano = pianoOf(played);
  roll = withCorrections(played, work.provenance);
  ui.first.max = ui.last.max = String(roll.bars.filter((b) => b.number > 0).length);
  ui.listen.disabled = ui.record.disabled = false;
  say('');
  redraw();
}

const hear = (copy: boolean): void => {
  if (!roll || !take?.result) return;
  const { from, to } = span(roll, take.timing.section);
  play({
    from,
    to,
    piano: ui.withRoll.checked ? rollNotes(from, to) : [],
    voice: { samples: copy ? take.result.copy : take.samples, start: take.timing.start },
  }).catch(fail);
};
const showExaggeration = (): void => {
  ui.exaggerationValue.value = `× ${Number(ui.exaggeration.value).toFixed(1)}`;
};

ui.view.style.height = `${VIEW_HEIGHT}px`;
ui.listen.addEventListener('click', () => {
  if (!roll) return;
  const { from, to } = span(roll, section());
  play({ from, to, piano: rollNotes(from, to) }).catch(fail);
});
ui.record.addEventListener('click', () => {
  record().catch(fail);
});
ui.stop.addEventListener('click', () => {
  if (recorder?.recording) recorder.stop();
  silence();
  say('');
});
ui.playTake.addEventListener('click', () => {
  hear(false);
});
ui.playCopy.addEventListener('click', () => {
  hear(true);
});
ui.exaggeration.addEventListener('input', showExaggeration);
showExaggeration();
ui.playMpm.addEventListener('click', () => {
  if (!take?.result) return;
  say('performing the MPM …');
  const request: TakeRequest = { type: 'perform', factor: Number(ui.exaggeration.value) };
  analyser().postMessage(request);
});
ui.saveMpm.addEventListener('click', () => {
  if (!take?.result) return;
  const { firstBar, lastBar } = take.timing.section;
  download(`take-${firstBar}-${lastBar}.mpm`, take.result.mpm, 'application/xml');
});
for (const input of [ui.smoothing, ui.prominence, ui.between])
  input.addEventListener('change', () => {
    if (!take?.result) return;
    const request: TakeRequest = { type: 'reread', ...options() };
    analyser().postMessage(request);
  });
for (const input of [ui.first, ui.last])
  input.addEventListener('change', () => {
    if (Number(ui.last.value) < Number(ui.first.value)) ui.last.value = ui.first.value;
    take = null;
    show(null);
    redraw();
  });
ui.save.addEventListener('click', () => {
  if (!take) return;
  const { timing, samples } = take;
  const { firstBar, lastBar } = timing.section;
  const saved: SavedTake = { firstBar, lastBar, start: timing.start, taps: timing.taps, pulse: timing.pulse };
  download(`take-${firstBar}-${lastBar}.wav`, encodeWav(samples, SAMPLE_RATE), 'audio/wav');
  download(`take-${firstBar}-${lastBar}.json`, JSON.stringify(saved, null, 2), 'application/json');
});
ui.saveCalls.addEventListener('click', () => {
  if (!take?.result) return;
  const { firstBar, lastBar } = take.timing.section;
  download(
    `calls-${firstBar}-${lastBar}.json`,
    JSON.stringify(take.result.reading.calls, null, 2),
    'application/json',
  );
});
ui.open.addEventListener('change', () => {
  if (ui.open.files) open(ui.open.files).catch(fail);
});
window.addEventListener('keydown', (event) => {
  if (!recorder?.recording) return;
  if (event.key === 'Escape') {
    ui.stop.click();
    return;
  }
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  event.preventDefault();
  recorder.tap(event);
});
window.addEventListener('resize', redraw);
load().catch(fail);

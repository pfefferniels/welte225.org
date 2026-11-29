// The described page (../described/): the roll with the remarks on it, to be read and heard. A
// remark that is clicked is chosen and its passage played, with what it takes around it to hear
// what is said of it (context.ts), the instructions the remark wrote brought out. A chosen idea
// has a slider of its own for how much, along which its passage is played, and shown, as the
// voice with the accompaniment, as written, and struck again in sixteenths (local.ts). A fader
// goes from the ideas to what the reconstruction rests on (fader.ts, under.ts); what sounds there
// is still the piece. What plays is passage.ts: the front page's piano and its inner voice.
//
// The page is arranged as the front page is (../style.css is that page's stylesheet, as it is):
// the roll fills the window, and over it lie the button of the info card at the top, the fader
// and the transport in their panels at the bottom, the zoom in a corner, and what
// is said: of the stop the fader is at, at the top left; of the idea that is chosen, in a panel
// beside its place on the roll.
import { showMpmTitle } from '../page/cards.ts';
import { element, setFill } from '../page/dom.ts';
import { HEARD_WORDS, voiceElaboration } from '../page/mix.ts';
import { readInstructions, type Instruction } from '../shared/instructions.ts';
import { mpmElements } from '../shared/mpm.ts';
import { parseManifest } from '../shared/recordings.ts';
import type { Ms, Ticks } from '../shared/units.ts';
import { assemble, type Described } from './assemble.ts';
import { branchChoice } from './branches.ts';
import {
  endOf,
  FORK,
  IDEAS,
  INNER,
  nearest,
  PIECE,
  placesOf,
  stageAt,
  STOPS,
  TURNS,
  type Played,
  type Stage,
} from './fader.ts';
import { along, clamp } from './geometry.ts';
import { wantMusicFont } from './glyphs.ts';
import { Sung, type Laid } from './level-voice.ts';
import { layLevel, standingTo, type Ground, type Level } from './levels.ts';
import {
  COARSE,
  elaborationOf,
  FINE,
  Local,
  positionOf,
  settingAt,
  START,
  STRETCHES,
  WRITTEN,
  WRITTEN_STRENGTH,
} from './local.ts';
import { GLIDE } from './motion.ts';
import { putCredits } from './paper-said.ts';
import { Pictures } from './pictures.ts';
import { headOf, putSaid, putTip, remarkSaid, rendered } from './said.ts';
import type { Sounded } from './rendering.ts';
import { RollView } from './roll.ts';
import {
  createPassagePlayer,
  type Emphasis,
  type PassageListeners,
  type PassagePlayer,
  type PassageVoice,
} from './passage.ts';
import { elementNames, exaggerable } from './remarks.ts';
import { silentPlayer } from './sound.ts';
import { Track } from './track.ts';
import type { Marked, RollNote } from './types.ts';
import { Under, type Pointed } from './under.ts';

/** How much the instructions a remark did not write are damped while its own are brought out. */
const DAMPED = 0.35;
/** The pointer rests this long on a remark before its passage plays, and it plays on this long after the pointer has left. */
const DWELL: Ms = 500;
const LINGER: Ms = 200;
/**
 * Inside the passage of a remark that is lit, another's words take the pointer once it has rested
 * on them for so long, within so many pixels; crossed, they do not.
 */
const REST: Ms = 300;
const STILL = 4;
/** How long the notes of a rendering are waited for before its passage is played without them. */
const NOTES_WAIT: Ms = 6000;

const ui = {
  roll: element('roll', HTMLCanvasElement),
  scroll: element('scroll', HTMLElement),
  spacer: element('spacer', HTMLElement),
  tip: element('tip', HTMLElement),
  loading: element('loading', HTMLElement),
  // the idea that is chosen: its panel beside its place
  line: element('line', HTMLElement),
  said: element('said', HTMLElement),
  calls: element('calls', HTMLElement),
  bringRow: element('bring-row', HTMLElement),
  bring: element('bring', HTMLInputElement),
  bringValue: element('bring-value', HTMLOutputElement),
  bringNames: element('bring-names', HTMLElement),
  // the stop the fader is at, or a note pointed at there
  caption: element('caption', HTMLElement),
  noteSaid: element('note-said', HTMLElement),
  where: element('where', HTMLElement),
  noteCalls: element('note-calls', HTMLElement),
  controls: element('controls', HTMLElement),
  fader: element('fader', SVGSVGElement),
  heard: element('heard', HTMLOutputElement),
  branches: element('branches', HTMLElement),
  scanCredits: element('scan-credits', HTMLElement),
  play: element('play', HTMLButtonElement),
  iconPlay: element('icon-play', SVGSVGElement),
  iconPause: element('icon-pause', SVGSVGElement),
  status: element('status', HTMLElement),
  zoomIn: element('zoom-in', HTMLButtonElement),
  zoomOut: element('zoom-out', HTMLButtonElement),
  fit: element('fit', HTMLButtonElement),
  // the info card and what the page writes into it
  info: element('info', HTMLElement),
  infoButton: element('info-button', HTMLElement),
  pianoCredit: element('piano-credit', HTMLElement),
  infoTitle: element('info-title', HTMLElement),
};

const view = new RollView(ui.roll, ui.scroll, ui.spacer);
// the clefs and accidentals are drawn as lines until the music font has come
wantMusicFont(() => {
  view.draw();
});
let described: Described | null = null;
/** The score and the MPM, for the player without sound: given once they are loaded. */
let performable: (texts: { msm: string; mpm: string }) => void = () => undefined;
// with `?silent` nothing sounds and no worker is started: the page keeps time by itself (sound.ts)
const player: PassagePlayer = new URLSearchParams(location.search).has('silent')
  ? silentPlayer(
      new Promise((resolve) => {
        performable = resolve;
      }),
    )
  : createPassagePlayer();

/** What the calls of the work file say, by their ids, for naming what a remark wrote. */
let instructions = new Map<string, Instruction>();
/** The stop of the fader that is nearest: the page opens at the ideas. */
let stop = IDEAS;
/** What the piece plays as from the line, as it was asked for last (`playedKey`). */
let lineKey: string | null = null;
const atIdeas = (): boolean => STOPS[stop].shows.the === 'ideas';
/** What lies under the piece: the layers and the rolls, for the stops after the ideas (under.ts). */
const beneath = new Under(
  view,
  () => {
    showFocus();
    // whose the copies' scans are, in the info card as at their stops
    putCredits(ui.scanCredits, beneath.credits);
  },
  (call) => instructions.get(call)?.label,
);
// a scan that cannot be had: its stop says so
view.scansChanged = () => {
  showFocus();
};

/** What was pointed at last at a stop after the ideas: the focus line stays with it. */
let noted: Pointed | null = null;
/** Where the chosen idea's slider stands, from 0 to 1: how it is brought out (local.ts). */
let position = START;
/** Whether the slider was moved by hand: it is then apart from the fader until that moves again. */
let apart = false;
/** Where the slider is to stand as the fader has it: as strongly as the fader has every instruction exaggerated. */
const mirrored = (): number => positionOf(view.stage.played.factor);

/* ---------- what is said over the roll ---------- */

/**
 * The buttons of a panel stand in one row. Where there are more calls than have room in it, the
 * row fades out at its end and is scrolled: by hand, or with the wheel.
 */
function inOneRow(calls: HTMLElement): () => void {
  const more = (): void => {
    const { scrollLeft, scrollWidth, clientWidth } = calls;
    calls.classList.toggle('more', scrollLeft + clientWidth < scrollWidth - 1);
  };
  calls.addEventListener('scroll', more);
  calls.addEventListener(
    'wheel',
    (event) => {
      if (event.deltaX !== 0 || calls.scrollWidth <= calls.clientWidth) return;
      calls.scrollLeft += event.deltaY;
      event.preventDefault();
    },
    { passive: false },
  );
  new ResizeObserver(more).observe(calls);
  return more;
}
let going: ReturnType<typeof setTimeout> | undefined;
const moreOfIdea = inOneRow(ui.calls);
const moreOfNote = inOneRow(ui.noteCalls);

/**
 * What is said: of the idea that is chosen, a button for each instruction it wrote, with its
 * slider where the roll shows the ideas, in a panel beside its place (its words, which the roll
 * shows, are there only for those who do not see it); and of the stop the
 * fader is at after the ideas, or of a note pointed at there, at the top left.
 */
function showFocus(): void {
  const marked = described ? view.chosen : null;
  // it comes when an idea is chosen, and goes when it is let go: as long as everything takes
  clearTimeout(going);
  if (marked) ui.line.hidden = false;
  else if (!ui.line.hidden) {
    ui.line.classList.add('unplaced');
    going = setTimeout(() => {
      ui.line.hidden = true;
    }, GLIDE);
  }
  if (marked && described) {
    putSaid({ said: ui.said, calls: ui.calls }, remarkSaid(marked, described.piece.bars, instructions));
    // the slider is a chosen idea's, where the roll shows the ideas
    ui.bringRow.hidden = !atIdeas();
    moreOfIdea();
  }
  // a note that was pointed at is spoken of until another is or the fader goes on
  const ofStop = (noted ? beneath.said(stop, noted) : null) ?? beneath.said(stop, null);
  // the hole of a copy's paper that the panel speaks of stays outlined
  view.hole = noted && 'kind' in noted && noted.kind === 'hole' ? noted.id : null;
  ui.caption.hidden = !ofStop;
  if (ofStop) {
    putSaid({ said: ui.noteSaid, where: ui.where, calls: ui.noteCalls }, ofStop);
    moreOfNote();
  }
  showStatus();
}

// the idea's panel lies over the roll beside the idea's place: the roll is told how large it is,
// and says where it is to stand; an idea about the whole piece has no place, and its panel stands
// where the stop's would
new ResizeObserver(() => {
  view.line = ui.line.hidden ? null : { w: ui.line.offsetWidth, h: ui.line.offsetHeight };
  if (ui.line.hidden) ui.line.classList.add('unplaced');
}).observe(ui.line);
view.lineAt = (at) => {
  const apart = !at && view.chosen?.remark.about.kind === 'piece';
  ui.line.classList.toggle('apart', apart);
  ui.line.classList.toggle('unplaced', !at && !apart);
  // let go, it goes where it stands
  if (at) ui.line.style.transform = `translate(${at.x}px, ${at.y}px)`;
  else if (apart) ui.line.style.transform = '';
};

/**
 * The roll fills the window, under the title's row at the top and the controls' panels at the
 * bottom: it is told how much they take, and keeps what it draws clear of them. The controls stand
 * over its scrollbar where that takes room; the zoom and the stop's panel under its ruler.
 */
function showInsets(): void {
  const root = document.documentElement;
  root.style.setProperty('--scrollbar', `${ui.scroll.offsetHeight - ui.scroll.clientHeight}px`);
  view.insets = {
    over: ui.infoButton.getBoundingClientRect().bottom + 8,
    under: Math.max(0, ui.scroll.clientHeight - ui.controls.getBoundingClientRect().top + 8),
  };
}
// the zoom and the stop's panel stand under the ruler, wherever the roll has it
let rollTop = -1;
view.laid = () => {
  if (view.top === rollTop) return;
  rollTop = view.top;
  document.documentElement.style.setProperty('--roll-top', `${rollTop}px`);
};
new ResizeObserver(showInsets).observe(ui.controls);
window.addEventListener('resize', showInsets);
showInsets();

// whose the piano is, as the front page says it: the recordings' credit where there are any
ui.info.addEventListener(
  'beforetoggle',
  () => {
    fetch('piano/pianoteq/manifest.json')
      .then(async (response) => (response.ok ? parseManifest(await response.json()) : null))
      .then((manifest) => {
        if (manifest)
          ui.pianoCredit.textContent = `${manifest.credit}; Salamander Grand Piano by Alexander Holm (CC BY 3.0)`;
      })
      .catch(() => undefined);
  },
  { once: true },
);

/* ---------- playing ---------- */

let state: 'preparing' | 'playing' | 'stopped' = 'stopped';
/** The remark whose passage plays; null while the piece plays from the playhead, or nothing does. */
let bringing: Marked | null = null;
/** The remark whose rendering is being worked out, to be played once it is there. */
let pending: Marked | null = null;
/** Where the playhead rests, on the roll's clock. */
let at: Ms = 0;
/** Each asking for a rendering or a playing has a turn; only the latest counts. */
let turn = 0;
let unlocked = false;
let hovering: ReturnType<typeof setTimeout> | undefined;
/** Whether the pointer is on the slider: what is brought out stays while it is. */
let sliding = false;
/** While a remark is brought out: its rendering's clock on the roll's, for the playhead. */
let clock: { readonly dates: readonly Ticks[]; readonly ms: readonly Ms[] } | null = null;
let failed: string | null = null;

function showState(): void {
  const on = state !== 'stopped';
  ui.play.setAttribute('aria-label', on ? 'Pause' : 'Play');
  ui.iconPlay.toggleAttribute('hidden', on);
  ui.iconPause.toggleAttribute('hidden', !on);
  showStatus();
}

/** Whether anything was pointed at, chosen or played yet: until then the page says how to begin. */
let begun = false;
const TOUCH = window.matchMedia('(hover: none)');

/**
 * Beside the play button, a word of what goes on, as the front page has it there: that something
 * went wrong or is being worked out, that it is not the roll that sounds, and, to begin with, what
 * to do. What the marks on the roll are, the info card says.
 */
function showStatus(): void {
  begun ||= state !== 'stopped' || view.chosen !== null || view.pointed !== null || stop !== 0;
  if (failed) ui.status.textContent = failed;
  else if (bringing && state === 'preparing') ui.status.textContent = 'Preparing …';
  else if (state !== 'stopped' && !atIdeas())
    ui.status.textContent = 'The reconstruction plays, not the roll.';
  else if (!begun && described)
    ui.status.textContent = TOUCH.matches
      ? 'Tap an idea for its notes and to hear it.'
      : 'Point at an idea for its notes; click it to hear it.';
  else ui.status.textContent = '';
}

function emphasisOf(marked: Marked): Emphasis | undefined {
  const ids = described?.written.get(marked.remark.id)?.ids ?? [];
  return ids.length > 0 ? { ids, factor: broughtAs(marked).strength, attenuation: DAMPED } : undefined;
}

/**
 * The stretch of the score played for a remark, in ticks, `to` exclusive: its passage with what
 * it takes around it; of a remark about the whole piece, what is in view.
 */
function passageOf(marked: Marked, d: Described): { from: Ticks; to: Ticks } {
  if (marked.heard) return marked.heard;
  const { piece, laid } = d;
  const { from, to } = view.inView;
  const first = piece.dates.find((date) => laid.msAt(date) >= from) ?? 0;
  const last = piece.dates.findLast((date) => laid.msAt(date) <= to) ?? piece.end;
  return { from: first, to: piece.dates.find((date) => date > Math.max(first, last)) ?? piece.end };
}

interface Rendering {
  readonly marked: Marked;
  readonly shown: ReadonlyMap<string, Sounded>;
  readonly from: Ticks;
  readonly to: Ticks;
  readonly emphasis: Emphasis | undefined;
}

/**
 * A remark's passage as espressivo performs it with the remark's instructions brought out: where
 * its notes are drawn. An exaggerated tempo moves every onset, so the rendering has a clock of its
 * own; it is laid on the roll's where the passage's first chord stands.
 */
async function render(marked: Marked): Promise<Rendering | null> {
  const d = described;
  if (!d) return null;
  const { from, to } = passageOf(marked, d);
  const emphasis = emphasisOf(marked);
  const plain: Rendering = { marked, shown: new Map(), from, to, emphasis };
  if (!emphasis) return plain;
  // without the rendering (the worker that performs it cannot start, or does not answer) the
  // passage is played all the same, the notes where they are
  const performed = await Promise.race([
    player.notes(emphasis).catch(() => null),
    new Promise<null>((resolve) => setTimeout(resolve, NOTES_WAIT, null)),
  ]);
  if (!performed) return plain;
  const fresh = d.roll.notes.flatMap((note) => {
    const sounds = note.date >= from && note.date < to ? performed.get(note.id) : undefined;
    return sounds ? [{ note, sounds }] : [];
  });
  if (fresh.length === 0) return plain;
  const first = Math.min(...fresh.map(({ note }) => note.date));
  const opening = fresh.filter(({ note }) => note.date === first);
  const shift =
    Math.min(...opening.map(({ note }) => note.mpm.ms)) - Math.min(...opening.map(({ sounds }) => sounds.on));
  return {
    ...plain,
    shown: new Map(
      fresh.map(({ note, sounds }) => [
        note.id,
        { ms: sounds.on + shift, msEnd: sounds.off + shift, velocity: sounds.velocity },
      ]),
    ),
  };
}

/** Draw the notes where a rendering has them, and keep its clock for the playhead. */
function show(rendering: Rendering): void {
  const d = described;
  if (!d) return;
  if (rendering.shown.size === 0) {
    if (view.brought) view.bring(null, true);
    clock = null;
    return;
  }
  // the first note of each date, as far as time goes on from one to the next
  const struck = new Map<Ticks, Ms>();
  for (const note of d.roll.notes) {
    const sounds = rendering.shown.get(note.id);
    if (sounds) struck.set(note.date, Math.min(struck.get(note.date) ?? Infinity, sounds.ms));
  }
  const dates: Ticks[] = [];
  const ms: Ms[] = [];
  for (const [date, on] of [...struck].sort((a, b) => a[0] - b[0])) {
    if (ms.length > 0 && on <= ms[ms.length - 1]) continue;
    dates.push(date);
    ms.push(on);
  }
  clock = dates.length > 1 ? { dates, ms } : null;
  view.bring({ marked: rendering.marked, shown: rendering.shown }, true);
}

/** Where the player's place in the score is on the roll, as the notes are drawn now. */
function msNow(tick: Ticks): Ms {
  const local = bringing && bringing === view.chosen && atIdeas() ? own.headAt(tick) : null;
  if (local !== null) return local;
  // the piece from the line, where it is drawn at the level it is played at
  const levelled = bringing || lineLevel?.key !== lineKey ? null : lineLevel.level;
  if (levelled) return levelled.headAt(tick);
  return clock && bringing ? along(clock.dates, clock.ms, tick) : (described?.laid.msAt(tick) ?? 0);
}

/* ---------- the piece as it is played from the line ---------- */

/** The xml:ids of every instruction of the MPM that can be exaggerated, once it is read. */
let everything: readonly string[] = [];
/** What tells one playing from the line from another: its setting, how exaggerated, how loudly hummed over. */
const playedKey = ({ elaboration, factor, hum }: Played): string =>
  `${voiceElaboration(elaboration)}×${factor}~${hum ?? ''}`;
/** The emphasis that has every instruction exaggerated by a factor, nothing held back; none at ×1. */
const exaggerated = (factor: number): Emphasis | undefined =>
  factor > 1 && everything.length > 0 ? { ids: everything, factor, attenuation: 1 } : undefined;
/** How strongly the voice's line is drawn for the humming as loud as a gain, as for a setting of the front page's. */
const voicedOf = (hum: number): number => clamp(1.25 * Math.sqrt(hum), 0, 1);

/** The roll the levels are laid on, once it is there. */
let ground: Ground | null = null;
/** The levels of the piece exaggerated, by how much (`playedKey` without the humming), laid once their pictures have come. */
const exaggeratedLevels = new Map<string, Level>();
const EXAGGERATED_KEPT = 12;
const asked = new Set<string>();
/** The level the line goes by while the piece plays from it, and what it is of; null for the roll's own notes. */
let lineLevel: { readonly level: Level; readonly key: string } | null = null;

/**
 * What is drawn around the line of the piece as it is played from there: from the ideas on, the
 * player's picture of the piece as exaggerated as the fader has it, once that has come (until then
 * what was drawn before), its voice's line as strongly as it is hummed over; the roll's own notes
 * where it is played as Grünfeld plays it, and at the inner voice, which shows its voice alone.
 * With `ask` the picture is asked for (not at every movement of the thumb).
 */
function showPlayed(glide: boolean, ask = false): void {
  const what = view.stage.played;
  const emphasis = what.elaboration === PIECE ? exaggerated(what.factor) : undefined;
  if (!emphasis || !ground) {
    if (what.elaboration !== INNER) lineLevel = null;
    view.global(null, 0, glide);
    return;
  }
  const key = `${what.elaboration}×${what.factor}`;
  const level = exaggeratedLevels.get(key);
  if (level) {
    lineLevel = { level, key: playedKey(what) };
    view.global(level, voicedOf(what.hum ?? 0), glide, voicesOn(level, playedKey(what)));
    return;
  }
  if (!ask || asked.has(key)) return;
  asked.add(key);
  const on = ground;
  player
    .picture(what.elaboration, emphasis)
    .then((picture) => {
      exaggeratedLevels.set(key, layLevel(picture, on));
      for (const old of exaggeratedLevels.keys())
        if (exaggeratedLevels.size > EXAGGERATED_KEPT && old !== key) exaggeratedLevels.delete(old);
      showPlayed(false);
    })
    .catch((error: unknown) => {
      console.warn('What is played from the line could not be drawn.', error);
    })
    .finally(() => asked.delete(key));
}

/**
 * The piece as Grünfeld plays it, with the voice humming over it as it sounds, drawn for the whole
 * piece from its recording: moved to the notes of the piece as exaggerated as it is played (as an
 * idea's slider moves a passage heard to the level it now has), it is the voice drawn around the
 * line until the playing's own has come, wherever the fader is.
 */
const pieceLevel = new Pictures(player, [PIECE], () => {
  showPlayed(false);
});
let pieceVoice: PassageVoice | null = null;
let pieceSung: Sung | null = null;
let pieceGuess: Laid | null = null;
/** The voice of the piece as it is played from the line, as the workers render it, and what playing it is of. */
let liveVoice: { readonly voice: PassageVoice; readonly key: string } | null = null;
let liveSung: Sung | null = null;

/** Ask for the piece's voice, drawn whole. */
function askPieceVoice(): void {
  if (!described) return;
  void pieceLevel.want(0);
  player.voice({ from: 0, to: described.piece.end, elaboration: PIECE }, (voice) => {
    pieceVoice = voice;
    showPlayed(false);
  });
}

/**
 * The voices laid on the level the piece is played at from the line (what `key` names): its own as
 * it sounds, as far as that has come, and the piece's as Grünfeld plays it, moved to that level's
 * notes, a guess where the other has not come.
 */
function voicesOn(level: Level, key: string): Laid[] {
  const laid: Laid[] = [];
  if (liveVoice?.key === key) {
    if (liveSung?.voice !== liveVoice.voice || liveSung.level !== level)
      liveSung = new Sung(liveVoice.voice, level);
    laid.push(liveSung.own);
  }
  const whole = pieceLevel.laid(0, null);
  if (pieceVoice && whole) {
    if (pieceSung?.voice !== pieceVoice || pieceSung.level !== whole) pieceSung = new Sung(pieceVoice, whole);
    // the same guess as long as it is of the same voice on the same level
    if (pieceGuess?.sung !== pieceSung || pieceGuess.level !== level) pieceGuess = pieceSung.on(level, true);
    laid.push(pieceGuess);
  }
  return laid;
}

/* ---------- the inner voice ---------- */

/** The level of the inner voice, the melody sung over the accompaniment, and its voice as it sounds, drawn. */
const innerLevel = new Pictures(player, [INNER], () => {
  showInner();
});
let innerVoice: PassageVoice | null = null;
let innerSung: Sung | null = null;

/** The inner voice's picture, where the fader is on its way from it: the voice alone, as far as it is drawn. */
function showInner(ask = false): void {
  const there = view.stage.left.stop < IDEAS && view.stage.left.amount > 0.01;
  if (ask && there && described) {
    void innerLevel.want(0);
    player.voice({ from: 0, to: described.piece.end, elaboration: INNER }, (voice) => {
      innerVoice = voice;
      showInner();
    });
  }
  const level = innerLevel.laid(0, null);
  if (!level) return;
  if (innerVoice && (innerSung?.voice !== innerVoice || innerSung.level !== level))
    innerSung = new Sung(innerVoice, level);
  view.inner(level, innerSung ? [innerSung.own] : []);
  if (lineKey?.startsWith(`${voiceElaboration(INNER)}×`)) lineLevel = { level, key: lineKey };
}

/* ---------- a chosen idea's own slider ---------- */

/** The pictures of the slider's stretches, laid on the roll; one that has come is shown if it is the chosen idea's. */
const pictures = new Pictures(player, STRETCHES.map(elaborationOf), (_, glide) => {
  showOwn(glide);
});
const own = new Local(pictures, view);
/**
 * How a remark's passage is brought out: the chosen idea's as its slider has it, where the roll
 * shows the ideas; any other, and after the ideas, as written.
 */
const broughtAs = (marked: Marked | null): { readonly stretch: number; readonly strength: number } =>
  marked !== null && marked === view.chosen && atIdeas()
    ? settingAt(position)
    : { stretch: WRITTEN, strength: WRITTEN_STRENGTH };

/** The chosen idea's passage as it is to be drawn now: as its slider's stretch has it, the idea brought out in it. */
function showOwn(glide: boolean): void {
  const marked = atIdeas() ? view.chosen : null;
  const emphasis = marked ? emphasisOf(marked) : undefined;
  own.show(marked && { marked, ...(emphasis && { emphasis }) }, settingAt(position).stretch, glide);
}

/** What the piece is played as from the line, in short and for assistive technology; null where the ideas have given way. */
function heardAt(stage: Stage): { readonly short: string; readonly words: string } | null {
  if (stage.left.stop >= IDEAS && stage.words < 0.5) return null;
  const { elaboration, factor, hum } = stage.played;
  if (elaboration === INNER) return { short: 'melody and accompaniment', words: HEARD_WORDS.accompaniment };
  if (factor <= 1) return { short: 'piece', words: 'the piece as Grünfeld plays it' };
  const times = `×${factor.toFixed(2)}`;
  return hum
    ? { short: `piece ${times}, hummed`, words: `the piece exaggerated ${times}, hummed over` }
    : { short: `piece ${times}`, words: `the piece exaggerated ${times}` };
}

/** Over the fader, where the inner voice and the ideas are, what the piece is played as from the line. */
function showHeard(stage: Stage): void {
  const said = heardAt(stage);
  ui.heard.value = said?.short ?? '';
  ui.heard.hidden = !said;
}

/** How long the thumb rests at another setting before the piece goes on at it, as on the front page. */
const RESTING: Ms = 300;
let resting: ReturnType<typeof setTimeout> | undefined;

/** The fader is at a place, on a branch: the roll shows what it has there. */
function moved(place: number, branch: number): void {
  clearTimeout(resting);
  const stage = stageAt(place, branch);
  view.stage = stage;
  // what a stop shows is made or asked for once the fader is on its way there
  beneath.want(STOPS[stage.left.stop].shows);
  if (place > stage.left.stop) beneath.want(STOPS[stage.right.stop].shows);
  showBranch(branch);
  showHeard(stage);
  showPlayed(true);
  showInner();
  // an idea's slider follows the fader again once that moves
  apart = false;
  // the words are going: nothing of them is pointed at any more, and no idea is chosen. The stops
  // after the ideas are of other things than the ideas: what is followed through them is a note
  if (stage.words < 0.5) {
    if (view.pointed) {
      settle(null);
      point(null);
    }
    if (view.chosen) choose(null);
  }
}

/**
 * The fader has come to rest: what plays is played as it is there. The piece playing from the
 * line goes on from where the line is at the setting the fader has come to, if that is another,
 * once the thumb has rested there a moment (the keys move it by steps).
 */
function settled(next: number): void {
  const fromLine = (): boolean => state !== 'stopped' && !bringing;
  // rested on, what is played there is asked for, and the piece goes on as it; a chosen idea's
  // slider follows, and its passage is played again as it then has it
  resting = setTimeout(() => {
    showPlayed(true, true);
    showInner(true);
    if (fromLine() && lineKey !== playedKey(view.stage.played)) void playOn(view.playheadMs);
    const marked = view.chosen;
    if (marked && !apart && Math.abs(position - mirrored()) > 1e-6) {
      slideTo(mirrored());
      slid();
    }
  }, RESTING);
  if (next === stop) return;
  stop = next;
  noted = null;
  showOwn(false);
  history.replaceState(
    null,
    '',
    next === IDEAS ? location.pathname + location.search : `#${STOPS[next].key}`,
  );
  const marked = view.chosen;
  if (marked && unlocked) void bring(marked);
  else if (fromLine()) void playOn(view.playheadMs);
  else if (state !== 'stopped') rest();
  showFocus();
  showState();
}

const track = new Track(
  ui.fader,
  STOPS,
  placesOf(STOPS),
  {
    onMove: moved,
    onSettle: settled,
    // where the inner voice and the ideas are, the place is also what the piece is played as
    say: (at, branch): string | null => {
      const said = heardAt(stageAt(at, branch));
      return said && `${STOPS[nearest(at, branch)].label}, ${said.words}`;
    },
  },
  TURNS,
);
showHeard(view.stage);

// the branch, for those who do not see the track or cannot drag on it
const showBranch = branchChoice(ui.branches, STOPS, (branch) => {
  if (track.at > FORK) track.toBranch(branch);
  else track.go(endOf(branch));
});
showBranch(0);
// the page opens at the ideas
track.go(IDEAS, false);

/** What a playing tells the page, as long as it is the latest: where it is, and when it is over. */
function listeners(mine: number, over: () => void): PassageListeners {
  return {
    onTick: (tick) => {
      if (mine === turn) view.playhead(msNow(tick), true);
    },
    onState: (next) => {
      if (mine !== turn) return;
      state = next;
      if (next === 'stopped') over();
      showState();
    },
  };
}

async function start(
  mine: number,
  request: Parameters<PassagePlayer['play']>[0],
  heard: PassageListeners,
  more: PassageListeners = {},
): Promise<void> {
  failed = null;
  try {
    await player.play(request, { ...heard, ...more });
  } catch {
    if (mine !== turn) return;
    state = 'stopped';
    bringing = null;
    failed = 'The roll could not be heard here.';
    view.playhead(at, false);
    showState();
  }
}

/** Show a remark brought out and play its passage. */
async function bring(marked: Marked, stillWanted: () => boolean = () => true): Promise<void> {
  halt();
  const mine = turn;
  pending = marked;
  const rendering = await render(marked);
  if (mine !== turn) return;
  pending = null;
  if (!rendering || !stillWanted()) return;
  show(rendering);
  bringing = marked;
  state = 'preparing';
  showState();
  showFocus();
  const { from, to, emphasis } = rendering;
  // where the roll shows the voice of the passage, it is told of the voice as it sounds (level-voice.ts)
  const voiced: PassageListeners =
    broughtAs(marked).stretch === WRITTEN ? {} : { onVoice: own.sung.bind(own) };
  await start(
    mine,
    {
      from,
      to,
      elaboration: elaborationOf(STRETCHES[broughtAs(marked).stretch]),
      ...(emphasis && { emphasis }),
    },
    listeners(mine, () => {
      // the passage is over: the line goes back to where it rests, and the roll to the passage,
      // if it has scrolled on with the line
      bringing = null;
      view.playhead(at, false);
      if (view.chosen === marked) view.reveal(marked);
      if (!kept()) rest();
    }),
    voiced,
  );
}

/**
 * Whether what is brought out, or about to be, is to stay: the slider is in hand, or its remark is
 * chosen or pointed at.
 */
function kept(): boolean {
  const remark = pending ?? bringing ?? view.brought;
  return sliding || (remark !== null && (remark === view.chosen || remark === view.pointed));
}

/** Stop what plays, whoever asked for it; the line goes back to where it rests. */
function halt(): void {
  // what is still being worked out is not played after all
  turn += 1;
  if (state !== 'stopped') player.stop();
  state = 'stopped';
  bringing = null;
  pending = null;
  view.follow(false);
  view.playhead(at, false);
}

/** Put the notes back where the MPM has them, and stop what was brought out. */
function rest(): void {
  // the piece playing from the line is no remark's: it goes on
  if (bringing || state === 'stopped') halt();
  if (view.brought) view.bring(null, true);
  clock = null;
  showState();
  showFocus();
}

/** Play the piece from the line, to its end, at the setting of the fader's place. */
async function playOn(from: Ms = at): Promise<void> {
  const d = described;
  if (!d) return;
  halt();
  const played = view.stage.played;
  const key = playedKey(played);
  lineKey = key;
  const emphasis = played.elaboration === PIECE ? exaggerated(played.factor) : undefined;
  // what it is played as is drawn around the line, once its picture has come
  showPlayed(false, true);
  showInner(true);
  if (view.brought) view.bring(null, true);
  clock = null;
  const mine = turn;
  // from the line where it is in view, else from the left edge of what is
  const seen = from >= view.inView.from && from < view.inView.to;
  const begin = seen ? from : Math.max(0, view.inView.from);
  const first = d.laid.dateAt(begin < d.roll.total - 200 ? begin : 0);
  state = 'preparing';
  // no remark's notes are in sight for it: those around the line are, as it goes
  view.playhead(begin, false);
  view.follow(true);
  showState();
  await start(
    mine,
    {
      from: Math.max(0, first),
      to: d.piece.end,
      elaboration: played.elaboration,
      emphasis,
      hum: played.hum ?? undefined,
    },
    listeners(mine, () => {
      // at its end the line goes back to the beginning
      at = 0;
      view.follow(false);
      view.playhead(at, false);
    }),
    // the piece exaggerated is rendered as it plays: its voice is drawn around the line as it
    // comes (a recording's would only be drawn again, and stop the voices drawn whole)
    emphasis
      ? {
          onVoice: (voice) => {
            liveVoice = { voice, key };
            showPlayed(false);
          },
        }
      : {},
  );
}

function toggle(): void {
  if (!described) return;
  if (state !== 'stopped') {
    // stopped by hand, the piece's line stays where it has come to; a passage's goes back
    if (!bringing) at = view.playheadMs;
    halt();
    if (view.brought && !kept()) rest();
    showState();
    return;
  }
  const marked = view.chosen;
  if (marked) void bring(marked);
  else void playOn();
}

/** The pointer came to rest on a remark, or left it. */
function hover(marked: Marked | null): void {
  clearTimeout(hovering);
  const free = unlocked && (state === 'stopped' || bringing !== null);
  if (marked && free && marked !== bringing)
    hovering = setTimeout(() => {
      // clicked meanwhile, it plays already
      if (marked !== bringing && marked !== pending) void bring(marked, () => view.pointed === marked);
    }, DWELL);
  else if (!marked)
    hovering = setTimeout(() => {
      if (!kept()) rest();
    }, LINGER);
}

/** Choose a remark and play its passage, or with null let go of the one chosen. */
function choose(marked: Marked | null): void {
  const before = view.chosen;
  noted = null;
  view.choose(marked);
  // its notes stand out from the rest, at a level
  view.stand(marked ? standingTo(marked) : null);
  // an idea's slider starts as the fader has it: as strongly as everything is exaggerated there
  if (marked !== before) {
    position = mirrored();
    apart = false;
    showStrength();
  }
  if (marked) own.prepare();
  showOwn(true);
  showFocus();
  if (marked) {
    view.reveal(marked);
    if (unlocked) void bring(marked);
    else showState();
  } else if (before && (view.brought === before || bringing === before || pending === before)) rest();
}

/**
 * The slider moved: the notes go to where the rendering now has them. One rendering is worked out
 * at a time, each for where the slider is when the one before has come, and each is shown as it
 * comes: the roll follows the slider as fast as that goes, and never shows an older one after a
 * newer. Between two the notes stay where the last has them.
 */
let moves = 0;
let strengthening = false;
async function strengthen(): Promise<void> {
  moves += 1;
  if (strengthening) return;
  strengthening = true;
  for (let seen = -1; seen !== moves;) {
    seen = moves;
    const marked = view.chosen ?? view.brought;
    if (!marked) break;
    // what plays is of the slider's last place: it stops, and plays again once the slider is let go
    halt();
    const mine = turn;
    showOwn(true);
    const rendering = await render(marked);
    if (rendering && mine === turn) show(rendering);
  }
  strengthening = false;
  showState();
}

/* ---------- the pointer ---------- */

const local = (event: MouseEvent): { x: number; y: number } => {
  const box = ui.roll.getBoundingClientRect();
  return { x: event.clientX - box.left, y: event.clientY - box.top };
};

/** A note beside the pointer, with what is said of it there. */
function showTip(note: RollNote, lines: readonly (readonly [string, string])[], x: number, y: number): void {
  if (described) putTip(ui.tip, view, headOf(note, described.piece.bars), lines, x, y);
}

let pressed: { x: number; y: number } | null = null;
ui.roll.addEventListener('pointerdown', (event) => {
  if (event.button > 0) return;
  pressed = local(event);
  ui.tip.hidden = true;
});
ui.roll.addEventListener('pointerup', (event) => {
  const down = pressed;
  pressed = null;
  if (!down || !described) return;
  const { x, y } = local(event);
  // a touch that moved was scrolling the roll
  if (Math.hypot(x - down.x, y - down.y) >= 8) return;
  const hit = view.hit(x, y);
  settle(null);
  /** The line is left where the click was, and what plays from it goes on from there. */
  const leaveLine = (): void => {
    at = clamp(view.msOf(x), 0, described?.roll.total ?? 0);
    if (state !== 'stopped' && !bringing) void playOn(at);
    else view.playhead(at, false);
  };
  if (x < view.gutter) return;
  // after the ideas there is no idea to choose: a click leaves the line there
  if (!wordsShown()) {
    leaveLine();
    return;
  }
  const marked = hit.direct ?? hit.held;
  // a click takes the pointer along, also to words it had only crossed
  if (marked && event.pointerType !== 'touch') point(marked);
  if (marked) choose(marked);
  else if (hit.above) leaveLine();
  else if (view.chosen) choose(null);
  else leaveLine();
});
ui.roll.addEventListener('pointercancel', () => {
  pressed = null;
});
/** Point at a remark; one newly pointed at is in focus, and plays once dwelt on. */
function point(marked: Marked | null): void {
  const before = view.pointed;
  view.point(marked);
  if (marked === before) return;
  hover(marked);
  showFocus();
}

/** The words the pointer is on inside another remark's passage, where it came to them, and what waits for it to rest. */
let crossing: {
  readonly on: Marked;
  readonly x: number;
  readonly y: number;
  readonly timer: ReturnType<typeof setTimeout>;
} | null = null;
/** The pointer is on such words at a place (or with null on none): rested on, they take it. */
function settle(on: Marked | null, x = 0, y = 0): void {
  if (crossing?.on === on && Math.hypot(x - crossing.x, y - crossing.y) < STILL) return;
  clearTimeout(crossing?.timer);
  crossing = on && {
    on,
    x,
    y,
    timer: setTimeout(() => {
      crossing = null;
      point(on);
    }, REST),
  };
}

/** Whether the words of the remarks are there to be pointed at: at the ideas, and a little way from them. */
const wordsShown = (): boolean => view.stage.words >= 0.5;

ui.roll.addEventListener('pointermove', (event) => {
  if (event.pointerType === 'touch') return;
  const { x, y } = local(event);
  const { direct, held, note, thing } = view.hit(x, y);
  if (!wordsShown()) {
    const d = described;
    ui.roll.style.cursor = 'default';
    // after the ideas what is pointed at is spoken of, here and in the focus line: a note, or
    // what else is drawn there (a grace note, a note no take plays, a hole of the paper)
    const on = note ?? thing;
    const said = on ? beneath.said(stop, on) : null;
    if (d && on && said) {
      const head = note ? headOf(note, d.piece.bars) : { name: said.said, at: said.at ?? '' };
      // a hole of the paper is spoken of in the stop's panel alone: nothing lies over the photograph
      if (!note && thing?.kind === 'hole') ui.tip.hidden = true;
      else putTip(ui.tip, view, head, said.tip, x, y);
      if (noted?.id !== on.id) {
        noted = on;
        showFocus();
      }
    } else ui.tip.hidden = true;
    return;
  }
  // the pointer stays with a lit remark over its passage: another's words there are only crossed
  const crossed = direct && held && direct !== held && direct !== view.pointed ? direct : null;
  const marked = crossed ? held : (direct ?? held);
  settle(crossed, x, y);
  // words lie over the notes: on its own words, a remark's notes are not pointed at
  const under = direct && !crossed ? null : note;
  point(marked);
  ui.roll.style.cursor = (direct ?? marked) ? 'pointer' : 'default';
  if (under) showTip(under, rendered(under), x, y);
  else ui.tip.hidden = true;
});

ui.roll.addEventListener('pointerleave', () => {
  ui.tip.hidden = true;
  settle(null);
  point(null);
});
ui.scroll.addEventListener('scroll', () => {
  ui.tip.hidden = true;
});
ui.roll.addEventListener(
  'wheel',
  (event) => {
    if (!(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    // a wheel turns in small steps of its own: each is taken at once
    view.zoom(event.deltaY < 0 ? 1.15 : 1 / 1.15, local(event).x, false);
  },
  { passive: false },
);

/* ---------- the controls ---------- */

/** The slider as it stands: its place, the strength there, and which of its stretches it is in. */
function showStrength(): void {
  const { stretch, strength } = settingAt(position);
  ui.bring.value = String(position);
  ui.bring.setAttribute('aria-valuetext', `${STRETCHES[stretch].name}, × ${strength.toFixed(2)}`);
  ui.bringValue.value = `× ${strength.toFixed(2)}`;
  setFill(ui.bring, position);
  [...ui.bringNames.children].forEach((name, index) => {
    name.classList.toggle('now', index === stretch);
  });
}
// the slider's stretches by their names, each as wide as it is on the slider
ui.bringNames.replaceChildren(
  ...STRETCHES.map(({ name, to }, index) => {
    const part = document.createElement('span');
    part.textContent = name;
    part.style.flexGrow = String(to - (index === 0 ? 0 : STRETCHES[index - 1].to));
    return part;
  }),
);
/** The slider is at a place, anywhere along it: the strength and the roll follow it there. */
function slideTo(to: number): void {
  position = clamp(to, 0, 1);
  showStrength();
  void strengthen();
}
/** Let go of, the slider's idea is played as it now stands: not at every movement. */
function slid(): void {
  const marked = view.chosen ?? view.brought;
  if (marked && unlocked) void bring(marked);
}
ui.bring.addEventListener('input', () => {
  apart = true;
  slideTo(Number(ui.bring.value));
});
ui.bring.addEventListener('change', slid);
// with the keys it moves finely, by a larger step with Shift or the page keys, and to its ends
const KEYS: Readonly<Record<string, number>> = {
  ArrowRight: FINE,
  ArrowUp: FINE,
  ArrowLeft: -FINE,
  ArrowDown: -FINE,
  PageUp: COARSE,
  PageDown: -COARSE,
  Home: -1,
  End: 1,
};
ui.bring.addEventListener('keydown', (event) => {
  if (!(event.key in KEYS) || event.metaKey || event.ctrlKey || event.altKey) return;
  event.preventDefault();
  apart = true;
  const by = KEYS[event.key];
  slideTo(position + (event.shiftKey && Math.abs(by) === FINE ? Math.sign(by) * COARSE : by));
});
ui.bring.addEventListener('keyup', (event) => {
  if (event.key in KEYS) slid();
});
ui.bringRow.addEventListener('pointerenter', () => {
  sliding = true;
});
const letGo = (): void => {
  sliding = false;
  if (!kept() && !bringing) rest();
};
ui.bringRow.addEventListener('pointerleave', letGo);
ui.bring.addEventListener('blur', letGo);

ui.play.addEventListener('click', toggle);
ui.zoomIn.addEventListener('click', () => {
  view.zoom(1.3);
});
ui.zoomOut.addEventListener('click', () => {
  view.zoom(1 / 1.3);
});
ui.fit.addEventListener('click', () => {
  view.fit();
});

// sound can only be opened from a gesture; after the first one a remark plays when pointed at
for (const gesture of ['pointerdown', 'keydown'] as const)
  document.addEventListener(
    gesture,
    () => {
      unlocked = true;
      try {
        player.unlock();
      } catch (error) {
        // no sound to be had here: the roll is read all the same, and a passage says so when asked for
        console.warn('The sound could not be opened.', error);
      }
    },
    { once: true, capture: true },
  );

/** The remarks that are there at this zoom, in the order of the score, for going from one to the next. */
const inOrder = (): Marked[] =>
  (described?.marked ?? [])
    .filter((marked) => view.readable(marked))
    .sort((a, b) => a.remark.about.from - b.remark.about.from || a.remark.about.to - b.remark.about.to);

document.addEventListener('keydown', (event) => {
  const target = event.target;
  if (!described || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === 'Escape') {
    // a card that is open takes it: it closes
    if (document.querySelector(':popover-open')) return;
    // first the note that is spoken of, then the idea
    if (noted) {
      noted = null;
      showFocus();
    } else if (view.chosen) choose(null);
    return;
  }
  if (target instanceof HTMLInputElement) return;
  if (event.key === ' ' && !(target instanceof HTMLButtonElement) && !(target instanceof HTMLAnchorElement)) {
    event.preventDefault();
    toggle();
    return;
  }
  // the fader has the arrow keys for itself; with the roll they go from idea to idea, where the
  // ideas are
  if (target !== ui.fader && wordsShown() && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
    const order = inOrder();
    if (order.length === 0) return;
    event.preventDefault();
    const index = view.chosen ? order.indexOf(view.chosen) : -1;
    const next =
      event.key === 'ArrowRight'
        ? order[Math.min(order.length - 1, index + 1)]
        : order[Math.max(0, index < 0 ? 0 : index - 1)];
    choose(next);
  }
});

/* ---------- loading ---------- */

async function load(): Promise<void> {
  const get = async (path: string): Promise<string> => {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return response.text();
  };
  const [msm, mei, mpm, workJson] = await Promise.all([
    get('../mpm/score.msm'),
    get('../mpm/transcription.mei'),
    get('../mpm/performance.mpm'),
    get('../mpm/work.json'),
  ]);
  const work = JSON.parse(workJson) as unknown;
  // the remarks are the work file's; until it has any, those carried over from the segments
  const hasRemarks = /"name"\s*:\s*"Describe"/.test(workJson);
  const remarks = hasRemarks ? null : (JSON.parse(await get('../described/remarks.json')) as unknown);
  described = assemble({ msm, mei, mpm, work, remarks });
  beneath.given(described, { msm, mei, work });
  performable({ msm, mpm });

  const parsed = new DOMParser().parseFromString(mpm, 'application/xml');
  const elements = mpmElements(parsed);
  // each call by itself: read together, of the calls of which one holds at a time only that one is kept
  const calls = (work as { provenance?: unknown }).provenance;
  instructions = new Map(
    (Array.isArray(calls) ? (calls as unknown[]) : [])
      .flatMap((call) => readInstructions({ provenance: [call] }, (id) => elements.get(id)))
      .map((instruction) => [instruction.id, instruction]),
  );

  // the reconstruction's own title, from the MPM: the card's and the tab's, as on the front page
  void showMpmTitle(ui.infoTitle, Promise.resolve(parsed));
  view.set(described.roll, described.marked);
  ground = {
    msAt: described.laid.msAt,
    notes: described.roll.notes,
    signature: described.roll.signature,
  };
  pictures.ground = ground;
  innerLevel.ground = ground;
  pieceLevel.ground = ground;
  everything = exaggerable(elementNames(mpm));
  showPlayed(false, true);
  showInner(true);
  askPieceVoice();
  ui.loading.hidden = true;
  ui.play.disabled = false;
  showInsets();
  showStrength();
  goToHash(false);
  showFocus();
  showState();
}

/** Go to the stop the page's address names, if it names one. */
function goToHash(glide: boolean): void {
  const named = STOPS.findIndex(({ key }) => key === decodeURIComponent(location.hash.slice(1)));
  if (named >= 0 && named !== track.stop) track.go(named, glide);
}
window.addEventListener('hashchange', () => {
  goToHash(true);
});

showStrength();
load().catch((error: unknown) => {
  console.error(error);
  ui.loading.hidden = false;
  ui.loading.textContent = 'The roll could not be loaded. Reload the page to try again.';
});

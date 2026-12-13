// The roll, the site's front page: the reconstruction's ideas on the roll, to be read and heard,
// and a fader from the inner voice by the ideas to what the reconstruction rests on. This module
// wires the page together: the roll (roll.ts), what plays (transport.ts), what is drawn for the
// line (line-levels.ts) and for the chosen idea (local.ts), a correction heard (audition.ts), the
// panels (panels.ts), the pointer and the keys (input.ts), the fader (fader.ts, track.ts) and the
// loading. It starts once the work file is read (start.ts).
import { element } from '../shared/dom.ts';
import type { Emphasis } from '../shared/emphasis.ts';
import { fetchedText } from '../shared/files.ts';
import { readInstructions, type Instruction } from '../shared/instructions.ts';
import { mpmElements, mpmTitle } from '../shared/mpm.ts';
import { parseManifest } from '../shared/recordings.ts';
import type { Ms } from '../shared/units.ts';
import { assemble, type Described } from './assemble.ts';
import { Audition, versionsOf } from './audition.ts';
import { hearing } from './base-said.ts';
import {
  IDEAS,
  INNER,
  changedAt,
  LAST,
  nearest,
  placesOf,
  stageAt,
  stopNamed,
  STOPS,
  TURNS,
  WORDS_SHOWN,
  type Stage,
} from './fader.ts';
import { wantMusicFont } from './glyphs.ts';
import { RollInput } from './input.ts';
import { standingTo, voicedOf, type Ground } from './levels.ts';
import { LineLevels } from './line-levels.ts';
import { heldBack, Local, SIXTEENTHS } from './local.ts';
import { Panels } from './panels.ts';
import { createPassagePlayer, type PassagePlayer } from './passage.ts';
import { Pictures } from './pictures.ts';
import { RollView } from './roll.ts';
import { remarkSaid, type Said } from './said.ts';
import { silentPlayer } from './sound.ts';
import { Track } from './track.ts';
import { Transport } from './transport.ts';
import type { Marked } from './types.ts';
import { Under, type Pointed } from './under.ts';
import { work as workFile } from './work.ts';

/** How long the fader's thumb rests at a place before what plays goes on as it has it there. */
const RESTING: Ms = 300;
/** How far a zoom button zooms. */
const ZOOM = 1.3;
/** The room the roll keeps between what it draws and what lies over it, in pixels. */
const INSET = 8;

const ui = {
  roll: element('roll', HTMLCanvasElement),
  scroll: element('scroll', HTMLElement),
  spacer: element('spacer', HTMLElement),
  tip: element('tip', HTMLElement),
  loading: element('loading', HTMLElement),
  line: element('line', HTMLElement),
  said: element('said', HTMLElement),
  calls: element('calls', HTMLElement),
  caption: element('caption', HTMLElement),
  noteSaid: element('note-said', HTMLElement),
  where: element('where', HTMLElement),
  noteCalls: element('note-calls', HTMLElement),
  controls: element('controls', HTMLElement),
  fader: element('fader', SVGSVGElement),
  play: element('play', HTMLButtonElement),
  iconPlay: element('icon-play', SVGSVGElement),
  iconPause: element('icon-pause', SVGSVGElement),
  status: element('status', HTMLElement),
  zoomIn: element('zoom-in', HTMLButtonElement),
  zoomOut: element('zoom-out', HTMLButtonElement),
  fit: element('fit', HTMLButtonElement),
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
/** Hands the score and the MPM to the player without sound once they are loaded. */
let performable: (texts: { msm: string; mpm: string }) => void = () => undefined;
// with `?silent` nothing sounds and no worker is started (sound.ts)
const player: PassagePlayer = new URLSearchParams(location.search).has('silent')
  ? silentPlayer(
      new Promise((resolve) => {
        performable = resolve;
      }),
    )
  : createPassagePlayer();

/** The instructions the work file's calls wrote, by call id. */
let instructions = new Map<string, Instruction>();
/** The stop the fader is nearest: at first the last, the earliest version. */
let stop = LAST;
/** What was pointed at last past the ideas: the stop's panel speaks of it. */
let noted: Pointed | null = null;
const atIdeas = (): boolean => STOPS[stop].shows.the === 'ideas';

const beneath = new Under(
  view,
  () => {
    showFocus();
  },
  (call) => instructions.get(call)?.label,
);

const panels = new Panels(
  { panel: ui.line, said: ui.said, calls: ui.calls },
  { panel: ui.caption, said: ui.noteSaid, where: ui.where, calls: ui.noteCalls },
  view,
);
const lines = new LineLevels(player, view);
/** The picture of the piece in sixteenths: the chosen idea's passage is shown at it. */
const pictures = new Pictures(player, SIXTEENTHS, (glide) => {
  showOwn(glide);
});
const own = new Local(pictures, view);
const transport = new Transport({
  view,
  player,
  own,
  lines,
  described: () => described,
  emphasisOf,
  atIdeas,
  changed: showState,
});

// a correction pointed at is heard on the sampled grand, while nothing else plays
const audition = new Audition({
  sampled: () => player.sampled(),
  versions: (call) => {
    const struck = beneath.heard(call);
    return described && struck && struck.length > 0 ? versionsOf(struck, described.roll.presses) : null;
  },
  free: () => transport.unlocked && transport.state === 'stopped',
  changed: () => {
    view.heard = audition.heard;
    input.retell();
    showFocus();
  },
});

/**
 * How an idea's passage is brought out, by contrast: what the instructions the idea wrote govern as
 * exaggerated as the fader has the piece played, everything else held back the more the further that
 * is, to nothing at ×1.9 (`heldBack`); with no instructions written, everything as exaggerated. Where
 * nothing is exaggerated, nothing is brought out.
 */
function emphasisOf(marked: Marked): Emphasis | undefined {
  const ids = described?.written.get(marked.remark.id)?.ids ?? [];
  const base = view.stage.played.factor;
  if (base <= 1) return undefined;
  return { ids, attenuation: heldBack(base), base };
}

/** The chosen idea's passage as it is to be drawn now, at the ideas. */
function showOwn(glide: boolean): void {
  const marked = atIdeas() ? view.chosen : null;
  const emphasis = marked ? emphasisOf(marked) : undefined;
  own.show(marked && { marked, ...(emphasis && { emphasis }) }, voicedOf(view.stage.played.hum ?? 0), glide);
}

/* ---------- what is said ---------- */

function showState(): void {
  const on = transport.state !== 'stopped';
  if (on) audition.stop();
  ui.play.setAttribute('aria-label', on ? 'Pause' : 'Play');
  ui.iconPlay.toggleAttribute('hidden', on);
  ui.iconPause.toggleAttribute('hidden', !on);
  showStatus();
}

/** Beside the play button: what went wrong, or that a passage is being prepared. */
function showStatus(): void {
  const { state, bringing, failed } = transport;
  if (failed) ui.status.textContent = failed;
  else if (bringing && state === 'preparing') ui.status.textContent = 'Preparing …';
  else ui.status.textContent = '';
}

/**
 * What is said past the ideas of what is pointed at there, or of the stop; while a version of a
 * shift's stretch is heard, of the shift or a note in it, which.
 */
function saidOf(on: Pointed | null): Said | null {
  const said = beneath.said(stop, on);
  const { heard } = audition;
  return said && heard && on && beneath.shiftOf(stop, on) === heard.call
    ? hearing(said, heard.version)
    : said;
}

/** The panels: of the chosen idea, and of the stop or of what is pointed at there. */
function showFocus(): void {
  const marked = described ? view.chosen : null;
  panels.showIdea(marked && described ? remarkSaid(marked, described.piece.bars, instructions) : null);
  // the note last pointed at is spoken of until another is, or the fader goes on
  panels.showStop((noted ? saidOf(noted) : null) ?? saidOf(null));
  // the hole of a version that the panel speaks of stays outlined, the hull of a shift or of a
  // version's change emphasized
  view.pointAtVersions(
    noted && 'kind' in noted && noted.kind === 'hole' ? noted.id : null,
    beneath.changeOf(stop, noted),
  );
  view.shift = beneath.shiftOf(stop, noted);
  showStatus();
}

/* ---------- the layout ---------- */

/**
 * The roll fills the window: it is told how much the info button at the top and the controls at
 * the bottom take, and keeps what it draws clear of them. The controls stand over its scrollbar.
 */
function showInsets(): void {
  const root = document.documentElement;
  root.style.setProperty('--scrollbar', `${ui.scroll.offsetHeight - ui.scroll.clientHeight}px`);
  view.insets = {
    over: ui.infoButton.getBoundingClientRect().bottom + INSET,
    under: Math.max(0, ui.scroll.clientHeight - ui.controls.getBoundingClientRect().top + INSET),
  };
}
// the zoom and the stop's panel stand under the ruler, wherever the roll has it
let rollTop = -1;
view.laid = () => {
  if (view.top === rollTop) return;
  rollTop = view.top;
  document.documentElement.style.setProperty('--roll-top', `${rollTop}px`);
  showOver();
};
new ResizeObserver(showInsets).observe(ui.controls);
window.addEventListener('resize', showInsets);
showInsets();

/** What lies over the roll at its top, the stop's panel and the zoom: the roll's captions keep clear of it. */
function showOver(): void {
  const canvas = ui.roll.getBoundingClientRect();
  view.over = [ui.caption, ui.zoomIn.parentElement ?? ui.zoomIn].flatMap((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return width > 0 && height > 0
      ? [
          {
            x: Math.round(left - canvas.left),
            y: Math.round(top - canvas.top),
            w: Math.round(width),
            h: Math.round(height),
          },
        ]
      : [];
  });
}
const overRoll = new ResizeObserver(showOver);
overRoll.observe(ui.caption);
overRoll.observe(ui.zoomIn.parentElement ?? ui.zoomIn);
window.addEventListener('resize', showOver);

// the piano's credit: the Pianoteq recordings' where there are any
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

/* ---------- ideas and the pointer ---------- */

/** Choose an idea and play its passage, or with null let go of the one chosen. */
function choose(marked: Marked | null): void {
  const before = view.chosen;
  noted = null;
  view.choose(marked);
  view.stand(marked ? standingTo(marked) : null);
  if (marked) own.prepare();
  showOwn(true);
  showFocus();
  if (marked) {
    view.reveal(marked);
    if (transport.unlocked) void transport.bring(marked);
    else showState();
  } else if (before && transport.holds(before)) transport.rest();
}

/** Point at an idea; one newly pointed at plays once dwelt on. */
function point(marked: Marked | null): void {
  const before = view.pointed;
  view.point(marked);
  if (marked === before) return;
  transport.hover(marked);
  showFocus();
}

const input = new RollInput(ui, view, {
  described: () => described,
  choose,
  point,
  leaveLine: (ms) => {
    transport.leaveLine(ms);
  },
  said: saidOf,
  note: (on) => {
    if (noted?.id === on.id) return;
    noted = on;
    showFocus();
  },
  over: (on) => {
    audition.want(on && beneath.shiftOf(stop, on));
  },
  tapped: (on) => beneath.shiftOf(stop, on) !== null || beneath.changeOf(stop, on) !== null,
  escape: () => {
    // first the note spoken of, then the idea
    if (noted) {
      noted = null;
      audition.stop();
      showFocus();
    } else if (view.chosen) choose(null);
  },
  toggle: () => {
    transport.toggle();
  },
});

ui.play.addEventListener('click', () => {
  transport.toggle();
});
ui.zoomIn.addEventListener('click', () => {
  view.zoom(ZOOM);
});
ui.zoomOut.addEventListener('click', () => {
  view.zoom(1 / ZOOM);
});
ui.fit.addEventListener('click', () => {
  view.fit();
});

// sound can only be opened from a gesture; after the first one an idea plays when pointed at
for (const gesture of ['pointerdown', 'keydown'] as const)
  document.addEventListener(
    gesture,
    () => {
      transport.unlock();
    },
    { once: true, capture: true },
  );

/* ---------- the fader ---------- */

/**
 * What the piece is played as from the line, in short and in words; null where the ideas have given
 * way. The piece, which is played unless it is the inner voice, goes without saying in short: there
 * it is only how much it is exaggerated.
 */
function heardAt(stage: Stage): { readonly short: string; readonly words: string } | null {
  if (stage.left.stop >= IDEAS && stage.words < WORDS_SHOWN) return null;
  const { elaboration, factor, hum } = stage.played;
  if (elaboration === INNER)
    return { short: 'melody and accompaniment', words: 'the accompaniment, the melody sung over it' };
  const short = `${factor.toFixed(2)}×`;
  if (factor <= 1) return { short, words: 'the piece as Grünfeld plays it' };
  const times = `×${factor.toFixed(2)}`;
  return {
    short,
    words: hum ? `the piece exaggerated ${times}, hummed over` : `the piece exaggerated ${times}`,
  };
}

/**
 * Under the fader's thumb, what the piece is played as from the line, as long as the ideas have not
 * given way; after that the stop it is nearest, a correction, the base text or the emulation. The
 * versions are named by their groups, each its own.
 */
function showNote(stage: Stage): void {
  const { shows, label } = STOPS[track.stop];
  const named = shows.the === 'corrected' || shows.the === 'base' || shows.the === 'emulated';
  track.note = heardAt(stage)?.short ?? (named ? label : null);
}

let resting: ReturnType<typeof setTimeout> | undefined;

/** The fader's thumb is at a place. */
function moved(place: number): void {
  clearTimeout(resting);
  audition.stop();
  const stage = stageAt(place);
  view.stage = stage;
  // what a stop shows is made or asked for once the fader is on its way there
  beneath.want(STOPS[stage.left.stop].shows);
  if (place > stage.left.stop) beneath.want(STOPS[stage.right.stop].shows);
  // on the way from one version to another the changes made are another's: what is pointed at
  // speaks of them, and the roll is framed for them as they are made
  const changed = changedAt(stage.rests);
  if (changed !== beneath.changed) {
    beneath.changed = changed;
    if (noted) showFocus();
  }
  if (STOPS[stage.left.stop].shows.the === 'version') frameAt(nearest(place), place);
  showNote(stage);
  lines.showPlayed(true);
  lines.showInner();
  // the words are going: nothing of them stays pointed at or chosen
  if (stage.words < WORDS_SHOWN) {
    if (view.pointed) input.letGo();
    if (view.chosen) choose(null);
  }
}

/** What the roll was last framed for: a stop, and the version whose changes were framed there. */
let framedFor = '';

/**
 * Frames the roll for the fader at `place`, nearest `next` (roll.ts, `frame`): for the places the
 * stop's text is about; off the versions' stops, between them, for the changes of the version being
 * made, or of the next to be, so that they are seen as they are made; at a version as it is, for
 * nothing.
 */
function frameAt(next: number, place: number): void {
  const { shows } = STOPS[next];
  const between =
    shows.the === 'version' && STOPS[view.stage.left.stop].shows.the === 'version' && place !== next;
  const making = between ? Math.max(1, changedAt(view.stage.rests) ?? 1) : null;
  const key = `${next} ${making ?? ''}`;
  if (key === framedFor) return;
  framedFor = key;
  view.frame(making === null ? shows : { the: 'changes', place: making });
}

/**
 * The thumb has come to rest, nearest `next`. Once it has rested a moment, what is played there is
 * asked for, and what plays goes on as the fader now has it.
 */
function settled(next: number): void {
  clearTimeout(resting);
  frameAt(next, track.at);
  resting = setTimeout(() => {
    lines.showPlayed(true, true);
    lines.showInner(true);
    if (transport.fromLine && transport.playsOtherwise(view.stage.played))
      void transport.playOn(view.playheadMs);
    const marked = view.chosen;
    if (marked && atIdeas() && transport.broughtOtherwise(marked)) {
      showOwn(true);
      if (transport.unlocked) void transport.bring(marked);
    }
  }, RESTING);
  if (next === stop) return;
  stop = next;
  noted = null;
  showOwn(false);
  // the page's own address with the stop's key: a bare #key would be read against the base, /hummed/
  const here = location.pathname + location.search;
  history.replaceState(null, '', next === LAST ? here : `${here}#${STOPS[next].key}`);
  const marked = view.chosen;
  if (marked && transport.unlocked) void transport.bring(marked);
  else if (transport.fromLine) void transport.playOn(view.playheadMs);
  else if (transport.state !== 'stopped') transport.rest();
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
    // where the piece is played otherwise along the way, the place says so too
    say: (at): string | null => {
      const said = heardAt(stageAt(at));
      return said && `${STOPS[nearest(at)].label}, ${said.words}`;
    },
  },
  TURNS,
);
showNote(view.stage);

track.go(LAST, false);

/** Go to the stop the page's address names, if it names one. */
function goToHash(glide: boolean): void {
  const named = stopNamed(decodeURIComponent(location.hash.slice(1)));
  if (named >= 0 && named !== track.stop) track.go(named, glide);
}
window.addEventListener('hashchange', () => {
  goToHash(true);
});

/* ---------- loading ---------- */

async function load(): Promise<void> {
  const [msm, mei, mpm] = await Promise.all([
    fetchedText('../mpm/score.msm'),
    fetchedText('../mpm/transcription.mei'),
    fetchedText('../mpm/performance.mpm'),
  ]);
  // read before the page started (start.ts)
  const work = workFile();
  described = assemble({ msm, mei, mpm, work });
  beneath.given(described, { msm, mei, work });
  // the stop the page opens at, the earliest version, needs the layers and the rolls at once
  beneath.want(STOPS[stop].shows);
  performable({ msm, mpm });

  const parsed = new DOMParser().parseFromString(mpm, 'application/xml');
  const elements = mpmElements(parsed);
  // each call read by itself: read together, of calls that replace one another only the last is kept
  const calls = (work as { provenance?: unknown }).provenance;
  instructions = new Map(
    (Array.isArray(calls) ? (calls as unknown[]) : [])
      .flatMap((call) => readInstructions({ provenance: [call] }, (id) => elements.get(id)))
      .map((instruction) => [instruction.id, instruction]),
  );

  // the tab and the info card take the reconstruction's own title, from the MPM
  const title = mpmTitle(parsed);
  if (title) {
    document.title = title;
    ui.infoTitle.textContent = title;
  }
  view.set(described.roll, described.marked, described.corrections);
  const ground: Ground = {
    msAt: described.laid.msAt,
    notes: described.roll.notes,
    signature: described.roll.signature,
    spelledAt: described.roll.spelledAt,
  };
  pictures.ground = ground;
  lines.given(ground, described.piece.end);
  lines.showPlayed(false, true);
  lines.showInner(true);
  lines.askPieceVoice();
  ui.loading.hidden = true;
  ui.play.disabled = false;
  showInsets();
  goToHash(false);
  showFocus();
  showState();
}

load().catch((error: unknown) => {
  console.error(error);
  ui.loading.hidden = false;
  ui.loading.textContent = 'The roll could not be loaded. Reload the page to try again.';
});

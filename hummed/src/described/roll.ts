// The roll: the recording on its own clock, and on it what was said of the playing. It is read
// like a map. At rest it is the ruler with the bars and the remarks: each one's words at the height
// of its notes, and a bowed arrow for a direction; a remark is there by how wide its passage is on
// the screen, so that from afar the long passages' remarks are read and the short ones' come as
// one goes closer. The notes themselves come into sight for the remark that is pointed at or
// chosen, with the brace over its passage or the hull round its notes, and its words move out of
// their way: a box where the MPM renders each, at its staff position, the louder the taller and
// the more solid. The positions are one system for both hands, going on without a break as a
// staff of lines without end would; none of its lines is drawn.
//
// This is the view: what is shown, how far it is zoomed and scrolled, and one frame after another.
// What a frame is made of is drawn by ruler.ts, notes.ts and words.ts on the sheet (sheet.ts);
// what the pointer finds in it, pointer.ts says.
import type { Ms } from '../shared/units.ts';
import {
  clamp,
  FARTHEST,
  loudnessScale,
  MARGIN,
  positionRows,
  positionsOf,
  zoomAbout,
  type Positions,
  type Rect,
} from './geometry.ts';
import type { Base } from './base.ts';
import {
  correctedRects,
  paintGraceNotes,
  paintPressed,
  paintReadings,
  paintWasRead,
  type Found,
} from './base-notes.ts';
import { stageAt, STOPS, type Stage } from './fader.ts';
import { between, byStanding, paintLevelPedals, paintLevels, type Between } from './level-notes.ts';
import { reachOfLaid, type Laid } from './level-voice.ts';
import type { Level, LevelNote, Standing } from './levels.ts';
import { ease, Eased, GLIDE } from './motion.ts';
import { lightOf, paintGraces, paintNotes, paintPedals, type Lit } from './notes.ts';
import { PaperOnRoll, type OnCopy } from './paper-roll.ts';
import type { Paper } from './paper.ts';
import { hitAt, noTargets, type Targets } from './pointer.ts';
import type { PedalKind, Sounded } from './rendering.ts';
import { AFTER, LANE, PEDAL, RULER, Sheet } from './sheet.ts';
import { bothReaches, mixReach, reachOf, type Reach } from './reach.ts';
import { paintPedalNames, paintHeader, paintPlayhead, paintRuler, type BarAt } from './ruler.ts';
import type { Hit, Marked, RollData, RollNote } from './types.ts';
import { Remarks, type Place } from './words.ts';

/** A level as it is shown, with how much of the voice's line; and the way there from the one before, begun when. */
interface LevelShown {
  readonly level: Level | null;
  readonly voiced: number;
}
interface LevelWay {
  readonly between: Between;
  readonly voiced: number;
  readonly start: number;
}
/** A level as it is drawn now, on its way from the one before: how much of each, and how much it has taken the place of what it stands for. */
interface LevelAt {
  readonly between: Between;
  readonly left: number;
  readonly right: number;
  readonly move: number;
  readonly voiced: number;
  readonly share: number;
}

/** A level on its way from the one before, at `now`; null once the way is gone and nothing is left of it. */
function levelAt(way: LevelWay | null, shown: LevelShown, now: number): LevelAt | null {
  if (!way) return null;
  const t = ease((now - way.start) / GLIDE);
  const { left, right } = way.between;
  if (t >= 1 && !right) return null;
  return {
    between: way.between,
    left: 1 - t,
    right: t,
    move: t,
    voiced: lerp(way.voiced, shown.voiced, t),
    share: left && right ? 1 : right ? t : 1 - t,
  };
}

const PEDALS: readonly (readonly [PedalKind, string])[] = [
  ['sustain', 'Ped'],
  ['soft', 'u.c.'],
];

/**
 * The place of a remark that is lit begins this far before its notes, where the first one's
 * accidental stands, and goes on this far after them: as far as a hull stands off them.
 */
const LEAD = 20;
const TAIL = 16;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export class RollView {
  readonly #canvas: HTMLCanvasElement;
  readonly #scroller: HTMLElement;
  readonly #spacer: HTMLElement;
  readonly #sheet: Sheet;
  readonly #calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  readonly #remarks = new Remarks();
  #data: RollData | null = null;
  /** What does not change with the zoom: the bars and their beats, the notes from the loudest on. */
  #bars: BarAt[] = [];
  #loudFirst: readonly RollNote[] = [];
  #positions: Positions | null = null;
  #pedals: readonly (readonly [PedalKind, string])[] = [];
  /** A zoom under way: from one scale to another about a place, or to the roll's beginning. */
  #zooming: {
    readonly from: number;
    readonly to: number;
    readonly start: number;
    readonly scroll: number;
    readonly anchor: number | null;
  } | null = null;
  /** Whether the piece plays from the line: the roll's notes are then in sight around it. */
  readonly #following = new Eased(0);
  /** What the fader has the roll show. */
  #stage: Stage = stageAt(0);
  /**
   * The chosen idea's passage as a level of elaboration has it, where one is set for it: what is
   * shown (null: the roll's own notes, the piece), how much of the voice's line; and the way there
   * from what was shown before, begun when.
   */
  #local: LevelShown = { level: null, voiced: 0 };
  #localWay: LevelWay | null = null;
  /**
   * The level the piece is played at from the line, where that is another than the piece as
   * Grünfeld plays it (null: the roll's own notes), and the way there: drawn around the line while
   * the piece plays from it, but not in the passage of a remark that is lit.
   */
  #global: LevelShown = { level: null, voiced: 0 };
  #globalWay: LevelWay | null = null;
  /** The voice of the piece as it is played from the line, as it sounds or a guess at it, laid on that level. */
  #globalSounding: readonly Laid[] = [];
  /** What is laid of the voice as it sounds on the level shown, and on the level on its way out. */
  #sounding: readonly Laid[] = [];
  /**
   * The inner voice's level, the melody sung over the accompaniment, as what both play is paired
   * once; and its voice as it sounds, as far as it is drawn: at the inner voice the roll shows that
   * voice alone, and its line where it is not drawn yet.
   */
  #inner: { readonly between: Between; readonly sounding: readonly Laid[] } | null = null;
  /** The panel of the chosen idea's line: its size, where it was last told to stand, and who is told. */
  #line: { readonly w: number; readonly h: number } | null = null;
  #lineWas = '';
  lineAt: (at: { readonly x: number; readonly y: number } | null) => void = () => undefined;
  /** Told when the roll is laid out anew: where its ruler stands may have changed. */
  laid: () => void = () => undefined;
  readonly #reaches = new WeakMap<Level, Reach | null>();
  /** What the piece rests on, once it is made; the roll's notes by their ids; what the roll gave as a level. */
  #base: Base | null = null;
  #byId: ReadonlyMap<string, RollNote> | null = null;
  #corrected: Between | null = null;
  /** The copies' paper at the ends of the fader's branches (paper-roll.ts). */
  readonly #paper: PaperOnRoll;
  /** Called when a scan turns out not to be had: what is said of its stop changes. */
  scansChanged: () => void = () => undefined;
  /** How the notes of a level stand to the idea that is chosen. */
  #standing: ((note: Pick<LevelNote, 'id' | 'date' | 'pitch'>) => Standing) | null = null;
  #pointed: Marked | null = null;
  #chosen: Marked | null = null;
  /** A remark's rendering brought out: its notes drawn where that rendering has them. */
  #brought: { readonly marked: Marked | null; readonly shown: ReadonlyMap<string, Sounded> } | null = null;
  #tween: { readonly from: ReadonlyMap<string, Sounded>; readonly start: number; t: number } | null = null;
  #playhead: { ms: Ms; playing: boolean } = { ms: 0, playing: false };
  #frame = 0;
  /** After the layout has changed, everything is where it belongs at once: nothing glides there. */
  #fresh = true;
  /** What was drawn last, for the pointer. */
  #targets: Targets = noTargets();

  constructor(canvas: HTMLCanvasElement, scroller: HTMLElement, spacer: HTMLElement) {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no 2D canvas');
    this.#canvas = canvas;
    this.#scroller = scroller;
    this.#spacer = spacer;
    this.#sheet = new Sheet(context);
    this.#paper = new PaperOnRoll(
      this.#sheet,
      scroller,
      spacer,
      () => {
        this.draw();
      },
      () => {
        this.scansChanged();
      },
    );
    new ResizeObserver(() => {
      this.#resize();
    }).observe(scroller);
    scroller.addEventListener('scroll', () => {
      this.draw();
    });
  }

  /** The roll to show, and the remarks over it. */
  set(data: RollData, marked: readonly Marked[]): void {
    const sheet = this.#sheet;
    this.#data = data;
    this.#remarks.set(data, marked);
    this.#bars = data.bars.map((bar) => {
      const beats: Ms[] = [];
      for (let date = bar.from + bar.beat; date < bar.to - 1; date += bar.beat) beats.push(data.msAt(date));
      return { bar, ms: data.msAt(bar.from), beats };
    });
    this.#loudFirst = [...data.notes].sort((a, b) => b.mpm.velocity - a.mpm.velocity);
    sheet.scale = loudnessScale(data.notes.map((note) => note.played.velocity));
    this.#positions = positionsOf([...data.notes, ...data.graces]);
    this.#pedals = PEDALS.filter(
      ([kind]) =>
        data.presses.some((press) => press.kind === kind) || data.moves.some((move) => move.kind === kind),
    );
    this.#resize();
    // some 22 s across to begin with, a few bars; in a narrow window less, or a bar would be a
    // finger wide
    sheet.ppt = clamp(sheet.view / 22000, 0.034, 0.09);
    this.#layout();
    this.draw();
  }

  /** What the roll shows where the fader is. */
  get stage(): Stage {
    return this.#stage;
  }
  set stage(stage: Stage) {
    const before = this.#onCopy?.copy ?? null;
    this.#stage = stage;
    // a copy's paper is scrolled down as well as along, from where it lies under the ruler
    if ((this.#onCopy?.copy ?? null) !== before) this.#layout(true);
    this.draw();
  }

  /** The copies' paper (paper.ts), for the stops at the ends of the branches: given once the rolls are read. */
  set paper(paper: Paper) {
    this.#paper.copies = paper;
    this.#layout(true);
    this.draw();
  }

  /** Whether the scan of the copy at a stop was asked for and could not be had. */
  scanFailed(stop: number): boolean {
    return this.#paper.scanFailed(stop);
  }

  /** How many requests for tiles were cancelled because the roll was scrolled on first. */
  get cancelled(): number {
    return this.#paper.cancelled;
  }

  /** The hole of a copy's paper that is pointed at, by its symbol's id. */
  set hole(id: string | null) {
    if (id === this.#paper.hole) return;
    this.#paper.hole = id;
    this.draw();
  }

  /** The copy the fader is on its way to, or at, and how far it has come from the takes' readings. */
  get #onCopy(): OnCopy | null {
    return this.#paper.on(this.#stage, this.#base !== null);
  }

  /**
   * The chosen idea's passage at a level of elaboration (levels.ts: the level as far as the
   * passage goes), or with null as the roll's own notes have it, which is the piece. With `glide`
   * what both play moves there from where it stood, and the rest goes and comes.
   */
  local(level: Level | null, voiced: number, glide: boolean): void {
    const before = this.#local;
    if (before.level === level) return;
    this.#local = { level, voiced };
    this.#localWay = {
      between: between(before.level, level),
      voiced: before.voiced,
      start: glide && this.#glide > 0 ? performance.now() : -Infinity,
    };
    this.draw();
  }

  /**
   * The level the piece is played at from the line (the elaboration table's, where the fader is on
   * its way from the ideas), or with null the roll's own notes, where it plays the piece as
   * Grünfeld does.
   */
  global(level: Level | null, voiced: number, glide: boolean, sounding: readonly Laid[] = []): void {
    const before = this.#global;
    // the voice as it sounds, laid on that level or on the one on its way out
    const out = this.#globalWay?.between.left ?? null;
    const leaving =
      out && out !== level
        ? this.#globalSounding.filter((one) => one.level === out && one.level !== before.level)
        : [];
    this.#globalSounding = [...sounding.filter((one) => one.level === level), ...leaving];
    for (const { sung } of this.#globalSounding) sung.there.aim(1, performance.now(), this.#glide);
    if (before.level === level) {
      this.draw();
      return;
    }
    this.#global = { level, voiced };
    this.#globalWay = {
      between: between(before.level, level),
      voiced: before.voiced,
      start: glide && this.#glide > 0 ? performance.now() : -Infinity,
    };
    this.draw();
  }

  /**
   * The voice of the level the chosen idea is shown at, as it sounds (level-voice.ts): drawn on
   * that level in place of the voice's line, as far as its sound has come; and a guess at it where
   * it has not. Told again when more has come; with none the line is all there is.
   */
  /** The inner voice's level and its voice as it sounds, as far as it is drawn (level-voice.ts). */
  inner(level: Level, laid: readonly Laid[]): void {
    const before = this.#inner;
    const same = before?.between.right === level;
    this.#inner = { between: same ? before.between : between(null, level), sounding: laid };
    for (const { sung } of laid) sung.there.aim(1, performance.now(), this.#glide);
    this.draw();
  }

  sung(laid: readonly Laid[]): void {
    // what was laid on the level before stays for as long as that level is on its way out
    const out = this.#localWay?.between.left ?? null;
    const leaving = out && out !== this.#local.level ? this.#sounding.filter((one) => one.level === out) : [];
    this.#sounding = [...laid.filter((one) => one.level === this.#local.level), ...leaving];
    // a picture comes as everything on the page does, however much of it there is at once
    for (const { sung } of this.#sounding) sung.there.aim(1, performance.now(), this.#glide);
    this.draw();
  }

  /** What the piece rests on (base.ts), for the stops after the ideas: given once it is made. */
  set base(base: Base) {
    this.#base = base;
    this.#corrected = between(null, base.corrected.level);
    this.draw();
  }

  /** How the notes of a level stand to the idea that is chosen; null where none is. */
  stand(standing: ((note: Pick<LevelNote, 'id' | 'date' | 'pitch'>) => Standing) | null): void {
    this.#standing = standing;
    this.draw();
  }

  /**
   * The level the chosen idea is shown at, as it is drawn now: on the way from the one before
   * while that lasts. `share` is how much it has taken the place of the idea's own notes.
   */
  #localAt(now: number): LevelAt | null {
    const at = levelAt(this.#localWay, this.#local, now);
    if (!at) this.#localWay = null;
    return at;
  }
  /** The level the piece is played at from the line, as it is drawn now. */
  #globalAt(now: number): LevelAt | null {
    const at = levelAt(this.#globalWay, this.#global, now);
    if (!at) this.#globalWay = null;
    return at;
  }

  get chosen(): Marked | null {
    return this.#chosen;
  }
  get pointed(): Marked | null {
    return this.#pointed;
  }
  get brought(): Marked | null {
    return this.#brought?.marked ?? null;
  }

  choose(marked: Marked | null): void {
    if (this.#chosen === marked) return;
    this.#chosen = marked;
    this.#relight();
  }

  point(marked: Marked | null): void {
    if (this.#pointed === marked) return;
    this.#pointed = marked;
    this.#relight();
  }

  /** Light the remark pointed at, the one chosen and the one brought out; let the others go out. */
  #relight(): void {
    const held = (marked: Marked): boolean => marked === this.#pointed || marked === this.#chosen;
    this.#remarks.relight(
      (marked) => held(marked) || marked === this.#brought?.marked,
      performance.now(),
      this.#glide,
    );
    // a remark that is let go holds the pointer no longer, though the roll still shows it lit
    this.#targets.holds = this.#targets.holds.filter(({ marked }) => held(marked));
    this.draw();
  }

  /**
   * Draw the notes where a rendering has them (`shown`, on the roll's clock), or with null where
   * the MPM does; `glide` moves them there.
   */
  bring(
    rendering: { readonly marked: Marked | null; readonly shown: ReadonlyMap<string, Sounded> } | null,
    glide: boolean,
  ): void {
    if (glide && this.#data && this.#glide > 0) {
      const from = new Map(this.#data.notes.map((note) => [note.id, this.#tweened(note)]));
      this.#tween = { from, start: performance.now(), t: 0 };
    }
    this.#brought = rendering;
    this.#relight();
  }

  /** Where the playhead is, on the roll's clock, and whether it moves. */
  playhead(ms: Ms, playing: boolean): void {
    this.#playhead = { ms, playing };
    this.draw();
  }

  get playheadMs(): Ms {
    return this.#playhead.ms;
  }

  /** Whether the piece plays from the line, no remark's passage: the notes then come into sight around the line. */
  follow(on: boolean): void {
    this.#following.aim(on ? 1 : 0, performance.now(), this.#glide);
    this.draw();
  }

  /** The time under a pixel of the canvas. */
  msOf(px: number): Ms {
    return (px - this.#sheet.gutter + this.#scroller.scrollLeft) / this.#sheet.ppt;
  }

  /** The stretch of the roll's time in view. */
  get inView(): { readonly from: Ms; readonly to: Ms } {
    return { from: this.msOf(this.#sheet.gutter), to: this.msOf(this.#sheet.width) };
  }

  /** Pixels per millisecond: the scale the roll is at, or is going to. */
  get scale(): number {
    return this.#zooming?.to ?? this.#sheet.ppt;
  }

  /** Zoom about a place of the canvas; `glide` goes there, otherwise it is there at once. */
  zoom(factor: number, anchor: number = (this.#sheet.gutter + this.#sheet.width) / 2, glide = true): void {
    this.#zoomTo(zoomAbout(this.scale, factor, anchor, this.#sheet.gutter, 0).ppt, anchor, glide);
  }

  /** The whole roll across the window. */
  fit(): void {
    if (!this.#data) return;
    this.#zoomTo(Math.max(FARTHEST, (this.#sheet.view - MARGIN) / this.#data.total), null, true);
  }

  #zoomTo(to: number, anchor: number | null, glide: boolean): void {
    this.#zooming = {
      from: this.#sheet.ppt,
      to,
      start: performance.now(),
      scroll: this.#scroller.scrollLeft,
      anchor,
    };
    if (!glide || this.#glide === 0) this.#zoomOn(Infinity);
    this.draw();
  }

  /** The zoom under way, as far as it has come at `now`. */
  #zoomOn(now: number): void {
    const zooming = this.#zooming;
    if (!zooming) return;
    const t = Math.min(1, (now - zooming.start) / GLIDE);
    // by ratios: every step of the way looks as far as the last
    const factor = (zooming.to / zooming.from) ** ease(t);
    const next =
      zooming.anchor === null
        ? { ppt: zooming.from * factor, scrollLeft: zooming.scroll * factor * (1 - ease(t)) }
        : zoomAbout(zooming.from, factor, zooming.anchor, this.#sheet.gutter, zooming.scroll);
    // a copy's paper keeps the track that is at the sheet's middle there
    const kept = this.#paper.zooming(this.#onCopy);
    this.#sheet.ppt = next.ppt;
    this.#layout();
    kept();
    this.#scroller.scrollLeft = next.scrollLeft;
    if (t >= 1) this.#zooming = null;
  }

  /** Scroll so that a remark's passage is in view, a little of what comes before it with it. */
  reveal(marked: Marked): void {
    const span = this.#remarks.spanOf(marked);
    if (!span || marked.remark.about.kind === 'piece') return;
    const { gutter, width, view, ppt } = this.#sheet;
    const scroll = this.#scroller.scrollLeft;
    const from = gutter + span.from * ppt - scroll;
    const to = gutter + span.to * ppt - scroll;
    if (from >= gutter + 20 && to <= width - 20) return;
    const lead = Math.max(40, Math.min(view * 0.25, (view - (to - from)) / 2));
    this.#scroller.scrollLeft = Math.max(0, scroll + from - gutter - lead);
    this.draw();
  }

  /** Whether a remark is there at this zoom, enough to be read and found. */
  readable(marked: Marked): boolean {
    return marked === this.#chosen || this.#remarks.found(marked, this.scale, this.#sheet.view);
  }

  /** What is drawn at a point of the canvas. */
  hit(x: number, y: number): Hit {
    return hitAt(this.#targets, x, y, this.#sheet.top, this.#sheet.gutter);
  }

  /**
   * What lies over the roll at its top and at its bottom, in pixels: the title's row and the
   * controls' panels. The roll fills the window under them and keeps what it draws clear of them.
   */
  set insets({ over, under }: { readonly over: number; readonly under: number }) {
    const sheet = this.#sheet;
    if (sheet.over === over && sheet.under === under) return;
    sheet.over = over;
    sheet.under = under;
    this.#fresh = true;
    this.#layout();
    this.draw();
  }

  /**
   * The panel of the chosen idea's line, which lies over the roll beside the idea's place: how
   * large it is (null: there is none). Where it is to stand, `lineAt` is told as the roll is drawn.
   */
  set line(size: { readonly w: number; readonly h: number } | null) {
    if (size?.w === this.#line?.w && size?.h === this.#line?.h) return;
    this.#line = size;
    this.draw();
  }

  /** The ruler's lower edge, down from the sheet's top. */
  get top(): number {
    return this.#sheet.top;
  }
  get gutter(): number {
    return this.#sheet.gutter;
  }
  get width(): number {
    return this.#sheet.width;
  }
  get height(): number {
    return this.#sheet.height;
  }

  /** Draw at the next frame; asked many times before it, it draws once. */
  draw(): void {
    if (this.#frame) return;
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0;
      this.#paint();
    });
  }

  /** How long a glide takes: no time for a reader who has asked for less motion. */
  get #glide(): Ms {
    return this.#calm.matches ? 0 : GLIDE;
  }

  #resize(): void {
    const sheet = this.#sheet;
    const ratio = window.devicePixelRatio || 1;
    sheet.width = this.#scroller.clientWidth;
    sheet.height = this.#scroller.clientHeight;
    this.#canvas.style.width = `${sheet.width}px`;
    this.#canvas.style.height = `${sheet.height}px`;
    this.#canvas.width = Math.max(1, Math.round(sheet.width * ratio));
    this.#canvas.height = Math.max(1, Math.round(sheet.height * ratio));
    sheet.c.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.#fresh = true;
    this.#layout();
    this.draw();
  }

  /** Lay the roll out; with `anew`, a copy's paper down the sheet as when it is first shown. */
  #layout(anew = false): void {
    const sheet = this.#sheet;
    const data = this.#data;
    if (!data || !this.#positions) return;
    this.#spacer.style.width = `${Math.ceil(sheet.gutter + data.total * sheet.ppt + AFTER)}px`;
    sheet.top = sheet.over + sheet.lanes * LANE + RULER + 6;
    this.#paper.layout(this.#onCopy, anew);
    sheet.foot = sheet.under + 8 + this.#pedals.length * (PEDAL + 4);
    // room above the top note for a brace, and for the words of a remark that have given way
    sheet.head = this.#remarks.any ? clamp(sheet.height * 0.11, 46, 68) : 26;
    const room = sheet.height - sheet.top - sheet.head - sheet.foot;
    sheet.rows = positionRows(room, this.#positions);
    this.#remarks.laidOut();
    this.laid();
  }

  /** A note as it is drawn now: where a remark brought out has it, else where the MPM does, on the way there. */
  #tweened(note: RollNote): Sounded {
    const to = this.#brought?.shown.get(note.id) ?? note.mpm;
    const from = this.#tween?.from.get(note.id);
    if (!this.#tween || !from) return to;
    const t = this.#tween.t;
    return {
      ms: lerp(from.ms, to.ms, t),
      msEnd: lerp(from.msEnd, to.msEnd, t),
      velocity: lerp(from.velocity, to.velocity, t),
    };
  }

  #paint(): void {
    const sheet = this.#sheet;
    const { c } = sheet;
    const data = this.#data;
    const now = performance.now();
    this.#zoomOn(now);
    sheet.left = this.#scroller.scrollLeft;
    this.#paper.scrolled(this.#onCopy);
    if (this.#tween) {
      const elapsed = (now - this.#tween.start) / GLIDE;
      if (elapsed >= 1) this.#tween = null;
      else this.#tween.t = ease(elapsed);
    }
    c.clearRect(0, 0, sheet.width, sheet.height);
    c.fillStyle = sheet.palette.roll;
    c.fillRect(0, 0, sheet.width, sheet.height);
    this.#targets = noTargets();
    if (!data) return;

    // the rows of the remarks about the whole piece, as many as they take
    const lanes = this.#remarks.lanes(sheet);
    if (Math.min(lanes.rows, 6) !== sheet.lanes) {
      sheet.lanes = Math.min(lanes.rows, 6);
      this.#fresh = true;
      this.#layout();
    }
    const sounded = (note: RollNote): Sounded => this.#tweened(note);
    const { ms, playing } = this.#playhead;
    const stage = this.#stage;
    // where the chosen idea's passage is shown at a level, that takes the place of its own notes
    const local = this.#chosen ? this.#localAt(now) : null;
    // what the held remarks take of the sheet, and with the chosen one's, the panel of its line
    const places = this.#places(local, sounded, now);
    const line = this.#lineBeside(places.find(({ marked }) => marked === this.#chosen));
    const shown = this.#remarks.arrange(
      sheet,
      now,
      this.#fresh ? 0 : this.#glide,
      sounded,
      // after the ideas the other remarks' words are gone: nothing is to keep out of anything
      stage.words <= 0.01
        ? []
        : places.map((place) => (line && place.marked === this.#chosen ? { ...place, also: [line] } : place)),
      // the piece plays from the line: only the remarks it is in are there, their words clear
      // of the notes round it, wherever in the system's rows those stand
      {
        amount: this.#following.at(now),
        on: this.#following.target === 1,
        head: ms,
        top: sheet.y(sheet.rows.hi + 1),
        bottom: sheet.y(sheet.rows.lo - 1),
      },
    );
    const { lit, whole } = this.#remarks.lit(shown, now);
    const own = this.#chosen?.own;
    const kept = 1 - (local?.share ?? 0);
    // around the line, the level the piece is played at from it, where it is another than his
    const following = this.#following.at(now);
    const played = following > 0.01 ? this.#globalAt(now) : null;
    const light = lightOf(
      lit.map((one) => (one.own === own ? { ...one, lit: one.lit * kept } : one)),
      this.#chosen?.remark.about.kind === 'piece' ? whole * kept : whole,
      following,
      ms,
      stage.roll,
      played?.share ?? 0,
    );
    // the pedals, as much as there is of them everywhere: for a remark about the whole piece and
    // at the stops after the ideas, where notes stand everywhere
    const before = STOPS[stage.left.stop].shows.the;
    const atStops = before === 'ideas' ? stage.right.amount : before === 'inner' ? 0 : 1;
    // on a copy's paper the staff positions have given way to the roll's tracks: on the way there, as far as it is gone
    const on = this.#onCopy;
    const staffed = on ? 1 - ease(on.gone) : 1;
    const everywhere = Math.max(light.rest, atStops) * staffed;
    // how lit the most lit remark is, for the words of the others, whatever is drawn of its notes
    const any = Math.max(whole, ...lit.map((one) => one.lit));
    const notes = paintNotes(sheet, this.#loudFirst, light, data.signature, sounded);
    paintPedals(sheet, data, this.#pedals, light);
    // where the chosen idea is shown at a level, that level's pedals stand in its rows in their place
    const mine = local && lit.find((one) => one.own === own);
    const levelled =
      local && mine && stage.roll > 0.01
        ? paintLevelPedals(sheet, local.between, local, this.#pedals, {
            from: mine.heard[0],
            to: mine.heard[1],
            alpha: mine.lit * stage.roll,
          })
        : 0;
    const playedPedals =
      played && light.levelStretch
        ? paintLevelPedals(sheet, played.between, played, this.#pedals, light.levelStretch)
        : 0;
    paintGraces(sheet, data.graces, light);
    c.save();
    c.beginPath();
    c.rect(0, sheet.top - 4, sheet.width, sheet.height - sheet.top + 4);
    c.clip();
    if (local && stage.roll > 0.01)
      paintLevels(
        sheet,
        local.between,
        {
          left: local.left * stage.roll,
          right: local.right * stage.roll,
          move: local.move,
          voiced: local.voiced,
          whole: stage.roll,
        },
        byStanding(this.#standing),
        data.signature,
        this.#sounding,
        now,
      );
    // at the inner voice, its voice alone: its sound as far as it is drawn, else its line
    const inner = before === 'inner' && stage.left.amount > 0.01 ? this.#inner : null;
    if (inner)
      paintLevels(
        sheet,
        inner.between,
        { left: 0, right: stage.left.amount, move: 1, voiced: 1, whole: stage.left.amount },
        (note) => ('hand' in note ? 0 : 1),
        data.signature,
        inner.sounding,
        now,
        null,
        false,
      );
    if (played && stage.roll > 0.01)
      paintLevels(
        sheet,
        played.between,
        { left: played.left, right: played.right, move: played.move, voiced: played.voiced, whole: 1 },
        (note) =>
          'sounded' in note
            ? light.level(note.sounded.ms, note.sounded.msEnd)
            : light.level(note.ms, note.msEnd),
        data.signature,
        this.#globalSounding,
        now,
        light.levelStretch,
        false,
      );
    const under = this.#paintStops(now);
    const remarks = this.#remarks.paint(
      sheet,
      shown,
      any,
      this.#pointed,
      this.#chosen,
      stage.words,
      staffed,
      line,
    );
    c.restore();

    paintHeader(sheet);
    const above = this.#remarks.paintWhole(sheet, lanes, any, now, stage.words);
    paintRuler(sheet, this.#bars, data.total);
    // the roll scrolls a page when the playhead comes to the edge
    const head = sheet.x(ms);
    if (playing && head > sheet.width - 36 && head < sheet.width + 260)
      this.#scroller.scrollLeft += head - sheet.gutter - 48;
    paintPlayhead(sheet, ms, playing, this.#paper.papered);
    const pedalled = light.stretches
      .filter(({ from, to }) => sheet.seen(sheet.x(from), sheet.x(to)))
      .map(({ alpha }) => alpha);
    paintPedalNames(sheet, this.#pedals, Math.max(everywhere, levelled, playedPedals, ...pedalled));

    this.#targets = {
      rects: [...notes, ...under.rects],
      marks: [...remarks.marks, ...above],
      holds: remarks.holds,
      things: under.things,
    };
    this.#fresh = false;
    const at = line ? `${Math.round(line.x)} ${Math.round(line.y)}` : '';
    if (at !== this.#lineWas) {
      this.#lineWas = at;
      this.lineAt(line && { x: Math.round(line.x), y: Math.round(line.y) });
    }
    // again while anything is on its way
    if (
      this.#remarks.gliding(now) ||
      this.#zooming ||
      this.#tween ||
      playing ||
      (this.#localWay !== null && now - this.#localWay.start < GLIDE) ||
      (this.#globalWay !== null && now - this.#globalWay.start < GLIDE) ||
      this.#sounding.some((one) => one.sung.there.moving(now)) ||
      (inner?.sounding.some((one) => one.sung.there.moving(now)) ?? false) ||
      this.#globalSounding.some((one) => one.sung.there.moving(now)) ||
      this.#following.moving(now)
    )
      this.draw();
  }

  /**
   * What a remark's notes take of the roll, those played around them with them: or, for the chosen
   * idea shown at a level, what that level plays in their place, as far as it has taken it; and
   * with it the level's voice as it sounds, which begins before the first note that is written.
   */
  #reachFor(
    one: Pick<Lit, 'own' | 'around'>,
    local: { readonly between: Between; readonly move: number; readonly share: number } | null,
    sounded: (note: RollNote) => Sounded,
    now: number,
  ): Reach | null {
    const own = reachOf([...one.around, ...one.own].map(sounded));
    if (!local || one.own !== this.#chosen?.own) return own;
    const { left, right } = local.between;
    const sung = (level: Level | null): Reach | null => {
      const reach = this.#reachOf(level);
      let [both, there] = [reach, 0];
      for (const one of this.#sounding) {
        if (one.level !== level) continue;
        both = bothReaches(both, reachOfLaid(one));
        there = Math.max(there, one.sung.there.at(now));
      }
      return there > 0 ? mixReach(reach, both, there) : reach;
    };
    const level = left && right ? mixReach(sung(left), sung(right), local.move) : sung(left ?? right);
    return mixReach(own, level, local.share);
  }

  /**
   * The places the remarks that are held take of the sheet, each with its notes: the stretch they
   * and those played around them sound in, a little before it and after it, from above the highest
   * of them to below the lowest. The words of the other remarks keep out of them (words.ts).
   */
  #places(
    local: { readonly between: Between; readonly move: number; readonly share: number } | null,
    sounded: (note: RollNote) => Sounded,
    now: number,
  ): Place[] {
    const sheet = this.#sheet;
    const data = this.#data;
    if (!data) return [];
    const held = new Set([this.#pointed, this.#chosen, this.#brought?.marked ?? null]);
    return [...held].flatMap((marked): Place[] => {
      if (!marked || marked.remark.about.kind === 'piece' || marked.own.length === 0) return [];
      const reach = this.#reachFor(marked, local, sounded, now);
      if (!reach) return [];
      const rects: Pick<Rect, 'y' | 'h'>[] = [...marked.own, ...marked.around].map((note) =>
        sheet.rect(note, sounded(note)),
      );
      // and what a level plays in their place, with the voice's line
      if (local && marked === this.#chosen)
        for (const level of [local.between.left, local.between.right])
          for (const note of [...(level?.notes ?? []), ...(level?.voice ?? [])])
            rects.push({ y: sheet.y(note.step) - sheet.rows.unit, h: 2 * sheet.rows.unit });
      return [
        {
          marked,
          xa: sheet.x(reach.from) - LEAD,
          xb: sheet.x(reach.to) + TAIL,
          top: Math.min(...rects.map((r) => r.y)) - 8,
          bottom: Math.max(...rects.map((r) => r.y + r.h)) + 8,
        },
      ];
    });
  }

  /**
   * Where the panel of the chosen idea's line stands: under the idea's place, at its beginning,
   * above the pedals' rows, or over it where there is no room under; never on its notes while
   * there is room (where there is none, at the top or at the bottom, whichever hides less of
   * them), and within what is seen of the roll, so that it stays in sight when the idea is
   * scrolled away.
   */
  #lineBeside(place: Place | undefined): Rect | null {
    const size = this.#line;
    const sheet = this.#sheet;
    if (!place || !size) return null;
    const [highest, lowest] = [sheet.top + 4, sheet.floor - size.h - 4];
    const [under, over] = [place.bottom + 4, place.top - 34 - size.h];
    const least = highest + size.h - place.top <= place.bottom - lowest ? highest : lowest;
    // beside the gutter where it has the room, and never out of the window
    const right = Math.max((sheet.width - size.w) / 2, sheet.width - size.w - 16);
    const left = Math.min(sheet.gutter + 8, Math.max(0, (sheet.width - size.w) / 2));
    return {
      x: clamp(place.xa + 22, left, Math.max(left, right)),
      y: under <= lowest ? under : over >= highest ? over : least,
      w: size.w,
      h: size.h,
    };
  }

  /** What a level takes of the roll: its notes and the voice's line. */
  #reachOf(level: Level | null): Reach | null {
    if (!level) return null;
    let reach = this.#reaches.get(level);
    if (reach === undefined) {
      reach = reachOf([...level.notes.map((note) => note.sounded), ...level.voice]);
      this.#reaches.set(level, reach);
    }
    return reach;
  }

  /**
   * What the stops on either side of the fader's place show of their own, as far as it is there:
   * what the roll gave, corrected, coming in as the ideas give way; that and the takes' readings.
   * Returns what can be pointed at there.
   */
  #paintStops(now: number): Found {
    const sheet = this.#sheet;
    const data = this.#data;
    const base = this.#base;
    const { left, right, move } = this.#stage;
    const [from, to] = [STOPS[left.stop].shows, STOPS[right.stop].shows];
    const none: Found = { rects: [], things: [] };
    if (!data || !base) return none;
    if (to.the === 'copy') return this.#paper.paint(this.#onCopy, { data, base, pedals: this.#pedals, now });
    if (from.the === 'corrected' && to.the === 'readings')
      return paintReadings(
        sheet,
        base,
        this.#pedals,
        { left: left.amount, right: right.amount, move },
        data.signature,
      );
    if (to.the !== 'corrected' || !this.#corrected || right.amount <= 0.003) return none;
    // what the roll gave is laid as a level is, and what belongs to its notes comes with them
    paintLevels(
      sheet,
      this.#corrected,
      { left: 0, right: right.amount, move: 1, voiced: 0, whole: 1 },
      () => 1,
      data.signature,
    );
    paintWasRead(sheet, base.corrected, right.amount);
    paintGraceNotes(sheet, base.corrected, right.amount, data.signature);
    paintPressed(sheet, base.corrected.presses, this.#pedals, right.amount);
    if (right.amount < 0.5) return none;
    this.#byId ??= new Map(data.notes.map((note) => [note.id, note]));
    return correctedRects(sheet, base.corrected, this.#byId);
  }
}

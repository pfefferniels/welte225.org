// The roll's view: what is shown (the fader's stage, the chosen and pointed ideas, the levels, the
// playhead), the canvas's layout, zoom and scroll, and the frame loop. A frame is painted by
// ruler.ts, notes.ts, level-notes.ts, base-roll.ts with base-reasons.ts, versions-roll.ts and
// words.ts on the sheet (sheet.ts); pointer.ts hit-tests what was last painted.
import type { Ms } from '../shared/units.ts';
import type { Hearing } from './audition.ts';
import { paintCaption, paintShiftTexts, type Caption, type Texts } from './base-reasons.ts';
import { copyColour, paintRests, type Found, type RestsFrame } from './base-roll.ts';
import type { Base } from './base.ts';
import { pedalsOf, stageAt, STOPS, TAKEN, type Rests, type Shows, type Stage } from './fader.ts';
import { frameOf, placesAt, type Frame } from './frame.ts';
import {
  clamp,
  FARTHEST,
  lerp,
  loudnessScale,
  MARGIN,
  positionRows,
  positionsOf,
  zoomAbout,
  type Positions,
  type Rect,
} from './geometry.ts';
import { between, byStanding, paintLevelPedals, paintLevels, type Between } from './level-notes.ts';
import { ShownLevel, type LevelAt } from './level-shown.ts';
import type { Laid } from './level-voice.ts';
import type { Level, LevelNote, Standing } from './levels.ts';
import { ease, Eased, GLIDE, glideTime } from './motion.ts';
import { lightOf, paintGraces, paintNotes, paintPedals, type Light } from './notes.ts';
import { panelBeside, placesOf } from './places.ts';
import { hitAt, noTargets, type Targets } from './pointer.ts';
import type { Remark } from './remarks.ts';
import type { Sounded } from './rendering.ts';
import { AFTER, LANE, PEDAL_ROW, RULER, Sheet, type PedalRows } from './sheet.ts';
import { paintHeader, paintPedalNames, paintPlayhead, paintRuler, type BarAt } from './ruler.ts';
import type { Hit, Marked, RollData, RollNote } from './types.ts';
import { versionCaption } from './versions-said.ts';
import { VersionsOnRoll, type OnVersions } from './versions-roll.ts';
import type { Timeline } from './versions.ts';
import { Lettering } from './words-text.ts';
import { Remarks } from './words.ts';

const PEDALS: PedalRows = [
  ['sustain', 'Ped'],
  ['soft', 'u.c.'],
];
/** Below this much of the stops after the ideas, the roll's own notes are drawn as at the ideas. */
const SHOWN = 0.003;

/** The most rows of remarks about the whole piece shown above the ruler. */
const MOST_LANES = 6;
/** The span shown at first, in ms: a few bars. */
const OPENING_SPAN: Ms = 22000;
/**
 * While playing, the roll pages once the playhead is this close to the right edge (unless it is
 * further than `PAGE_REACH` beyond it, scrolled away), bringing it to `PAGE_LEAD` from the left.
 */
const PAGE_AT = 36;
const PAGE_REACH = 260;
const PAGE_LEAD = 48;

/** When a transition starts: now; without `glide`, or for reduced motion, never, so it is done at once. */
const startOf = (glide: boolean): number => (glide && glideTime() > 0 ? performance.now() : -Infinity);

/** A note sounded a part `t` of the way from one time and loudness to another. */
const towards = (from: Sounded, to: Sounded, t: number): Sounded =>
  t <= 0
    ? from
    : t >= 1
      ? to
      : {
          ms: lerp(from.ms, to.ms, t),
          msEnd: lerp(from.msEnd, to.msEnd, t),
          velocity: lerp(from.velocity, to.velocity, t),
        };

/** A rendering brought out: where it has the notes, on the roll's clock. */
type Brought = { readonly marked: Marked | null; readonly shown: ReadonlyMap<string, Sounded> } | null;

export class RollView {
  readonly #canvas: HTMLCanvasElement;
  readonly #scroller: HTMLElement;
  readonly #spacer: HTMLElement;
  readonly #sheet: Sheet;
  readonly #remarks: Remarks;
  #data: RollData | null = null;
  /** Independent of the zoom: the bars with their beats, the notes loudest first, the positions written on, the pedals. */
  #bars: BarAt[] = [];
  #loudFirst: readonly RollNote[] = [];
  #positions: Positions | null = null;
  #pedals: PedalRows = [];
  /**
   * A zoom under way: between two scales, about a canvas x or (null) towards the roll's start; or, a
   * stop's places being framed, from the moment at the view's middle to another (`middles`), over
   * `lasts`.
   */
  #zooming: {
    readonly from: number;
    readonly to: number;
    readonly start: number;
    readonly scroll: number;
    readonly anchor: number | null;
    readonly middles?: readonly [Ms, Ms];
    readonly lasts: Ms;
  } | null = null;
  /**
   * The reader's own frame while the roll is zoomed out to show a stop's places, and the scroll the
   * roll was left at then, to tell whether the reader has scrolled since; null at the reader's own zoom.
   */
  #own: { readonly frame: Frame; left: number } | null = null;
  /** Whether the piece plays from the line: the notes around it then show. */
  readonly #following = new Eased(0);
  #stage: Stage = stageAt(0);
  /** The chosen idea's passage at a level, where one is set for it (null: the roll's own notes). */
  readonly #local = new ShownLevel();
  /**
   * The level the piece is played at from the line, where it differs from the roll's own notes:
   * drawn around the line while it plays, except in a lit remark's passage.
   */
  readonly #global = new ShownLevel();
  /** The inner voice's level and its sound as far as rendered: at the inner voice, shown alone. */
  #inner: { readonly between: Between; readonly sounding: readonly Laid[] } | null = null;
  /** The size of the chosen idea's panel, and where it was last placed. */
  #line: { readonly w: number; readonly h: number } | null = null;
  #lineWas = '';
  /** Told where the chosen idea's panel is to stand (null: nowhere), whenever that changes. */
  lineAt: (at: { readonly x: number; readonly y: number } | null) => void = () => undefined;
  /** Told after every layout: the ruler's position may have changed. */
  laid: () => void = () => undefined;
  /** What the reconstruction rests on, once built. */
  #base: Base | null = null;
  /** The stop whose places are to be framed once what they are found in is there. */
  #framing: Shows | null = null;
  /** The shift whose hull is emphasized at its correction's stop, by its call; which version of a shift is heard. */
  #shift: string | null = null;
  #heard: Hearing | null = null;
  /** The corrections' texts, drawn over the notes they changed or over the roll. */
  #texts: Texts;
  readonly #versions: VersionsOnRoll;
  /** What lies over the roll at its top, on the canvas: the stop's panel, the zoom. Captions keep clear of it. */
  #over: readonly Rect[] = [];
  /** How a level's notes stand to the chosen idea. */
  #standing: ((note: Pick<LevelNote, 'id' | 'date' | 'pitch'>) => Standing) | null = null;
  #pointed: Marked | null = null;
  #chosen: Marked | null = null;
  #brought: Brought = null;
  /** The notes gliding from where they were drawn to where `#brought` has them. */
  #tween: { readonly from: ReadonlyMap<string, Sounded>; readonly start: number; t: number } | null = null;
  #playhead: { ms: Ms; playing: boolean } = { ms: 0, playing: false };
  #frame = 0;
  /** After a layout change everything is placed at once, without gliding. */
  #fresh = true;
  /** What the last frame drew, for the pointer. */
  #targets: Targets = noTargets();

  constructor(canvas: HTMLCanvasElement, scroller: HTMLElement, spacer: HTMLElement) {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no 2D canvas');
    this.#canvas = canvas;
    this.#scroller = scroller;
    this.#spacer = spacer;
    this.#sheet = new Sheet(context);
    this.#remarks = new Remarks(this.#sheet);
    this.#texts = { said: new Map(), lettering: new Lettering(this.#sheet) };
    this.#versions = new VersionsOnRoll(this.#sheet, scroller, spacer);
    new ResizeObserver(() => {
      this.#resize();
    }).observe(scroller);
    scroller.addEventListener('scroll', () => {
      this.draw();
    });
  }

  /** The roll to show, the remarks over it, and the corrections' texts by the calls they name. */
  set(data: RollData, marked: readonly Marked[], corrections: ReadonlyMap<string, Remark>): void {
    const sheet = this.#sheet;
    this.#data = data;
    this.#remarks.set(data, marked);
    this.#texts = { ...this.#texts, said: corrections };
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
    // in a narrow window less, so a bar is never a finger wide
    sheet.ppt = clamp(sheet.view / OPENING_SPAN, 0.034, 0.09);
    this.#own = null;
    this.#layout();
    if (this.#framing) this.frame(this.#framing);
    this.draw();
  }

  /** What the fader has the roll show. */
  get stage(): Stage {
    return this.#stage;
  }
  set stage(stage: Stage) {
    const before = this.#onVersions !== null;
    this.#stage = stage;
    // the tracks newly shown or gone: the vertical scroll is laid out anew
    if ((this.#onVersions !== null) !== before) this.#layout();
    this.draw();
  }

  /** The versions after the emulation, once the rolls are read. */
  set timeline(timeline: Timeline) {
    this.#versions.timeline = timeline;
    this.#layout();
    if (this.#framing) this.frame(this.#framing);
    this.draw();
  }

  /** The hole of a version pointed at, by its symbol's id; the change pointed at, by its edit's id. */
  pointAtVersions(hole: string | null, change: string | null): void {
    if (hole === this.#versions.hole && change === this.#versions.change) return;
    this.#versions.hole = hole;
    this.#versions.change = change;
    this.draw();
  }

  get #onVersions(): OnVersions | null {
    return this.#versions.on(this.#stage, this.#base !== null);
  }

  /**
   * Shows the chosen idea's passage at a level (levels.ts), or with null as the roll's own notes.
   * With `glide`, shared notes move and the rest fades.
   */
  local(level: Level | null, voiced: number, glide: boolean): void {
    if (this.#local.show(level, voiced, startOf(glide))) this.draw();
  }

  /** The sound of the chosen idea's level as far as rendered, or a guess at it (level-voice.ts). */
  sung(laid: readonly Laid[]): void {
    this.#local.sound(laid, performance.now(), glideTime());
    this.draw();
  }

  /**
   * The level the piece is played at from the line, or with null the roll's own notes, and its
   * voice's sound laid on it.
   */
  global(level: Level | null, voiced: number, glide: boolean, sounding: readonly Laid[] = []): void {
    this.#global.show(level, voiced, startOf(glide));
    this.#global.sound(sounding, performance.now(), glideTime());
    this.draw();
  }

  /** The inner voice's level and its sound as far as rendered. */
  inner(level: Level, laid: readonly Laid[]): void {
    const before = this.#inner;
    const same = before?.between.right === level;
    this.#inner = { between: same ? before.between : between(null, level), sounding: laid };
    for (const { sung } of laid) sung.there.aim(1, performance.now(), glideTime());
    this.draw();
  }

  /** What the reconstruction rests on (base.ts), for the stops after the ideas. */
  set base(base: Base) {
    this.#base = base;
    if (this.#framing) this.frame(this.#framing);
    this.draw();
  }

  /** The shift whose hull is emphasized at its correction's stop, by its call; null for none. */
  set shift(call: string | null) {
    if (call === this.#shift) return;
    this.#shift = call;
    this.draw();
  }

  /** Which version of which shift's stretch sounds; null for none. */
  set heard(heard: Hearing | null) {
    if (heard === this.#heard) return;
    this.#heard = heard;
    this.draw();
  }

  /** How a level's notes stand to the chosen idea; null where none is chosen. */
  stand(standing: ((note: Pick<LevelNote, 'id' | 'date' | 'pitch'>) => Standing) | null): void {
    this.#standing = standing;
    this.draw();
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

  /** Lights the remarks pointed at, chosen and brought out, and dims the others. */
  #relight(): void {
    const held = (marked: Marked): boolean => marked === this.#pointed || marked === this.#chosen;
    this.#remarks.relight(
      (marked) => held(marked) || marked === this.#brought?.marked,
      performance.now(),
      glideTime(),
    );
    // a remark let go no longer holds the pointer, though it may still be drawn lit
    this.#targets.holds = this.#targets.holds.filter(({ marked }) => held(marked));
    this.draw();
  }

  /**
   * Draws the notes where a rendering has them (on the roll's clock), or with null where the fader
   * has them (`#tweened`); `glide` moves them there.
   */
  bring(rendering: Brought, glide: boolean): void {
    if (glide && this.#data && glideTime() > 0) {
      const from = new Map(this.#data.notes.map((note) => [note.id, this.#tweened(note)]));
      this.#tween = { from, start: performance.now(), t: 0 };
    }
    this.#brought = rendering;
    this.#relight();
  }

  /** Where the playhead is on the roll's clock, and whether it moves. */
  playhead(ms: Ms, playing: boolean): void {
    this.#playhead = { ms, playing };
    this.draw();
  }

  get playheadMs(): Ms {
    return this.#playhead.ms;
  }

  /** Whether the piece plays from the line with no idea's passage: the notes around the line then show. */
  follow(on: boolean): void {
    this.#following.aim(on ? 1 : 0, performance.now(), glideTime());
    this.draw();
  }

  /** The roll time at a canvas x. */
  msOf(px: number): Ms {
    return (px - this.#sheet.gutter + this.#scroller.scrollLeft) / this.#sheet.ppt;
  }

  /** The stretch of the roll in view. */
  get inView(): { readonly from: Ms; readonly to: Ms } {
    return { from: this.msOf(this.#sheet.gutter), to: this.msOf(this.#sheet.width) };
  }

  /** Pixels per ms: the current scale, or the one a zoom under way is heading for. */
  get #scale(): number {
    return this.#zooming?.to ?? this.#sheet.ppt;
  }

  /** Zooms by `factor` about a canvas x; without `glide`, at once. The reader's own zoom from then on. */
  zoom(factor: number, anchor: number = (this.#sheet.gutter + this.#sheet.width) / 2, glide = true): void {
    this.#own = null;
    this.#zoomTo(zoomAbout(this.#scale, factor, anchor, this.#sheet.gutter, 0).ppt, anchor, glide);
  }

  /** Fits the whole roll into the window: the reader's own zoom from then on. */
  fit(): void {
    if (!this.#data) return;
    this.#own = null;
    this.#zoomTo(Math.max(FARTHEST, (this.#sheet.view - MARGIN) / this.#data.total), null, true);
  }

  #zoomTo(to: number, anchor: number | null, glide: boolean): void {
    this.#zooming = {
      from: this.#sheet.ppt,
      to,
      start: performance.now(),
      scroll: this.#scroller.scrollLeft,
      anchor,
      lasts: GLIDE,
    };
    if (!glide || glideTime() === 0) this.#zoomOn(Infinity);
    this.draw();
  }

  /** The canvas x of the view's middle. */
  get #middleX(): number {
    return (this.#sheet.gutter + this.#sheet.width) / 2;
  }

  /** How the roll is framed now: the scale it is at or heading for, and the moment at the view's middle. */
  get #framed(): Frame {
    return { ppt: this.#scale, middle: this.msOf(this.#middleX) };
  }

  /**
   * Frames the places a stop's text is about (frame.ts), gliding: at the reader's own zoom where they
   * fit, scrolled to them where they are not in view; else zoomed out to show them all, and back to
   * the reader's own zoom at a stop whose places fit again, or that has none. Until what they are
   * found in is there, it waits for it. While the piece plays the playhead leads, and nothing is framed.
   */
  frame(shows: Shows | null): void {
    this.#framing = this.#playhead.playing ? null : shows;
    if (!this.#framing || !this.#data) return;
    const places = placesAt(this.#framing, this.#base, this.#versions.timeline);
    if (places === null) return;
    this.#framing = null;
    const now = this.#framed;
    const own = this.#own;
    // the reader's own frame: as it was before zooming out, or about where they have scrolled to since
    const scrolled = own !== null && Math.abs(this.#scroller.scrollLeft - own.left) > 2;
    const home =
      own === null ? now : { ppt: own.frame.ppt, middle: scrolled ? now.middle : own.frame.middle };
    const to = frameOf(places, home, this.#sheet.view, FARTHEST);
    this.#own = to.ppt < home.ppt * 0.999 ? { frame: home, left: NaN } : null;
    const from = { ppt: this.#sheet.ppt, middle: now.middle };
    if (Math.abs(to.ppt / from.ppt - 1) < 1e-3 && Math.abs(to.middle - from.middle) * to.ppt < 1) return;
    // the further the zoom, the longer it takes
    const lasts = GLIDE * Math.min(3, 1 + Math.abs(Math.log2(to.ppt / from.ppt)) / 2);
    this.#zooming = {
      from: from.ppt,
      to: to.ppt,
      start: performance.now(),
      scroll: this.#scroller.scrollLeft,
      anchor: null,
      middles: [from.middle, to.middle],
      lasts,
    };
    if (glideTime() === 0) this.#zoomOn(Infinity);
    this.draw();
  }

  /** Advances the zoom under way to `now`. */
  #zoomOn(now: number): void {
    const zooming = this.#zooming;
    if (!zooming) return;
    const t = Math.min(1, (now - zooming.start) / zooming.lasts);
    // geometrically, so every step looks the same
    const factor = (zooming.to / zooming.from) ** ease(t);
    const { gutter } = this.#sheet;
    const { middles } = zooming;
    const next = middles
      ? {
          ppt: zooming.from * factor,
          scrollLeft: Math.max(
            0,
            gutter + lerp(middles[0], middles[1], ease(t)) * zooming.from * factor - this.#middleX,
          ),
        }
      : zooming.anchor === null
        ? { ppt: zooming.from * factor, scrollLeft: zooming.scroll * factor * (1 - ease(t)) }
        : zoomAbout(zooming.from, factor, zooming.anchor, gutter, zooming.scroll);
    const kept = this.#versions.zooming(this.#onVersions);
    this.#sheet.ppt = next.ppt;
    this.#layout();
    kept();
    this.#scroller.scrollLeft = next.scrollLeft;
    if (t < 1) return;
    this.#zooming = null;
    // where a stop's places were framed zoomed out, the scroll it was left at
    if (middles && this.#own) this.#own.left = this.#scroller.scrollLeft;
  }

  /** Scrolls a remark's passage into view, with a little of what precedes it. */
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

  /** Whether a remark shows enough at this zoom to be read and found. */
  readable(marked: Marked): boolean {
    return marked === this.#chosen || this.#remarks.found(marked, this.#scale, this.#sheet.view);
  }

  /** What is drawn at a canvas point. */
  hit(x: number, y: number): Hit {
    return hitAt(this.#targets, x, y, this.#sheet.top, this.#sheet.gutter);
  }

  /** The heights of the panels lying over the roll's top and bottom; the roll keeps its drawing clear of them. */
  set insets({ over, under }: { readonly over: number; readonly under: number }) {
    const sheet = this.#sheet;
    if (sheet.over === over && sheet.under === under) return;
    sheet.over = over;
    sheet.under = under;
    this.#fresh = true;
    this.#layout();
    this.draw();
  }

  /** What lies over the roll at its top, on the canvas; captions over the roll keep clear of it. */
  set over(rects: readonly Rect[]) {
    const key = (all: readonly Rect[]): string =>
      all.map(({ x, y, w, h }) => `${x} ${y} ${w} ${h}`).join(',');
    if (key(rects) === key(this.#over)) return;
    this.#over = rects;
    this.draw();
  }

  /** The size of the chosen idea's panel (null: none); `lineAt` is told where it is to stand. */
  set line(size: { readonly w: number; readonly h: number } | null) {
    if (size?.w === this.#line?.w && size?.h === this.#line?.h) return;
    this.#line = size;
    this.draw();
  }

  /** The ruler's lower edge, from the canvas top. */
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

  /** Draws at the next animation frame, once however often asked. */
  draw(): void {
    if (this.#frame) return;
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0;
      this.#paint();
    });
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

  /** Lays the roll out. */
  #layout(): void {
    const sheet = this.#sheet;
    const data = this.#data;
    if (!data || !this.#positions) return;
    this.#spacer.style.width = `${Math.ceil(sheet.gutter + data.total * sheet.ppt + AFTER)}px`;
    sheet.top = sheet.over + sheet.lanes * LANE + RULER + 6;
    this.#versions.layout(this.#onVersions);
    sheet.foot = sheet.under + 8 + this.#pedals.length * PEDAL_ROW;
    // room above the highest note for lit words
    sheet.head = this.#remarks.any ? clamp(sheet.height * 0.11, 46, 68) : 26;
    const room = sheet.height - sheet.top - sheet.head - sheet.foot;
    sheet.rows = positionRows(room, this.#positions);
    this.#remarks.laidOut();
    this.laid();
  }

  /**
   * A note as drawn now, gliding there: where the brought-out rendering has it, else where the MPM
   * does or, as far as the fader has moved it, where it was played.
   */
  #tweened(note: RollNote): Sounded {
    const to = this.#brought?.shown.get(note.id) ?? towards(note.mpm, note.played, this.#towardsPlayed);
    const from = this.#tween?.from.get(note.id);
    if (!this.#tween || !from) return to;
    return towards(from, to, this.#tween.t);
  }

  /** How far the roll's own notes have moved to where they were played: along the way from the ideas. */
  get #towardsPlayed(): number {
    const { left, move } = this.#stage;
    const shows = STOPS[left.stop].shows.the;
    return shows === 'inner' ? 0 : shows === 'ideas' ? move : 1;
  }

  /** The inner voice, where the fader shows its sound. */
  get #innerShown(): { readonly between: Between; readonly sounding: readonly Laid[] } | null {
    return this.#stage.voice > 0.01 ? this.#inner : null;
  }

  #paint(): void {
    const sheet = this.#sheet;
    const { c } = sheet;
    const data = this.#data;
    const now = performance.now();
    this.#zoomOn(now);
    sheet.left = this.#scroller.scrollLeft;
    this.#versions.scrolled(this.#onVersions);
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

    const lanes = this.#remarks.lanes(now);
    if (Math.min(lanes.rows, MOST_LANES) !== sheet.lanes) {
      sheet.lanes = Math.min(lanes.rows, MOST_LANES);
      this.#fresh = true;
      this.#layout();
    }
    const sounded = (note: RollNote): Sounded => this.#tweened(note);
    const { ms, playing } = this.#playhead;
    const stage = this.#stage;
    const chosen = this.#chosen;
    // the chosen idea's passage at a level, which replaces its own notes
    const local = chosen ? this.#local.at(now) : null;
    const places = placesOf(
      sheet,
      [this.#pointed, chosen, this.#brought?.marked ?? null],
      chosen && local && { marked: chosen, level: local, sounding: this.#local.sounding },
      sounded,
      now,
    );
    const place = places.find(({ marked }) => marked === chosen);
    const beside =
      this.#line && place
        ? panelBeside(
            sheet,
            place,
            this.#remarks.litWords(place.marked, sounded, stage.exaggerated),
            this.#line,
          )
        : null;
    const following = this.#following.at(now);
    const shown = this.#remarks.arrange(
      now,
      this.#fresh ? 0 : glideTime(),
      sounded,
      // past the ideas, the other remarks' words are gone: nothing to keep clear of
      stage.words <= 0.01
        ? []
        : places.map((one) => (beside && one.marked === chosen ? { ...one, also: [beside.frame] } : one)),
      {
        amount: following,
        on: this.#following.target === 1,
        head: ms,
        top: sheet.y(sheet.rows.hi + 1),
        bottom: sheet.y(sheet.rows.lo - 1),
      },
    );
    const { lit, whole } = this.#remarks.lit(shown, now);
    const own = chosen?.own;
    const kept = 1 - (local?.share ?? 0);
    const played = following > 0.01 ? this.#global.at(now) : null;
    const piece = chosen?.remark.about.kind === 'piece';
    const light = lightOf(
      lit.map((one) => (one.own === own ? { ...one, lit: one.lit * kept, kept } : one)),
      piece ? whole * kept : whole,
      following,
      ms,
      stage.roll,
      played?.share ?? 0,
      piece ? stage.notes * kept : stage.notes,
    );
    // on the versions, the staff positions give way to the roll's tracks
    const on = this.#onVersions;
    const staffed = on ? 1 - on.holes : 1;
    // pedals show everywhere for a remark about the whole piece, and from the corrections on
    const everywhere = Math.max(light.rest, pedalsOf(stage)) * staffed;
    const any = Math.max(whole, ...lit.map((one) => one.lit));
    // on the way from the ideas the roll's notes stay, unlit, as the rest goes, until the corrections
    // come and draw them whole
    const staying = STOPS[stage.left.stop].shows.the === 'ideas' && stage.roll < 1;
    const theirs = stage.rests.shown > SHOWN;
    const notes = paintNotes(
      sheet,
      this.#loudFirst,
      staying ? { ...light, note: (note) => (theirs ? 0 : light.unfaded(note)) } : light,
      data.signature,
      sounded,
    );
    paintPedals(sheet, data, this.#pedals, light);
    // a level's pedals in the chosen idea's stretch, in place of the roll's own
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
    paintGraces(sheet, data.graces, light, data.signature);
    c.save();
    c.beginPath();
    c.rect(0, sheet.top - 4, sheet.width, sheet.height - sheet.top + 4);
    c.clip();
    this.#paintLevels(
      data,
      local,
      played,
      light,
      now,
      mine ? { heard: mine.heard, share: local.share } : null,
    );
    const under = this.#paintStops(light);
    const remarks = this.#remarks.paint(shown, {
      any,
      pointed: this.#pointed,
      chosen,
      unlit: stage.words,
      exaggerated: stage.exaggerated,
      staffed,
      chosenAt: beside,
    });
    c.restore();

    paintHeader(sheet);
    const above = this.#remarks.paintWhole(lanes, {
      any,
      unlit: stage.words,
      exaggerated: stage.exaggerated,
    });
    paintRuler(sheet, this.#bars, data.total);
    const head = sheet.x(ms);
    if (playing && head > sheet.width - PAGE_AT && head < sheet.width + PAGE_REACH)
      this.#scroller.scrollLeft += head - sheet.gutter - PAGE_LEAD;
    paintPlayhead(sheet, ms, playing, on?.holes ?? 0);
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
    this.#place(beside?.panel ?? null);
    if (this.#moving(now, playing)) this.draw();
  }

  /**
   * The levels shown: the chosen idea's passage at its level (`mine`: its stretch, and how far the
   * level has taken it), the inner voice alone (its sound, or a guess at it), and around the line
   * the level the piece is played at.
   */
  #paintLevels(
    data: RollData,
    local: LevelAt | null,
    played: LevelAt | null,
    light: Light,
    now: number,
    mine: { readonly heard: readonly [Ms, Ms]; readonly share: number } | null,
  ): void {
    const sheet = this.#sheet;
    const stage = this.#stage;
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
        { sounding: this.#local.sounding, now },
      );
    const inner = this.#innerShown;
    if (inner) {
      // the voice alone, none of the accompaniment, giving way where another voice is drawn: around
      // the line where the level played there shows, and in the chosen idea's passage
      const around = stage.roll > 0.01 ? light.level : (): number => 0;
      const free = (from: Ms, to: Ms): number =>
        (1 - around(from, to)) * (mine && from >= mine.heard[0] && from < mine.heard[1] ? 1 - mine.share : 1);
      paintLevels(
        sheet,
        inner.between,
        { left: 0, right: stage.voice, move: 1, voiced: 1, whole: stage.voice },
        (note) => ('sounded' in note ? 0 : free(note.ms, note.msEnd)),
        data.signature,
        { sounding: inner.sounding, now },
      );
    }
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
        { sounding: this.#global.sounding, now, window: light.levelStretch },
      );
  }

  /**
   * What the stops after the ideas show, on the piano roll: the corrections coming once the ideas
   * have given way, the roll's own notes (as strongly as `light` has them, whatever share of the
   * roll's notes it shows) becoming theirs; the corrections and the choice of take undone one after
   * the other, each with its reason; then the emulation, the preferred take's readings turning into
   * its version's holes, and the versions one after the other, each with what it changed. Returns
   * what can be pointed at.
   */
  #paintStops(light: Light): Found {
    const sheet = this.#sheet;
    const data = this.#data;
    const base = this.#base;
    const { right, rests } = this.#stage;
    const none: Found = { rects: [], things: [] };
    if (!data || !base || rests.shown <= SHOWN) return none;
    const frame: RestsFrame = {
      rests,
      boxed: (note) => (note.note ? light.unfaded(note.note) : 0),
      lit: this.#shift,
      heard: this.#heard,
    };
    const on = this.#onVersions;
    const drawn =
      STOPS[right.stop].shows.the === 'version'
        ? this.#versions.paint(on, { data, base, pedals: this.#pedals, frame })
        : paintRests(sheet, base, frame, this.#pedals, data.signature);
    // each correction's shifts' texts, as much as its reason is said
    const texts = rests.said.steps.flatMap((amount, step) =>
      paintShiftTexts(
        sheet,
        drawn.hung.filter((one) => one.step === step),
        this.#texts,
        amount,
        this.#shift,
      ),
    );
    for (const [caption, amount] of this.#captions(base, rests.said, on))
      paintCaption(sheet, this.#texts.lettering, caption, amount, this.#over);
    return { rects: drawn.rects, things: [...drawn.things, ...texts] };
  }

  /**
   * The captions over the roll, each with how much of it shows: why every note is mapped, why the
   * base text follows the take it does and the colour of each copy, and what a version changed.
   */
  #captions(base: Base, said: Rests['said'], on: OnVersions | null): [Caption, number][] {
    const { palette } = this.#sheet;
    const { choice, preferred } = base.readings;
    const text = (call: string | undefined): Remark | undefined =>
      call === undefined ? undefined : this.#texts.said.get(call);
    const all: [Caption, number][] = [];
    // the mapping's, as much as its correction's reason is said
    for (const [step, { mappings }] of base.corrected.steps.entries()) {
      const amount = said.steps[step] ?? 0;
      if (mappings.length === 0 || amount <= 0.01) continue;
      const mapping = text(mappings[0]?.call);
      all.push([
        {
          said: mapping?.text ?? 'Every note mapped onto another scale of loudness',
          figures: mappings.map(
            ({ points }) =>
              `as read → as mapped: ${points.map(([from, to]) => `${from} → ${to}`).join(', ')}`,
          ),
        },
        amount,
      ]);
    }
    if (said.choice > 0.01) {
      const chosen = text(choice ?? undefined);
      all.push([
        {
          said:
            chosen?.text ?? `Where the takes differ, the base text follows ${TAKEN.at(preferred) ?? 'one'}`,
          figures: [
            ...TAKEN.map((siglum, take) => ({
              colour: copyColour(this.#sheet, take),
              label: `${siglum}${take === preferred ? ', taken' : ''}`,
            })),
            { colour: palette.faint, label: 'read alike' },
          ],
        },
        said.choice,
      ]);
    }
    // what each version changed, while it is marked
    for (const version of on?.timeline.versions ?? []) {
      const amount = (said.changes[version.place] ?? 0) * (on?.holes ?? 0);
      const caption = amount > 0.01 ? versionCaption(version, palette) : null;
      if (caption) all.push([caption, amount]);
    }
    return all;
  }

  /** Tells `lineAt` where the chosen idea's panel stands, when that changes. */
  #place(line: Rect | null): void {
    const at = line ? `${Math.round(line.x)} ${Math.round(line.y)}` : '';
    if (at === this.#lineWas) return;
    this.#lineWas = at;
    this.lineAt(line && { x: Math.round(line.x), y: Math.round(line.y) });
  }

  /** Whether anything is still on its way, so another frame is needed. */
  #moving(now: number, playing: boolean): boolean {
    return (
      playing ||
      this.#remarks.gliding(now) ||
      this.#zooming !== null ||
      this.#tween !== null ||
      this.#local.moving(now) ||
      this.#global.moving(now) ||
      (this.#innerShown?.sounding.some((one) => one.sung.there.moving(now)) ?? false) ||
      this.#following.moving(now)
    );
  }
}

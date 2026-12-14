// The corrections' texts at the Corrections stop, laid out (page/base-words.ts), and the captions
// over the roll at the stops after the ideas (base-reasons.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { captionPlace } from '../src/page/base-reasons.ts';
import { atRest, inView, litOver, unrepeated, type Hung } from '../src/page/base-words.ts';

const LINE = 20;
const room = { top: 50, bottom: 600, left: 22, right: 1000 };
/** As far as the roll reaches. */
const [lo, hi] = [0, 5000];
/** A hull 40 or 100 pixels wide, its top at 300, under a text `w` wide. */
const hung = (xa: number, w: number, wide = 40): Hung => ({ xa, xb: xa + wide, top: 300, w });
/** Where a text stands over a hull whose top is at 300: three pixels above it. */
const OVER = 300 - 3 - LINE / 2;

describe('the corrections’ texts', () => {
  it('stand again at rest only a view’s width on from where the same text stood', () => {
    const label = 'Differenzierung unterhalb der pp-Schwelle';
    const nested = 'Weitere Differenzierung unterhalb der pp-Schwelle';
    const hulls = [
      { text: label, x: 0 },
      { text: nested, x: 10 },
      { text: label, x: 300 },
      { text: nested, x: 320 },
      { text: label, x: 1000 },
      { text: label, x: 1900 },
      { text: label, x: 2100 },
    ];
    // the nested shifts between them do not bring the outer ones' text back
    assert.deepEqual(unrepeated(hulls, 1000), [true, true, false, false, true, false, true]);
    // zoomed out, with the whole roll in view, each once
    assert.deepEqual(unrepeated(hulls, 5000), [true, true, false, false, false, false, false]);
    assert.deepEqual(unrepeated([], 1000), []);
  });
  it('stand whole over the middle of a hull where they are free', () => {
    assert.deepEqual(atRest([hung(100, 150)], LINE, room, lo, hi), [
      { cx: 120, cy: OVER, left: 45, right: 195 },
    ]);
  });
  it('make room for the wider hull’s first: a narrower one’s moves a line up, or is cut, at the least to 96 pixels', () => {
    // over the same place: the narrower hull's text goes a line up
    const [wide, narrow] = atRest([hung(100, 200, 100), hung(210, 200)], LINE, room, lo, hi);
    assert.deepEqual(wide, { cx: 150, cy: OVER, left: 50, right: 250 });
    assert.deepEqual(narrow, { cx: 230, cy: OVER - LINE - 2, left: 130, right: 330 });
    // between two others: cut to what is left between them, kept apart by 14 pixels
    const between = atRest([hung(100, 120, 100), hung(330, 200), hung(420, 120, 100)], LINE, room, lo, hi);
    assert.deepEqual(between[1], { cx: 350, cy: OVER, left: 224, right: 396 });
  });
  it('wait to be pointed at where there is no room for them', () => {
    const one = { ...room, top: 270, bottom: 300 };
    assert.deepEqual(atRest([hung(100, 200, 100), hung(210, 200)], LINE, one, lo, hi)[1], null);
  });
  it('show as much as fits the part of their room in view, fading as it grows narrow', () => {
    const at = (left: number, right: number): ReturnType<typeof inView> =>
      inView({ cx: 0, cy: OVER, left, right }, room);
    assert.deepEqual(at(-50, 150), { from: 22, to: 150, shows: 1 });
    assert.equal(at(-50, 70).shows, 0);
    assert.equal(at(-50, 94).shows, 0.5);
    // a text narrower than the least words are cut to fades as its own width goes
    assert.equal(inView({ cx: 0, cy: OVER, left: 12, right: 52 }, room).shows, 0.5);
  });
  it('stand in full over the part of the hull in view when it is pointed at, inside the room', () => {
    assert.deepEqual(litOver(hung(300, 200), LINE, room), { cx: 320, cy: OVER, left: 22, right: 1000 });
    // a hull going out of view on the left: the text stays within the room
    assert.deepEqual(litOver({ xa: -100, xb: 60, top: 300, w: 200 }, LINE, room).cx, 122);
    // a hull high up: the text stays under the room's top
    assert.equal(litOver({ ...hung(300, 200), top: 40 }, LINE, room).cy, room.top + LINE / 2);
  });
});

describe('a caption over the roll', () => {
  const top = { top: 80, left: 16, right: 1384 };
  /** The stop's panel at the left under the ruler, and the zoom at the right. */
  const panel = { x: 16, y: 78, w: 430, h: 110 };
  const zoom = { x: 1300, y: 78, w: 84, h: 24 };
  it('stands at the top, in the widest stretch beside what lies over the roll', () => {
    assert.deepEqual(captionPlace(top, [panel, zoom], 600, 40), { left: 456, right: 1290, top: 80 });
    // with nothing over the roll, across it
    assert.deepEqual(captionPlace(top, [], 600, 40), { left: 16, right: 1384, top: 80 });
    // what lies over the roll lower down is no matter
    assert.deepEqual(captionPlace(top, [{ ...panel, y: 400 }], 600, 40), { left: 16, right: 1384, top: 80 });
  });
  it('goes under what lies over the roll where the stretch beside it is narrow', () => {
    const narrow = { ...top, right: 700 };
    assert.deepEqual(captionPlace(narrow, [panel, { ...zoom, x: 616 }], 600, 40), {
      left: 16,
      right: 700,
      top: 198,
    });
    // a narrower caption fits beside it
    assert.equal(captionPlace(narrow, [panel, { ...zoom, x: 616 }], 140, 40).top, 80);
  });
});

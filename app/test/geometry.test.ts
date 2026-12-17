// The roll's geometry (page/geometry.ts): loudness as height, staff rows, the hull, remark
// presence, word placement and zooming.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  along,
  BACK,
  CLOSEST,
  enclosed,
  FARTHEST,
  fitted,
  HULL,
  hullOf,
  loudness,
  loudnessScale,
  MARGIN,
  placeWords,
  positionRows,
  positionsOf,
  presence,
  rowsOf,
  shows,
  SHOWS,
  smoothstep,
  solidity,
  STAFF_STEP,
  standing,
  tallness,
  TALLEST,
  zoomAbout,
  type Placed,
  type Words,
} from '../src/page/geometry.ts';

describe('along', () => {
  it('interpolates linearly and extrapolates past both ends', () => {
    assert.equal(along([0, 10, 20], [0, 100, 150], 5), 50);
    assert.equal(along([0, 10, 20], [0, 100, 150], 15), 125);
    assert.equal(along([0, 10, 20], [0, 100, 150], -1), -10);
    assert.equal(along([0, 10, 20], [0, 100, 150], 30), 200);
    assert.equal(along([3], [7], 99), 7);
    assert.equal(along([], [], 5), 5);
  });
});

describe('smoothstep', () => {
  it('goes from 0 to 1, through 0.5 at the middle', () => {
    assert.equal(smoothstep(2, 6, 1), 0);
    assert.equal(smoothstep(2, 6, 4), 0.5);
    assert.equal(smoothstep(2, 6, 9), 1);
  });
});

describe('loudness', () => {
  const velocities = Array.from({ length: 100 }, (_, i) => 20 + i * 0.4);
  const scale = loudnessScale(velocities);
  it('lies two rows over the median at the 98th percentile', () => {
    assert.ok(Math.abs(loudness(scale, scale.level)) < 1e-9);
    const loudest = [...velocities].sort((a, b) => a - b)[98];
    assert.ok(Math.abs(loudness(scale, loudest) - 2) < 1e-9);
  });
  it('is logarithmic: the same rows for every doubling', () => {
    const step = loudness(scale, 40) - loudness(scale, 20);
    assert.ok(Math.abs(loudness(scale, 80) - loudness(scale, 40) - step) < 1e-9);
    assert.ok(Math.abs(step - scale.perOctave) < 1e-9);
  });
  it('draws a note at the median one note tall, and at velocity 127 the tallest', () => {
    assert.ok(Math.abs(tallness(scale, scale.level) - 1) < 1e-9);
    assert.ok(Math.abs(tallness(scale, 127) - TALLEST) < 1e-9);
    const step = tallness(scale, 80) - tallness(scale, 40);
    assert.ok(Math.abs(tallness(scale, 120) - tallness(scale, 60) - step) < 1e-9);
  });
  it('keeps notes visible however soft and bounded however loud', () => {
    assert.equal(tallness(scale, 0.001), 0.3);
    assert.equal(tallness(scale, 1e6), TALLEST);
    assert.equal(solidity(scale, 0.001), 0.3);
    assert.equal(solidity(scale, 1e6), 1);
    assert.ok(solidity(scale, 50) > solidity(scale, 25));
  });
  it('draws a roll played within a narrow range exaggerated without a note too tall, louder ever taller', () => {
    // Grünfeld's velocities lie between 23 and 75, half of them within a few of 37
    const narrow = loudnessScale(Array.from({ length: 100 }, (_, i) => (i < 98 ? 30 + i * 0.2 : 75)));
    const heights = [37, 50, 63, 80, 100, 127].map((velocity) => tallness(narrow, velocity));
    heights.forEach((height, k) => {
      assert.ok(height <= TALLEST && (k === 0 || height > heights[k - 1]));
    });
  });
  it('copes with a single velocity throughout', () => {
    const flat = loudnessScale([30, 30, 30]);
    assert.ok(Number.isFinite(tallness(flat, 30)) && Number.isFinite(tallness(flat, 60)));
  });
});

describe('the staff rows', () => {
  const written = [{ step: 25 }, { step: 42 }, { step: 31 }, { step: 12 }, { step: 27 }];
  it('span the lowest to the highest position written', () => {
    assert.deepEqual(positionsOf(written), { lo: 12, hi: 42 });
    assert.deepEqual(positionsOf([{ step: 30 }]), { lo: 30, hi: 30 });
    assert.deepEqual(positionsOf([]), { lo: 28, hi: 28 });
  });
  it('give each position a row as tall as the room allows, up to a limit', () => {
    const positions = positionsOf(written);
    for (const room of [60, 120, 300, 600]) {
      const rows = positionRows(room, positions);
      assert.deepEqual([rows.lo, rows.hi], [12, 42]);
      assert.ok(rows.rowH <= STAFF_STEP && rows.rowH >= 3);
      assert.ok(Math.abs(rows.unit - rows.rowH * 1.15) < 1e-9);
      // the rows fill the room, the rest padded equally above and below
      const used = rows.rowH * (rows.hi - rows.lo + 1) + 2 * rows.pad;
      assert.ok(Math.abs(used - room) < 1e-6 || rows.rowH === 3, `room ${room}: ${used}`);
    }
    // 31 rows in 124 pixels are four pixels each; in a tall window no taller than the limit
    assert.equal(positionRows(124, positions).rowH, 4);
    const tall = positionRows(600, positions);
    assert.equal(tall.rowH, STAFF_STEP);
    assert.equal(tall.pad, (600 - 31 * STAFF_STEP) / 2);
  });
});

describe('a hull', () => {
  const rects = [
    { x: 100, y: 200, w: 60, h: 10 },
    { x: 180, y: 120, w: 40, h: 10 },
  ];
  const points = hullOf(rects, 0, 1000);
  it('goes along the top and back along the bottom', () => {
    const half = points.length / 2;
    for (let i = 1; i < half; i++) assert.ok(points[i].x > points[i - 1].x);
    for (let i = half + 1; i < points.length; i++) assert.ok(points[i].x < points[i - 1].x);
    assert.equal(points[0].x, points[points.length - 1].x);
  });
  it('encloses every note with a margin', () => {
    const half = points.length / 2;
    for (const r of rects)
      for (let x = r.x; x <= r.x + r.w; x += 4) {
        const i = Math.round((x - points[0].x) / 4);
        const top = points[i].y;
        const bottom = points[points.length - 1 - i].y;
        assert.ok(top <= r.y - 7.9, `over the note at ${x}: ${top}`);
        assert.ok(bottom >= r.y + r.h + 7.9, `under the note at ${x}: ${bottom}`);
      }
    assert.ok(half > 10);
  });
  it('reaches a hull’s margin beyond the notes, within its limits', () => {
    assert.equal(points[0].x, 100 - HULL);
    assert.ok(Math.max(...points.map((p) => p.x)) >= 220 + HULL - 4);
    const cut = hullOf(rects, 150, 200);
    assert.ok(Math.min(...cut.map((p) => p.x)) >= 150);
    assert.ok(Math.max(...cut.map((p) => p.x)) <= 204);
  });
  it('holds its notes and the margin round them, and nothing far from them', () => {
    for (const r of rects) {
      assert.ok(enclosed(points, r.x + r.w / 2, r.y + r.h / 2));
      assert.ok(enclosed(points, r.x + r.w / 2, r.y - 6));
      assert.ok(enclosed(points, r.x + r.w / 2, r.y + r.h + 6));
    }
    for (const [x, y] of [
      [100 - HULL - 2, 205],
      [130, 160 - HULL],
      [400, 160],
      [160, 120 - 2 * HULL],
    ])
      assert.ok(!enclosed(points, x, y), `${x} ${y}`);
  });
});

describe('enclosed', () => {
  const square = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];
  it('tells what lies within an outline from what lies outside it', () => {
    assert.ok(enclosed(square, 5, 5));
    assert.ok(enclosed(square, 0.5, 9.5));
    for (const [x, y] of [
      [-1, 5],
      [11, 5],
      [5, -1],
      [5, 11],
    ])
      assert.ok(!enclosed(square, x, y));
  });
  it('leaves out a hollow the outline goes round', () => {
    // a U: open at the top between x 3 and 7
    const u = [
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 3, y: 7 },
      { x: 7, y: 7 },
      { x: 7, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    assert.ok(!enclosed(u, 5, 3));
    assert.ok(enclosed(u, 5, 9));
    assert.ok(enclosed(u, 1, 3));
  });
  it('holds nothing without an outline', () => {
    assert.ok(!enclosed([], 0, 0));
  });
});

describe('fitted words', () => {
  const measure = (text: string): number => text.length * 10;
  it('are whole where they fit', () => {
    assert.equal(fitted('Hinspielen zur 1', 160, measure), 'Hinspielen zur 1');
  });
  it('are cut with an ellipsis, never after a space', () => {
    assert.equal(fitted('Hinspielen zur 1', 150, measure), 'Hinspielen zur…');
    assert.equal(fitted('Hinspielen zur 1', 120, measure), 'Hinspielen…');
  });
  it('are none where too few letters would remain', () => {
    assert.equal(fitted('Hinspielen zur 1', 40, measure), null);
  });
});

describe('the rows of remarks about the whole piece', () => {
  it('fill each row before starting the next', () => {
    const { places, rows } = rowsOf([100, 100, 100], 10, 260);
    assert.deepEqual(places, [
      { x: 10, row: 0 },
      { x: 136, row: 0 },
      { x: 10, row: 1 },
    ]);
    assert.equal(rows, 2);
  });
  it('are none without remarks, and one for a remark wider than the room', () => {
    assert.equal(rowsOf([], 10, 260).rows, 0);
    assert.deepEqual(rowsOf([900], 10, 260), { places: [{ x: 10, row: 0 }], rows: 1 });
  });
});

describe('zoomAbout', () => {
  it('keeps the moment under the anchor in place', () => {
    const gutter = 75;
    const before = { ppt: 0.03, scrollLeft: 400 };
    const anchor = 500;
    const ms = (anchor - gutter + before.scrollLeft) / before.ppt;
    const after = zoomAbout(before.ppt, 1.3, anchor, gutter, before.scrollLeft);
    assert.ok(Math.abs(after.ppt - 0.039) < 1e-12);
    assert.ok(Math.abs(gutter + ms * after.ppt - after.scrollLeft - anchor) < 1e-9);
  });
  it('stops at its limits and never scrolls before the start', () => {
    assert.equal(zoomAbout(0.2, 10, 100, 75, 0).ppt, CLOSEST);
    assert.equal(zoomAbout(0.003, 0.1, 100, 75, 0).ppt, FARTHEST);
    assert.equal(zoomAbout(0.03, 0.5, 700, 75, 0).scrollLeft, 0);
  });
});

describe('a remark’s presence', () => {
  // a window 1360 wide fits the roll into 1215 pixels
  const room = 1360 - 75 - MARGIN;
  const [from, whole] = shows(room);
  it('is 0 below one passage width on screen and 1 from another', () => {
    assert.deepEqual([from, whole].map(Math.round), [30, 72]);
    assert.equal(presence(0, room), 0);
    assert.equal(presence(from, room), 0);
    assert.equal(presence(whole, room), 1);
    assert.equal(presence(5000, room), 1);
  });
  it('rises smoothly between the two', () => {
    assert.equal(presence((from + whole) / 2, room), 0.5);
    for (let w = from + 1; w <= whole; w++) assert.ok(presence(w, room) > presence(w - 1, room), `at ${w}`);
    assert.ok(presence(from + 1, room) < 0.005 && presence(whole - 1, room) > 0.995);
  });
  it('depends only on the width on screen', () => {
    const ms = 2800;
    for (const ppt of [0.01, 0.02, 0.04])
      assert.equal(presence(ms * ppt, room), presence(2 * ms * (ppt / 2), room));
  });
  it('scales with the fitted roll, so any window shows the same remarks', () => {
    const total = 150000;
    for (const passage of [2000, 4000, 6000, 9000, 20000]) {
      const there = [1215, 255, 1775].map((fitted) => presence((passage * fitted) / total, fitted));
      for (const one of there) assert.ok(Math.abs(one - there[0]) < 1e-9, `${passage} ms`);
    }
    assert.deepEqual(shows(2 * room), [2 * from, 2 * whole]);
    assert.ok(Math.abs(SHOWS[1] / SHOWS[0] - 2.4) < 1e-9);
  });
  it('has a floor in pixels', () => {
    assert.deepEqual(shows(100), [6, 14]);
    assert.equal(presence(6, 100), 0);
    assert.equal(presence(14, 100), 1);
  });
  it('steps back, down to BACK, once the passage is wider than the view', () => {
    const view = 1285;
    assert.equal(standing(300, view), 1);
    assert.equal(standing(view, view), 1);
    assert.equal(standing(2 * view, view), BACK);
    assert.equal(standing(20 * view, view), BACK);
    assert.ok(standing(1.5 * view, view) < 1 && standing(1.5 * view, view) > BACK);
  });
});

describe('placeWords', () => {
  const words = (cx: number, cy: number, w = 120, lo = -1000, hi = 3000): Words => ({
    cx,
    cy,
    w,
    h: 20,
    lo,
    hi,
  });
  const whole = (one: Words, off = 0): Placed => ({ off, left: one.cx - one.w / 2, width: one.w });

  it('leaves words whole in place where they overlap nothing', () => {
    const apart = [words(100, 200), words(900, 200, 700), words(100, 300)];
    assert.deepEqual(
      placeWords(apart, 0, 600),
      apart.map((one) => whole(one)),
    );
  });
  it('moves later words by a line, up before down, then by two', () => {
    const same = [words(100, 200), words(110, 200), words(120, 200), words(130, 200), words(90, 200)];
    assert.deepEqual(
      placeWords(same, 0, 600),
      same.map((one, i) => whole(one, [0, -22, 22, -44, 44][i])),
    );
  });
  it('keeps the first in place and moves the others', () => {
    const [first, second] = placeWords([words(100, 200, 300), words(100, 205, 60)], 0, 600);
    assert.equal(first?.off, 0);
    assert.notEqual(second?.off, 0);
  });
  it('prefers a small cut against a neighbour to a move', () => {
    // the first reaches to 400, the roll to 650: the second lacks room for all of itself
    const [first, second] = placeWords([words(250, 200, 300), words(520, 200, 260, -1000, 650)], 0, 600);
    assert.deepEqual(first, { off: 0, left: 100, width: 300 });
    assert.deepEqual(second, { off: 0, left: 414, width: 236 });
  });
  it('shifts words sideways rather than cut them, while they cover their middle', () => {
    // at the roll's start: in full, from the edge
    assert.deepEqual(placeWords([words(60, 200, 300, 6)], 0, 600), [{ off: 0, left: 6, width: 300 }]);
    // beside a neighbour, with room on the other side
    const [, second] = placeWords([words(100, 200, 200), words(260, 200, 200)], 0, 600);
    assert.deepEqual(second, { off: 0, left: 214, width: 200 });
  });
  it('prefers a move to a large cut, or where their middle is taken', () => {
    const [, far] = placeWords([words(250, 200, 300), words(450, 200, 400, -1000, 650)], 0, 600);
    assert.deepEqual(far, { off: -22, left: 250, width: 400 });
    const [, under] = placeWords([words(250, 200, 300), words(300, 200, 100)], 0, 600);
    assert.deepEqual(under, { off: -22, left: 250, width: 100 });
  });
  it('places words around those kept where they stand, as if placed first', () => {
    const [, second] = placeWords([words(100, 200, 300), words(100, 205, 60)], 0, 600);
    const kept = { xa: -50, xb: 250, ya: 190, yb: 210 };
    assert.deepEqual(placeWords([words(100, 205, 60)], 0, 600, [kept]), [second]);
    assert.deepEqual(placeWords([words(100, 205, 60)], 0, 600), [whole(words(100, 205, 60))]);
  });
  it("cuts words against the roll's ends where no line has room", () => {
    assert.deepEqual(placeWords([words(150, 200, 500, 6, 306)], 0, 600), [{ off: 0, left: 6, width: 300 }]);
  });
  it('keeps words between top and bottom', () => {
    assert.deepEqual(
      placeWords([words(100, 12), words(100, 12)], 0, 600).map((one) => one?.off),
      [0, 22],
    );
    assert.deepEqual(
      placeWords([words(100, 588), words(100, 588)], 0, 600).map((one) => one?.off),
      [0, -22],
    );
  });
  it('returns null where no line is free', () => {
    const many = Array.from({ length: 5 }, () => words(100, 30));
    assert.deepEqual(
      placeWords(many, 0, 62).map((one) => one?.off ?? null),
      [0, 22, null, null, null],
    );
  });
  it('never overlaps words or cuts them to a stub, however crowded', () => {
    const crowd = Array.from({ length: 12 }, (_, i) =>
      words(300 + 37 * (i % 5), 250 + 9 * (i % 3), 90 + 20 * (i % 4)),
    );
    const placed = placeWords(crowd, 0, 600).flatMap((place, i) =>
      place ? [{ ...place, y: crowd[i].cy + place.off, w: crowd[i].w, cx: crowd[i].cx }] : [],
    );
    assert.ok(placed.length >= 10);
    for (const a of placed) {
      assert.ok(a.width >= Math.min(a.w, 96));
      assert.ok(a.left <= a.cx && a.left + a.width >= a.cx, 'over the middle of its passage');
      for (const b of placed)
        assert.ok(
          a === b || a.left + a.width <= b.left || b.left + b.width <= a.left || Math.abs(a.y - b.y) >= 20,
        );
    }
  });
});

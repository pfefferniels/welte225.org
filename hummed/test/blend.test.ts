// The weight of a setting that sounds: it fades in and out from wherever it is, so that the powers
// of one going and one coming sum to one, however soon one fade follows another; the course is what
// an AudioParam plays as linear ramps between its points.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FADE_STEP, Weight } from '../src/playback/blend.ts';
import { seededRandom } from '../src/shared/math.ts';

/** The sum of the powers of several weights at a time. */
const power = (weights: readonly Weight[], time: number): number =>
  weights.reduce((sum, w) => sum + w.at(time) ** 2, 0);

describe('the weight of a setting', () => {
  it('fades in as a sine and out as a cosine, the course straight between points a few ms apart', () => {
    const coming = Weight.fadingIn(10, 0.2);
    const going = new Weight(0, 1);
    going.fadeOut(10, 0.2);
    for (const p of coming.points)
      assert.ok(Math.abs(p.value - Math.sin(((p.time - 10) / 0.2) * (Math.PI / 2))) < 1e-12);
    assert.equal(coming.at(9), 0);
    assert.equal(coming.at(10.2), 1);
    assert.equal(going.at(10), 1);
    assert.equal(going.at(10.2), 0);
    assert.equal(going.end, 10.2);
    assert.equal(coming.end, null);
    for (let i = 1; i < coming.points.length; i++)
      assert.ok(coming.points[i].time - coming.points[i - 1].time <= FADE_STEP + 1e-12);
  });

  it('keeps the powers summing to one through crossfades that follow each other before they end', () => {
    const random = seededRandom(5);
    const lanes = [new Weight(0, 1)];
    let time = 1;
    let worst = 0;
    for (let k = 0; k < 40; k++) {
      // another setting comes in every 10 to 300 ms, each crossfade 10 to 400 ms long
      const length = random.uniform(0.01, 0.4);
      for (const lane of lanes) lane.fadeOut(time, length);
      lanes.push(Weight.fadingIn(time, length));
      const next = time + random.uniform(0.01, 0.3);
      for (let t = time - 0.05; t < next; t += 0.0005) worst = Math.max(worst, Math.abs(power(lanes, t) - 1));
      time = next;
    }
    // straight between points a few ms apart, the cosine and sine sum to one within a hundredth
    assert.ok(worst < 0.01, String(worst));
    // every one but the last has been faded out, and goes for good at the end of its fade
    assert.ok(lanes.slice(0, -1).every((lane) => lane.end !== null));
    assert.equal(lanes.at(-1)?.end, null);
  });

  it('fades a setting still coming in from where it had got to', () => {
    const coming = Weight.fadingIn(0, 0.4);
    const halfway = coming.at(0.213);
    const added = coming.fadeOut(0.213, 0.1);
    // the first point is where it was, reached along the way it was going
    assert.deepEqual(added[0], { time: 0.213, value: halfway });
    const kept = Weight.fadingIn(0, 0.4);
    const onPoint = kept.points[50];
    // where a point is there already, the fade goes on from it
    assert.ok(kept.fadeOut(onPoint.time, 0.1)[0].time > onPoint.time);
    assert.ok(kept.points.includes(onPoint));
    assert.ok(Math.abs(coming.at(0.263) - halfway * Math.cos(Math.PI / 4)) < 0.01);
    assert.equal(coming.at(0.313), 0);
  });

  it('forgets what the audio thread has played', () => {
    const coming = Weight.fadingIn(0, 0.4);
    const before = coming.at(0.31);
    coming.forget(0.3);
    assert.ok(coming.points[0].time <= 0.3);
    assert.equal(coming.at(0.31), before);
  });

  it('knows when it has gone, whatever it has forgotten', () => {
    const going = new Weight(10, 1);
    going.fadeOut(20, 0.4);
    assert.equal(going.end, 20.4);
    going.forget(20.2);
    assert.equal(going.end, 20.4);
    // the audio thread past the end: only the last point is left of the course
    going.forget(20.42);
    assert.equal(going.points.length, 1);
    assert.equal(going.end, 20.4);
    assert.equal(going.at(21), 0);
    // faded out again once it has gone, it stays gone from when it went
    going.fadeOut(22, 0.3);
    assert.equal(going.end, 20.4);
  });
});

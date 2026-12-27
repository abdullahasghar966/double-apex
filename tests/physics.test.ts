import test from 'node:test';
import assert from 'node:assert/strict';
import { apexOf, entryAngle, fly, launchThroughApex } from '../src/sim/shot.ts';
import { circuit, corner, HALF, heroLine, LIMIT, offsetAt, perfect } from '../src/sim/track.ts';
import { best, bestRun, fastest, fastestMiss, fastestRun, offsetsOf, peak, throughOffsets } from '../src/sim/ideal.ts';
import { drive } from '../src/sim/car.ts';
import { heading } from '../src/sim/line.ts';

const widest = (l: typeof best) => Math.max(...l.p.map((p) => Math.abs(offsetAt(p).o)));

test('the film shot is clean, and enters at the angle the copy says', () => {
  const f = fly(perfect);
  assert.ok(f.made && f.swish);
  assert.equal(Math.round(entryAngle(perfect)), 46);
});

test('the same curve is a legal racing line: outside, inside, outside', () => {
  assert.ok(widest(heroLine) < HALF);
  const o = offsetsOf(heroLine, 11);
  assert.ok(o[0] > 0.2 && Math.min(...o) < -0.4 && o[10] > 0.2);
});

test('car and ball are both slowest within 8% of the apex', () => {
  const r = drive(heroLine);
  const u = heroLine.p[r.minIndex].u;
  assert.ok(Math.abs(u - apexOf(perfect).u) < 7.24 * 0.08);
});

test('the target line is legal and scores', () => {
  assert.ok(widest(best) <= LIMIT);
  assert.ok(fly(launchThroughApex(best.p[0], peak(best))).made);
});

test('the fastest line is legal, quicker than the target, and misses', () => {
  assert.ok(widest(fastest) <= LIMIT);
  assert.ok(fastestRun.time < bestRun.time);
  assert.ok(fastestMiss > 0.5);
  assert.ok(!fly(launchThroughApex(fastest.p[0], peak(fastest))).made);
});

test('the best line can be dialled in with the seven sliders', () => {
  const l = throughOffsets(offsetsOf(best, 7));
  assert.ok(drive(l).time - bestRun.time < 0.05);
  assert.ok(fly(launchThroughApex(l.p[0], peak(l))).made);
});

test('the road never folds over itself', () => {
  for (let s = 0; s < circuit.len; s += 0.05) {
    const d = Math.abs(heading(circuit, s, 0.03) - heading(circuit, s + 0.05, 0.03));
    assert.ok(Math.min(d, 2 * Math.PI - d) < 0.12);
  }
  assert.ok(corner.len > 9 && corner.len < 9.2);
});

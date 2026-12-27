import test from 'node:test';
import assert from 'node:assert/strict';
import { BALL_R, apexOf, entryAngle, fly } from '../src/sim/shot.ts';
import { aim, shoot } from '../src/sim/throw.ts';
import { circuit, corner, HALF, heroLine, LIMIT, offsetAt, perfect } from '../src/sim/track.ts';
import { best, bestRun, fastest, fastestMiss, fastestRun, offsetsOf, throughOffsets } from '../src/sim/ideal.ts';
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
  assert.ok(widest(best) <= LIMIT + 0.002);
  assert.ok(shoot(best).made);
});

test('the fastest line is legal, quicker than the target, and misses', () => {
  assert.ok(widest(fastest) <= LIMIT + 0.002);
  assert.ok(fastestRun.time < bestRun.time);
  assert.ok(fastestMiss > 0.5);
  assert.ok(!shoot(fastest).made);
});

test('the best line can be dialled in with the seven sliders', () => {
  const l = throughOffsets(offsetsOf(best, 7));
  assert.ok(drive(l).time - bestRun.time < 0.1);
  assert.ok(shoot(l).made);
});

test('the road never folds over itself', () => {
  for (let s = 0; s < circuit.len; s += 0.05) {
    const d = Math.abs(heading(circuit, s, 0.03) - heading(circuit, s + 0.05, 0.03));
    assert.ok(Math.min(d, 2 * Math.PI - d) < 0.12);
  }
  assert.ok(corner.len > 9 && corner.len < 9.2);
});

test('a dropped ball bounces as high as a regulation ball must', () => {
  const f = fly({ u0: 0, v0: 1.83 + BALL_R, vu: 0, vv: 0 }, { spin: 0, seconds: 1.9 });
  const t = f.events.find((e) => e.kind === 'floor')!.t;
  const top = Math.max(...f.path.filter((_, i) => i * f.dt > t + 0.02).map((p) => p.v)) + BALL_R;
  assert.ok(top > 1.32 && top < 1.42, `rose to ${top.toFixed(2)} m`);
});

test('finishing on the rim mark is straight; wide goes left, tight goes right, and the ring kicks it aside', () => {
  assert.ok(Math.abs(aim(heroLine)) < 0.005);
  const o = offsetsOf(heroLine, 7);
  const end = (d: number) => throughOffsets([...o.slice(0, 6), o[6] + d]);
  assert.ok(aim(end(0.3)) < -0.08 && aim(end(-0.3)) > 0.08);
  const lands = (side: number) => {
    const f = fly(perfect, { side });
    return f.path[Math.round((f.tRim + 0.7) / f.dt)].w;
  };
  // Straight until the net has it. Cords are solved one after another, which leaves a hair of drift.
  const straight = fly(perfect);
  assert.ok(straight.path.every((p, i) => i * straight.dt > straight.tRim || p.w === 0));
  assert.ok(Math.abs(lands(0)) < 0.03);
  assert.ok(Math.abs(lands(0.12)) > 0.3, 'an off-centre hit leaves the plane');
});

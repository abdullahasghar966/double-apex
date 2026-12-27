import test from 'node:test';
import assert from 'node:assert/strict';
import { apexOf, at, BALL_R, entryAngle, fly, G, RIM, RIM_R } from '../src/sim/shot.ts';
import { aim, peak, release, shoot } from '../src/sim/throw.ts';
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

const spray = Array.from({ length: 260 }, (_, i) => ({ ...perfect, vu: perfect.vu + ((i % 26) - 13) * 0.03, vv: perfect.vv + (Math.floor(i / 26) - 5) * 0.09 }));

test('a shot scores exactly when the centre of the ball drops through the ring', () => {
  for (const l of spray) {
    const f = fly(l);
    let through = 0;
    for (let i = 1; i < f.path.length; i++) {
      const [a, b] = [f.path[i - 1], f.path[i]];
      if (Math.hypot(b.u - RIM.u, b.w) > RIM_R + 0.01) continue;
      if (a.v >= RIM.v && b.v < RIM.v) through++;
      if (a.v < RIM.v && b.v >= RIM.v) through--;
    }
    assert.equal(f.made, through > 0);
  }
});

test('no contact ever adds energy', () => {
  for (const l of spray.slice(0, 120)) {
    const f = fly(l);
    const e0 = 0.5 * (l.vu ** 2 + l.vv ** 2) + G * l.v0 + (1 / 3) * (BALL_R * 2.5 * 2 * Math.PI) ** 2;
    const high = Math.max(...f.path.map((p) => p.v));
    assert.ok(G * high <= e0 + 0.05);
    const v = f.path.slice(1).map((p, i) => Math.hypot(p.u - f.path[i].u, p.v - f.path[i].v) / f.dt);
    f.path.slice(1).forEach((p, i) => assert.ok(0.5 * v[i] ** 2 + G * p.v < e0 * 1.03));
  }
});

test('spin changes the bounce, and the same shot always ends the same way', () => {
  const l = { ...perfect, vu: perfect.vu * 1.05 };
  const [a, b] = [fly(l, { spin: 25 }), fly(l, { spin: -25 })];
  const end = (f: ReturnType<typeof fly>) => f.path[Math.round((f.tRim + 0.25) / f.dt)];
  assert.ok(Math.hypot(end(a).u - end(b).u, end(a).v - end(b).v) > 0.03);
  assert.deepEqual(fly(l).path.at(-1), fly(l).path.at(-1));
});

test('left and right are mirror images', () => {
  const [a, b] = [fly(perfect, { side: 0.12 }), fly(perfect, { side: -0.12 })];
  assert.equal(a.made, b.made);
  assert.ok(Math.abs(a.path[700].w + b.path[700].w) < 1e-6);
});

/** Lines a person might draw: the slider positions, pushed about. */
const drawn = Array.from({ length: 60 }, (_, k) => throughOffsets([0.34, 0.06, -0.36, -0.44, -0.38, -0.12, 0.34].map((x, i) => x + Math.sin(k * 1.7 + i * 2.3) * 0.18)));

test('the ball rides the drawn line until it lets go', () => {
  for (const l of [heroLine, best, ...drawn]) {
    const s = shoot(l);
    assert.ok(s.ride > 0.2, 'there is a ride');
    s.path.slice(0, Math.round(s.ride / s.dt)).forEach((p) => {
      const off = Math.min(...l.p.map((q) => Math.hypot(q.u - p.u, q.v - p.v)));
      assert.ok(off < 0.07, `strayed ${off.toFixed(3)} m from the line`);
    });
  }
});

test('it leaves smoothly and tops out at the peak that was drawn', () => {
  for (const l of [heroLine, best, ...drawn]) {
    const s = shoot(l);
    const top = peak(l);
    const a = apexOf(release(l).launch);
    assert.ok(Math.hypot(a.u - top.u, a.v - top.v) < 1e-6);
    const i = Math.round(s.ride / s.dt);
    const v = (j: number) => [(s.path[j + 3].u - s.path[j].u) / (3 * s.dt), (s.path[j + 3].v - s.path[j].v) / (3 * s.dt)];
    const [b, c] = [v(i - 6), v(i + 2)];
    assert.ok(Math.hypot(b[0] - c[0], b[1] - c[1]) < 1.2, 'no jolt at release');
    assert.ok(Math.abs(at(s.release.launch, 0).u - s.path[i].u) < 0.02);
  }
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
  assert.ok(Math.abs(lands(0)) < 1e-9);
  assert.ok(Math.abs(lands(0.12)) > 0.3, 'an off-centre hit leaves the plane');
});

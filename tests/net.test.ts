import test from 'node:test';
import assert from 'node:assert/strict';
import { BALL_R, fly, RIM, type Flight } from '../src/sim/shot.ts';
import { CORDS, HANGING, KNOTS, netAt, STRANDS } from '../src/sim/net.ts';
import { perfect } from '../src/sim/track.ts';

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

const throwAt = (k: number, side = 0) => fly({ ...perfect, vu: perfect.vu * k }, { side });
const makes = [throwAt(1), throwAt(1.012), throwAt(0.99), throwAt(1, 0.09), throwAt(1.02, 0.05)];
const moved = (f: Flight, t: number) => {
  const { knots } = netAt(f.net, t);
  let m = 0;
  for (let i = 0; i < KNOTS * 3; i++) m = Math.max(m, Math.abs(knots[i] - HANGING[i]));
  return m;
};
const speedAt = (f: Flight, v: number) => {
  const i = f.path.findIndex((p, j) => j * f.dt > f.tRim - 0.05 && p.v < v);
  return (f.path[i - 1].v - f.path[i + 1].v) / (2 * f.dt);
};

test('the ball opens the net and is slowed by it, and always drops out of the bottom', () => {
  for (const f of makes) {
    assert.ok(f.made);
    assert.ok(Math.max(...f.net!.frames.map((_, i) => moved(f, f.net!.from + i * f.net!.dt))) > 0.08);
    assert.ok(f.path.some((p, i) => i * f.dt > f.tRim && p.v < 0.2), 'nothing gets stuck');
  }
  const free = Math.sqrt(speedAt(makes[0], RIM.v) ** 2 + 2 * 9.81 * 0.62);
  const out = speedAt(makes[0], RIM.v - 0.62);
  assert.ok(out < free * 0.8 && out > free * 0.4, `left at ${out.toFixed(2)} m/s, ${free.toFixed(2)} with no net`);
});

test('the ball never shows through the cords, and the cords never stretch', () => {
  for (const f of makes)
    f.net!.frames.forEach((k, i) => {
      const p = f.path[Math.min(f.path.length - 1, Math.round((f.net!.from + i * f.net!.dt) / f.dt))];
      for (const [a, b] of CORDS) {
        const mid = [0, 1, 2].map((c) => (k[a * 3 + c] + k[b * 3 + c]) / 2);
        const d = Math.hypot(mid[0] + RIM.u - p.u, mid[1] + RIM.v - p.v, mid[2] - p.w);
        assert.ok(d > BALL_R - 0.012, `cord ${((BALL_R - d) * 1000).toFixed(1)} mm inside the ball`);
        const len = (n: ArrayLike<number>) => Math.hypot(n[a * 3] - n[b * 3], n[a * 3 + 1] - n[b * 3 + 1], n[a * 3 + 2] - n[b * 3 + 2]);
        assert.ok(len(k) < len(HANGING) * 1.15, `stretched to ${(len(k) / len(HANGING)).toFixed(2)}`);
      }
    });
});

test('the net hangs still until it is touched, swings, and comes to rest', () => {
  const f = makes[0];
  assert.ok(moved(f, f.tRim - 0.2) < 1e-6);
  assert.ok(moved(f, f.tRim + 0.15) > 0.05);
  for (const k of [0.99, 1, 1.01, 1.02]) for (const side of [0, 0.05, 0.1]) assert.ok(moved(throwAt(k, side), 9) < 0.02, 'never left tangled');
  // An airball that falls short brushes the front of it from outside.
  assert.ok(!throwAt(0.93).made && throwAt(0.93).net);
  for (let i = 0; i < STRANDS * 3; i++) assert.ok(Number.isFinite(HANGING[i]));
});

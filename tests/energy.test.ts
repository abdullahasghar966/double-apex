import test from 'node:test';
import assert from 'node:assert/strict';
import { BALL_R, fly, G } from '../src/sim/shot.ts';
import { spray } from './spray.ts';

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

import test from 'node:test';
import assert from 'node:assert/strict';
import { apexOf, at } from '../src/sim/shot.ts';
import { peak, release, shoot } from '../src/sim/throw.ts';
import { best, throughOffsets } from '../src/sim/ideal.ts';
import { heroLine } from '../src/sim/track.ts';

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

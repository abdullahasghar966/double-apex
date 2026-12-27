import test from 'node:test';
import assert from 'node:assert/strict';
import { fly, RIM, RIM_R } from '../src/sim/shot.ts';
import { spray } from './spray.ts';

test('a shot scores exactly when the centre of the ball drops through the ring, flatter throws', () => {
  for (const l of spray.slice(0, 130)) {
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

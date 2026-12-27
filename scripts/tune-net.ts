/** Prints what the net does to the ball, and the ball to the net, over a spread of makes. */
import { HANGING, KNOTS, STRANDS, CORDS, type NetTape } from '../src/sim/net.ts';
import { BALL_R, fly, RIM } from '../src/sim/shot.ts';
import { perfect } from '../src/sim/track.ts';

const width = (f: ArrayLike<number>, r: number) => {
  let s = 0;
  for (let i = 0; i < STRANDS; i++) s += Math.hypot(f[(r * STRANDS + i) * 3], f[(r * STRANDS + i) * 3 + 2]);
  return s / STRANDS;
};
const row = (f: ArrayLike<number>, r: number) => {
  let s = 0;
  for (let i = 0; i < STRANDS; i++) s += f[(r * STRANDS + i) * 3 + 1];
  return s / STRANDS;
};
console.log('hanging radii', [0, 1, 2, 3, 4, 5, 6].map((r) => width(HANGING, r).toFixed(3)).join(' '), 'heights', [0, 1, 2, 3, 4, 5, 6].map((r) => row(HANGING, r).toFixed(3)).join(' '));
const deepest = (f: { path: { u: number; v: number; w: number }[]; dt: number }, n: NetTape) => {
  let worst = 0;
  n.frames.forEach((k, i) => {
    const p = f.path[Math.min(f.path.length - 1, Math.round((n.from + i * n.dt) / f.dt))];
    for (const [a, b] of CORDS)
      for (const t of [0, 0.5]) {
        const q = [0, 1, 2].map((c) => k[a * 3 + c] * (1 - t) + k[b * 3 + c] * t);
        worst = Math.max(worst, BALL_R - Math.hypot(q[0] + RIM.u - p.u, q[1] + RIM.v - p.v, q[2] - p.w));
      }
  });
  return worst;
};
for (const [k, side] of [[1, 0], [1.012, 0], [0.99, 0], [1, 0.09], [1.02, 0.05], [1.05, 0], [0.93, 0]]) {
  const t0 = performance.now();
  const f = fly({ ...perfect, vu: perfect.vu * k }, { side });
  const ms = performance.now() - t0;
  const at = (v: number) => f.path.findIndex((p, i) => i * f.dt > f.tRim - 0.1 && p.v < v);
  const sp = (i: number) => (i > 0 ? (f.path[i - 1].v - f.path[i + 1].v) / (2 * f.dt) : NaN);
  const [i0, i1] = [at(RIM.v), at(RIM.v - 0.62)];
  const n = f.net;
  const hem = n ? n.frames.map((x) => row(x, 6)) : [0];
  const calm = n ? n.frames.map((x) => { let m = 0; for (let j = 0; j < KNOTS * 3; j++) m = Math.max(m, Math.abs(x[j] - HANGING[j])); return m; }) : [0];
  console.log(k, side, f.made, `side ${(f.path[i1].u - RIM.u).toFixed(2)} m, along ${((f.path[i1 + 1]?.u - f.path[i1 - 1]?.u) / (2 * f.dt)).toFixed(2)} m/s`, `in ${sp(i0).toFixed(2)} out ${sp(i1).toFixed(2)} through ${((i1 - i0) * f.dt).toFixed(3)}s`, `hem ${Math.min(...hem).toFixed(3)}…${Math.max(...hem).toFixed(3)}`, `moved ${Math.max(...calm).toFixed(3)}, at 0.5/1/1.5s ${[60, 120, 180].map((j) => calm[j]?.toFixed(3))}, end ${calm.at(-1)!.toFixed(3)}`, n ? `poke ${(deepest(f, n) * 1000).toFixed(1)}mm` : '', `${ms.toFixed(0)}ms`, `frames ${n?.frames.length}`);
}
// A net must never hold on to a ball.
let slow = 0;
let worst = '';
let n = 0;
let tangled = 0;
let left = 0;
for (const k of [0.985, 0.99, 0.995, 1, 1.005, 1.01, 1.015, 1.02, 1.03]) for (const lift of [-0.2, 0, 0.3]) for (const side of [0, 0.05, 0.1]) {
  const f = fly({ ...perfect, vu: perfect.vu * k, vv: perfect.vv + lift }, { side });
  if (!f.made) continue;
  n++;
  const end = f.net!.frames.at(-1)!;
  const off = Math.max(...Array.from(end, (x, i) => Math.abs(x - HANGING[i])));
  left = Math.max(left, off);
  if (off > 0.02) tangled++;
  const a = f.path.findIndex((p, i) => i * f.dt > f.tRim - 0.05 && p.v < RIM.v - BALL_R);
  const b = f.path.findIndex((p, i) => i > a && p.v < RIM.v - 0.62);
  const t = b < 0 ? 9 : (b - a) * f.dt;
  if (t > slow) [slow, worst] = [t, `${k} ${lift} ${side}`];
}
console.log(`longest stay ${slow.toFixed(2)} s of ${n} makes (${worst}), ${tangled} left tangled, worst ${(left * 100).toFixed(1)} cm`);

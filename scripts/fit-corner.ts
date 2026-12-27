/**
 * Finds the corner whose road contains the perfect jump shot:
 * outside on the way in, on the kerb at the apex, outside on the way out.
 * Run: node scripts/fit-corner.ts
 */
import { fillet, toLine, sample, resample, heading, type Line } from '../src/sim/line.ts';
import { perfectLaunch, at, timeAtRim, apexOf, entryAngle, type P } from '../src/sim/shot.ts';
import { drive } from '../src/sim/car.ts';

const l = perfectLaunch();
const T = timeAtRim(l)!;
const arc: P[] = Array.from({ length: 121 }, (_, i) => at(l, (i / 120) * T));
console.log('apex', apexOf(l), 'entry', entryAngle(l), 'T', T);

const build = (x: number[]) => {
  const [a1, a2, r, cu, cv] = x;
  const L = 9;
  return fillet([
    { u: cu - Math.cos(a1) * L, v: cv - Math.sin(a1) * L, r: 0 },
    { u: cu, v: cv, r },
    { u: cu + Math.cos(a2) * L, v: cv - Math.sin(a2) * L, r: 0 },
  ], false, 0.05);
};
/** + is outside (left of travel). */
const offset = (c: P[], q: P) => {
  let best = 1e9, b = 1;
  for (let i = 1; i < c.length - 1; i++) { const d = (c[i].u - q.u) ** 2 + (c[i].v - q.v) ** 2; if (d < best) { best = d; b = i; } }
  const tu = c[b + 1].u - c[b - 1].u, tv = c[b + 1].v - c[b - 1].v, n = Math.hypot(tu, tv);
  return ((q.u - c[b].u) * -tv + (q.v - c[b].v) * tu) / n;
};
const want = (i: number) => { const x = i / 120; const m = 0.54; const d = x < m ? (m - x) / m : (x - m) / (1 - m); return -0.5 + 0.92 * Math.min(1, d) ** 1.6; };
const cost = (x: number[]) => {
  if (x[2] < 0.9) return 1e6;
  const c = build(x); let e = 0;
  for (let i = 0; i <= 120; i += 4) { const o = offset(c, arc[i]); e += (o - want(i)) ** 2 + 40 * Math.max(0, Math.abs(o) - 0.52) ** 2; }
  return e;
};
let x = [0.86, 0.78, 1.9, 0.5, 6.2], best = cost(x), step = [0.05, 0.05, 0.3, 0.2, 0.2];
for (let it = 0; it < 220; it++) {
  let hit = false;
  for (let d = 0; d < 5; d++) for (const s of [-1, 1]) { const y = [...x]; y[d] += s * step[d]; const c = cost(y); if (c < best) { best = c; x = y; hit = true; } }
  if (!hit) step = step.map((s) => s * 0.6);
}
const c = build(x);
console.log('corner', { entryDeg: x[0] * 57.2958, exitDeg: x[1] * 57.2958, r: x[2], u: x[3], v: x[4], cost: best });
console.log('offsets', [0, 20, 40, 60, 65, 70, 80, 100, 120].map((i) => offset(c, arc[i]).toFixed(2)).join(' '));
const run = drive(resample(arc, 0.05));
console.log('parabola driven', run.time.toFixed(3), 'min km/h', (run.min * 3.6).toFixed(0), 'latG', run.latG.toFixed(2), 'min at', (run.minIndex / run.v.length).toFixed(2), 'in', (run.v[0] * 3.6).toFixed(0), 'out', (run.v.at(-1)! * 3.6).toFixed(0));

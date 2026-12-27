import { resample, type Line } from './line.ts';
import type { P } from './shot.ts';

/** Interpolating cubic spline through points, chord-length parameterised. Continuous curvature. */
export function spline(p: P[], closed = false, step = 0.05): Line {
  const src = closed ? [...p.slice(-4), ...p, ...p.slice(0, 5)] : p;
  const n = src.length;
  const x = [0];
  for (let i = 1; i < n; i++) x.push(x[i - 1] + Math.hypot(src[i].u - src[i - 1].u, src[i].v - src[i - 1].v));
  const second = (y: number[]) => {
    const m = new Array<number>(n).fill(0);
    const c = new Array<number>(n).fill(0);
    const d = new Array<number>(n).fill(0);
    for (let i = 1; i < n - 1; i++) {
      const h0 = x[i] - x[i - 1];
      const h1 = x[i + 1] - x[i];
      const b = 2 * (h0 + h1) - h0 * c[i - 1];
      c[i] = h1 / b;
      d[i] = (6 * ((y[i + 1] - y[i]) / h1 - (y[i] - y[i - 1]) / h0) - h0 * d[i - 1]) / b;
    }
    for (let i = n - 2; i > 0; i--) m[i] = d[i] - c[i] * m[i + 1];
    return m;
  };
  const us = src.map((q) => q.u);
  const vs = src.map((q) => q.v);
  const mu = second(us);
  const mv = second(vs);
  const out: P[] = [];
  const from = closed ? 4 : 0;
  const to = closed ? 4 + p.length : n - 1;
  for (let i = from; i < to; i++) {
    const h = x[i + 1] - x[i];
    const k = Math.max(2, Math.ceil(h / 0.02));
    for (let j = 0; j < k; j++) {
      const b = j / k;
      const a = 1 - b;
      const e = (y: number[], m: number[]) =>
        a * y[i] + b * y[i + 1] + (((a ** 3 - a) * m[i] + (b ** 3 - b) * m[i + 1]) * h * h) / 6;
      out.push({ u: e(us, mu), v: e(vs, mv) });
    }
  }
  out.push({ u: us[to], v: vs[to] });
  return resample(out, step);
}

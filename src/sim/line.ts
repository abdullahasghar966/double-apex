import type { P } from './shot.ts';

/** Arc-length parameterised polyline. */
export type Line = { p: P[]; s: number[]; len: number; closed: boolean };

export function toLine(p: P[]): Line {
  const s = [0];
  for (let i = 1; i < p.length; i++) s.push(s[i - 1] + Math.hypot(p[i].u - p[i - 1].u, p[i].v - p[i - 1].v));
  const e = p[p.length - 1];
  const closed = p.length > 8 && Math.hypot(e.u - p[0].u, e.v - p[0].v) < 1e-3;
  return { p, s, len: s[s.length - 1], closed };
}

export function sample(l: Line, s: number): P & { i: number } {
  const x = l.closed ? ((s % l.len) + l.len) % l.len : Math.min(l.len, Math.max(0, s));
  let a = 0;
  let b = l.s.length - 1;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (l.s[m] <= x) a = m;
    else b = m;
  }
  const k = (x - l.s[a]) / (l.s[b] - l.s[a] || 1);
  return { u: l.p[a].u + (l.p[b].u - l.p[a].u) * k, v: l.p[a].v + (l.p[b].v - l.p[a].v) * k, i: a };
}

export function heading(l: Line, s: number, h = 0.06): number {
  const a = sample(l, s - h);
  const b = sample(l, s + h);
  return Math.atan2(b.v - a.v, b.u - a.u);
}

export function resample(p: P[], step: number): Line {
  const l = toLine(p);
  const n = Math.max(2, Math.round(l.len / step));
  const out: P[] = [];
  for (let i = 0; i <= n; i++) {
    const q = sample(l, (i / n) * l.len);
    out.push({ u: q.u, v: q.v });
  }
  return toLine(out);
}

/** Gaussian smoothing with reflected ends, so a shaky hand still makes a drivable line. */
export function smooth(l: Line, sigma: number): Line {
  const step = l.len / (l.p.length - 1);
  const r = Math.ceil((sigma * 3) / step);
  const w: number[] = [];
  let sum = 0;
  for (let k = -r; k <= r; k++) {
    const g = Math.exp(-0.5 * ((k * step) / sigma) ** 2);
    w.push(g);
    sum += g;
  }
  const n = l.p.length - 1;
  const get = (i: number): P => {
    if (i < 0) {
      const m = l.p[Math.min(n, -i)];
      return { u: 2 * l.p[0].u - m.u, v: 2 * l.p[0].v - m.v };
    }
    if (i > n) {
      const m = l.p[Math.max(0, 2 * n - i)];
      return { u: 2 * l.p[n].u - m.u, v: 2 * l.p[n].v - m.v };
    }
    return l.p[i];
  };
  const out = l.p.map((_, i) => {
    let u = 0;
    let v = 0;
    for (let k = -r; k <= r; k++) {
      const q = get(i + k);
      u += q.u * w[k + r];
      v += q.v * w[k + r];
    }
    return { u: u / sum, v: v / sum };
  });
  return toLine(out);
}

/** Signed curvature (positive = turning left), per metre. */
export function curvature(l: Line): number[] {
  const n = l.p.length;
  const k = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const a = l.p[i - 1];
    const b = l.p[i];
    const c = l.p[i + 1];
    const abx = b.u - a.u;
    const aby = b.v - a.v;
    const bcx = c.u - b.u;
    const bcy = c.v - b.v;
    const acx = c.u - a.u;
    const acy = c.v - a.v;
    k[i] = (2 * (abx * bcy - aby * bcx)) / (Math.hypot(abx, aby) * Math.hypot(bcx, bcy) * Math.hypot(acx, acy) || 1);
  }
  k[0] = l.closed ? (k[1] + k[n - 2]) / 2 : k[1];
  k[n - 1] = l.closed ? k[0] : k[n - 2];
  return k;
}

/** Closed or open path made of straights joined by constant-radius arcs. */
export function fillet(verts: (P & { r: number })[], closed: boolean, step = 0.05): P[] {
  const out: P[] = [];
  const n = verts.length;
  const line = (a: P, b: P) => {
    const d = Math.hypot(b.u - a.u, b.v - a.v);
    const m = Math.max(1, Math.round(d / step));
    for (let i = 0; i < m; i++) out.push({ u: a.u + ((b.u - a.u) * i) / m, v: a.v + ((b.v - a.v) * i) / m });
  };
  const joints = verts.map((c, i) => {
    if (!closed && (i === 0 || i === n - 1)) return { a: c as P, b: c as P, arc: [] as P[] };
    const p = verts[(i - 1 + n) % n];
    const q = verts[(i + 1) % n];
    const d1 = Math.hypot(p.u - c.u, p.v - c.v);
    const d2 = Math.hypot(q.u - c.u, q.v - c.v);
    const e1 = { u: (p.u - c.u) / d1, v: (p.v - c.v) / d1 };
    const e2 = { u: (q.u - c.u) / d2, v: (q.v - c.v) / d2 };
    const half = Math.acos(Math.max(-1, Math.min(1, e1.u * e2.u + e1.v * e2.v))) / 2;
    const cut = c.r / Math.tan(half);
    const a = { u: c.u + e1.u * cut, v: c.v + e1.v * cut };
    const b = { u: c.u + e2.u * cut, v: c.v + e2.v * cut };
    const bi = { u: e1.u + e2.u, v: e1.v + e2.v };
    const bl = Math.hypot(bi.u, bi.v);
    const o = { u: c.u + (bi.u / bl) * (c.r / Math.sin(half)), v: c.v + (bi.v / bl) * (c.r / Math.sin(half)) };
    const t0 = Math.atan2(a.v - o.v, a.u - o.u);
    let dt = Math.atan2(b.v - o.v, b.u - o.u) - t0;
    while (dt > Math.PI) dt -= 2 * Math.PI;
    while (dt < -Math.PI) dt += 2 * Math.PI;
    const m = Math.max(2, Math.round((Math.abs(dt) * c.r) / step));
    const arc: P[] = [];
    for (let k = 0; k < m; k++) arc.push({ u: o.u + c.r * Math.cos(t0 + (dt * k) / m), v: o.v + c.r * Math.sin(t0 + (dt * k) / m) });
    return { a, b, arc };
  });
  for (let i = 0; i < n; i++) {
    out.push(...joints[i].arc);
    if (i < n - 1 || closed) line(joints[i].b, joints[(i + 1) % n].a);
  }
  if (!closed) out.push(verts[n - 1]);
  else out.push({ ...out[0] });
  return out;
}

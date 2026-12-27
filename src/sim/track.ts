import { fillet, toLine, sample, resample, heading, type Line } from './line.ts';
import { perfectLaunch, at, timeAtRim, type P } from './shot.ts';

/** Half the road width, at court scale (13 m wide full size). */
export const HALF = 0.65;
export const CAR_HALF = 0.1;
/** Beyond this offset all four wheels are over the white line. */
export const LIMIT = HALF + CAR_HALF;

/** Straights and radii. The first corner comes from scripts/fit-corner.ts. */
const VERTS = [
  { u: 0.205, v: 7.189, r: 2.722 },
  { u: 7.35, v: -2.73, r: 1.35 },
  { u: 5.5, v: -5.35, r: 1.35 },
  { u: 1.7, v: -4.15, r: 3.2 },
  { u: -2.3, v: -5.5, r: 3.6 },
  { u: -6.0, v: -5.5, r: 1.35 },
  { u: -7.55, v: -4.14, r: 1.2 },
];

export const circuit: Line = resample(fillet(VERTS, true, 0.03), 0.05);

function nearest(q: P, from = 0, to = circuit.p.length - 1): number {
  let best = Infinity;
  let b = from;
  for (let i = from; i <= to; i++) {
    const d = (circuit.p[i].u - q.u) ** 2 + (circuit.p[i].v - q.v) ** 2;
    if (d < best) {
      best = d;
      b = i;
    }
  }
  return b;
}

/** Signed distance from the centreline. Positive is the outside of the corner. */
export function offsetAt(q: P, c: Line = corner): { o: number; s: number } {
  let best = Infinity;
  let b = 0;
  for (let i = 0; i < c.p.length; i++) {
    const d = (c.p[i].u - q.u) ** 2 + (c.p[i].v - q.v) ** 2;
    if (d < best) {
      best = d;
      b = i;
    }
  }
  const a = c.p[Math.max(0, b - 1)];
  const e = c.p[Math.min(c.p.length - 1, b + 1)];
  const tu = e.u - a.u;
  const tv = e.v - a.v;
  const n = Math.hypot(tu, tv) || 1;
  const du = q.u - c.p[b].u;
  const dv = q.v - c.p[b].v;
  return { o: (-du * tv + dv * tu) / n, s: c.s[b] + (du * tu + dv * tv) / n };
}

export function fromTrack(c: Line, s: number, o: number): P {
  const p = sample(c, s);
  const h = heading(c, s);
  return { u: p.u - Math.sin(h) * o, v: p.v + Math.cos(h) * o };
}

/** The perfect shot, laid on the ground. */
export const perfect = perfectLaunch();
export const perfectTime = timeAtRim(perfect)!;
export const heroLine: Line = resample(
  Array.from({ length: 241 }, (_, i) => at(perfect, (i / 240) * perfectTime)),
  0.05,
);

/** The piece of circuit between the release point and the rim. */
const lift = (() => {
  // Rotate the array so the corner never straddles the seam.
  const n = circuit.p.length - 1;
  const seam = Math.floor(n / 2);
  const p = Array.from({ length: n + 1 }, (_, i) => circuit.p[(i + seam) % n]);
  return toLine(p);
})();
const pick = (q: P) => {
  let best = Infinity;
  let b = 0;
  lift.p.forEach((c, i) => {
    const d = (c.u - q.u) ** 2 + (c.v - q.v) ** 2;
    if (d < best) {
      best = d;
      b = i;
    }
  });
  return b;
};
const i0 = pick(heroLine.p[0]);
const i1 = pick(heroLine.p[heroLine.p.length - 1]);
export const corner: Line = toLine(lift.p.slice(i0, i1 + 1));
export { nearest };

import { corner, fromTrack, offsetAt } from './track.ts';
import type { Line } from './line.ts';
import { spline } from './spline.ts';
import { drive } from './car.ts';
import { RIM, at, timeAtRim } from './shot.ts';
import { peak, release } from './throw.ts';

/**
 * Offsets across the road, gate to gate, found by scripts/fit-ideal.ts under the
 * same track limits the player has.
 */
export const FASTEST = [0.747, 0.467, 0.094, -0.369, -0.64, -0.735, -0.692, -0.508, -0.15, 0.351, 0.73];
/** The quickest one that also drops the ball through the rim. */
export const BEST = [0.747, 0.593, 0.294, -0.186, -0.537, -0.71, -0.739, -0.625, -0.34, 0.109, 0.447];

export const throughOffsets = (o: number[]): Line =>
  spline(o.map((x, i) => fromTrack(corner, (i / (o.length - 1)) * corner.len, x)));

/** Reads a line back as offsets at evenly spaced stations along the road. */
export const offsetsOf = (l: Line, n: number): number[] => {
  const at = l.p.map((p) => offsetAt(p));
  return Array.from({ length: n }, (_, i) => {
    const s = (i / (n - 1)) * corner.len;
    return at.reduce((a, b) => (Math.abs(b.s - s) < Math.abs(a.s - s) ? b : a)).o;
  });
};

export { peak };
const missOf = (l: Line) => {
  const q = release(l).launch;
  const t = timeAtRim(q);
  return t === null ? Infinity : at(q, t).u - RIM.u;
};
export const fastest = throughOffsets(FASTEST);
export const fastestRun = drive(fastest);
/** How far past the rim the fastest line throws the ball, in metres. */
export const fastestMiss = missOf(fastest);
export const best = throughOffsets(BEST);
export const bestRun = drive(best);

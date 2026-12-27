import { corner, fromTrack, offsetAt } from './track.ts';
import type { Line } from './line.ts';
import { spline } from './spline.ts';
import { drive } from './car.ts';
import { RIM, at, launchThroughApex, timeAtRim, type P } from './shot.ts';

/**
 * Offsets across the road, gate to gate, found by scripts/fit-ideal.ts under the
 * same track limits the player has.
 */
const FASTEST = [0.735, 0.442, 0.071, -0.375, -0.623, -0.695, -0.625, -0.408, -0.025, 0.444, 0.735];
/** The quickest one that also drops the ball through the rim. */
const BEST = [0.634, 0.463, 0.196, -0.208, -0.492, -0.625, -0.628, -0.499, -0.204, 0.227, 0.53];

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

export const peak = (l: Line): P => l.p.reduce((a, b) => (b.v > a.v ? b : a));

const missOf = (l: Line) => {
  const q = launchThroughApex(l.p[0], peak(l));
  const t = timeAtRim(q);
  return t === null ? Infinity : at(q, t).u - RIM.u;
};
export const fastest = throughOffsets(FASTEST);
export const fastestRun = drive(fastest);
/** How far past the rim the fastest line throws the ball, in metres. */
export const fastestMiss = missOf(fastest);
export const best = throughOffsets(BEST);
export const bestRun = drive(best);

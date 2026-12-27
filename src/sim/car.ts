import { curvature, type Line } from './line.ts';

/** The track is painted at 1:10. The car is simulated full size. */
export const SCALE = 10;

const MU = 1.9; // tyre grip
const AERO = 0.00327; // downforce, as extra g per (m/s)²
const POWER = 940; // W per kg
const DRAG = 0.0011;
const G = 9.81;
const V_MAX = 66;

const grip = (v: number) => MU * (G + AERO * v * v);

export type Run = {
  /** Speed in m/s at every point of the line. */
  v: number[];
  /** Elapsed time at every point. */
  t: number[];
  time: number;
  min: number;
  minIndex: number;
  /** Peak sideways load in g. */
  latG: number;
};

/**
 * Quasi-steady-state lap simulation: find the grip-limited speed at every
 * point, then sweep forwards for traction and backwards for braking.
 */
export function drive(line: Line, closed = false): Run {
  const n = line.p.length;
  const k = curvature(line).map((x) => Math.abs(x) / SCALE);
  const ds = (line.len * SCALE) / (n - 1);
  const v = k.map((c) => {
    const d = c - MU * AERO;
    return d <= 0 ? V_MAX : Math.min(V_MAX, Math.sqrt((MU * G) / d));
  });
  const spare = (i: number) => {
    const g = grip(v[i]);
    const lat = v[i] * v[i] * k[i];
    return Math.sqrt(Math.max(0, 1 - (lat / g) ** 2)) * g;
  };
  const laps = closed ? 2 : 1;
  for (let j = 1; j < n * laps; j++) {
    const i = (j - 1) % n;
    const q = j % n;
    const a = Math.min(0.62 * spare(i), POWER / Math.max(8, v[i])) - DRAG * v[i] * v[i];
    v[q] = Math.min(v[q], Math.sqrt(Math.max(1, v[i] * v[i] + 2 * a * ds)));
  }
  for (let j = n * laps - 1; j > 0; j--) {
    const i = j % n;
    const q = (j - 1) % n;
    const a = 0.95 * spare(i) + DRAG * v[i] * v[i];
    v[q] = Math.min(v[q], Math.sqrt(v[i] * v[i] + 2 * a * ds));
  }
  const t = [0];
  let minIndex = 0;
  let latG = 0;
  for (let i = 1; i < n; i++) {
    t.push(t[i - 1] + (2 * ds) / (v[i] + v[i - 1]));
    if (v[i] < v[minIndex]) minIndex = i;
    latG = Math.max(latG, (v[i] * v[i] * k[i]) / G);
  }
  return { v, t, time: t[n - 1], min: v[minIndex], minIndex, latG };
}

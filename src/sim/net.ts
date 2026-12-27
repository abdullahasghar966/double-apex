/**
 * The net. Twelve strands hang from the ring and are knotted into diamonds: 84 knots,
 * each a small weight, joined by cords that can go slack but cannot stretch. The ball
 * and the cords push on each other through contact and friction, so whatever speed the
 * ball loses, the net has taken. Positions are metres from the middle of the ring.
 */
import { BALL_R, RIM, RIM_R } from './size.ts';

export const STRANDS = 12;
export const RINGS = 7;
export const KNOTS = STRANDS * RINGS;
export const CORD_R = 0.0046;
const DROP = 0.45;
/** From the hooks to the hem. The last rings are narrower than the ball and its cords: it has to push through. */
const RADII = [RIM_R + 0.004, 0.2, 0.169, 0.142, 0.124, 0.119, 0.121];
/** The hinge at the glass that a breakaway ring turns about. */
export const HINGE = RIM_R + 0.152;

/** Heavy braided nylon, about 300 g below the hooks. */
const KNOT_KG = 0.3 / (KNOTS - STRANDS);
export const BALL_KG = 0.62;
const SHELL = 2 / 3;
const GRIP = 0.15;
const G = 9.81;
/** Air on the cords, and the rub of the braid. */
const DRAG = 7;
/** The set of the braid: a tied net remembers its shape and shakes itself out, however it was turned over. Newtons per metre per kilogram. */
const HOME = 200;

export type Ball = { u: number; v: number; w: number; vu: number; vv: number; vw: number; su: number; sv: number; sw: number };

const start = new Float64Array(KNOTS * 3);
for (let r = 0; r < RINGS; r++)
  for (let i = 0; i < STRANDS; i++) {
    const a = ((i + (r % 2) * 0.5) / STRANDS) * Math.PI * 2;
    start.set([Math.cos(a) * RADII[r], -0.012 - (DROP * r) / (RINGS - 1), Math.sin(a) * RADII[r]], (r * STRANDS + i) * 3);
  }

/** Every cord, knot to knot. */
export const CORDS: [number, number][] = [];
const ends: number[] = [];
/** Length at rest, then metres per newton: pulled tight, pushed slack. */
const give: number[] = [];
const join = (a: number, b: number, pull: number, push: number) => {
  const d = (k: number) => start[a * 3 + k] - start[b * 3 + k];
  ends.push(a * 3, b * 3);
  give.push(Math.hypot(d(0), d(1), d(2)), pull, push);
};
for (let r = 0; r < RINGS; r++)
  for (let i = 0; i < STRANDS; i++) {
    const a = r * STRANDS + i;
    if (r < RINGS - 1)
      for (const b of [(r + 1) * STRANDS + i, (r + 1) * STRANDS + ((i + (r % 2 ? 1 : STRANDS - 1)) % STRANDS)]) {
        CORDS.push([a, b]);
        join(a, b, 0, 0.008);
      }
    // The stiffness of the braid at each knot, which keeps the diamonds open.
    if (r) join(a, r * STRANDS + ((i + 1) % STRANDS), 0.015, 0.025);
    if (r < RINGS - 2) join(a, (r + 2) * STRANDS + i, 0.025, 0.025);
  }

const ENDS = Int32Array.from(ends);
const GIVE = Float64Array.from(give);
const LINKS = ends.length / 2;
const TOP = STRANDS * 3;

/** How it hangs with nothing touching it: left to settle once, under its own weight. */
let hanging: Float64Array | null = null;

export class Net {
  readonly pos: Float64Array;
  private old = new Float64Array(KNOTS * 3);
  private vel = new Float64Array(KNOTS * 3);
  /** How far the ring is bent down at its hinge, in radians. */
  tilt = 0;
  private tiltV = 0;
  private flip = false;

  constructor() {
    this.pos = Float64Array.from(hanging ?? start);
  }

  /** The ball lands on the ring at `speed`, pushing it down. */
  knock(speed: number): void {
    this.tiltV += speed * 0.3;
  }

  /** True while any of the ball could be touching a cord. */
  static near(u: number, v: number, w: number): boolean {
    return v < RIM.v + BALL_R && v > RIM.v - DROP - BALL_R - 0.2 && Math.hypot(u - RIM.u, w) < RIM_R + BALL_R + 0.12;
  }

  /** One step of `h` seconds. The ball, if it is given, is pushed back. */
  step(h: number, ball: Ball | null, damp = DRAG): void {
    const { pos, old, vel } = this;
    this.tiltV += (-this.tilt * 900 - this.tiltV * 9) * h;
    this.tilt = Math.max(-0.06, Math.min(0.06, this.tilt + this.tiltV * h));
    for (let i = 0; i < STRANDS * 3; i += 3) pos[i + 1] = start[i + 1] + (start[i] - HINGE) * this.tilt;
    const keep = 1 - damp * h;
    for (let i = STRANDS * 3; i < pos.length; i += 3) {
      vel[i + 1] -= G * h;
      for (let k = i; k < i + 3; k++) {
        vel[k] += (start[k] - pos[k]) * HOME * h;
        old[k] = pos[k];
        vel[k] *= keep;
        pos[k] += vel[k] * h;
      }
    }
    this.flip = !this.flip;
    if (ball) {
      // Contact and cords argue it out, and contact has the last word.
      this.touch(h, ball);
      this.bind(h);
      this.touch(h, ball);
    } else this.bind(h);
    for (let k = STRANDS * 3; k < pos.length; k++) vel[k] = (pos[k] - old[k]) / h;
  }

  /** Pulls every cord back to its length. Alternate steps sweep up, then down, so the hem never lags behind the hooks. */
  private bind(h: number): void {
    const { pos } = this;
    const m = 1 / KNOT_KG;
    const hh = 1 / (h * h);
    for (let q = 0; q < LINKS; q++) {
      const l = this.flip ? LINKS - 1 - q : q;
      const a = ENDS[l * 2];
      const b = ENDS[l * 2 + 1];
      const x = pos[a] - pos[b];
      const y = pos[a + 1] - pos[b + 1];
      const z = pos[a + 2] - pos[b + 2];
      const d = Math.sqrt(x * x + y * y + z * z) || 1e-9;
      const c = d - GIVE[l * 3];
      const wa = a < TOP ? 0 : m;
      const wb = b < TOP ? 0 : m;
      const k = -c / (wa + wb + GIVE[l * 3 + (c > 0 ? 1 : 2)] * hh) / d;
      pos[a] += wa * k * x;
      pos[a + 1] += wa * k * y;
      pos[a + 2] += wa * k * z;
      pos[b] -= wb * k * x;
      pos[b + 1] -= wb * k * y;
      pos[b + 2] -= wb * k * z;
    }
  }

  /** Every cord against the ball: the nearest point is pushed out, the ball is pushed back, and the skin drags the cord along. */
  private touch(h: number, ball: Ball): void {
    const { pos, old } = this;
    const reach = BALL_R + CORD_R;
    const m = 1 / KNOT_KG;
    const mb = 1 / BALL_KG;
    for (let q = 0; q < CORDS.length; q++) {
      const c = CORDS[this.flip ? CORDS.length - 1 - q : q];
      const a = c[0] * 3;
      const b = c[1] * 3;
      const ax = pos[a] - ball.u + RIM.u;
      const ay = pos[a + 1] - ball.v + RIM.v;
      const az = pos[a + 2] - ball.w;
      const ex = pos[b] - pos[a];
      const ey = pos[b + 1] - pos[a + 1];
      const ez = pos[b + 2] - pos[a + 2];
      const t = Math.max(0, Math.min(1, -(ax * ex + ay * ey + az * ez) / (ex * ex + ey * ey + ez * ez || 1)));
      // From the middle of the ball to the cord.
      let nx = ax + ex * t;
      let ny = ay + ey * t;
      let nz = az + ez * t;
      const d = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (d >= reach || d < 1e-9) continue;
      nx /= d;
      ny /= d;
      nz /= d;
      const wa = c[0] < STRANDS ? 0 : m * (1 - t);
      const wb = c[1] < STRANDS ? 0 : m * t;
      const wc = wa * (1 - t) + wb * t;
      const push = (reach - d) / (wc + mb);
      // How far the skin has slipped past the cord in this step.
      const sx = ball.vu + BALL_R * (ball.sv * nz - ball.sw * ny);
      const sy = ball.vv + BALL_R * (ball.sw * nx - ball.su * nz);
      const sz = ball.vw + BALL_R * (ball.su * ny - ball.sv * nx);
      const moved = (k: number) => (pos[a + k] - old[a + k]) * (1 - t) + (pos[b + k] - old[b + k]) * t;
      let tx = sx * h - (c[0] < STRANDS ? 0 : moved(0));
      let ty = sy * h - (c[0] < STRANDS ? 0 : moved(1));
      let tz = sz * h - (c[0] < STRANDS ? 0 : moved(2));
      const tn = tx * nx + ty * ny + tz * nz;
      tx -= tn * nx;
      ty -= tn * ny;
      tz -= tn * nz;
      const slip = Math.sqrt(tx * tx + ty * ty + tz * tz);
      const drag = slip > 1e-9 ? Math.min(slip / (wc + mb * (1 + 1 / SHELL)), GRIP * push) / slip : 0;
      tx *= drag;
      ty *= drag;
      tz *= drag;
      const px = nx * push + tx;
      const py = ny * push + ty;
      const pz = nz * push + tz;
      pos[a] += wa * px;
      pos[a + 1] += wa * py;
      pos[a + 2] += wa * pz;
      pos[b] += wb * px;
      pos[b + 1] += wb * py;
      pos[b + 2] += wb * pz;
      ball.u -= mb * px;
      ball.v -= mb * py;
      ball.w -= mb * pz;
      ball.vu -= (mb * px) / h;
      ball.vv -= (mb * py) / h;
      ball.vw -= (mb * pz) / h;
      // The same drag, taken off the spin.
      const k = 1 / (SHELL * BALL_KG * BALL_R * h);
      ball.su -= k * (ny * tz - nz * ty);
      ball.sv -= k * (nz * tx - nx * tz);
      ball.sw -= k * (nx * ty - ny * tx);
    }
  }
}

{
  const n = new Net();
  for (let i = 0; i < 2400; i++) n.step(1 / 1920, null, 14);
  hanging = n.pos;
}
export const HANGING: ArrayLike<number> = hanging;

/** What the net and the ring did during one shot. */
export type NetTape = { /** Time of the first frame, just before anything moves. */ from: number; dt: number; frames: Float32Array[]; tilt: number[] };

const pose = Float32Array.from(hanging);
/** The net and ring at time `t`, blended between frames so that slow motion stays smooth. The array is reused. */
export function netAt(tape: NetTape | null, t: number): { knots: Float32Array; tilt: number; still: boolean } {
  const x = tape ? (t - tape.from) / tape.dt : -1;
  if (!tape || x <= 0) {
    pose.set(HANGING);
    return { knots: pose, tilt: 0, still: true };
  }
  const n = tape.frames.length - 1;
  const i = Math.min(n, Math.floor(x));
  const j = Math.min(n, i + 1);
  const k = Math.min(1, x - i);
  const [a, b] = [tape.frames[i], tape.frames[j]];
  for (let q = 0; q < pose.length; q++) pose[q] = a[q] + (b[q] - a[q]) * k;
  return { knots: pose, tilt: tape.tilt[i] + (tape.tilt[j] - tape.tilt[i]) * k, still: i === n };
}

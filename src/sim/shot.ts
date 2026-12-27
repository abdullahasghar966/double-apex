/**
 * The jump shot. Units are metres at court scale, on the plane (u, v):
 * u runs from the shooter to the rim, v is height above the floor.
 */
import { Net, type Ball, type NetTape } from './net.ts';
import { BALL_R, RIM, RIM_R, WIRE_R, type P } from './size.ts';

export { BALL_R, RIM, RIM_R, WIRE_R, type P };

export const G = 9.81;
export const RELEASE: P = { u: -3.62, v: 2.2 };
export const BOARD_U = RIM.u + RIM_R + 0.152;
export const BOARD_LOW = 2.9;
export const BOARD_HIGH = 3.97;
const BOARD_HALF = 0.915;

export type Launch = { u0: number; v0: number; vu: number; vv: number };

/** The one throw that leaves `from` at `deg` and drops through the rim centre. */
export function perfectLaunch(from: P = RELEASE, deg = 51.5): Launch {
  const a = (deg * Math.PI) / 180;
  const d = RIM.u - from.u;
  const h = RIM.v - from.v;
  const s2 = (G * d * d) / (2 * Math.cos(a) ** 2 * (d * Math.tan(a) - h));
  const s = Math.sqrt(s2);
  return { u0: from.u, v0: from.v, vu: s * Math.cos(a), vv: s * Math.sin(a) };
}

/** A throw is fully decided by where it starts and where it peaks. */
export function launchThroughApex(from: P, apex: P): Launch {
  const rise = Math.max(0.05, apex.v - from.v);
  const vv = Math.sqrt(2 * G * rise);
  const vu = Math.max(0.4, (apex.u - from.u) / (vv / G));
  return { u0: from.u, v0: from.v, vu, vv };
}

export const at = (l: Launch, t: number): P => ({
  u: l.u0 + l.vu * t,
  v: l.v0 + l.vv * t - 0.5 * G * t * t,
});
export const speedAt = (l: Launch, t: number) => Math.hypot(l.vu, l.vv - G * t);
export const apexOf = (l: Launch): P => at(l, l.vv / G);

/** Time at which the falling ball is level with the rim, or null if it never gets there. */
export function timeAtRim(l: Launch): number | null {
  const disc = l.vv * l.vv - 2 * G * (RIM.v - l.v0);
  if (disc < 0) return null;
  return (l.vv + Math.sqrt(disc)) / G;
}

export function entryAngle(l: Launch): number {
  const t = timeAtRim(l);
  if (t === null) return 0;
  return (Math.atan2(-(l.vv - G * t), l.vu) * 180) / Math.PI;
}

export type Contact = { t: number; kind: 'rim' | 'board' | 'net' | 'floor'; speed: number };
export type Flight = {
  /** Ball centre every `dt` seconds. `w` is sideways, out of the plane of the shot. */
  path: (P & { w: number })[];
  /** Rotation about the sideways axis at the same instants. Positive is backspin. */
  turn: number[];
  dt: number;
  made: boolean;
  /** Went in without touching iron or glass. */
  swish: boolean;
  /** Went in, glass first. */
  bank: boolean;
  /** What it touched before the outcome was settled. */
  touched: { rim: number; board: number };
  /** Distance past (+) or short of (−) the rim centre at rim height, had nothing been in the way. */
  miss: number | null;
  events: Contact[];
  tRim: number;
  /** When there was no longer any doubt. */
  settledAt: number;
  /** Every knot of the net while it was moving. Null if nothing touched it. */
  net: NetTape | null;
};

/** How surfaces give energy back (`e`) and grip a spinning ball (`mu`). See scripts/tune-shot.ts. */
export type Surface = { e: number; mu: number };
export const SURFACES = {
  /** A breakaway ring flexes, so it is duller than the glass. */
  rim: { e: 0.55, mu: 0.45 },
  board: { e: 0.72, mu: 0.4 },
  /** Dropped from 1.83 m, the top of a game ball must come back to 1.32–1.42 m. */
  floor: { e: 0.785, mu: 0.6 },
};
/** A jump shot leaves the hand turning backwards about two and a half times a second. */
export const BACKSPIN = 2.5 * Math.PI * 2;

const STEP = 1 / 1920;
const KEEP = 4;
const KEEP_NET = 16;
/** Thin shell: moment of inertia is k·m·r². */
const SHELL = 2 / 3;

/**
 * Rigid-body flight. Every step applies gravity, finds the nearest point of the
 * ring, bracket, glass and floor, and answers a contact with an impulse along the
 * line through that point plus friction against the ball's spin. Nothing is
 * steered and nothing is random: whether it drops is decided here and only here.
 */
export function fly(l: Launch, opt: { seconds?: number; spin?: number; side?: number; surfaces?: typeof SURFACES } = {}): Flight {
  const { seconds = 3.4, spin = BACKSPIN, side = 0, surfaces = SURFACES } = opt;
  let u = l.u0;
  let v = l.v0;
  let w = 0;
  let vu = l.vu;
  let vv = l.vv;
  let vw = side;
  let su = 0;
  let sv = 0;
  let sw = spin;
  let angle = 0;
  const path: Flight['path'] = [{ u, v, w }];
  const turn = [0];
  const events: Contact[] = [];
  const last = { rim: -1, board: -1, floor: -1 };
  const touched = { rim: 0, board: 0 };
  let made = false;
  let clean = true;
  let bank = false;
  let above = false;
  let settled = false;
  let settledAt = seconds;
  let resting = false;
  let net: Net | null = null;
  let tape: NetTape | null = null;
  const stir = () => (net ??= new Net());
  const ball: Ball = { u, v, w, vu, vv, vw, su, sv, sw };

  /** Ball meets a solid whose nearest point lies `gap` from the centre, along the unit normal n. */
  const hit = (kind: 'rim' | 'board' | 'floor', nu: number, nv: number, nw: number, depth: number, t: number) => {
    u += nu * depth;
    v += nv * depth;
    w += nw * depth;
    const vn = vu * nu + vv * nv + vw * nw;
    if (vn >= 0) return;
    const s = surfaces[kind];
    // A ball that barely touches settles instead of buzzing.
    const e = -vn < 0.25 ? 0 : s.e;
    const jn = -(1 + e) * vn;
    if (kind === 'rim' && vn < -0.05) stir().knock(-vn * nv);
    // Velocity of the skin at the contact: r × ω for r = −R·n.
    const cu = vu - BALL_R * (sv * nw - sw * nv);
    const cv = vv - BALL_R * (sw * nu - su * nw);
    const cw = vw - BALL_R * (su * nv - sv * nu);
    const cn = cu * nu + cv * nv + cw * nw;
    const tu = cu - cn * nu;
    const tv = cv - cn * nv;
    const tw = cw - cn * nw;
    const slip = Math.hypot(tu, tv, tw);
    vu += jn * nu;
    vv += jn * nv;
    vw += jn * nw;
    if (slip > 1e-6) {
      // Friction stops the slip if it can, and otherwise pulls as hard as the grip allows.
      const jt = Math.min(slip / (1 + 1 / SHELL), s.mu * jn);
      const du = -tu / slip;
      const dv = -tv / slip;
      const dw = -tw / slip;
      vu += jt * du;
      vv += jt * dv;
      vw += jt * dw;
      const k = -jt / (SHELL * BALL_R);
      su += k * (nv * dw - nw * dv);
      sv += k * (nw * du - nu * dw);
      sw += k * (nu * dv - nv * du);
    }
    if (-vn > 0.3 && t - last[kind] > 0.03) {
      events.push({ t, kind, speed: -vn });
      if (kind !== 'floor' && !settled) touched[kind]++;
    }
    last[kind] = t;
    if (kind === 'board' && clean && !made) bank = true;
    if (kind !== 'floor' && !made) clean = false;
  };
  /** Nearest point on an axis-aligned block. */
  const block = (kind: 'rim' | 'board', u0: number, u1: number, v0: number, v1: number, half: number, t: number) => {
    const pu = Math.min(u1, Math.max(u0, u));
    const pv = Math.min(v1, Math.max(v0, v));
    const pw = Math.min(half, Math.max(-half, w));
    const du = u - pu;
    const dv = v - pv;
    const dw = w - pw;
    const d = Math.hypot(du, dv, dw);
    if (d < BALL_R && d > 1e-9) hit(kind, du / d, dv / d, dw / d, BALL_R - d, t);
  };

  const n = Math.round(seconds / STEP);
  for (let i = 1; i <= n; i++) {
    const t = i * STEP;
    const pv = v;
    if (!resting) vv -= G * STEP;
    u += vu * STEP;
    v += vv * STEP;
    w += vw * STEP;
    angle += sw * STEP;

    if (v > RIM.v - 0.6 && u > RIM.u - 0.7) {
      // The ring is a torus: its nearest point is on the circle through the middle of the rod.
      const ru = u - RIM.u;
      const flat = Math.hypot(ru, w);
      if (flat > 1e-6) {
        const c = RIM_R + WIRE_R;
        const du = ru - (ru / flat) * c;
        const dw = w - (w / flat) * c;
        const dv = v - RIM.v;
        const d = Math.hypot(du, dv, dw);
        const reach = BALL_R + WIRE_R;
        if (d < reach) hit('rim', du / d, dv / d, dw / d, reach - d, t);
      }
      // Bracket between ring and glass, then the glass itself.
      block('rim', RIM.u + RIM_R + WIRE_R, BOARD_U, RIM.v - 0.02, RIM.v + 0.004, 0.065, t);
      block('board', BOARD_U, BOARD_U + 0.03, BOARD_LOW, BOARD_HIGH, BOARD_HALF, t);
    }

    const over = Math.hypot(u - RIM.u, w) < RIM_R;
    if (pv >= RIM.v && v < RIM.v && over) {
      made = true;
      events.push({ t, kind: 'net', speed: Math.max(0, -vv) });
    } else if (made && !settled && pv < RIM.v && v >= RIM.v) {
      // Popped back up through the ring: it has not scored yet.
      made = false;
      events.splice(events.findIndex((e) => e.kind === 'net'), 1);
    }
    // Once it has been up there and dropped clear of the ring, the outcome stands.
    if (v > RIM.v) above = true;
    if (!settled && (above ? v < RIM.v - BALL_R : i > n / 2)) {
      settled = true;
      settledAt = t;
    }

    // Cords and ball push on each other; see net.ts.
    const near = Net.near(u, v, w);
    if (near) {
      Object.assign(ball, { u, v, w, vu, vv, vw, su, sv, sw });
      stir().step(STEP, ball);
      ({ u, v, w, vu, vv, vw, su, sv, sw } = ball);
    } else if (net && i % 2 === 0) (net as Net).step(STEP * 2, null);
    if (net && i % KEEP_NET === 0) {
      tape ??= { from: t, dt: STEP * KEEP_NET, frames: [], tilt: [] };
      tape.frames.push(Float32Array.from((net as Net).pos));
      tape.tilt.push((net as Net).tilt);
    }

    if (v < BALL_R) {
      hit('floor', 0, 1, 0, BALL_R - v, t);
      if (Math.abs(vv) < 0.12) {
        vv = 0;
        resting = true;
      }
    }
    if (resting) {
      vu *= 1 - 0.5 * STEP;
      vw *= 1 - 0.5 * STEP;
      sw = -vu / BALL_R;
    }
    if (i % KEEP === 0) {
      path.push({ u, v, w });
      turn.push(angle);
    }
  }
  const tr = timeAtRim(l);
  return { path, turn, dt: STEP * KEEP, made, swish: made && clean, bank: made && bank, touched, miss: tr === null ? null : at(l, tr).u - RIM.u, events, tRim: tr ?? 1.4, settledAt, net: tape };
}

/**
 * The jump shot. Units are metres at court scale, on the plane (u, v):
 * u runs from the shooter to the rim, v is height above the floor.
 */
export type P = { u: number; v: number };

export const G = 9.81;
export const RIM: P = { u: 3.62, v: 3.05 };
export const RELEASE: P = { u: -3.62, v: 2.2 };
export const RIM_R = 0.2286;
export const BALL_R = 0.12;
export const BOARD_U = RIM.u + RIM_R + 0.152;
export const BOARD_LOW = 2.9;
export const BOARD_HIGH = 3.97;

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

export type Flight = {
  /** Ball centre every DT seconds. */
  path: P[];
  dt: number;
  made: boolean;
  swish: boolean;
  /** Distance past (+) or short of (−) the rim centre at rim height, before assist. */
  miss: number | null;
  events: { t: number; kind: 'rim' | 'board' | 'net' | 'floor'; speed: number }[];
  tRim: number;
};

const DT = 1 / 480;

/**
 * Flies the ball in the shot plane with rim, board, net and floor contacts.
 * `touch` forgives that share of the error for shots that are already close.
 */
export function fly(launch: Launch, touch = 0.5, seconds = 3.4): Flight {
  const l = { ...launch };
  let miss: number | null = null;
  const tr = timeAtRim(l);
  if (tr !== null) {
    miss = at(l, tr).u - RIM.u;
    if (Math.abs(miss) < 0.6) l.vu = (RIM.u + miss * (1 - touch) - l.u0) / tr;
  }
  let { u0: u, v0: v } = l;
  let vu = l.vu;
  let vv = l.vv;
  const path: P[] = [{ u, v }];
  const events: Flight['events'] = [];
  let made = false;
  let touched = false;
  const n = Math.round(seconds / DT);
  const posts = [RIM.u - RIM_R, RIM.u + RIM_R];
  let lastRim = -1;
  let restingFloor = false;

  for (let i = 1; i <= n; i++) {
    const t = i * DT;
    if (!restingFloor) vv -= G * DT;
    const pv = v;
    u += vu * DT;
    v += vv * DT;

    for (const p of posts) {
      const du = u - p;
      const dv = v - RIM.v;
      const d = Math.hypot(du, dv);
      if (d < BALL_R + 0.009 && !made) {
        const nu = du / d;
        const nv = dv / d;
        const vn = vu * nu + vv * nv;
        u = p + nu * (BALL_R + 0.0091);
        v = RIM.v + nv * (BALL_R + 0.0091);
        if (vn < 0) {
          vu -= 1.52 * vn * nu;
          vv -= 1.52 * vn * nv;
          if (t - lastRim > 0.05) events.push({ t, kind: 'rim', speed: -vn });
          lastRim = t;
          touched = true;
        }
      }
    }
    if (u + BALL_R > BOARD_U && u < BOARD_U && v > BOARD_LOW - 0.05 && v < BOARD_HIGH + 0.05 && vu > 0) {
      events.push({ t, kind: 'board', speed: vu });
      u = BOARD_U - BALL_R;
      vu *= -0.62;
      touched = true;
    }
    if (!made && vv < 0 && pv >= RIM.v && v < RIM.v && Math.abs(u - RIM.u) < RIM_R) {
      made = true;
      events.push({ t, kind: 'net', speed: -vv });
    }
    // The net catches the ball for the 45 cm below the rim.
    if (made && v < RIM.v && v > RIM.v - 0.45) {
      vu += (RIM.u - u) * 60 * DT - vu * 9 * DT;
      vv -= vv * 3.2 * DT;
    }
    if (v < BALL_R && vv < 0) {
      v = BALL_R;
      if (-vv > 0.5) {
        events.push({ t, kind: 'floor', speed: -vv });
        vv *= -0.74;
        vu *= 0.92;
      } else {
        vv = 0;
        restingFloor = true;
      }
    }
    if (restingFloor) vu *= 1 - 0.6 * DT;
    path.push({ u, v });
  }
  return { path, dt: DT, made, swish: made && !touched, miss, events, tRim: tr ?? 1.4 };
}

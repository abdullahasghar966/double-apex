import { heading, sample, type Line } from './line.ts';
import { BACKSPIN, fly, launchThroughApex, RIM, timeAtRim, type Flight, type Launch, type P } from './shot.ts';
import { offsetAt } from './track.ts';

export const peak = (l: Line): P => l.p.reduce((a, b) => (b.v > a.v ? b : a));

/** The ball may leave the line anywhere in this part of the climb. */
const EARLY = 0.34;
const LATE = 0.62;
/** Over the last stretch of the ride the hand turns the ball onto its own path. */
const TURN = 0.5;

/**
 * The rim, laid flat, sits on the road at the last gate. End the line there and the
 * shot is straight. Every metre wide of it sends the ball this far left, every metre
 * tight of it this far right.
 */
const AIM = 0.36;
const RIM_AT = offsetAt(RIM).o;
export const aim = (l: Line): number => Math.max(-0.5, Math.min(0.5, -AIM * (offsetAt(l.p[l.p.length - 1]).o - RIM_AT)));

export type Release = { s: number; at: P; launch: Launch; /** Degrees between the line and the throw. */ bend: number };

/**
 * Where the ball lets go. From any point on the way up there is exactly one throw
 * that gravity carries through the top of the drawn line. The ball leaves where
 * that throw points most nearly along the line, so it comes off smoothly and its
 * momentum does the rest.
 */
export function release(l: Line): Release {
  const top = peak(l);
  const from = l.p[0];
  const climb = top.v - from.v;
  const flat = launchThroughApex(from, top);
  if (climb < 0.15) return { s: 0, at: from, launch: flat, bend: 0 };
  let best: Release | null = null;
  for (let i = 1; i < l.p.length; i++) {
    const p = l.p[i];
    if (p === top) break;
    const k = (p.v - from.v) / climb;
    if (k < EARLY) continue;
    if (k > LATE) break;
    if (top.u - p.u < 0.25) break;
    const launch = launchThroughApex(p, top);
    const bend = Math.abs(((heading(l, l.s[i], 0.12) - Math.atan2(launch.vv, launch.vu)) * 180) / Math.PI);
    if (!best || bend < best.bend) best = { s: l.s[i], at: p, launch, bend };
  }
  return best ?? { s: 0, at: from, launch: flat, bend: 0 };
}

export type Shot = Flight & { release: Release; /** Sideways distance from the rim centre at rim height: right is positive, seen by the shooter. */ wide: number; /** Seconds spent on the line before letting go. */ ride: number };

/** Pushes the ball up the line from rest, then hands it to the simulation. */
export function shoot(l: Line, opt: Parameters<typeof fly>[1] = {}): Shot {
  const r = release(l);
  const wide = aim(l);
  const f = fly(r.launch, { side: wide / (timeAtRim(r.launch) ?? 1), ...opt });
  if (r.s < 0.05) return { ...f, release: r, wide, ride: 0 };
  const speed = Math.hypot(r.launch.vu, r.launch.vv);
  // Even acceleration from standing to exactly the speed of the throw.
  const n = Math.round((2 * r.s) / speed / f.dt);
  const ride = n * f.dt;
  const turn = Math.min(TURN, r.s * 0.6);
  const s0 = r.s - turn;
  const a = sample(l, s0);
  const h = heading(l, s0, 0.12);
  const path: Flight['path'] = [];
  const spin: number[] = [];
  for (let i = 0; i < n; i++) {
    const k = i / n;
    const s = r.s * k * k;
    if (s <= s0) {
      const p = sample(l, s);
      path.push({ u: p.u, v: p.v, w: 0 });
    } else {
      const x = (s - s0) / turn;
      const x2 = x * x;
      const x3 = x2 * x;
      const [h0, h1, h2, h3] = [2 * x3 - 3 * x2 + 1, x3 - 2 * x2 + x, -2 * x3 + 3 * x2, x3 - x2];
      path.push({
        u: h0 * a.u + h1 * turn * Math.cos(h) + h2 * r.at.u + (h3 * turn * r.launch.vu) / speed,
        v: h0 * a.v + h1 * turn * Math.sin(h) + h2 * r.at.v + (h3 * turn * r.launch.vv) / speed,
        w: 0,
      });
    }
    // The fingers put the backspin on as it comes up.
    spin.push((BACKSPIN * ride * k * k) / 2);
  }
  const wound = (BACKSPIN * ride) / 2;
  return {
    ...f,
    path: [...path, ...f.path],
    turn: [...spin, ...f.turn.map((t) => t + wound)],
    events: f.events.map((e) => ({ ...e, t: e.t + ride })),
    tRim: f.tRim + ride,
    settledAt: f.settledAt + ride,
    net: f.net && { ...f.net, from: f.net.from + ride },
    release: r,
    wide,
    ride,
  };
}

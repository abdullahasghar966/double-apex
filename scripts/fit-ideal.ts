/** Searches for the quickest way through the corner. Prints offsets for src/sim/ideal.ts. */
import { corner, fromTrack, offsetAt, LIMIT, heroLine, circuit } from '../src/sim/track.ts';
import { spline } from '../src/sim/spline.ts';
import { BEST, FASTEST } from '../src/sim/ideal.ts';
import { drive } from '../src/sim/car.ts';
import { timeAtRim, at, RIM, type P } from '../src/sim/shot.ts';
import { aim, release, shoot } from '../src/sim/throw.ts';
const N = 11, lim = LIMIT - 0.003;
const make = (o: number[]) => spline(o.map((x, i) => fromTrack(corner, (i / (N - 1)) * corner.len, x)));
const inside = (l: ReturnType<typeof make>) => l.p.reduce((m, q) => Math.max(m, Math.abs(offsetAt(q).o) - lim), 0);
/** Pass "make" to only accept lines that also drop the ball through the middle of the rim. */
const MAKE = process.argv[2] === 'make', SEED = Number(process.argv[3] ?? 1), POLISH = process.argv[4] === 'polish';
const missOf = (l: ReturnType<typeof make>) => { const q = release(l).launch; const t = timeAtRim(q); return t === null ? 2 : at(q, t).u - RIM.u; };
const cost = (o: number[]) => { const l = make(o); return drive(l).time + 4 * inside(l) + (MAKE ? 3 * (Math.max(0, Math.abs(missOf(l)) - 0.04) + Math.max(0, Math.abs(aim(l)) - 0.035)) : 0); };
const seedOf = (n: number) => () => ((n = (n * 16807) % 2147483647) / 2147483647);
const solve = (seed: number) => {
  const r = seedOf(seed);
  // "polish" starts from the lines the page already uses instead of from scratch.
  const known = MAKE ? BEST : FASTEST;
  const base = POLISH ? known : [0.6, 0.35, 0.05, -0.3, -0.5, -0.58, -0.5, -0.3, 0, 0.3, 0.6];
  let o = base.map((x) => Math.max(-lim, Math.min(lim, x + (r() - 0.5) * (POLISH ? 0.12 : 0.5)))), best = cost(o), st = 0.2;
  while (st > 0.002) {
    let hit = false;
    for (let i = 0; i < N; i++) for (const s of [-st, st]) { const y = [...o]; y[i] = Math.max(-lim, Math.min(lim, y[i] + s)); const t = cost(y); if (t < best - 1e-6) { best = t; o = y; hit = true; } }
    for (let i = 0; i < N - 1; i++) for (const s of [-st, st]) { const y = [...o]; y[i] += s; y[i + 1] += s; if (Math.abs(y[i]) > lim || Math.abs(y[i + 1]) > lim) continue; const t = cost(y); if (t < best - 1e-6) { best = t; o = y; hit = true; } }
    if (!hit) st *= 0.6;
  }
  return { o, best };
};
const t0 = Date.now(); let o: number[] = [], best = 9; const all: number[] = [];
for (let k = 1; k < 40 && Date.now() - t0 < 25000; k++) { const r = solve(k * 7919 + SEED * 104729); all.push(+r.best.toFixed(4)); if (r.best < best) { best = r.best; o = r.o; } }
console.log('starts', all.length, 'spread', Math.min(...all), Math.max(...all));
const L = make(o), r = drive(L), q = release(L), f = shoot(L);
console.log(MAKE ? 'best with a make' : 'ideal', o.map((x) => +x.toFixed(3)), best.toFixed(4), 'min', (r.min * 3.6).toFixed(0), 'g', r.latG.toFixed(2));
console.log('its shot: lets go at', q.at, 'bend', q.bend.toFixed(1), 'miss', missOf(L).toFixed(3), 'wide', aim(L).toFixed(3), 'made', f.made, 'swish', f.swish);
console.log('perfect shot driven', drive(heroLine).time.toFixed(4), 'centre', drive(corner).time.toFixed(4));
const lap = drive(circuit, true); console.log('circuit', circuit.len.toFixed(1), 'lap', lap.time.toFixed(2), 'vmax', (Math.max(...lap.v) * 3.6).toFixed(0), 'min', (lap.min * 3.6).toFixed(0), 'corner len', corner.len.toFixed(2));

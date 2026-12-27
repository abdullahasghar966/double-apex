/**
 * Throws thousands of shots and reports what the ring does with them, plus the
 * drop test a real ball has to pass. Run: node scripts/tune-shot.ts
 */
import { BALL_R, fly, G, launchThroughApex, perfectLaunch, SURFACES, type Launch } from '../src/sim/shot.ts';

// A regulation ball dropped from 1.83 m (to its underside) must rise to 1.32–1.42 m (to its top).
const drop = fly({ u0: 0, v0: 1.83 + BALL_R, vu: 0, vv: 0 }, { spin: 0, seconds: 2 });
const floor = drop.events.find((e) => e.kind === 'floor')!;
const top = Math.max(...drop.path.filter((_, i) => i * drop.dt > floor.t + 0.02).map((p) => p.v)) + BALL_R;
console.log(`drop test: bounces to ${top.toFixed(2)} m`);

/** Shots aimed to pass rim height `off` metres from the centre, at a given entry arc. */
const aimed = (off: number, deg: number): Launch => {
  const from = { u: -3.62 - off, v: 2.2 };
  const l = perfectLaunch(from, deg);
  return { ...l, u0: -3.62 };
};
const N = 161;
for (const deg of [46, 51.5, 57]) {
  let s = '';
  const c = { swish: 0, rim: 0, bank: 0, out: 0, air: 0 };
  for (let i = 0; i < N; i++) {
    const off = -0.4 + (0.8 * i) / (N - 1);
    const f = fly(aimed(off, deg));
    const k = f.made ? (f.swish ? 'swish' : f.bank ? 'bank' : 'rim') : f.touched.rim + f.touched.board ? 'out' : 'air';
    c[k]++;
    s += { swish: '#', rim: '+', bank: 'b', out: '.', air: ' ' }[k];
  }
  console.log(`${String(deg).padStart(5)}°  [${s}]  ${JSON.stringify(c)}`);
}
console.log('        -40 cm' + ' '.repeat(62) + 'centre' + ' '.repeat(66) + '+40 cm   # swish  + off the iron and in  b banked  . out');

// Random but repeatable human error around the perfect shot: how often does it drop, and how?
let seed = 9;
const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const g = () => Math.sqrt(-2 * Math.log(r())) * Math.cos(6.2832 * r());
for (const spread of [0.04, 0.08, 0.14]) {
  const c = { swish: 0, iron: 0, bank: 0, out: 0 };
  for (let i = 0; i < 1500; i++) {
    const p = perfectLaunch();
    const a = { u: p.u0 + (p.vu * p.vv) / G + g() * spread, v: p.v0 + p.vv ** 2 / (2 * G) + g() * spread };
    const f = fly(launchThroughApex({ u: p.u0, v: p.v0 }, a), { side: g() * spread * 0.4, seconds: 2.4 });
    c[f.made ? (f.swish ? 'swish' : f.bank ? 'bank' : 'iron') : 'out']++;
  }
  console.log(`peak placed within ±${Math.round(spread * 100)} cm: ${((1 - c.out / 1500) * 100).toFixed(0)}% drop`, JSON.stringify(c));
}
console.log('surfaces', JSON.stringify(SURFACES));

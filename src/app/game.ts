import { corner, fromTrack, HALF, LIMIT, offsetAt } from '../sim/track.ts';
import { resample, sample, smooth, type Line } from '../sim/line.ts';
import { spline } from '../sim/spline.ts';
import { drive, SCALE, type Run } from '../sim/car.ts';
import { apexOf, type Flight, type P } from '../sim/shot.ts';
import type { NetTape } from '../sim/net.ts';
import { shoot, type Shot } from '../sim/throw.ts';
import { VIEWS, type Look } from './camera.ts';
import { best, bestRun, offsetsOf, throughOffsets } from '../sim/ideal.ts';
import { marks, racingLine } from '../world/court.ts';
import { WHITE, YELLOW } from '../world/palette.ts';
import { Stroke } from './stroke.ts';
import type { World } from './world.ts';
import type { Sound } from './sound.ts';
import { damp, heavy, inOut, span } from './math.ts';
import { saveCard } from './card.ts';

export type Result = {
  time: number;
  gap: number;
  sector: 'purple' | 'green' | 'yellow';
  void: boolean;
  made: boolean;
  swish: boolean;
  bank: boolean;
  touched: Flight['touched'];
  wide: number;
  miss: number | null;
  apex: P;
  min: number;
};

type Phase = 'idle' | 'drawing' | 'drive' | 'hinge' | 'shoot' | 'done' | 'back';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cm = (m: number) => (Math.abs(m) >= 1 ? `${Math.abs(m).toFixed(1)}\u00a0m` : `${Math.max(1, Math.round(Math.abs(m) * 100))}\u00a0cm`);
/** Where the ball sits while the car has the road. */
export const WAIT: P = { u: -4.75, v: 1.7 };
/** How far behind the gate the car waits. */
export const GRID = 0.62;
const KEY = 'double-apex-best';

export class Game {
  phase: Phase = 'idle';
  theta = 0;
  active = false;
  line: Line | null = null;
  result: Result | null = null;
  tag: { p: P; text: string } | null = null;
  /** How the shot is being looked at, and where that is heading. */
  look: Look = { ...VIEWS.side };
  private want: Look = { ...VIEWS.side };
  /** Where the broadcast camera should be, if it is on. */
  shot: 'chase' | 'rim' | null = null;
  chase = { from: { u: 0, v: 0 } as P, to: { u: 0, v: 0 } as P };

  private raw: P[] = [];
  private lastS = 0;
  private t = 0;
  private run: Run | null = null;
  private path: Line | null = null;
  private pathStart = 0;
  private flight: Shot | null = null;
  private limitAt = -1;
  private runIn = 0.3;
  private drawn = new Stroke(YELLOW, 0.085);
  private ghost = new Stroke(WHITE, 0.035, 720, 4, false);
  private trail = new Stroke('#ff7a2e', 0.05, 900, 0, false);
  private gateA = new Stroke(YELLOW, 0.1, 4, 0, false);
  private gateB = new Stroke(YELLOW, 0.1, 4, 0, false);
  private event = 0;
  private let = false;
  private hintTimer = 0;
  private say = '';
  private w: World;
  private snd: Sound;
  private still: boolean;

  constructor(w: World, snd: Sound, still: boolean) {
    this.w = w;
    this.snd = snd;
    this.still = still;
    this.trail.mesh.position.z = 0.012;
    this.ghost.mesh.position.z = 0.006;
    w.plane.add(this.ghost.mesh, this.drawn.mesh, this.trail.mesh, this.gateA.mesh, this.gateB.mesh);
    this.gateA.set([fromTrack(corner, 0.02, -HALF), fromTrack(corner, 0.02, HALF)]);
    this.gateB.set([fromTrack(corner, corner.len - 0.02, -HALF), fromTrack(corner, corner.len - 0.02, HALF)]);
    this.gates(false);
    $('again').addEventListener('click', () => this.reset(true));
    $('card').addEventListener('click', () => this.line && this.result && saveCard(this.line, this.result));
    this.sliders();
    for (const b of document.querySelectorAll<HTMLButtonElement>('#views button')) b.addEventListener('click', () => this.view(b.dataset.view as keyof typeof VIEWS));
    this.showBest();
  }

  /** How much of the road the current stroke has covered. */
  get progress(): number {
    return this.lastS / corner.len;
  }
  /** What the net is doing, while the game has the ball in the air. */
  get net(): { tape: NetTape | null; t: number } | null {
    return this.phase === 'shoot' || this.phase === 'done' ? { tape: this.flight!.net, t: this.t } : null;
  }
  get busy(): boolean {
    return this.phase !== 'idle' && this.phase !== 'done';
  }

  gates(on: boolean): void {
    this.gateA.mesh.visible = this.gateB.mesh.visible = this.w.mark.visible = on;
  }

  /* Looking around */

  view(k: keyof typeof VIEWS): void {
    this.want = { ...VIEWS[k] };
    this.press(k);
  }
  /** Dragging turns the scene under the pointer. */
  turn(dx: number, dy: number): void {
    this.want.turn = Math.max(-70, Math.min(150, this.want.turn + dx));
    this.want.tilt = Math.max(0, Math.min(74, this.want.tilt + dy));
    this.press(null);
  }
  private press(k: string | null): void {
    for (const b of document.querySelectorAll<HTMLButtonElement>('#views button')) b.setAttribute('aria-pressed', String(b.dataset.view === k));
  }
  get canTurn(): boolean {
    return this.phase === 'done';
  }

  /* Drawing */

  down(p: P): void {
    if (this.phase !== 'idle') return;
    const { s, o } = offsetAt(p);
    if (s > 1.6 || Math.abs(o) > HALF + 0.5) {
      this.hint('Start at the left gate');
      return;
    }
    this.phase = 'drawing';
    this.say = '';
    this.trail.hide();
    const start = fromTrack(corner, 0, Math.max(-0.59, Math.min(0.59, o)));
    this.raw = [start];
    this.lastS = 0;
    if (s > 0.15) this.move(p);
    this.snd.tick();
  }

  move(p: P): void {
    if (this.phase !== 'drawing') return;
    const { s, o } = offsetAt(p);
    // Only forwards, and never a leap across the infield.
    if (s < this.lastS + 0.035 || s > this.lastS + 2.4 || Math.abs(o) > 1.6) return;
    this.lastS = s;
    if (s >= corner.len - 0.03) {
      this.raw.push(fromTrack(corner, corner.len, Math.max(-0.7, Math.min(0.7, o))));
      this.finish();
      return;
    }
    this.raw.push(p);
    if (this.raw.length > 2) this.drawn.set(resample(this.raw, 0.04).p);
  }

  up(): void {
    if (this.phase !== 'drawing') return;
    if (this.lastS > corner.len - 0.7) {
      const { o } = offsetAt(this.raw[this.raw.length - 1]);
      this.raw.push(fromTrack(corner, corner.len, o));
      this.finish();
      return;
    }
    this.phase = 'idle';
    this.drawn.hide();
    this.hint(this.raw.length > 3 ? 'Keep going to the right gate' : 'Press and drag from the left gate');
  }

  private finish(): void {
    const l = smooth(smooth(resample(this.raw, 0.05), 0.26), 0.2);
    this.go(l);
  }

  /* Running */

  go(l: Line): void {
    this.line = l;
    this.ghost.hide();
    this.drawn.set(l.p);
    this.run = drive(l);
    this.flight = shoot(l);
    this.limitAt = l.p.findIndex((p) => Math.abs(offsetAt(p).o) > LIMIT);
    const pre: P[] = [];
    for (let s = marks.start - 3; s < marks.start - 0.8; s += 0.4) pre.push(pick(racingLine, s));
    const mid: P[] = [];
    for (let s = 0; s <= l.len; s += 0.4) mid.push(pick(l, s));
    const post: P[] = [];
    for (let s = marks.end + 1.3; s < marks.end + 6; s += 0.4) post.push(pick(racingLine, s));
    this.path = spline([...pre, ...mid, ...post]);
    let best = 9;
    this.path.p.forEach((p, i) => {
      const d = Math.hypot(p.u - l.p[0].u, p.v - l.p[0].v);
      if (d < best) {
        best = d;
        this.pathStart = this.path!.s[i];
      }
    });
    const gap = this.run.time - bestRun.time;
    this.result = {
      time: this.run.time,
      gap,
      sector: gap <= 0.1 ? 'purple' : gap <= 0.28 ? 'green' : 'yellow',
      void: this.limitAt >= 0,
      made: this.flight.made,
      swish: this.flight.swish,
      bank: this.flight.bank,
      touched: this.flight.touched,
      wide: this.flight.wide,
      miss: this.flight.miss,
      apex: apexOf(this.flight.release.launch),
      min: this.run.min,
    };
    this.runIn = (2 * GRID * SCALE) / this.run.v[0];
    this.t = this.still ? 0 : -this.runIn;
    this.event = 0;
    this.phase = 'drive';
    this.gates(true);
    this.panel('live');
    $('clock').classList.remove('void');
    $('live-note').textContent = '';
    this.hint('');
    $<HTMLFormElement>('tune-panel').hidden = true;
    $('tune-open').hidden = false;
    $('tune-open').setAttribute('aria-expanded', 'false');
    const seven = offsetsOf(l, 7);
    this.inputs().forEach((i, k) => (i.value = String(Math.round(seven[k] * 100))));
  }

  update(dt: number, time: number): void {
    this.tag = null;
    this.shot = null;
    const ease = this.still ? 1e3 : this.phase === 'done' ? 7 : this.phase === 'back' ? 6 : 2.6;
    this.look.turn = damp(this.look.turn, this.want.turn, ease, dt);
    this.look.tilt = damp(this.look.tilt, this.want.tilt, ease, dt);
    if (this.phase === 'idle' || this.phase === 'drawing' || !this.run || !this.line || !this.flight || !this.path) {
      if (this.phase === 'idle') this.theta = 0;
      return;
    }
    const { run, line, flight, path } = this;
    this.t += dt;
    if (this.phase === 'drive') {
      const t = this.t;
      const i = indexAt(run.t, Math.max(0, t));
      const v = t < 0 ? run.v[0] * (1 + t / this.runIn) : run.v[i];
      // Off the grid from rest, hitting the gate at exactly the speed the lap needs.
      const v0 = run.v[0] / SCALE;
      const s = t < 0 ? v0 * t + ((v0 * v0) / (4 * GRID)) * t * t : sAt(line, run, t);
      this.w.placeCar(path, this.pathStart + s, v, dt, time);
      this.shot = 'chase';
      this.chase = { from: pick(path, this.pathStart + s - 0.98), to: pick(path, this.pathStart + s + 0.55) };
      this.w.placeBall(WAIT, 0);
      const acc = i > 0 ? (run.v[i] - run.v[i - 1]) / Math.max(1e-4, run.t[i] - run.t[i - 1]) : 0;
      this.snd.rev(v, acc > 0 ? 1 : 0.15);
      $('clock').textContent = Math.min(run.time, Math.max(0, t)).toFixed(3);
      this.tag = { p: pick(path, this.pathStart + s), text: `${Math.round(v * 3.6)} km/h` };
      if (this.limitAt >= 0 && i >= this.limitAt && !$('clock').classList.contains('void')) {
        $('clock').classList.add('void');
        $('live-note').textContent = 'Track limits: all four wheels off.';
      }
      if (t >= run.time) {
        this.phase = 'hinge';
        this.t = 0;
        this.snd.quiet();
      }
      return;
    }
    if (this.phase === 'hinge') {
      const d = this.still ? 0.01 : 1.35;
      const k = span(this.t, 0, d);
      this.theta = (heavy(k) * Math.PI) / 2;
      const vEnd = run.v[run.v.length - 1] / SCALE;
      this.w.placeCar(path, this.pathStart + line.len + vEnd * (1 - Math.exp(-this.t * 1.1)) * 0.9, 20, dt, time);
      const m = inOut(span(k, 0, 0.45));
      const p0 = line.p[0];
      this.w.placeBall({ u: WAIT.u + (p0.u - WAIT.u) * m, v: WAIT.v + (p0.v - WAIT.v) * m }, this.theta);
      if (k >= 1) {
        this.phase = 'shoot';
        this.t = -0.12;
        this.w.letGo.position.set(flight.release.at.u, flight.release.at.v, 0.02);
        this.let = false;
        $('live-note').textContent = '';
      }
      return;
    }
    if (this.phase === 'shoot' || this.phase === 'done') {
      const t = Math.max(0, this.t);
      const i = Math.min(flight.path.length - 1, Math.round(t / flight.dt));
      this.w.placeBall(flight.path[i], Math.PI / 2, flight.turn[i]);
      if (this.phase === 'shoot') this.shot = 'rim';
      const seen = Math.min(i, Math.round(Math.max(flight.tRim + 0.02, flight.settledAt) / flight.dt));
      if (this.phase === 'shoot') {
        const pts: P[] = [];
        // On the line the ball is on the line. Its own mark starts where it lets go.
        for (let k = Math.round(flight.ride / flight.dt); k <= seen; k += 4) pts.push(flight.path[k]);
        if (pts.length > 1) this.trail.set(pts);
        this.w.letGo.visible = t >= flight.ride;
        if (t < flight.tRim && i > 4) {
          const [a, b] = [flight.path[i - 4], flight.path[i]];
          this.tag = { p: b, text: `${((Math.hypot(b.u - a.u, b.v - a.v) / (4 * flight.dt)) * 3.6).toFixed(0)} km/h` };
        }
      }
      if (!this.let && t >= flight.ride) {
        this.let = true;
        // The side view has made its point. Step round behind the shooter to see left from right.
        this.view('angle');
        this.snd.release();
      }
      while (this.event < flight.events.length && flight.events[this.event].t <= t) {
        const e = flight.events[this.event++];
        if (e.kind === 'rim') {
          this.snd.rim(e.speed);
        } else if (e.kind === 'board') this.snd.board();
        else if (e.kind === 'net') {
          this.snd.net();
          const k = this.result!.void ? 0.35 : this.result!.sector === 'purple' ? 1 : 0.6;
          this.w.arena.cheer(this.still ? 0 : k);
          this.snd.crowd(k);
        } else this.snd.bounce(e.speed);
      }
      if (this.phase === 'shoot' && t > Math.max(flight.tRim + 0.75, flight.settledAt + 0.45)) this.finishRun();
      return;
    }
    if (this.phase === 'back') {
      const k = span(this.t, 0, this.still ? 0.01 : 0.95);
      this.theta = ((1 - heavy(k)) * Math.PI) / 2;
      this.w.placeBall(WAIT, this.theta);
      this.parkCar(dt, time, 1.6 * (1 - inOut(k)));
      if (k >= 1) {
        this.phase = 'idle';
        this.theta = 0;
        this.panel('brief');
        this.hint('Start here');
      }
    }
  }

  /** Rolls up to the grid, ready to go again. */
  private parkCar(dt: number, time: number, back: number): void {
    this.w.placeCar(racingLine, marks.start - GRID - back, back * 12, dt, time);
  }

  private finishRun(): void {
    const r = this.result!;
    this.phase = 'done';
    this.ghost.set(best.p);
    const both = !r.void && r.made && r.sector === 'purple';
    $('result').dataset.win = String(both);
    $('verdict').textContent = r.void
      ? r.made
        ? 'It counts. The lap doesn’t.'
        : 'Off the road, and no basket.'
      : both
        ? r.gap < -0.0005
          ? 'You beat it.'
          : 'Double apex.'
        : r.made
          ? r.sector === 'green'
            ? 'It’s in, and it’s quick.'
            : 'It’s in. Now find some speed.'
          : r.sector === 'yellow'
            ? 'Not yet.'
            : 'Quick corner, no basket.';
    $('r-car').textContent = r.void ? 'Time deleted' : `${r.time.toFixed(3)} s`;
    $('r-car-sub').textContent = r.void
      ? 'All four wheels crossed the white line.'
      : `${Math.abs(r.gap) < 0.0005 ? 'Level with' : `${r.gap > 0 ? '+' : '−'}${Math.abs(r.gap).toFixed(3)} to`} the target. Slowest point ${Math.round(r.min * 3.6)}\u00a0km/h.`;
    $('r-ball').textContent = ballWords(r);
    $('r-ball-sub').textContent = r.made
      ? `Peaked at ${r.apex.v.toFixed(2)} m.`
      : r.miss === null
        ? 'Your line has to peak higher than the rim.'
        : advice(r.miss, r.wide);
    this.panel('result');
    this.snd.verdict(r.made && !r.void);
    if (r.made && !r.void) {
      const b = Number(read(KEY)) || Infinity;
      if (r.time < b) write(KEY, String(r.time));
    }
    this.showBest();
    $('verdict').focus({ preventScroll: true });
  }

  reset(hinge: boolean): void {
    this.trail.hide();
    this.w.letGo.visible = false;
    this.drawn.hide();
    // Leave the last attempt on the road, faintly, to correct against.
    if (this.line && hinge) this.ghost.set(this.line.p);
    else this.ghost.hide();
    this.snd.quiet();
    if (hinge && this.theta > 0) {
      this.phase = 'back';
      this.t = 0;
      this.want = { ...VIEWS.side };
      $('result').hidden = true;
    } else {
      this.phase = 'idle';
      this.theta = 0;
      this.look = { ...VIEWS.side };
      this.want = { ...VIEWS.side };
      this.panel('brief');
    }
    if (hinge && document.activeElement === document.body) $('tune-open').focus({ preventScroll: true });
  }

  /* Interface */

  private panel(k: 'brief' | 'live' | 'result'): void {
    for (const id of ['brief', 'live', 'result']) $(id).hidden = id !== k;
    $('views').hidden = $('orbit').hidden = k !== 'result';
  }
  hint(s: string): void {
    this.say = s;
    window.clearTimeout(this.hintTimer);
    if (s && s !== 'Start here') this.hintTimer = window.setTimeout(() => (this.say = 'Start here'), 2600);
  }
  get hintText(): string {
    return this.phase === 'idle' ? this.say || 'Start here' : '';
  }
  private inputs(): HTMLInputElement[] {
    return [...$('tune-panel').querySelectorAll('input')];
  }
  private sliders(): void {
    const form = $<HTMLFormElement>('tune-panel');
    const open = $('tune-open');
    const build = () => throughOffsets(this.inputs().map((i) => Number(i.value) / 100));
    open.addEventListener('click', () => {
      if (this.phase !== 'idle') return;
      form.hidden = false;
      open.hidden = true;
      open.setAttribute('aria-expanded', 'true');
      this.drawn.set(build().p);
      this.inputs()[0].focus({ preventScroll: true });
    });
    form.addEventListener('input', () => this.phase === 'idle' && this.drawn.set(build().p));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (this.phase === 'idle') this.go(build());
    });
    form.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      form.hidden = true;
      open.hidden = false;
      open.setAttribute('aria-expanded', 'false');
      this.drawn.hide();
      open.focus({ preventScroll: true });
    });
  }
  private showBest(): void {
    const b = Number(read(KEY));
    $('best').hidden = !b;
    if (b) $('best').textContent = `Your best, shot made: ${b.toFixed(3)} s`;
  }
}

/** How far off, and the one or two things to change. */
function advice(miss: number, wide: number): string {
  const far = Math.abs(miss) > 0.07;
  const off = Math.abs(wide) > 0.06;
  const where = [far || !off ? `${cm(miss)} ${miss > 0 ? 'long' : 'short'}` : '', off ? `${cm(wide)} ${wide > 0 ? 'right' : 'left'}` : ''].filter(Boolean).join(' and ');
  const fix = [far || !off ? (miss > 0 ? 'peak a little earlier or lower' : 'peak a little later or higher') : '', off ? 'finish nearer the orange ring' : ''].filter(Boolean).join(', and ');
  return `${where[0].toUpperCase()}${where.slice(1)}. Next time ${fix}.`;
}

/** What the ball did, in the words a commentator would use. */
export function ballWords(r: Result): string {
  if (r.made) return r.swish ? 'Nothing but net' : r.bank ? 'Banked in' : r.touched.rim > 1 ? 'Rattled in' : 'Off the rim and in';
  if (r.miss === null) return 'Never reached the rim';
  return r.touched.rim ? 'Rimmed out' : r.touched.board ? 'Off the glass' : 'Airball';
}

const pick = (l: Line, s: number): P => {
  const q = sample(l, s);
  return { u: q.u, v: q.v };
};
function indexAt(t: number[], x: number): number {
  let a = 0;
  let b = t.length - 1;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (t[m] <= x) a = m;
    else b = m;
  }
  return x >= t[b] ? b : a;
}
export function sAt(l: Line, r: Run, t: number): number {
  const i = indexAt(r.t, t);
  if (i >= r.t.length - 1) return l.len;
  const k = (t - r.t[i]) / (r.t[i + 1] - r.t[i]);
  return l.s[i] + (l.s[i + 1] - l.s[i]) * k;
}
export { indexAt };
const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* Private mode: the best time just isn't kept. */
  }
};

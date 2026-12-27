import './ui/style.css';
import * as THREE from 'three';
import { breathe, buildWorld } from './app/world.ts';
import { apply, cranePose, FILM, GAME, heroPose, mix, mixFrame, orbitPose, planePose, type Pose } from './app/camera.ts';
import { clamp, damp, heavy, inOut, lerp, out, smooth, span } from './app/math.ts';
import { Game, GRID, indexAt, sAt, WAIT } from './app/game.ts';
import { Sound } from './app/sound.ts';
import { Stroke } from './app/stroke.ts';
import { buildMeet } from './ui/meet.ts';
import { buildWords } from './ui/words.ts';
import { film, filmLine, TITLE } from './world/court.ts';
import { heroLine, perfect } from './sim/track.ts';
import { sample } from './sim/line.ts';
import { drive } from './sim/car.ts';
import { BALL_R, fly, speedAt, type P } from './sim/shot.ts';
import { bestRun, fastestMiss, fastestRun } from './sim/ideal.ts';
import { YELLOW } from './world/palette.ts';

const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector(s) as unknown as T;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches || (import.meta.env.DEV && location.search === '?still');
const root = document.documentElement;

type App = { open: () => void };

async function run(report: (k: number) => void): Promise<App> {
  const canvas = $<HTMLCanvasElement>('#stage');
  const w = await buildWorld(canvas, (k) => report(k * 0.7));
  const { stage, hoop } = w;
  const snd = new Sound();
  const game = new Game(w, snd, still);
  buildWords(still, () => snd.tick());
  buildMeet(() => snd.tick());

  const hero = new Stroke(YELLOW, 0.085);
  hero.set(heroLine.p);
  hero.show(0);
  w.plane.add(hero.mesh);
  const run = drive(heroLine);
  const flight = fly(perfect);
  const START = heroLine.p[0];
  const REST = new THREE.Vector3(TITLE.x + 2.98, BALL_R, TITLE.z + 0.8);

  $('#stake').textContent = `The fastest way round takes ${fastestRun.time.toFixed(3)} s, and throws the ball ${fastestMiss.toFixed(1)}\u00a0m past the rim. The best line that also scores takes ${bestRun.time.toFixed(3)}\u00a0s. Beat it.`;
  $('#target').textContent = `Target: ${bestRun.time.toFixed(3)}\u00a0s, with the shot made.`;

  // Until the doors open, two frames are drawn to warm everything up and then it waits.
  let open = false;
  let warmed = 0;

  /* Layout */
  const beats = [...document.querySelectorAll<HTMLElement>('.beat')];
  const names = beats.map((b) => b.dataset.beat!);
  const copies = beats.map((b) => [...b.querySelectorAll<HTMLElement>('.copy')]);
  const words = $('#words');
  let vw = 1;
  let vh = 1;
  let tops: number[] = [];
  let runs: number[] = [];
  let wordsTop = 0;
  const measure = () => {
    vw = root.clientWidth;
    vh = window.innerHeight;
    stage.resize();
    tops = beats.map((b) => b.offsetTop);
    runs = beats.map((b) => Math.max(1, b.offsetHeight - vh));
    wordsTop = words.offsetTop;
    // Resizing wipes the canvas, so it needs a fresh picture even behind closed doors.
    warmed = 0;
    wake();
  };

  /* Clock and wake-up: the scene only renders when something is moving. */
  let awake = 0;
  const wake = (s = 0.6) => (awake = Math.max(awake, s));
  let y = window.scrollY;
  let jumped = false;
  addEventListener('scroll', () => wake(), { passive: true });
  addEventListener('resize', measure);

  for (const e of ['input', 'click', 'keydown']) addEventListener(e, () => wake(1), { passive: true });

  const pointer = { x: 0, y: 0 };
  addEventListener(
    'pointermove',
    (e) => {
      pointer.x = (e.clientX / vw) * 2 - 1;
      pointer.y = (e.clientY / vh) * 2 - 1;
      if (y < vh) wake();
    },
    { passive: true },
  );

  /* Projection helpers for the labels that ride on the scene. */
  const v3 = new THREE.Vector3();
  const project = (p: P, theta: number): [number, number] => {
    v3.set(p.u, p.v * Math.sin(theta), -p.v * Math.cos(theta)).project(stage.camera);
    return [((v3.x + 1) / 2) * vw, ((1 - v3.y) / 2) * canvas.clientHeight];
  };
  const tag = $('#tag');
  const setTag = (t: { p: P; text: string } | null, theta: number) => {
    tag.hidden = !t;
    if (!t) return;
    const [px, py] = project(t.p, theta);
    if (tag.textContent !== t.text) tag.textContent = t.text;
    // Close enough without asking the browser to lay the page out again.
    const wide = t.text.length * 8.6 + 22;
    const x = Math.min(vw - wide - 10, Math.max(10, px + 30));
    tag.style.transform = `translate(${x.toFixed(1)}px, ${(vw < vh && theta < 0.7 ? py + 24 : py - 58).toFixed(1)}px)`;
  };

  /* Speed traces */
  const svg = $<SVGSVGElement>('#traces');
  svg.insertAdjacentHTML(
    'beforeend',
    '<path class="drop"/><path class="car"/><path class="ball"/><text class="tc"></text><text class="tb"></text><text class="nc"></text><text class="nb"></text>',
  );
  const q = <T extends Element>(s: string) => svg.querySelector(s) as T;
  const [pDrop, pCar, pBall] = ['.drop', '.car', '.ball'].map((s) => q<SVGPathElement>(s));
  const [tCar, tBall, nCar, nBall] = ['.tc', '.tb', '.nc', '.nb'].map((s) => q<SVGTextElement>(s));
  const N = 90;
  const vMaxCar = Math.max(...run.v);
  const carAt = Array.from({ length: N + 1 }, (_, i) => {
    const u = lerp(heroLine.p[0].u, heroLine.p[heroLine.p.length - 1].u, i / N);
    let k = heroLine.p.findIndex((p) => p.u >= u - 1e-6);
    if (k < 0) k = heroLine.p.length - 1;
    // Average over half a car length, so the trace shows speed and not sampling.
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, k - 4); j <= Math.min(run.v.length - 1, k + 4); j++, n++) sum += run.v[j];
    return { u, v: sum / n };
  });
  const ballAt = carAt.map(({ u }) => ({ u, v: speedAt(perfect, (u - perfect.u0) / perfect.vu) }));
  const vMaxBall = Math.max(...ballAt.map((b) => b.v));
  const minCar = Math.min(...run.v);
  const minBall = perfect.vu;
  $('#slow-text').textContent = `The car loses ${Math.round((1 - minCar / vMaxCar) * 100)}% of its speed getting there, the ball ${Math.round((1 - minBall / vMaxBall) * 100)}%. Whatever happens at that one point decides everything after it.`;
  let traced = '';
  const traces = (t: number, theta: number) => {
    const key = t > 0 ? `${t.toFixed(4)} ${theta.toFixed(3)} ${vw} ${vh}` : '';
    if (key === traced) return;
    traced = key;
    svg.style.opacity = t > 0 ? '1' : '0';
    if (t <= 0) return;
    const tall = vw < vh;
    const lo = tall ? -2.4 : 1.3;
    const hi = tall ? -0.5 : 2.25;
    const Yv = (k: number) => lerp(lo, hi, (k - 0.5) / 0.5);
    const n = Math.max(1, Math.round(N * t));
    const d = (a: { u: number; v: number }[], max: number, shift: number) =>
      a
        .slice(0, n + 1)
        .map((p, i) => {
          const [X, Y] = project({ u: p.u, v: Yv(p.v / max) }, theta);
          return `${i ? 'L' : 'M'}${X.toFixed(1)} ${(Y + shift).toFixed(1)}`;
        })
        .join('');
    pCar.setAttribute('d', d(carAt, vMaxCar, 0));
    pBall.setAttribute('d', d(ballAt, vMaxBall, 0));
    const put = (e: SVGTextElement, p: P, s: string, dx: number, dy: number, o: number, anchor = 'start') => {
      const [X, Y] = project(p, theta);
      e.setAttribute('x', (X + dx).toFixed(1));
      e.setAttribute('y', (Y + dy).toFixed(1));
      e.setAttribute('text-anchor', anchor);
      e.textContent = s;
      e.style.opacity = String(o);
    };
    const ends = span(t, 0.95, 1);
    put(tBall, { u: carAt[N].u, v: Yv(ballAt[N].v / vMaxBall) }, 'Ball', 14, 0, ends);
    put(tCar, { u: carAt[N].u, v: Yv(carAt[N].v / vMaxCar) }, 'Car', 14, 10, ends);
    const ax = perfect.u0 + (perfect.vu * perfect.vv) / 9.81;
    const top = span(t, 0.95, 1);
    const [ax0, ay0] = project({ u: ax, v: 4.55 }, theta);
    const ay1 = project({ u: ax, v: Yv(minBall / vMaxBall) }, theta)[1] - 40;
    pDrop.setAttribute('d', `M${ax0} ${ay0}V${ay1}`);
    pDrop.style.opacity = String(top);
    const mc = carAt.reduce((a, b) => (b.v < a.v ? b : a));
    put(nBall, { u: ax, v: Yv(minBall / vMaxBall) }, `${Math.round(minBall * 3.6)} km/h`, 0, -16, top, 'middle');
    put(nCar, { u: mc.u, v: Yv(minCar / vMaxCar) }, `${Math.round(minCar * 3.6)} km/h`, 0, 30, top, 'middle');
  };

  const pip = $('#pip');
  const pipName = $('#pip-name');
  const cam2 = new THREE.PerspectiveCamera(46, 16 / 9, 0.03, 120);

  /* Draw pad */
  const pad = $('#pad');
  const hint = $('#hint');
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();
  const toPlane = (e: PointerEvent): P | null => {
    ndc.set((e.clientX / vw) * 2 - 1, 1 - (e.clientY / canvas.clientHeight) * 2);
    ray.setFromCamera(ndc, stage.camera);
    return ray.ray.intersectPlane(ground, hit) ? { u: hit.x, v: -hit.z } : null;
  };
  let finger = -1;
  pad.addEventListener('pointerdown', (e) => {
    if (e.button || !game.active) return;
    const p = toPlane(e);
    if (!p) return;
    pad.setPointerCapture(e.pointerId);
    finger = e.pointerId;
    game.down(p);
    wake(2);
  });
  pad.addEventListener('pointermove', (e) => {
    if (e.pointerId !== finger) return;
    const all = e.getCoalescedEvents?.() ?? [];
    for (const c of all.length ? all : [e]) {
      const p = toPlane(c);
      if (p) game.move(p);
    }
    wake(1);
  });
  const lift_ = (e: PointerEvent) => {
    if (e.pointerId !== finger) return;
    finger = -1;
    game.up();
    wake(2);
  };
  pad.addEventListener('pointerup', lift_);
  pad.addEventListener('pointercancel', lift_);

  /* Turning the finished shot */
  const orbit = $('#orbit');
  let grip: { id: number; x: number; y: number } | null = null;
  orbit.addEventListener('pointerdown', (e) => {
    if (e.button || !game.canTurn) return;
    grip = { id: e.pointerId, x: e.clientX, y: e.clientY };
    orbit.setPointerCapture(e.pointerId);
    orbit.classList.add('held');
  });
  orbit.addEventListener('pointermove', (e) => {
    if (!grip || e.pointerId !== grip.id) return;
    // Fingers scroll the page up and down, so on touch only sideways turns the view.
    game.turn((e.clientX - grip.x) * -0.32, e.pointerType === 'mouse' ? (e.clientY - grip.y) * 0.22 : 0);
    grip.x = e.clientX;
    grip.y = e.clientY;
    wake(1);
  });
  for (const k of ['pointerup', 'pointercancel'] as const)
    orbit.addEventListener(k, () => {
      grip = null;
      orbit.classList.remove('held');
    });

  /* Buttons */
  const sb = $<HTMLButtonElement>('#sound');
  sb.addEventListener('click', () => {
    const on = snd.toggle();
    sb.setAttribute('aria-pressed', String(on));
    sb.textContent = on ? 'Sound on' : 'Sound off';
    if (on) setTimeout(() => snd.bounce(5), 60);
  });
  document.addEventListener('visibilitychange', () => document.hidden && snd.quiet());

  // Long jumps cut through a flat wash of paint instead of blurring past the film.
  const cover = $('#cover');
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href="#draw"], a[href="#top"]'))
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const id = a.getAttribute('href')!.slice(1);
      cover.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: 'forwards' }).onfinish = () => {
        const target = document.getElementById(id)!;
        window.scrollTo({ top: id === 'top' ? 0 : target.offsetTop + 2, behavior: 'instant' });
        jumped = true;
        wake(2);
        if (id === 'draw') $<HTMLButtonElement>('#tune-open').focus({ preventScroll: true });
        cover.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, delay: 90, fill: 'forwards', easing: 'ease-out' });
      };
    });

  /* Opening: the car runs in and the paint goes down behind it. */
  const D = 2.35;
  let intro = still || y > vh * 0.5 ? 99 : 0;
  const coatsAt = (t: number) => {
    for (const c of w.court.coats) c.m.reveal.value = t > 4 ? 1e4 : lerp(c.from, c.to, inOut(span(t, c.at, c.at + c.dur)));
  };
  let carS = film.park;
  let lastCarS = carS;
  let lastBallT = 0;
  let bounced = 0;

  const ballHop = (t: number) => {
    // Apron to court in four bounces.
    const k = clamp(t);
    const hops = [0, 0.36, 0.64, 0.85, 1];
    let i = 0;
    while (i < 3 && k > hops[i + 1]) i++;
    const f = span(k, hops[i], hops[i + 1]);
    const h = [2.3, 1.45, 0.75, 0.25][i] * 4 * f * (1 - f);
    const x = lerp(REST.x, WAIT.u, k);
    const z = lerp(REST.z, -WAIT.v, k);
    w.ballAt(v3.set(x, BALL_R + h, z));
    if (i !== bounced) {
      if (Math.abs(i - bounced) === 1) snd.bounce(5 - i);
      bounced = i;
    }
  };

  let last = performance.now();
  let frames = 0;
  let scale = 1;
  let ceiling = 1;
  let pace = 14;
  let calm = 0;
  let lastSig = NaN;
  let snapped: string | null = null;

  let held = { on: false };
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    if (held.on) return;
    if (!open) {
      if (warmed++ > 1) return;
      last = now;
    }
    const dt = Math.min(intro < 5 ? 0.12 : 0.05, (now - last) / 1000);
    const real = now - last;
    last = now;
    const target = window.scrollY;
    if (jumped || still) y = target;
    else y = Math.abs(target - y) < 0.3 ? target : damp(y, target, 8.5, dt);
    if (y !== target) wake(0.4);
    if (intro < 5 || game.phase !== 'idle' || w.arena.people.seated.value < 1) wake(0.4);
    awake -= dt;
    if (intro < 99 && open) intro += dt;
    if (awake <= 0 || y > wordsTop + 4) {
      if (y > wordsTop + 4) {
        tag.hidden = true;
        if (game.phase !== 'idle') game.reset(false);
      }
      snd.quiet();
      return;
    }

    /* How far each beat has arrived, and how far through it we are. */
    const A: Record<string, number> = {};
    const R: Record<string, number> = {};
    names.forEach((n, i) => {
      A[n] = i ? span(y, tops[i] - vh, tops[i]) : 1;
      R[n] = span(y, tops[i], tops[i] + runs[i]);
    });
    root.classList.toggle('past-hero', R.hero > 0.2);
    copies.forEach((set, i) => {
      const next = i < names.length - 1 ? A[names[i + 1]] : 0;
      const o = i ? span(A[names[i]], 0.6, 0.95) * (1 - span(next, 0.02, 0.3)) : 0;
      set.forEach((c, k) => {
        const q = i ? o : k ? span(R.hero, 0.4, 0.58) * (1 - span(next, 0.05, 0.35)) : 1 - span(R.hero, 0.06, 0.26);
        const v = q < 0.01 ? '0' : q > 0.99 ? '1' : q.toFixed(2);
        if (c.dataset.o === v) return;
        c.dataset.o = v;
        c.style.opacity = v;
        c.style.visibility = v === '0' ? 'hidden' : 'visible';
      });
    });

    const aspect = stage.camera.aspect;
    game.active = A.game > 0.96 && A.corner < 0.12;
    if ((A.game < 0.75 || A.corner > 0.12) && game.phase !== 'idle' && game.phase !== 'back') game.reset(game.theta > 0);
    game.gates(A.game > 0.6 && A.corner < 0.4 && game.theta < 0.35);
    game.update(dt, now / 1000);

    /* Hinge */
    const filmTheta = (heavy(A.shot) * Math.PI) / 2;
    const theta = Math.max(filmTheta, game.theta);
    w.hinge(theta);
    root.classList.toggle('on-air', game.theta > 0.7);
    w.court.title.visible = A.game < 1;

    /* Camera */
    let pose: Pose;
    if (A.game < 1) {
      const h = heroPose(aspect, still ? 0 : 1 - inOut(span(intro, 1.1, 3.9)));
      if (!still) {
        h.pos.x += pointer.x * 0.05;
        h.pos.y -= pointer.y * 0.02;
      }
      const k = inOut(span(R.hero, 0.02, 0.72));
      const c = cranePose(aspect, smooth(span(R.hero, 0.3, 1)));
      pose = k < 1 ? (k > 0 ? mix(h, c, k, 0.8) : h) : c;
      if (A.game > 0) pose = mix(pose, planePose(0, GAME, aspect), inOut(A.game), 1);
    } else {
      const g = (1 - inOut(A.corner)) * (1 - smooth(span(game.theta, 0, Math.PI / 2)));
      pose = planePose(theta, mixFrame(FILM, GAME, g), aspect);
      // The film walks round the ball in mid-flight and comes back square for the chart.
      const swing = game.theta > 0 ? 0 : smooth(span(R.shot, 0.3, 0.56)) * (1 - smooth(span(R.shot, 0.78, 0.97)));
      const { turn, tilt } = game.theta > 1.5 || game.phase === 'back' ? game.look : { turn: 50 * swing, tilt: 12 * swing };
      if ((Math.abs(turn) > 0.05 || tilt > 0.05) && !still) {
        const round = orbitPose({ turn, tilt }, aspect);
        pose = theta > 1.5 ? round : mix(pose, round, smooth(span(theta, 0.6, 1.5)));
      }
    }
    if (still) {
      // No travel: cut between setups behind a short dip.
      const key = R.hero < 0.35 ? 'hero' : A.game < 0.5 ? 'crane' : game.theta > 0.7 ? 'air' : A.corner < 0.5 ? 'draw' : A.shot < 0.5 ? 'map' : 'side';
      if (key === 'hero') pose = heroPose(aspect);
      else if (key === 'crane') pose = cranePose(aspect, 0.5);
      else {
        const th = key === 'side' || key === 'air' ? Math.PI / 2 : 0;
        w.hinge(th);
        pose = key === 'air' && game.look.turn + game.look.tilt > 0.1 ? orbitPose(game.look, aspect) : planePose(th, key === 'draw' ? GAME : FILM, aspect);
      }
      if (snapped && snapped !== key) cover.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260 });
      snapped = key;
    }
    apply(stage.camera, pose);
    w.arena.rig.visible = pose.pos.y < 15;
    w.arena.update(still ? 0 : now / 1000, dt);
    const wide = inOut(clamp(R.hero * 1.5));
    stage.focus(lerp(TITLE.x + 1.9, 0.6, wide), lerp(TITLE.z + 0.2, -0.6, wide), wide === 0 ? 2.7 : lerp(2.7, 10.5, wide));

    /* Car */
    let v = 0;
    if (game.phase !== 'idle' && game.phase !== 'drawing') {
      // The game has the wheel.
    } else {
      const grid = film.start - GRID;
      if (R.hero <= 0) {
        const k = span(intro, 0.15, D);
        carS = film.park - 8.2 * (1 - k) ** 2;
        v = intro < D ? 60 * (1 - k) : 0;
      } else if (A.game <= 0) carS = lerp(film.park, grid - 5, 0.35 * smooth(R.hero) + 0.65 * R.hero);
      else if (A.corner < 1) carS = lerp(grid - 5, grid, out(A.game));
      else if (A.shot <= 0) {
        const t0 = (2 * GRID * 10) / run.v[0];
        const v0 = run.v[0] / 10;
        const t = span(R.corner, 0.04, 0.92) * (run.time + t0 + 0.3) - t0;
        carS = t < 0 ? film.start + v0 * t + ((v0 * v0) / (4 * GRID)) * t * t : t < run.time ? film.start + sAt(heroLine, run, t) : film.end + ((t - run.time) * run.v[run.v.length - 1]) / 10;
        v = t < 0 ? run.v[0] * (1 + t / t0) : run.v[indexAt(run.t, clamp(t, 0, run.time))];
      } else carS = lerp(film.end + 2.9, film.len - 0.1, out(A.shot));
      if (A.shot <= 0 && A.corner >= 1) carS = Math.min(carS, film.end + 2.9);
      const moving = Math.abs(carS - lastCarS) / Math.max(dt, 1e-3);
      if (!v) v = Math.min(66, moving * 10);
      const look = R.hero <= 0 && intro > D && !still ? clamp(-pointer.x * 0.5 + 0.1, -0.35, 0.35) : 0;
      w.placeCar(filmLine, carS, v, dt, now / 1000, look);
      if (snd.on && moving > 0.15 && A.shot < 0.5 && !(R.hero <= 0 && intro > D)) snd.rev(v, moving > 1 ? 0.7 : 0.2, clamp(moving / 3));
      else snd.quiet();
      lastCarS = carS;
    }

    /* Paint and line */
    coatsAt(R.hero > 0 ? 99 : intro);
    w.title.reveal.value = R.hero > 0 || intro > D + 0.6 ? 1e4 : sample(filmLine, carS).u + 0.15 + (intro > D ? 6 * (intro - D) : 0);
    const drawnTo = A.corner < 1 ? 0 : A.shot > 0 ? 1 : clamp((carS - film.start) / heroLine.len);
    hero.show(drawnTo);

    /* Ball */
    let label: { p: P; text: string } | null = null;
    let shotT = -1;
    if (game.theta > 0 || game.phase === 'drive' || game.phase === 'hinge') {
      // The game has the ball.
    } else if (R.hero <= 0) {
      // Drops in, bounces, settles beside the car like a full stop.
      const t = intro - 1.35;
      let h = 0;
      if (t < 0) h = 3.2;
      else {
        let left = t;
        let up = 2.6;
        const fall = Math.sqrt((2 * up) / 9.81);
        if (left < fall) h = up - 4.905 * left * left;
        else {
          left -= fall;
          let vy = 9.81 * fall * 0.62;
          while (vy > 0.4 && left > (2 * vy) / 9.81) {
            left -= (2 * vy) / 9.81;
            vy *= 0.6;
          }
          h = vy > 0.4 ? Math.max(0, vy * left - 4.905 * left * left) : 0;
        }
        void up;
      }
      w.ballAt(v3.set(REST.x, REST.y + (intro > 5 ? 0 : h), REST.z));
      w.ball.mesh.visible = intro > 1.3;
    } else if (A.game < 1) {
      w.ball.mesh.visible = true;
      ballHop(span(R.hero * 0.8 + A.game * 0.2, 0.08, 0.98));
    } else if (A.shot <= 0) {
      w.placeBall(WAIT, 0);
    } else {
      const endT = flight.tRim + 1.0;
      let t = 0;
      if (A.shot < 1) {
        const m = inOut(span(A.shot, 0, 0.42));
        w.placeBall({ u: lerp(WAIT.u, START.u, m), v: lerp(WAIT.v, START.v, m) }, theta);
      } else {
        const shown = span(R.slow, 0.05, 0.62);
        t = A.slow > 0 ? (R.slow > 0 ? shown * flight.tRim : endT * (1 - inOut(A.slow))) : span(R.shot, 0.06, 0.95) * endT;
        const at = Math.min(flight.path.length - 1, Math.round(t / flight.dt));
        const p = flight.path[at];
        w.placeBall(p, Math.PI / 2, flight.turn[at]);
        shotT = t;
        if (t > 0 && t < flight.tRim && !(R.slow > 0)) label = { p, text: `${Math.round(speedAt(perfect, t) * 3.6)} km/h` };
        if (A.slow <= 0)
          for (const e of flight.events)
            if (lastBallT < e.t && t >= e.t) {
              if (e.kind === 'net') snd.net();
              else if (e.kind === 'floor') snd.bounce(e.speed);
            }
      }
      lastBallT = t;
    }
    if (A.corner >= 1 && A.shot <= 0 && R.corner > 0.04 && carS < film.end + 0.6 && carS > film.start - 0.6) label = { p: sample(filmLine, carS), text: `${Math.round(v * 3.6)} km/h` };
    setTag(game.tag ?? label, theta);
    traces(A.slow >= 1 ? span(R.slow, 0.05, 0.62) : 0, theta);

    /* Hoop: the shot clock runs with the film, the lights count the car out. */
    const total = clamp(y / (wordsTop - vh || 1));
    hoop.clock(game.phase === 'drive' || game.phase === 'hinge' ? '3' : String(Math.max(0, Math.round(24 * (1 - total)))));
    hoop.lights(game.phase === 'drawing' ? Math.ceil(game.progress * 5) : R.hero > 0 && A.game < 1 ? Math.min(5, Math.ceil(R.hero * 6)) : 0);
    hoop.play(game.net ? game.net.tape : flight.net, game.net ? game.net.t : shotT);

    /* Pad and hint follow the road on screen. */
    if (A.game > 0.5) {
      const pinTop = tops[1] - target;
      const off = Math.min(0, pinTop + runs[1]) + Math.max(0, pinTop);
      if (game.active && theta === 0) {
        const [x0, y0] = project({ u: -4.75, v: 6.15 }, 0);
        const [x1, y1] = project({ u: 4.75, v: 1.35 }, 0);
        pad.style.cssText = `left:${Math.max(0, x0).toFixed(0)}px;top:${(y0 - off).toFixed(0)}px;width:${(Math.min(vw, x1) - Math.max(0, x0)).toFixed(0)}px;height:${(y1 - y0).toFixed(0)}px;pointer-events:${game.phase === 'idle' || game.phase === 'drawing' ? 'auto' : 'none'}`;
      }
      const [hx, hy] = project({ u: -2.55, v: 1.62 }, 0);
      const s = game.active && theta === 0 ? game.hintText : '';
      if (s && hint.textContent !== s) hint.textContent = s;
      hint.classList.toggle('show', !!s && $('#tune-panel').hidden);
      hint.style.transform = `translate(${Math.max(16, hx).toFixed(0)}px, ${(hy - off + 6).toFixed(0)}px)`;
    }

    // Shadows only change when something that casts one does.
    const m = w.ball.mesh.position;
    const c = w.car.group.position;
    const sig = m.x + m.y * 3.1 + m.z * 7.7 + c.x * 13.3 + c.z * 17.9 + theta * 31 + (game.phase === 'drawing' ? now : 0) + (hoop.moving ? now : 0) + hero.shown + (R.hero <= 0 ? pointer.x : 0);
    if (sig !== lastSig || frames++ < 3) stage.disturb();
    lastSig = sig;
    stage.render();

    /* Broadcast inset */
    pip.hidden = !game.shot || still;
    if (game.shot && !still) {
      if (game.shot === 'chase') {
        const { from, to } = game.chase;
        cam2.position.set(from.u, 0.26, -from.v);
        cam2.fov = 46;
        cam2.lookAt(to.u, 0.05, -to.v);
        pipName.textContent = 'Chase cam';
      } else {
        cam2.position.set(2.35, 3.72, 1.15);
        cam2.fov = 44;
        cam2.lookAt(3.68, 3.02, 0);
        pipName.textContent = 'Rim cam';
      }
      const b = pip.getBoundingClientRect();
      w.plane.visible = game.shot !== 'rim';
      stage.inset(cam2, b.left, b.top, b.width, b.height);
      w.plane.visible = true;
    }
    stage.present();
    jumped = false;

    /* Governor: hold the frame rate, and let sharpness give way instead. */
    if (!document.hidden && open) {
      // One late frame is a hiccup, not a trend: cap what any single frame can say.
      pace += (Math.min(real, 26) - pace) * 0.08;
      calm++;
      if (pace > 19.2 && calm > 20) {
        ceiling = calm < 240 ? Math.max(0.6, scale - 0.03) : 1;
        scale = Math.max(0.6, scale * Math.max(0.86, 16.6 / pace));
        stage.quality(scale);
        calm = 0;
      } else if (pace < 17.4 && calm > 70 && scale < ceiling) {
        scale = Math.min(ceiling, scale + 0.06);
        stage.quality(scale);
        calm = 0;
      } else if (calm > 900) ceiling = 1;
    }
  };

  measure();
  document.fonts.ready.then(measure);
  if ('ResizeObserver' in window) new ResizeObserver(measure).observe(document.querySelector('main')!);
  await w.arena.people.ready;
  report(0.8);
  // Shaders are built for the camera's own target, off the main thread where the browser can.
  stage.renderer.setRenderTarget(stage.lens.rt);
  await stage.renderer.compileAsync(stage.scene, stage.camera);
  stage.renderer.setRenderTarget(null);
  report(0.95);
  await breathe();
  // Visit every setup once behind the loading page, with everything switched on. The first
  // time a graphics chip sees a scene it stops to prepare, and that must not happen mid-scroll.
  const gl = stage.renderer.getContext();
  const px = new Uint8Array(4);
  const settle = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const aspect0 = stage.camera.aspect;
  hero.set(heroLine.p);
  const hidden = w.plane.children.filter((o) => !o.visible);
  hidden.forEach((o) => (o.visible = true));
  w.placeCar(filmLine, film.start, 20, 0, 0);
  w.court.coats.forEach((c) => (c.m.reveal.value = 1e4));
  w.title.reveal.value = 1e4;
  hoop.lights(5);
  for (const [pose, theta] of [
    [heroPose(aspect0), 0],
    [heroPose(aspect0, 1), 0],
    [cranePose(aspect0, 0), 0],
    [planePose(0, GAME, aspect0), 0],
    [planePose(0.8, FILM, aspect0), 0.8],
    [planePose(Math.PI / 2, FILM, aspect0), Math.PI / 2],
  ] as [Pose, number][]) {
    w.hinge(theta);
    apply(stage.camera, pose);
    stage.focus(0.6, -0.6, 10.5);
    for (let i = 0; i < 2; i++) {
      stage.disturb();
      stage.render();
      cam2.position.set(2.35, 3.72, 1.15);
      cam2.lookAt(3.68, 3.02, 0);
      stage.inset(cam2, 0, 0, 320, 180);
      stage.present();
    }
    settle();
    await breathe();
  }
  hidden.forEach((o) => (o.visible = false));
  hoop.lights(0);
  hero.show(0);
  w.hinge(0);

  // Then time it, and open at a size this machine can hold.
  const bench = (n: number) => {
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      stage.disturb();
      stage.render();
      stage.present();
    }
    settle();
    return (performance.now() - t0) / n;
  };
  apply(stage.camera, cranePose(aspect0, 0.5));
  // A graphics chip takes a moment to wake up: keep going until it stops getting faster.
  let ms = bench(2);
  for (let i = 0, t0 = performance.now(); i < 9 && performance.now() - t0 < 420; i++) {
    const n = bench(2);
    const done = i > 2 && n > ms * 0.94;
    ms = Math.min(ms, n);
    if (done) break;
    if (i % 3 === 2) await breathe();
  }
  if (ms < 3.2) stage.lens.multisample(true);
  else scale = Math.min(1, Math.max(0.6, Math.sqrt(14 / ms)));
  stage.quality(scale);
  if (import.meta.env.DEV) console.log('bench', ms.toFixed(1), 'ms, scale', scale.toFixed(2));
  await breathe();
  wake(1);
  requestAnimationFrame(frame);
  await breathe();
  await breathe();
  report(1);
  if (import.meta.env.DEV)
    void import('./dev.ts').then((d) => {
      d.install(w, game);
      held = d.frozen;
    });
  return {
    open() {
      open = true;
      last = performance.now();
      measure();
      wake(2);
    },
  };
}

/** Builds everything, reporting 0–1. The page stays shut until `open`. */
export async function start(report: (k: number) => void): Promise<App> {
  try {
    return await run(report);
  } catch (e) {
    console.error(e);
    $('#nogl').hidden = false;
    document.querySelectorAll<HTMLElement>('.beat').forEach((b) => (b.style.height = 'auto'));
    return { open: () => {} };
  }
}

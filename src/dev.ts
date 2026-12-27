/** Inspection helpers for development. Never part of the production build. */
import type { World } from './app/world.ts';
import type { Game } from './app/game.ts';
import { drawCard } from './app/card.ts';

export const frozen = { on: false };
export function install(w: World, game: Game): void {
  const c = w.stage.camera;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const sheet = document.createElement('style');
  sheet.textContent = 'body.bare > :not(canvas) , body.bare > :not(canvas) * { visibility: hidden !important; }';
  document.head.append(sheet);
  const view = (p: number[], t: number[], fov = 30) => {
    frozen.on = true;
    document.body.classList.add('bare');
    c.position.set(p[0], p[1], p[2]);
    c.up.set(0, 1, 0);
    c.fov = fov;
    c.lookAt(t[0], t[1], t[2]);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    w.stage.disturb();
    w.stage.render();
    w.stage.present();
  };
  const car = (p: number[], t = [0, 0.045, 0], fov = 28) => {
    const o = w.car.group.position;
    view([o.x + p[0], p[1], o.z + p[2]], [o.x + t[0], t[1], o.z + t[2]], fov);
  };
  const live = () => {
    frozen.on = false;
    document.body.classList.remove('bare');
  };
  const go = async (beat: string, run = 0, ms = 1800) => {
    live();
    const b = document.querySelector<HTMLElement>(`[data-beat=${beat}]`)!;
    window.scrollTo(0, b.offsetTop + (b.offsetHeight - innerHeight) * run);
    await wait(ms);
  };
  const fps = async (n = 60) => {
    let i = 0;
    const t = performance.now();
    await new Promise<void>((r) => {
      const f = () => {
        dispatchEvent(new Event('scroll'));
        if (++i < n) requestAnimationFrame(f);
        else r();
      };
      requestAnimationFrame(f);
    });
    return +((performance.now() - t) / n).toFixed(1);
  };
  /** Scrolls the film like a wheel would and reports what a person would feel. */
  const ride = async (from = 0, to = 1, seconds = 12) => {
    live();
    const end = document.querySelector<HTMLElement>('#words')!.offsetTop - innerHeight;
    const gaps: number[] = [];
    const late: string[] = [];
    const why: string[] = [];
    const loaf = new PerformanceObserver((l) => {
      for (const e of l.getEntries() as unknown as { startTime: number; duration: number; renderStart: number; styleAndLayoutStart: number; scripts: { duration: number; invoker: string }[] }[])
        why.push(`${Math.round(e.duration)}ms script ${Math.round(e.scripts.reduce((a, b) => a + b.duration, 0))} style ${Math.round(e.startTime + e.duration - e.styleAndLayoutStart)}`);
    });
    loaf.observe({ type: 'long-animation-frame' });
    window.scrollTo(0, end * from);
    await wait(1200);
    const t0 = performance.now();
    let last = t0;
    await new Promise<void>((done) => {
      const f = () => {
        const n = performance.now();
        gaps.push(n - last);
        if (n - last > 33 && gaps.length > 2) late.push(`${((n - t0) / 1000 / seconds).toFixed(3)}:${Math.round(n - last)}`);
        last = n;
        const k = (n - t0) / 1000 / seconds;
        if (k >= 1) return done();
        window.scrollTo(0, end * (from + (to - from) * k));
        requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    });
    const s = gaps.slice(2).sort((a, b) => a - b);
    const q = (p: number) => +s[Math.floor(p * (s.length - 1))].toFixed(1);
    return { fps: Math.round(1000 / (s.reduce((a, b) => a + b, 0) / s.length)), median: q(0.5), p95: q(0.95), worst: q(1), over33: s.filter((x) => x > 33).length, frames: s.length, late: late.join(' '), why: why.join(' | '), scale: +w.stage.lens.scale.toFixed(2) };
  };
  Object.assign(window, { da: { ride, w, game, stage: w.stage, view, car, live, go, fps, wait, drawCard } });
}

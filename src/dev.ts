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
  Object.assign(window, { da: { w, game, stage: w.stage, view, car, live, go, fps, wait, drawCard } });
}

/**
 * Runs the loading page. The line on the ring is honest: most of it is bytes
 * that have arrived, the rest is parts of the arena that have been built.
 */
const $ = (id: string) => document.getElementById(id)!;
const load = $('load');
const line = $('ld-line');
const car = $('ld-car');
const root = document.documentElement;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches || (import.meta.env.DEV && location.search === '?still');
const SEEN = 'double-apex-seen';

let target = 0;
let shown = 0;
let last = performance.now();
let watching = true;
const draw = () => {
  line.setAttribute('stroke-dasharray', shown >= 1 ? 'none' : `${(shown * 100).toFixed(2)} 100`);
  car.setAttribute('transform', `rotate(${(shown * 360).toFixed(2)})`);
};
const watch = (now: number) => {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  // The car closes on the truth quickly but never passes it.
  shown += (target - shown) * (1 - Math.exp(-dt * (target >= 1 ? 16 : 9)));
  if (target >= 1 && shown > 0.996) shown = 1;
  draw();
  load.setAttribute('aria-valuenow', String(Math.round(shown * 100)));
  if (watching) requestAnimationFrame(watch);
};
requestAnimationFrame(watch);

/** Files and their unpacked sizes, written into the page by the build. */
const files: [string, number][] = JSON.parse($('weights')?.textContent || '[]');
const total = files.reduce((a, [, n]) => a + n, 0);
let got = 0;
async function pull([url, size]: [string, number]): Promise<void> {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`${r.status} for ${url}`);
  const reader = r.body.getReader();
  let mine = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    mine += value.length;
    got += value.length;
    target = Math.max(target, 0.66 * Math.min(1, got / total));
  }
  got += size - mine;
}

/** Everything came out of the cache: this visitor has seen the ending already. */
function warm(): boolean {
  let seen = false;
  try {
    seen = !!localStorage.getItem(SEEN);
    localStorage.setItem(SEEN, '1');
  } catch {
    /* Private mode. */
  }
  const all = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  const mine = all.filter((e) => files.some(([u]) => e.name.endsWith(u)));
  return seen && mine.every((e) => e.transferSize < 2000);
}

const span = (x: number, a: number, b: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));
const inOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** The ring tips up and is a rim. The ball goes through it, and so do we. */
function ending(open: () => void): Promise<void> {
  load.classList.add('ending');
  const ball = $('ld-ball');
  const nets = [$('ld-net-b'), $('ld-net-f')];
  const front = $('ld-front');
  const unit = load.querySelector('.fig')!.clientWidth / 220;
  // Far enough that the hole clears the corners.
  const reach = (Math.hypot(innerWidth, innerHeight) / 2 / (78 * unit)) * 1.06;
  const t0 = performance.now();
  // ?end=0.6 holds the ending at that moment, for looking at.
  const hold = import.meta.env.DEV ? Number(new URLSearchParams(location.search).get('end')) : 0;
  let opened = false;
  return new Promise((done) => {
    const step = (now: number) => {
      const t = hold || (now - t0) / 1000;
      const out = span(t, 0.74, 1.2) ** 2.4;
      const tip = 73 * inOut(span(t, 0, 0.4)) * (1 - span(t, 0.8, 1.2) ** 1.5);
      const s = 1 + (reach - 1) * out;
      load.style.setProperty('--tip', `${tip}deg`);
      load.style.setProperty('--s', String(s));
      load.style.setProperty('--ry', `calc(var(--rx) * ${Math.cos((tip * Math.PI) / 180)})`);
      front.style.opacity = t > 0.02 ? '1' : '0';
      const n = span(t, 0.16, 0.4) * (1 - span(t, 0.82, 0.95));
      // Up out of the ring, then down through it.
      const up = span(t, 0.06, 0.4);
      const down = span(t, 0.4, 0.84);
      const y = -84 * (1 - (1 - up) ** 2) + 250 * down * down;
      ball.style.transform = `translateY(${(y / 220) * 100}%) scale(${1 - 0.06 * down})`;
      ball.style.opacity = String(1 - span(y, 78, 132));
      const kick = Math.sin(span(t, 0.62, 0.9) * Math.PI) * 0.16;
      nets.forEach((e, i) => {
        e.style.opacity = String(n * (i ? 1 : 0.8));
        e.style.transform = `scaleY(${span(t, 0.12, 0.42) * (1 + kick)})`;
      });
      (load.querySelector('.fig') as HTMLElement).style.opacity = String(1 - span(t, 0.98, 1.16));
      if (t > 0.72 && !load.classList.contains('open')) load.classList.add('open');
      if (t > 1.08 && !opened) {
        opened = true;
        open();
      }
      if (t < 1.22) requestAnimationFrame(step);
      else done();
    };
    requestAnimationFrame(step);
  });
}

function stuck(): void {
  load.classList.add('stuck');
  watching = false;
  const p = document.createElement('p');
  p.setAttribute('role', 'alert');
  p.append('Part of the page didn’t arrive. Check your connection and try again.', document.createElement('br'));
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = 'Reload';
  b.addEventListener('click', () => location.reload());
  p.append(b);
  load.append(p);
}

async function boot(): Promise<void> {
  let app: { open: () => void };
  try {
    await Promise.all(
      files.map((f) =>
        pull(f).catch((e) => {
          // The stands can be empty. Everything else is needed.
          if (!f[0].endsWith('.webp')) throw e;
        }),
      ),
    );
    const main = await import('./main.ts');
    target = Math.max(target, 0.69);
    await Promise.all(['850 40px "Anybody Variable"', '500 17px "Archivo Variable"'].map((f) => document.fonts.load(f, 'Aa')));
    target = Math.max(target, 0.73);
    app = await main.start((k) => (target = Math.max(target, 0.73 + 0.27 * k)));
  } catch (e) {
    console.error(e);
    stuck();
    return;
  }
  target = 1;
  await new Promise<void>((ok) => {
    const look = () => (shown >= 1 ? ok() : requestAnimationFrame(look));
    look();
  });
  watching = false;
  root.classList.remove('loading');
  if (still || (!(import.meta.env.DEV && location.search.includes('end=')) && warm()) || document.hidden) {
    app.open();
    await load.animate([{ opacity: 1 }, { opacity: 0 }], { duration: still ? 160 : 260, fill: 'forwards' }).finished;
  } else await ending(app.open);
  load.remove();
}
void boot();

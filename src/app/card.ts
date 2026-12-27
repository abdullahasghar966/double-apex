import type { Line } from '../sim/line.ts';
import type { Result } from './game.ts';
import { corner, HALF, fromTrack } from '../sim/track.ts';
import { RIM, RIM_R, at, launchThroughApex } from '../sim/shot.ts';
import { peak } from '../sim/ideal.ts';
import { text, textWidth } from '../world/paint.ts';
import { INK, MAPLE, RED, TAR, WHITE, YELLOW } from '../world/palette.ts';

/** A 4:5 poster of the run: road and flight on one drawing. */
export function drawCard(line: Line, r: Result): HTMLCanvasElement {
  const W = 1080;
  const H = 1350;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d')!;
  x.fillStyle = INK;
  x.fillRect(0, 0, W, H);
  x.fillStyle = MAPLE;
  x.fillRect(0, 330, W, 640);

  // Boards.
  for (let r = 0; r * 20 < 640; r++) {
    for (let q = -((r * 137) % 230); q < W; q += 230) {
      x.fillStyle = `rgba(${(r * 7 + Math.round(q)) % 3 ? '60,28,6' : '255,214,160'},${0.03 + (((r * 31 + Math.round(q)) % 7) + 7) % 7 * 0.012})`;
      x.fillRect(q, 330 + r * 20, 228, 19);
    }
  }

  const k = 106;
  const X = (u: number) => W / 2 + (u - 0.1) * k;
  const Y = (v: number) => 1035 - (v - 0.2) * k;
  x.save();
  x.beginPath();
  x.rect(0, 330, W, 640);
  x.clip();
  const band = (o: number, w: number, color: string, from = -4, to = corner.len + 5, dash: number[] = []) => {
    x.beginPath();
    for (let s = from; s <= to; s += 0.08) {
      const q = fromTrack(corner, Math.max(0, Math.min(corner.len, s)), o);
      const e = s < 0 ? s : s > corner.len ? s - corner.len : 0;
      const a = fromTrack(corner, s < 0 ? 0 : corner.len, 0);
      const b = fromTrack(corner, s < 0 ? 0.2 : corner.len - 0.2, 0);
      const d = Math.hypot(b.u - a.u, b.v - a.v);
      const dir = s < 0 ? 1 : -1;
      x.lineTo(X(q.u + (dir * e * (b.u - a.u)) / d), Y(q.v + (dir * e * (b.v - a.v)) / d));
    }
    x.setLineDash(dash);
    x.lineWidth = w;
    x.strokeStyle = color;
    x.stroke();
    x.setLineDash([]);
  };
  band(0, HALF * 2 * k + 10, WHITE);
  band(0, HALF * 2 * k, TAR);
  band(-HALF - 0.08, 18, WHITE, 2.6, 6.3);
  band(-HALF - 0.08, 18, RED, 2.6, 6.3, [22, 22]);
  x.lineCap = 'round';
  x.lineJoin = 'round';
  // The throw.
  const l = launchThroughApex(line.p[0], peak(line));
  x.beginPath();
  for (let t = 0; t < 1.6; t += 0.02) {
    const p = at(l, t);
    if (p.v < 0.2) break;
    x.lineTo(X(p.u), Y(p.v));
  }
  x.strokeStyle = WHITE;
  x.lineWidth = 6;
  x.setLineDash([2, 17]);
  x.stroke();
  x.setLineDash([]);
  // The line.
  x.beginPath();
  for (const p of line.p) x.lineTo(X(p.u), Y(p.v));
  x.strokeStyle = YELLOW;
  x.lineWidth = 15;
  x.stroke();
  // The rim, seen from the side.
  x.beginPath();
  x.moveTo(X(RIM.u - RIM_R), Y(RIM.v));
  x.lineTo(X(RIM.u + RIM_R), Y(RIM.v));
  x.strokeStyle = RED;
  x.lineWidth = 11;
  x.stroke();
  x.restore();

  const paint = (s: string, px: number, py: number, w: number, tall: number, color: string) => {
    const q = w / textWidth(s, 'wide', -0.02);
    x.save();
    x.translate(px, py);
    x.scale(q, -q * tall);
    x.fillStyle = color;
    for (const sh of text(s, 'wide', -0.02)) {
      x.beginPath();
      for (const pts of [sh.getPoints(12), ...sh.holes.map((h) => h.getPoints(12))]) {
        pts.forEach((p, i) => (i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)));
        x.closePath();
      }
      x.fill('evenodd');
    }
    x.restore();
  };
  paint('DOUBLE APEX', 60, 262, W - 120, 1.95, WHITE);

  const f = (size: number, w: number, st: string) => `${w} ${st} ${size}px 'Archivo Variable', sans-serif`;
  x.fillStyle = WHITE;
  x.textBaseline = 'alphabetic';
  const col = (px: number, a: string, b: string, d: string) => {
    x.font = f(30, 600, '');
    x.fillText(a, px, 1050);
    x.font = `850 66px 'Anybody Variable', sans-serif`;
    let size = 66;
    while (x.measureText(b).width > 450 && size > 30) x.font = `850 ${(size -= 2)}px 'Anybody Variable', sans-serif`;
    x.fillText(b, px, 1130);
    x.font = f(30, 500, '');
    x.fillText(d, px, 1180);
  };
  col(60, 'Car', r.void ? 'Deleted' : `${r.time.toFixed(3)} s`, r.void ? 'Track limits' : `${r.gap > 0 ? '+' : '−'}${Math.abs(r.gap).toFixed(3)} to the target`);
  const miss = r.miss === null ? 'Too low' : `${Math.round(Math.abs(r.miss) * 100)} cm ${r.miss > 0 ? 'long' : 'short'}`;
  col(560, 'Ball', r.made ? 'In' : miss, r.made ? (r.swish ? 'Nothing but net' : 'Off the rim') : `Peaked at ${r.apex.v.toFixed(2)} m`);
  x.font = f(28, 500, '');
  x.fillText('One line, driven and then shot.', 60, 1285);
  const host = location.hostname === 'localhost' ? '' : location.host;
  if (host) x.fillText(host, W - 60 - x.measureText(host).width, 1285);
  return c;
}

export function saveCard(line: Line, r: Result): void {
  drawCard(line, r).toBlob(async (b) => {
    if (!b) return;
    const file = new File([b], 'double-apex.png', { type: 'image/png' });
    const touch = matchMedia('(pointer: coarse)').matches;
    if (touch && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
      } catch {
        /* Share sheet dismissed. */
      }
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });
}

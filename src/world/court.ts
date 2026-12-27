import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { circuit, corner, HALF, heroLine } from '../sim/track.ts';
import { sample, curvature, heading, type Line } from '../sim/line.ts';
import { spline } from '../sim/spline.ts';
import { RIM } from '../sim/shot.ts';
import { MAPLE, RED, STAIN, TAR, WHITE } from './palette.ts';
import { flat, grainTexture, lay, outward, paint, rect, ribbon, ring, text, textWidth, type Paint } from './paint.ts';

const LINE_W = 0.05;

/**
 * The line the car takes around the whole lap. Through the film corner it is
 * exactly the perfect jump shot; everywhere else it is the smoothest path that
 * stays on the road.
 */
export const racingLine: Line = (() => {
  const n = 96;
  const c = Array.from({ length: n }, (_, i) => {
    const s = (i / n) * circuit.len;
    return { ...sample(circuit, s), h: heading(circuit, s) };
  });
  const a = heroLine.p[0];
  const b = heroLine.p[heroLine.p.length - 1];
  const p = c.map((q) => {
    // Pin everything between the two gates to the shot.
    const between = q.u > a.u - 0.05 && q.u < b.u + 0.05 && q.v > 1.9;
    if (!between) return { u: q.u, v: q.v, pin: false };
    let best = heroLine.p[0];
    let d = 9;
    for (const w of heroLine.p) {
      const e = Math.hypot(w.u - q.u, w.v - q.v);
      if (e < d) {
        d = e;
        best = w;
      }
    }
    return { u: best.u, v: best.v, pin: true };
  });
  const lim = HALF - 0.14;
  for (let it = 0; it < 900; it++) {
    for (let i = 0; i < n; i++) {
      if (p[i].pin) continue;
      const g = (k: number) => p[(i + k + n) % n];
      const u = (-g(-2).u + 4 * g(-1).u + 4 * g(1).u - g(2).u) / 6;
      const v = (-g(-2).v + 4 * g(-1).v + 4 * g(1).v - g(2).v) / 6;
      const nx = -Math.sin(c[i].h);
      const ny = Math.cos(c[i].h);
      let o = (u - c[i].u) * nx + (v - c[i].v) * ny;
      o = Math.max(-lim, Math.min(lim, o));
      p[i].u = c[i].u + nx * o;
      p[i].v = c[i].v + ny * o;
    }
  }
  return spline(p, true);
})();

/** Arc lengths on the racing line where the shot begins, peaks and ends. */
export const marks = (() => {
  const find = (u: number, v: number) => {
    let best = 9;
    let s = 0;
    racingLine.p.forEach((q, i) => {
      const d = Math.hypot(q.u - u, q.v - v);
      if (d < best) {
        best = d;
        s = racingLine.s[i];
      }
    });
    return s;
  };
  const e = heroLine.p[heroLine.p.length - 1];
  const top = heroLine.p.reduce((x, y) => (y.v > x.v ? y : x));
  return { start: find(heroLine.p[0].u, heroLine.p[0].v), apex: find(top.u, top.v), end: find(e.u, e.v) };
})();

export type Court = {
  group: THREE.Group;
  title: THREE.Group;
  /** Raised, so they live with the solid things and not the floor. */
  kerbs: THREE.Mesh;
  /** Paints in the order they are laid. Used by the opening. */
  coats: { m: Paint; from: number; to: number; at: number; dur: number }[];
};

/** Painted concrete: chipped, and scrubbed dark by tyres. */
function kerbMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.66 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uGrain = { value: grainTexture() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vG;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vG; uniform sampler2D uGrain;').replace(
      '#include <color_fragment>',
      `#include <color_fragment>
float fine = texture2D(uGrain, vG * 5.3).r; float wide = texture2D(uGrain, vG * 0.37 + 0.2).r;
diffuseColor.rgb *= 0.72 + 0.34 * fine;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.048, 0.05), smoothstep(0.45, 0.95, wide) * 0.4 + smoothstep(0.95, 1.05, fine + wide * 0.2) * 0.5);`,
    );
  };
  return m;
}

export function buildCourt(): Court {
  const g = new THREE.Group();
  const coats: Court['coats'] = [];
  const coat = (m: Paint, from: number, to: number, at: number, dur: number) => (coats.push({ m, from, to, at, dur }), m);

  // Half court. Baseline 1.6 m behind the rim centre.
  const base = RIM.u + 1.6;
  const mid = base - 14.33;
  // Stained apron, then the playing floor, then natural maple inside the arc.
  g.add(lay(rect(-60, -60, 60, 60), paint({ color: '#04050c', layer: 0, kind: 'stain' }), 0));
  g.add(lay(rect(-26, -11.6, 14, 14), paint({ color: '#06091c', layer: 1, kind: 'stain' }), 1));
  g.add(lay(rect(mid - 14.33, -7.62, base, 7.62), paint({ color: STAIN, layer: 2, kind: 'stain' }), 2));
  const a = Math.asin(6.7 / 7.24);
  const cx = RIM.u - Math.cos(a) * 7.24;
  const maple = paint({ color: MAPLE, layer: 3, kind: 'wood' });
  const arc = new THREE.Shape();
  arc.moveTo(base, -6.7);
  arc.lineTo(base, 6.7);
  arc.lineTo(cx, 6.7);
  arc.absarc(RIM.u, 0, 7.24, Math.PI - a, Math.PI + a, false);
  arc.lineTo(base, -6.7);
  g.add(lay(flat(arc, 96), maple, 3));
  g.add(lay(ring(mid, 0, 0, 1.83), maple, 3));
  const key = paint({ color: RED, layer: 4, kind: 'coat' });
  g.add(lay(rect(base - 5.79, -2.44, base, 2.44), key, 4));

  const white = paint({ color: '#cfccc4', layer: 5, kind: 'coat', thin: true });
  const L = (x0: number, z0: number, x1: number, z1: number) => {
    const cx0 = (x0 + x1) / 2;
    const cz0 = (z0 + z1) / 2;
    const wide = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    g.add(line(outward(rect(x0, z0, x1, z1), (x, z) => (wide ? [0, z - cz0] : [x - cx0, 0])), white));
  };
  /** Lines go on last, over everything the road does not cover. */
  const line = (geo: THREE.BufferGeometry, m: THREE.Material) => {
    const o = lay(geo, m, 0);
    o.renderOrder = -950;
    return o;
  };
  const hoopLine = (x: number, r: number, a0?: number, a1?: number) =>
    g.add(
      line(
        outward(ring(x, 0, r - LINE_W, r, a0, a1), (px, pz) => {
          const d = Math.hypot(px - x, pz) || 1;
          const k = d > r - LINE_W / 2 ? LINE_W / 2 : -LINE_W / 2;
          return [((px - x) / d) * k, (pz / d) * k];
        }),
        white,
      ),
    );
  L(mid - 14.33, -7.62, base, -7.62 + LINE_W);
  L(mid - 14.33, 7.62 - LINE_W, base, 7.62);
  L(base - LINE_W, -7.62, base, 7.62);
  L(mid - LINE_W / 2, -7.62, mid + LINE_W / 2, 7.62);
  L(base - 5.79, -2.44, base, -2.44 + LINE_W);
  L(base - 5.79, 2.44 - LINE_W, base, 2.44);
  L(base - 5.79 - LINE_W / 2, -2.44, base - 5.79 + LINE_W / 2, 2.44);
  hoopLine(base - 5.79, 1.83);
  hoopLine(mid, 1.83);
  // Three-point line: 7.24 m arc, 6.7 m in the corners.
  hoopLine(RIM.u, 7.24, Math.PI - a, Math.PI + a);
  L(cx, -6.7, base, -6.7 + LINE_W);
  L(cx, 6.7 - LINE_W, base, 6.7);
  hoopLine(RIM.u, 1.22, Math.PI / 2, Math.PI * 1.5);

  // The road, with rubber laid down where the car runs.
  const near = (o: number, s: number) => {
    const c = sample(circuit, s);
    const h = heading(circuit, s);
    const q = { u: c.u - Math.sin(h) * o, v: c.v + Math.cos(h) * o };
    let d = 9;
    for (let i = 0; i < racingLine.p.length; i += 3) {
      const e = Math.hypot(racingLine.p[i].u - q.u, racingLine.p[i].v - q.v);
      if (e < d) d = e;
    }
    return d;
  };
  const road = coat(paint({ color: TAR, layer: 7, kind: 'tar', tint: true, covers: true }), -22, 14, 0.35, 1.3);
  g.add(
    lay(
      ribbon(circuit, -HALF, HALF, {
        cols: 14,
        step: 0.12,
        tint: (s, o) => {
          const d = near(o, s);
          const wheel = Math.exp(-(((Math.abs(d) - 0.075) / 0.05) ** 2));
          return 1.12 - 0.5 * Math.exp(-((d / 0.2) ** 2)) - 0.2 * wheel;
        },
      }),
      road,
      7,
    ),
  );
  const edge = coat(paint({ color: WHITE, layer: 8, kind: 'mark', wear: 0.2 }), -22, 14, 0.8, 1.1);
  // The white lines that bound the road. Alternate vertices are its two sides.
  const rim = coat(paint({ color: WHITE, layer: 8, kind: 'mark', wear: 0.2, thin: true }), -22, 14, 0.8, 1.1);
  rim.stencilFunc = THREE.AlwaysStencilFunc;
  for (const [a0, a1] of [[HALF - 0.05, HALF], [-HALF, -HALF + 0.05]]) {
    const r = ribbon(circuit, a0, a1);
    const p = r.attributes.position;
    const o = line(outward(r, (x, z, i) => { const j = i % 2 ? i - 1 : i + 1; return [(x - p.getX(j)) / 2, (z - p.getZ(j)) / 2]; }), rim);
    o.renderOrder = -940;
    g.add(o);
  }

  // Where the asphalt slab meets the boards the light drops away.
  const dirt = paint({ color: '#040409', layer: 6, kind: 'coat' });
  g.add(lay(ribbon(circuit, HALF, HALF + 0.022), dirt, 6.5));
  g.add(lay(ribbon(circuit, -HALF - 0.022, -HALF), dirt, 6.5));

  /** One cast block of kerb: a ramp with a rolled back edge and shallow ribs. */
  const solids: THREE.BufferGeometry[] = [];
  const raised = (o0: number, o1: number, s0: number, s1: number, hex: string) => {
    const prof = [[0, 0.0012], [0.12, 0.0045], [0.5, 0.0092], [0.82, 0.0122], [0.95, 0.0108], [1, 0.001]];
    const n = Math.max(4, Math.round((s1 - s0) / 0.02));
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= n; i++) {
      const s = s0 + ((s1 - s0) * i) / n;
      const c = sample(circuit, s);
      const h = heading(circuit, s);
      const rib = i % 2 ? 1 : 0.8;
      for (const [k, y] of prof) {
        const o = o0 + (o1 - o0) * k;
        pos.push(c.u - Math.sin(h) * o, y * (k > 0.1 && k < 0.9 ? rib : 1), -(c.v + Math.cos(h) * o));
      }
    }
    const w = prof.length;
    for (let i = 0; i < n; i++)
      for (let k = 0; k < w - 1; k++) {
        const p = i * w + k;
        if (o1 > o0) idx.push(p, p + w, p + 1, p + 1, p + w, p + w + 1);
        else idx.push(p, p + 1, p + w, p + 1, p + w + 1, p + w);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const col = new THREE.Color(hex);
    geo.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: (n + 1) * w }, () => [col.r, col.g, col.b]).flat(), 3));
    return geo;
  };

  // Kerbs wherever the road bends, on the inside and on the way out.
  const kRed = coat(paint({ color: '#d01f12', layer: 9, kind: 'mark', wear: 0.12 }), -22, 14, 1.0, 1.0);
  const kWhite = coat(paint({ color: WHITE, layer: 9, kind: 'mark', wear: 0.12 }), -22, 14, 1.0, 1.0);
  const curv = curvature(circuit);
  let run: { from: number; to: number; side: number }[] = [];
  let open: { from: number; to: number; side: number } | null = null;
  circuit.p.forEach((_, i) => {
    const k = curv[i];
    if (Math.abs(k) > 0.15) {
      const side = Math.sign(k);
      if (open && open.side === side) open.to = circuit.s[i];
      else {
        open = { from: circuit.s[i], to: circuit.s[i], side };
        run.push(open);
      }
    } else open = null;
  });
  run = run.filter((r) => r.to - r.from > 0.8);
  for (const r of run) {
    const kerb = (from: number, to: number, side: number) => {
      const n = Math.max(2, Math.round((to - from) / 0.2));
      const w = 0.17;
      for (let i = 0; i < n; i++) {
        const s0 = from + ((to - from) * i) / n;
        const s1 = from + ((to - from) * (i + 1)) / n;
        const o0 = side * HALF;
        const o1 = side * (HALF + w);
solids.push(raised(o0, o1, s0, s1, i % 2 ? '#e9e6df' : '#b3190e'));
        g.add(lay(ribbon(circuit, Math.min(o0, o1), Math.max(o0, o1), { from: s0, to: s1 }), i % 2 ? kWhite : kRed, 9));
      }
    };
    const long = r.to - r.from;
    kerb(r.from + long * 0.12, r.to - long * 0.12, r.side);
    kerb(r.to - long * 0.05, r.to + 1.3, -r.side);
  }

  // Timing lines at the two gates of the corner.
  for (const s of [0, corner.len - 0.05]) g.add(lay(ribbon(corner, -HALF, HALF, { from: s, to: s + 0.05 }), edge, 10));
  // Chequered start line on the back straight.
  const startS = (() => {
    let best = 9;
    let s = 0;
    circuit.p.forEach((q, i) => {
      const d = Math.hypot(q.u + 5.6, q.v + 4.55);
      if (d < best) {
        best = d;
        s = circuit.s[i];
      }
    });
    return s;
  })();
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 13; c++)
      if ((r + c) % 2 === 0)
        g.add(lay(ribbon(circuit, -HALF + c * 0.1, -HALF + (c + 1) * 0.1, { from: startS + r * 0.1, to: startS + (r + 1) * 0.1 }), edge, 10));

  // One draw call per paint.
  const by = new Map<string, THREE.Mesh[]>();
  for (const o of [...g.children] as THREE.Mesh[]) {
    const k = `${(o.material as THREE.Material).uuid}|${o.renderOrder}`;
    by.set(k, [...(by.get(k) ?? []), o]);
  }
  for (const set of by.values()) {
    if (set.length < 2) continue;
    const parts = set.map((o) => {
      const n = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
      for (const a of Object.keys(n.attributes)) if (a !== 'position' && a !== 'normal' && a !== 'aOut') n.deleteAttribute(a);
      return n;
    });
    g.remove(...set);
    const one = lay(mergeGeometries(parts)!, set[0].material as THREE.Material, 0);
    one.renderOrder = set[0].renderOrder;
    g.add(one);
  }

  const kerbs = new THREE.Mesh(mergeGeometries(solids)!, kerbMaterial());
  kerbs.castShadow = kerbs.receiveShadow = true;

  const title = new THREE.Group();
  g.add(title);
  return { group: g, title, kerbs, coats };
}

/** Where the car waits, and where the name is painted. */
export const TITLE = { x: -2.7, z: 9.62, w: 3.0 };
export const PARK = { u: TITLE.x + 2.42, v: -(TITLE.z + 0.86) };

/**
 * One continuous path for the whole film: in from the left under the title,
 * a U-turn onto the circuit, then the lap up to and through the corner.
 */
export const filmLine: Line = (() => {
  const p: { u: number; v: number }[] = [];
  for (let u = PARK.u - 9; u <= PARK.u + 0.35; u += 0.5) p.push({ u, v: PARK.v });
  const join = { u: 0.6, v: 0 };
  let s0 = 0;
  let best = 9;
  racingLine.p.forEach((q, i) => {
    if (q.v < -2 && Math.abs(q.u - join.u) < best) {
      best = Math.abs(q.u - join.u);
      s0 = racingLine.s[i];
    }
  });
  const j = sample(racingLine, s0);
  const r = (j.v - PARK.v) / 2;
  const cx = PARK.u + 0.75;
  for (let a = -70; a <= 90; a += 20) {
    const t = (a * Math.PI) / 180;
    p.push({ u: cx + Math.cos(t) * r * 0.95, v: PARK.v + r + Math.sin(t) * r });
  }
  const end = marks.end + 7 + racingLine.len;
  for (let s = s0; s < end && s - s0 < racingLine.len; s += 0.3) {
    const q = sample(racingLine, s);
    p.push({ u: q.u, v: q.v });
  }
  return spline(p);
})();

const onFilm = (u: number, v: number) => {
  let best = 9;
  let s = 0;
  filmLine.p.forEach((q, i) => {
    const d = Math.hypot(q.u - u, q.v - v);
    if (d < best) {
      best = d;
      s = filmLine.s[i];
    }
  });
  return s;
};
export const film = (() => {
  const at = (s: number) => sample(racingLine, s);
  const [a, b, c] = [at(marks.start), at(marks.apex), at(marks.end)];
  return { park: onFilm(PARK.u, PARK.v), start: onFilm(a.u, a.v), apex: onFilm(b.u, b.v), end: onFilm(c.u, c.v), len: filmLine.len };
})();

/** The name, stretched like road lettering so it reads from a low eye. */
export function paintTitle(court: Court): Paint {
  const m = paint({ color: '#cfccc4', layer: 11, kind: 'coat', sweep: new THREE.Vector2(1, 0) });
  const k = TITLE.w / textWidth('DOUBLE', 'wide', -0.02);
  ['DOUBLE', 'APEX'].forEach((str, i) => {
    const mesh = lay(flat(text(str, 'wide', -0.02, k, k * 2.5), 10), m, 11);
    mesh.position.set(TITLE.x, 0, TITLE.z + i * k * 2.06);
    court.title.add(mesh);
  });
  return m;
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BLUE, RED, WHITE } from './palette.ts';
import { text, textWidth } from './paint.ts';

/**
 * An open-wheel car that belongs to no team. Modelled in full-size metres:
 * x forward, y up, z right. Every surface is lofted from sections.
 */

type Section = { x: number; w: number; h: number; y: number; z?: number; n?: number; /** pulls the lower half in */ under?: number };

const hermite = (a: number, b: number, c: number, d: number, t: number) => {
  // Monotone-ish Catmull-Rom.
  const m1 = (c - a) / 2;
  const m2 = (d - b) / 2;
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * b + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * c + (t3 - t2) * m2;
};

function loft(sec: Section[], around = 40, along = 10, capStart = true, capEnd = true): THREE.BufferGeometry {
  const rows: Section[] = [];
  for (let i = 0; i < sec.length - 1; i++) {
    const [a, b, c, d] = [sec[Math.max(0, i - 1)], sec[i], sec[i + 1], sec[Math.min(sec.length - 1, i + 2)]];
    for (let j = 0; j < along; j++) {
      const t = j / along;
      const f = (k: 'x' | 'w' | 'h' | 'y') => hermite(a[k], b[k], c[k], d[k], t);
      const g = (k: 'z' | 'n' | 'under', def: number) => hermite(a[k] ?? def, b[k] ?? def, c[k] ?? def, d[k] ?? def, t);
      rows.push({ x: b.x + (c.x - b.x) * t, w: f('w'), h: f('h'), y: f('y'), z: g('z', 0), n: g('n', 2.4), under: g('under', 0) });
    }
  }
  rows.push({ z: 0, n: 2.4, under: 0, ...sec[sec.length - 1] });
  const pos: number[] = [];
  const idx: number[] = [];
  for (const r of rows) {
    for (let k = 0; k <= around; k++) {
      const a = (k / around) * Math.PI * 2 - Math.PI / 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const e = 2 / r.n!;
      let z = Math.sign(c) * Math.abs(c) ** e * (r.w / 2);
      const y = Math.sign(s) * Math.abs(s) ** e * (r.h / 2);
      if (y < 0) z *= 1 - r.under! * (-y / (r.h / 2)) ** 1.4;
      pos.push(r.x, r.y + y, r.z! + z);
    }
  }
  const w = around + 1;
  const dir = sec[sec.length - 1].x > sec[0].x ? 1 : -1;
  const tri = (a: number, b: number, c: number) => (dir > 0 ? idx.push(a, b, c) : idx.push(a, c, b));
  for (let i = 0; i < rows.length - 1; i++)
    for (let k = 0; k < around; k++) {
      const a = i * w + k;
      tri(a, a + 1, a + w);
      tri(a + 1, a + w + 1, a + w);
    }
  const cap = (row: number, flip: boolean) => {
    const r = rows[row];
    const c = pos.length / 3;
    pos.push(r.x, r.y, r.z!);
    for (let k = 0; k < around; k++) {
      const a = row * w + k;
      if (flip) tri(c, a + 1, a);
      else tri(c, a, a + 1);
    }
  };
  if (capStart) cap(0, true);
  if (capEnd) cap(rows.length - 1, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Close the shading seam around each ring.
  const nor = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < rows.length; i++) {
    const a = i * w;
    const b = a + around;
    const v = new THREE.Vector3(nor.getX(a) + nor.getX(b), nor.getY(a) + nor.getY(b), nor.getZ(a) + nor.getZ(b)).normalize();
    nor.setXYZ(a, v.x, v.y, v.z);
    nor.setXYZ(b, v.x, v.y, v.z);
  }
  return g;
}

/** Wing element: an aerofoil swept along z, with height, chord and pitch varying across the span. */
function wing(span: { z: number; x: number; y: number; chord: number; pitch: number }[], thick = 0.09, sub = 8): THREE.BufferGeometry {
  const prof: [number, number][] = [];
  const N = 14;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    prof.push([t, thick * 1.5 * (Math.sqrt(t) - t) + 0.12 * t * t]);
  }
  for (let i = N - 1; i > 0; i--) {
    const t = i / N;
    prof.push([t, -thick * 1.1 * (Math.sqrt(t) - t) + 0.12 * t * t]);
  }
  const pos: number[] = [];
  const idx: number[] = [];
  const rows: typeof span = [];
  for (let i = 0; i < span.length - 1; i++)
    for (let j = 0; j < sub; j++) {
      const t = j / sub;
      const [a, b, c, d] = [span[Math.max(0, i - 1)], span[i], span[i + 1], span[Math.min(span.length - 1, i + 2)]];
      const f = (k: 'x' | 'y' | 'chord' | 'pitch') => hermite(a[k], b[k], c[k], d[k], t);
      rows.push({ z: b.z + (c.z - b.z) * t, x: f('x'), y: f('y'), chord: f('chord'), pitch: f('pitch') });
    }
  rows.push(span[span.length - 1]);
  for (const r of rows) {
    const ca = Math.cos(r.pitch);
    const sa = Math.sin(r.pitch);
    for (const [t, h] of prof) {
      const X = -t * r.chord;
      const Y = h * r.chord;
      pos.push(r.x + X * ca + Y * sa * 0.3, r.y - X * sa + Y * ca, r.z);
    }
  }
  const w = prof.length;
  for (let i = 0; i < rows.length - 1; i++)
    for (let k = 0; k < w; k++) {
      const a = i * w + k;
      const b = i * w + ((k + 1) % w);
      idx.push(a, a + w, b, b, a + w, b + w);
    }
  for (const row of [0, rows.length - 1])
    for (let k = 1; k < w - 1; k++) {
      const a = row * w;
      if (row === 0) idx.push(a, a + k, a + k + 1);
      else idx.push(a, a + k + 1, a + k);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const flatg = g.toNonIndexed();
  flatg.computeVertexNormals();
  return smoothNormals(flatg, 0.75);
}

/** Averages normals of coincident vertices whose faces are within the crease angle. */
function smoothNormals(g: THREE.BufferGeometry, cosLimit: number): THREE.BufferGeometry {
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const map = new Map<string, number[]>();
  for (let i = 0; i < p.count; i++) {
    const k = `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`;
    const a = map.get(k);
    if (a) a.push(i);
    else map.set(k, [i]);
  }
  const src = (n.array as Float32Array).slice();
  for (const ids of map.values())
    for (const i of ids) {
      let x = 0;
      let y = 0;
      let z = 0;
      for (const j of ids) {
        const d = src[i * 3] * src[j * 3] + src[i * 3 + 1] * src[j * 3 + 1] + src[i * 3 + 2] * src[j * 3 + 2];
        if (d > cosLimit) {
          x += src[j * 3];
          y += src[j * 3 + 1];
          z += src[j * 3 + 2];
        }
      }
      const l = Math.hypot(x, y, z) || 1;
      n.setXYZ(i, x / l, y / l, z / l);
    }
  return g;
}

function plate(pts: [number, number][], depth: number, z: number, bevel = 0.006): THREE.BufferGeometry {
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, depth - bevel * 2), bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, z - depth / 2 + bevel);
  return g;
}

function floorPlate(pts: [number, number][], y: number, t: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const all = [...pts, ...[...pts].reverse().map(([x, z]) => [x, -z] as [number, number])];
  s.setFromPoints(all.map(([x, z]) => new THREE.Vector2(x, z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 });
  g.rotateX(Math.PI / 2);
  g.translate(0, y + t, 0);
  return g;
}

function strut(a: [number, number, number], b: [number, number, number], r = 0.016, flatten = 2.2): THREE.BufferGeometry {
  const A = new THREE.Vector3(...a);
  const B = new THREE.Vector3(...b);
  const d = B.clone().sub(A);
  const g = new THREE.CylinderGeometry(r, r, d.length(), 10, 1);
  g.scale(flatten, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(up, d.clone().normalize());
  // Keep the wide side of the strut horizontal.
  const x = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const want = new THREE.Vector3(1, 0, 0).projectOnPlane(d.clone().normalize()).normalize();
  const tw = new THREE.Quaternion().setFromUnitVectors(x, want);
  g.applyQuaternion(q);
  g.applyQuaternion(tw);
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return g;
}

const clean = (list: THREE.BufferGeometry[]) => {
  const out = list.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k);
    n.morphAttributes = {};
    return n;
  });
  return mergeGeometries(out)!;
};
const mirror = (g: THREE.BufferGeometry) => {
  const m = (g.index ? g.toNonIndexed() : g.clone()) as THREE.BufferGeometry;
  m.scale(1, 1, -1);
  const p = m.attributes.position;
  const n = m.attributes.normal;
  for (let i = 0; i < p.count; i += 3)
    for (const a of [p, n]) {
      const x = a.getX(i + 1);
      const y = a.getY(i + 1);
      const z = a.getZ(i + 1);
      a.setXYZ(i + 1, a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2));
      a.setXYZ(i + 2, x, y, z);
    }
  return m;
};
const both = (g: THREE.BufferGeometry) => [g, mirror(g)];

/** Race number and marks, projected through the paint. Red channel = number. */
function decals(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d')!;
  x.fillStyle = '#000';
  x.fillRect(0, 0, 512, 512);
  x.fillStyle = '#fff';
  const w = textWidth('24', 'wide', -0.04);
  const k = 440 / w;
  x.setTransform(k, 0, 0, -k * 1.15, 36, 400);
  for (const s of text('24', 'wide', -0.04)) {
    x.beginPath();
    const run = (pts: THREE.Vector2[]) => {
      pts.forEach((p, i) => (i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)));
      x.closePath();
    };
    run(s.getPoints(16));
    s.holes.forEach((h) => run(h.getPoints(16)));
    x.fill('evenodd');
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

function livery(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ color: '#fff', roughness: 0.36, metalness: 0.08, clearcoat: 1, clearcoatRoughness: 0.035, envMapIntensity: 1.25, side: THREE.DoubleSide });
  const tex = decals();
  m.onBeforeCompile = (s) => {
    s.uniforms.uDecal = { value: tex };
    for (const [k, c] of Object.entries({ cW: WHITE, cR: '#e02414', cB: BLUE, cP: '#e02414' })) s.uniforms[k] = { value: new THREE.Color(c) };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vON;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = position; vON = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vON; uniform sampler2D uDecal; uniform vec3 cW, cR, cB, cP;\nfloat cut(float d){ return smoothstep(-fwidth(d), fwidth(d), d); }')
      .replace(
        '#include <color_fragment>',
        `vec3 c = cW;
float az = abs(vO.z);
// Shoulder line: blue rises along the flank towards the back.
float sweep = vO.x + (vO.y - 0.35) * 1.5;
c = mix(c, cB, cut(-0.62 - sweep));
c = mix(c, cP, cut(-0.62 - sweep) * cut(sweep + 0.80));
c = mix(c, cR, cut(-1.52 - sweep));
// Nose.
c = mix(c, cR, cut(vO.x - 2.12 - az * 0.9));
c = mix(c, cB, cut(vO.x - 2.02 - az * 0.9) * cut(2.12 + az * 0.9 - vO.x));
// Spine.
c = mix(c, cB, cut(0.028 - az) * cut(vO.y - 0.60) * cut(0.95 - vO.x) * cut(vO.x + 0.62));
vec2 top = vec2((vO.z + 0.15) / 0.30, 1.0 - (1.90 - vO.x) / 0.36);
if (vON.y > 0.4 && all(greaterThan(top, vec2(0.0))) && all(lessThan(top, vec2(1.0)))) c = mix(c, cB, texture2D(uDecal, vec2(top.x, top.y)).r);
float sd = sign(vO.z);
vec2 fl = vec2(0.5 + sd * (vO.x + 0.42) / 0.46, (vO.y - 0.53) / 0.40);
if (abs(vON.z) > 0.35 && all(greaterThan(fl, vec2(0.0))) && all(lessThan(fl, vec2(1.0)))) c = mix(c, cB, texture2D(uDecal, fl).r);
diffuseColor.rgb = c;`,
      );
  };
  return m;
}

function tyre(width: number, radius: number): { rubber: THREE.BufferGeometry; band: THREE.BufferGeometry; cover: THREE.BufferGeometry; rim: THREE.BufferGeometry } {
  const h = width / 2;
  const rim = 0.232;
  const pts: THREE.Vector2[] = [];
  const add = (r: number, y: number) => pts.push(new THREE.Vector2(r, y));
  add(rim, -h * 0.82);
  add(rim + 0.02, -h * 0.94);
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const a = -Math.PI / 2 + (t * Math.PI) / 2;
    add(radius - 0.055 + Math.cos(a) * 0.05, -h + 0.055 + Math.sin(a) * 0.055);
  }
  add(radius, -h * 0.5);
  add(radius + 0.002, 0);
  add(radius, h * 0.5);
  for (let i = 0; i <= 10; i++) {
    const a = ((i / 10) * Math.PI) / 2;
    add(radius - 0.055 + Math.cos(a) * 0.05, h - 0.055 + Math.sin(a) * 0.055);
  }
  add(rim + 0.02, h * 0.94);
  add(rim, h * 0.82);
  const g = new THREE.LatheGeometry(pts, 64);
  g.rotateX(Math.PI / 2);
  // Coloured band on the outer wall, broken in two like a real sidewall mark.
  const bands: THREE.BufferGeometry[] = [];
  for (const a of [0.25, Math.PI + 0.25]) {
    const r = new THREE.RingGeometry(radius - 0.066, radius - 0.044, 48, 1, a, Math.PI - 0.5);
    r.translate(0, 0, h + 0.003);
    bands.push(r);
  }
  const cover = new THREE.LatheGeometry(
    [
      [0, h * 0.62],
      [0.05, h * 0.62],
      [0.06, h * 0.7],
      [0.17, h * 0.88],
      [rim - 0.012, h * 0.93],
      [rim + 0.006, h * 0.9],
      [rim + 0.006, -h * 0.9],
    ].map(([r, y]) => new THREE.Vector2(r, y)),
    64,
  );
  cover.rotateX(Math.PI / 2);
  // Spokes painted as thin raised blades so rotation reads.
  const blades: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const b = new THREE.BoxGeometry(0.125, 0.014, 0.012);
    b.rotateY(-0.18);
    b.translate(0.145, 0, h * 0.82);
    b.rotateZ((i / 9) * Math.PI * 2);
    blades.push(b);
  }
  const nut = new THREE.CylinderGeometry(0.026, 0.03, 0.04, 6);
  nut.rotateX(Math.PI / 2);
  nut.translate(0, 0, h * 0.66);
  blades.push(nut);
  return { rubber: g, band: clean(bands), cover, rim: clean(blades) };
}

export type Car = {
  group: THREE.Group;
  /** Rolls the wheels by a distance (court metres) and steers the fronts. */
  update: (dist: number, steer: number, roll: number, pitch: number, braking: boolean, time: number) => void;
};

export function buildCar(): Car {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const paintM = livery();
  const carbon = new THREE.MeshPhysicalMaterial({ color: '#0e0e13', roughness: 0.62, clearcoat: 0.2, clearcoatRoughness: 0.4, side: THREE.DoubleSide });
  const matt = new THREE.MeshStandardMaterial({ color: '#0c0c10', roughness: 0.9, side: THREE.DoubleSide });
  const rubber = new THREE.MeshStandardMaterial({ color: '#141416', roughness: 0.74 });
  const redM = new THREE.MeshPhysicalMaterial({ color: RED, roughness: 0.35, clearcoat: 1, side: THREE.DoubleSide });
  const blueM = new THREE.MeshPhysicalMaterial({ color: BLUE, roughness: 0.35, clearcoat: 1, side: THREE.DoubleSide });
  const whiteM = new THREE.MeshPhysicalMaterial({ color: WHITE, roughness: 0.35, clearcoat: 1, side: THREE.DoubleSide });

  const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = body) => {
    const o = new THREE.Mesh(g, m);
    o.castShadow = o.receiveShadow = true;
    parent.add(o);
    return o;
  };

  // Survival cell and nose.
  const tub = loft([
    { x: 2.72, w: 0.17, h: 0.07, y: 0.2, n: 2.6 },
    { x: 2.62, w: 0.25, h: 0.12, y: 0.215, n: 2.8 },
    { x: 2.2, w: 0.3, h: 0.2, y: 0.29, n: 3 },
    { x: 1.75, w: 0.36, h: 0.3, y: 0.38, n: 3.4 },
    { x: 1.2, w: 0.46, h: 0.4, y: 0.42, n: 3.6 },
    { x: 0.7, w: 0.6, h: 0.46, y: 0.415, n: 3.4 },
    { x: 0.2, w: 0.7, h: 0.48, y: 0.41, n: 3.2 },
    { x: -0.3, w: 0.7, h: 0.5, y: 0.4, n: 3 },
    { x: -0.9, w: 0.56, h: 0.46, y: 0.38, n: 2.6 },
    { x: -1.6, w: 0.34, h: 0.36, y: 0.36, n: 2.4 },
    { x: -2.15, w: 0.17, h: 0.2, y: 0.36, n: 2.2 },
  ]);
  // Roll hoop and engine cover.
  const cover = loft([
    { x: 0.02, w: 0.27, h: 0.24, y: 0.83, n: 2.6 },
    { x: -0.12, w: 0.31, h: 0.33, y: 0.795, n: 2.5 },
    { x: -0.45, w: 0.36, h: 0.52, y: 0.68, n: 2.2 },
    { x: -0.95, w: 0.3, h: 0.54, y: 0.59, n: 2 },
    { x: -1.5, w: 0.19, h: 0.44, y: 0.52, n: 1.9 },
    { x: -2.05, w: 0.1, h: 0.26, y: 0.44, n: 1.9 },
  ]);
  const fin = plate(
    [
      [-0.72, 0.8],
      [-1.0, 0.83],
      [-1.72, 0.79],
      [-1.9, 0.72],
      [-1.86, 0.45],
      [-1.0, 0.6],
    ],
    0.018,
    0,
    0.005,
  );
  // Sidepods: high inlet, deep undercut, long ramp to the floor.
  const pod = loft(
    [
      { x: 0.62, w: 0.4, h: 0.23, y: 0.5, z: 0.5, n: 3.4, under: 0.05 },
      { x: 0.5, w: 0.45, h: 0.32, y: 0.47, z: 0.5, n: 3.2, under: 0.3 },
      { x: 0.1, w: 0.52, h: 0.44, y: 0.4, z: 0.48, n: 3, under: 0.42 },
      { x: -0.45, w: 0.54, h: 0.44, y: 0.34, z: 0.44, n: 2.7, under: 0.3 },
      { x: -1.0, w: 0.46, h: 0.34, y: 0.27, z: 0.35, n: 2.4, under: 0.12 },
      { x: -1.5, w: 0.3, h: 0.22, y: 0.2, z: 0.24, n: 2.2 },
      { x: -1.85, w: 0.16, h: 0.12, y: 0.17, z: 0.18, n: 2 },
    ],
    40,
    9,
  );
  add(clean([tub, cover, fin, ...both(pod)]), paintM);

  // Openings: airbox, sidepod inlets, cockpit.
  const dark: THREE.BufferGeometry[] = [];
  const mouth = (x: number, y: number, z: number, w: number, h: number, n: number) => {
    const g = loft([{ x: x - 0.05, w: w * 0.8, h: h * 0.8, y, z, n }, { x: x + 0.006, w, h, y, z, n }], 32, 2);
    dark.push(g);
  };
  mouth(0.03, 0.83, 0, 0.21, 0.18, 2.6);
  mouth(0.625, 0.5, 0.5, 0.35, 0.18, 3.6);
  mouth(0.625, 0.5, -0.5, 0.35, 0.18, 3.6);
  const well = new THREE.SphereGeometry(1, 40, 20);
  well.scale(0.47, 0.03, 0.225);
  well.translate(0.46, 0.642, 0);
  dark.push(well);
  add(clean(dark), matt);

  // Headrest horseshoe.
  const rest = new THREE.CatmullRomCurve3(
    [
      [0.82, 0.645, 0.2],
      [0.45, 0.67, 0.245],
      [0.1, 0.72, 0.21],
      [0.0, 0.74, 0],
      [0.1, 0.72, -0.21],
      [0.45, 0.67, -0.245],
      [0.82, 0.645, -0.2],
    ].map((p) => new THREE.Vector3(...(p as [number, number, number]))),
  );
  add(new THREE.TubeGeometry(rest, 48, 0.035, 12), blueM);

  // Driver.
  const helmet = new THREE.SphereGeometry(0.135, 36, 28);
  helmet.scale(1.12, 1.05, 0.95);
  helmet.translate(0.36, 0.745, 0);
  add(helmet, redM);
  const visor = new THREE.SphereGeometry(0.1395, 36, 14, Math.PI * 0.68, Math.PI * 0.64, 1.18, 0.46);
  visor.scale(1.12, 1.05, 0.95);
  visor.rotateY(0);
  visor.translate(0.362, 0.745, 0);
  add(visor, new THREE.MeshPhysicalMaterial({ color: '#0b0b18', roughness: 0.08, metalness: 0.3, clearcoat: 1, side: THREE.DoubleSide }));
  const stripe = new THREE.TorusGeometry(0.137, 0.012, 8, 40, Math.PI);
  stripe.rotateY(0);
  stripe.scale(1.12, 1.05, 1);
  stripe.translate(0.36, 0.747, 0);
  add(stripe, whiteM);
  const wheelR = new THREE.TorusGeometry(0.1, 0.016, 8, 24);
  wheelR.rotateY(Math.PI / 2 - 0.0);
  wheelR.translate(0.72, 0.66, 0);
  add(wheelR, matt);

  // Halo.
  const halo = new THREE.CatmullRomCurve3(
    [
      [-0.02, 0.76, 0.27],
      [0.3, 0.875, 0.275],
      [0.68, 0.875, 0.23],
      [0.9, 0.86, 0.12],
      [0.96, 0.855, 0],
      [0.9, 0.86, -0.12],
      [0.68, 0.875, -0.23],
      [0.3, 0.875, -0.275],
      [-0.02, 0.76, -0.27],
    ].map((p) => new THREE.Vector3(...(p as [number, number, number]))),
  );
  add(clean([new THREE.TubeGeometry(halo, 64, 0.027, 12), strut([0.955, 0.855, 0], [1.13, 0.6, 0], 0.017, 1.9)]), carbon);

  // Floor, plank, diffuser.
  const dk: THREE.BufferGeometry[] = [];
  dk.push(
    floorPlate(
      [
        [1.05, 0.2],
        [0.92, 0.5],
        [0.7, 0.7],
        [0.3, 0.76],
        [-0.5, 0.78],
        [-1.05, 0.72],
        [-1.25, 0.52],
        [-1.75, 0.46],
        [-2.1, 0.46],
      ],
      0.05,
      0.022,
    ),
  );
  dk.push(...both(plate([[0.86, 0.06], [0.4, 0.06], [0.36, 0.13], [0.7, 0.2], [0.84, 0.17]], 0.012, 0.72)));
  dk.push(...both(plate([[-1.75, 0.06], [-2.22, 0.06], [-2.26, 0.27], [-1.95, 0.24]], 0.014, 0.47)));
  for (const z of [-0.24, -0.08, 0.08, 0.24]) dk.push(plate([[-1.7, 0.06], [-2.2, 0.08], [-2.22, 0.24], [-1.95, 0.2]], 0.01, z, 0.003));
  const ramp = new THREE.BoxGeometry(0.62, 0.012, 0.92);
  ramp.rotateZ(-0.36);
  ramp.translate(-1.95, 0.165, 0);
  dk.push(ramp);

  // Front wing: three elements rising outboard, dipping in the middle.
  const fw = (dx: number, dy: number, chord: number, pitch: number) =>
    wing(
      [
        { z: -0.92, x: 2.5 + dx - 0.2, y: 0.12 + dy, chord: chord * 0.72, pitch: pitch * 0.7 },
        { z: -0.6, x: 2.58 + dx - 0.05, y: 0.105 + dy * 1.1, chord, pitch },
        { z: -0.18, x: 2.72 + dx, y: 0.13 + dy * 0.75, chord: chord * 0.95, pitch: pitch * 0.75 },
        { z: 0, x: 2.75 + dx, y: 0.135 + dy * 0.7, chord: chord * 0.92, pitch: pitch * 0.7 },
        { z: 0.18, x: 2.72 + dx, y: 0.13 + dy * 0.75, chord: chord * 0.95, pitch: pitch * 0.75 },
        { z: 0.6, x: 2.58 + dx - 0.05, y: 0.105 + dy * 1.1, chord, pitch },
        { z: 0.92, x: 2.5 + dx - 0.2, y: 0.12 + dy, chord: chord * 0.72, pitch: pitch * 0.7 },
      ],
      0.08,
    );
  add(fw(0, 0, 0.27, 0.1), carbon);
  add(fw(-0.2, 0.055, 0.2, 0.42), redM);
  add(fw(-0.34, 0.135, 0.16, 0.62), whiteM);
  add(clean(both(plate([[2.36, 0.06], [2.0, 0.07], [1.93, 0.3], [2.05, 0.33], [2.3, 0.2]], 0.016, 0.935))), blueM);

  // Rear wing.
  const rw = (x: number, y: number, chord: number, pitch: number) =>
    wing(
      [
        { z: -0.52, x, y: y + 0.0, chord, pitch },
        { z: -0.25, x, y: y - 0.012, chord, pitch },
        { z: 0, x, y: y - 0.018, chord, pitch },
        { z: 0.25, x, y: y - 0.012, chord, pitch },
        { z: 0.52, x, y: y + 0.0, chord, pitch },
      ],
      0.1,
    );
  add(rw(-2.02, 0.76, 0.3, 0.16), redM);
  add(rw(-2.27, 0.845, 0.17, 0.62), whiteM);
  add(
    clean(
      both(
        plate(
          [
            [-1.96, 0.92],
            [-1.98, 0.62],
            [-2.06, 0.42],
            [-2.2, 0.3],
            [-2.34, 0.3],
            [-2.36, 0.5],
            [-2.46, 0.7],
            [-2.46, 0.93],
          ],
          0.02,
          0.53,
        ),
      ),
    ),
    blueM,
  );
  dk.push(rw(-2.05, 0.38, 0.17, 0.3));
  dk.push(...both(strut([-2.0, 0.4, 0.06], [-2.13, 0.77, 0.08], 0.014, 3)));

  // Suspension.
  for (const s of [1, -1]) {
    const f = (a: [number, number, number], b: [number, number, number], r?: number) => dk.push(strut([a[0], a[1], a[2] * s], [b[0], b[1], b[2] * s], r));
    f([1.98, 0.42, 0.14], [1.72, 0.47, 0.7]);
    f([1.42, 0.45, 0.2], [1.68, 0.47, 0.7]);
    f([2.0, 0.26, 0.13], [1.72, 0.22, 0.7]);
    f([1.4, 0.27, 0.2], [1.68, 0.22, 0.7]);
    f([1.62, 0.5, 0.18], [1.7, 0.24, 0.68], 0.012);
    f([1.86, 0.33, 0.14], [1.86, 0.33, 0.7], 0.011);
    f([-1.3, 0.42, 0.16], [-1.68, 0.46, 0.62]);
    f([-1.95, 0.42, 0.1], [-1.72, 0.46, 0.62]);
    f([-1.25, 0.24, 0.2], [-1.68, 0.2, 0.62]);
    f([-2.0, 0.26, 0.1], [-1.72, 0.2, 0.62]);
    // Mirrors.
    f([0.95, 0.6, 0.26], [0.92, 0.7, 0.5], 0.008);
    const mir = new THREE.BoxGeometry(0.05, 0.075, 0.17);
    mir.translate(0.91, 0.715, 0.55 * s);
    dk.push(mir);
  }
  const cam = new THREE.BoxGeometry(0.1, 0.05, 0.15);
  cam.translate(-0.06, 0.985, 0);
  dk.push(cam);
  dk.push(strut([1.35, 0.62, 0], [1.33, 0.82, 0], 0.006, 1));
  add(clean(dk), carbon);

  const lamp = new THREE.MeshStandardMaterial({ color: '#4a0800', emissive: '#ff2200', emissiveIntensity: 0 });
  const rl = new THREE.BoxGeometry(0.03, 0.12, 0.08);
  rl.translate(-2.26, 0.33, 0);
  add(rl, lamp);

  // Wheels.
  const wheels: { spin: THREE.Group; r: number; front: boolean; hub: THREE.Group }[] = [];
  const spec = [
    { x: 1.7, z: 0.81, w: 0.28, r: 0.352, front: true },
    { x: -1.7, z: 0.765, w: 0.375, r: 0.36, front: false },
  ];
  for (const k of spec) {
    const t = tyre(k.w, k.r);
    for (const side of [1, -1]) {
      const hub = new THREE.Group();
      const spin = new THREE.Group();
      hub.position.set(k.x, k.r, k.z * side);
      if (side < 0) hub.rotation.y = Math.PI;
      hub.add(spin);
      add(t.rubber, rubber, spin);
      add(t.band, new THREE.MeshStandardMaterial({ color: RED, roughness: 0.7 }), spin);
      add(t.cover, carbon, spin);
      add(t.rim, whiteM, spin);
      group.add(hub);
      wheels.push({ spin, r: k.r, front: k.front, hub });
    }
  }
  // Soft contact shade: the light the floor never gets.
  const sc = document.createElement('canvas');
  sc.width = 128;
  sc.height = 64;
  const c2 = sc.getContext('2d')!;
  c2.filter = 'blur(7px)';
  c2.fillStyle = '#000';
  c2.fillRect(16, 17, 96, 30);
  for (const [x, y] of [[96, 9], [96, 45], [14, 8], [14, 44]]) c2.fillRect(x, y, 16, 11);
  const shade = new THREE.Mesh(
    new THREE.PlaneGeometry(6.4, 2.9),
    new THREE.MeshBasicMaterial({ color: '#0a0820', map: new THREE.CanvasTexture(sc), transparent: true, opacity: 0.8, depthWrite: false, depthTest: false }),
  );
  shade.rotation.x = -Math.PI / 2;
  shade.position.x = 0.1;
  shade.renderOrder = -900;
  group.add(shade);
  group.scale.setScalar(0.1);

  return {
    group,
    update(dist, steer, roll, pitch, braking, time) {
      for (const w of wheels) {
        const flip = w.hub.position.z < 0 ? 1 : -1;
        w.spin.rotation.z = (flip * dist * 10) / w.r;
        w.hub.rotation.y = (w.hub.position.z < 0 ? Math.PI : 0) + (w.front ? steer : 0);
      }
      body.rotation.x = roll;
      body.rotation.z = pitch;
      lamp.emissiveIntensity = braking && Math.floor(time * 12) % 2 === 0 ? 5 : 0;
    },
  };
}

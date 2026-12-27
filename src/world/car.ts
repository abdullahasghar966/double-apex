import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import ao from './car-ao.json' with { type: 'json' };

/**
 * An open-wheel car that belongs to no team. Modelled in full-size metres:
 * x forward, y up, z right. Every surface is lofted from sections.
 */

type Section = { x: number; w: number; h: number; y: number; z?: number; n?: number; /** pulls the lower half in */ under?: number; /** pulls the upper half in */ over?: number };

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
      const g = (k: 'z' | 'n' | 'under' | 'over', def: number) => hermite(a[k] ?? def, b[k] ?? def, c[k] ?? def, d[k] ?? def, t);
      rows.push({ x: b.x + (c.x - b.x) * t, w: f('w'), h: f('h'), y: f('y'), z: g('z', 0), n: g('n', 2.4), under: g('under', 0), over: g('over', 0) });
    }
  }
  rows.push({ z: 0, n: 2.4, under: 0, over: 0, ...sec[sec.length - 1] });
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
      if (y > 0) z *= 1 - r.over! * (y / (r.h / 2)) ** 1.3;
      pos.push(r.x, r.y + y, r.z! + z);
    }
  }
  const w = around + 1;
  const dir = sec[sec.length - 1].x > sec[0].x ? 1 : -1;
  const tri = (a: number, b: number, c: number) => (dir > 0 ? idx.push(a, c, b) : idx.push(a, b, c));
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

/** Lettering, laid out in side view (x along, y up) and read through the paint. Red channel is ink. */
function decals(): THREE.CanvasTexture {
  const W = 2048;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d')!;
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 16;
  const X = (m: number) => ((m + 2.4) / 5.2) * W;
  const Y = (m: number) => H - (m / 1.1) * H;
  const px = W / 5.2;
  const word = (s: string, u: number, v: number, size: number, ink: string, stretch = '125%', weight = 850, skew = 0.2) => {
    x.save();
    x.translate(X(u), Y(v));
    x.transform(1, 0, -skew, 1, 0, 0);
    x.scale(1, H / 1.1 / px);
    x.font = `${weight} ${size * px}px 'Anybody Variable', 'Archivo Variable', sans-serif`;
    (x as unknown as { fontStretch: string }).fontStretch = stretch === '125%' ? 'expanded' : 'normal';
    x.fillStyle = ink;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(s, 0, 0);
    x.restore();
  };
  const draw = () => {
    x.fillStyle = '#000';
    x.fillRect(0, 0, W, H);
    word('24', -0.62, 0.72, 0.27, '#f00');
    word('DOUBLE APEX', -0.12, 0.475, 0.115, '#f00');
    word('GATE TO GATE', -0.93, 0.33, 0.052, '#f00', '100%', 700);
    word('ONE LINE', 1.18, 0.47, 0.085, '#f00');
    word('BOX BOX', 0.62, 0.42, 0.042, '#f00', '100%', 700);
    t.needsUpdate = true;
  };
  draw();
  void document.fonts?.ready.then(draw);
  return t;
}

/** Shared by every surface on the car. `aAO` is occlusion baked per vertex into car-ao.json. */
const COMMON = `
varying vec3 vO; varying vec3 vON; varying float vAO;
float cut(float d){ return smoothstep(-fwidth(d), fwidth(d), d); }
float hh(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float gap(float d, float w){ float f = fwidth(d); return (1.0 - smoothstep(w, w + f * 1.3, abs(d))) * clamp(w * 2.2 / f, 0.0, 1.0); }
/* 2x2 twill. Returns tow direction (-1 or 1) and brightness across the tow. */
vec2 twill(vec2 p){
  p *= 118.0; vec2 i = floor(p); vec2 f = fract(p) - 0.5;
  float w = step(2.0, mod(i.x + i.y, 4.0));
  return vec2(w * 2.0 - 1.0, 1.0 - 1.5 * mix(f.x, f.y, w) * mix(f.x, f.y, w));
}
vec2 flat2(vec3 p, vec3 n){ vec3 a = abs(n); return a.y > max(a.x, a.z) ? p.xz : a.z > a.x ? p.xy : p.zy; }
`;
type Kind = 'livery' | 'carbon' | 'plain' | 'rubber';

function skin(kind: Kind, o: THREE.MeshPhysicalMaterialParameters): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, ...o });
  const tex = kind === 'livery' ? decals() : null;
  m.onBeforeCompile = (s) => {
    if (tex) s.uniforms.uDecal = { value: tex };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aAO; varying vec3 vO; varying vec3 vON; varying float vAO;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = position; vON = normal; vAO = aAO;');
    const carbon = `vec2 tw = twill(flat2(vO, vON)); float cf = clamp(1.4 - fwidth(vO.x + vO.y + vO.z) * 118.0, 0.0, 1.0);
vec3 weave = vec3(0.010, 0.0105, 0.012) * mix(1.0, 0.75 + 0.5 * tw.y, cf);`;
    const colour =
      kind === 'livery'
        ? `${carbon}
float az = abs(vO.z);
vec3 blue = vec3(0.006, 0.028, 0.30), white = vec3(0.80, 0.81, 0.84), red = vec3(0.62, 0.018, 0.010);
vec3 c = blue; gCarbon = 0.0; gFlake = 1.0;
// White nose and spine, tapering into the flank.
float wedge = vO.x - 0.35 - (0.52 - vO.y) * 3.2 - az * 0.9;
float w = cut(wedge); c = mix(c, white, w); gFlake *= 1.0 - w;
float pin = cut(wedge + 0.055) * (1.0 - w); c = mix(c, red, pin);
// Red tail, split by a white blade.
float tail = -1.12 - vO.x - (vO.y - 0.4) * 0.9;
c = mix(c, white, cut(tail + 0.05)); c = mix(c, red, cut(tail));
// Red tip.
float tip = cut(vO.x - 2.34); c = mix(c, red, tip); gFlake = max(gFlake, tip);
// Bare carbon below the waistline.
float waist = 0.205 + 0.075 * smoothstep(-0.2, 0.7, vO.x) - 0.06 * smoothstep(1.2, 2.4, vO.x) - vO.y;
float low = cut(waist); gCarbon = low;
c = mix(c, weave, low); gFlake *= 1.0 - low;
c = mix(c, red, cut(waist + 0.012) * (1.0 - low));
// Lettering.
float sd = sign(vO.z);
if (abs(vON.z) > 0.34 && vO.x > -1.32 && vO.x < 1.55) {
  // Each word is mirrored about its own middle on the far side, so both flanks read forwards.
  float mid = vO.x > 0.9 ? 1.18 : vO.x > 0.44 ? 0.62 : vO.y > 0.585 ? -0.62 : vO.y > 0.375 ? -0.12 : -0.93;
  float qx = sd > 0.0 ? vO.x : 2.0 * mid - vO.x;
  float ink = texture2D(uDecal, vec2((qx + 2.4) / 5.2, vO.y / 1.1)).r * (1.0 - low);
  c = mix(c, w > 0.5 ? blue : white, ink); gFlake *= 1.0 - ink;
}
// Panels: where the bodywork comes apart.
float g = 0.0;
g = max(g, gap(vO.x - 2.02, 0.0028)); g = max(g, gap(vO.x - 1.06, 0.0028) * step(0.3, vO.y));
g = max(g, gap(vO.x + 0.30, 0.0028)); g = max(g, gap(tail + 0.075, 0.0028));
g = max(g, gap(vO.y - 0.60 - 0.05 * vO.x, 0.0024) * step(vO.x, -0.02) * step(-1.7, vO.x));
g = max(g, gap(az - 0.115, 0.0022) * step(1.1, vO.x) * step(vO.x, 1.62) * step(0.45, vO.y));
g = max(g, gap(vO.x - 1.62, 0.0022) * step(az, 0.115) * step(0.45, vO.y));
// Quarter-turn fasteners beside the joints.
vec2 fs = vec2(min(min(abs(vO.x - 1.985), abs(vO.x + 0.335)), abs(vO.x - 1.025)), abs(fract((vO.y + az) / 0.085) - 0.5) * 0.085);
float dotR = length(fs); float df = fwidth(dotR) + 1e-5;
float dz = (1.0 - smoothstep(0.0055, 0.0055 + df, dotR)) * clamp(0.012 / df, 0.0, 1.0);
c = mix(c, vec3(0.32), dz * 0.8);
// Cooling louvres on the shoulders.
if (vON.y > 0.25 && az > 0.27 && az < 0.56 && vO.x < -0.12 && vO.x > -0.80) {
  float lv = fract((vO.x + az * 0.35) / 0.062); float in1 = smoothstep(0.27, 0.285, az) * (1.0 - smoothstep(0.545, 0.56, az));
  g = max(g, smoothstep(0.50, 0.56, lv) * (1.0 - smoothstep(0.90, 0.98, lv)) * in1 * 0.95);
}
gGapC = g;
c *= 1.0 - 0.93 * g;
diffuseColor.rgb = c;`
        : kind === 'carbon'
          ? `${carbon} gCarbon = 1.0; diffuseColor.rgb = weave;`
          : kind === 'rubber'
            ? `float sm = hh(floor(vO * 90.0)); float sm2 = hh(floor(vO * 28.0) + 7.0);
diffuseColor.rgb *= 0.78 + 0.28 * sm + 0.3 * sm2; gCarbon = 0.0;`
            : 'gCarbon = 0.0;';
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>${COMMON}${tex ? 'uniform sampler2D uDecal;' : ''} float gCarbon = 0.0; float gFlake = 0.0; float gGapC = 0.0;`)
      .replace('#include <color_fragment>', `${colour}`)
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
${kind === 'livery' ? 'roughnessFactor = mix(mix(0.38, 0.30, gFlake), 0.42, gCarbon); roughnessFactor = mix(roughnessFactor, 0.9, gGapC);' : ''}`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
${kind === 'livery' ? 'metalnessFactor = 0.62 * gFlake * (1.0 - gGapC);' : ''}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
${
  kind === 'livery' || kind === 'carbon'
    ? `if (gCarbon > 0.5) { vec3 tdir = normalize(cross(normal, vec3(0.31, 0.9, 0.29))); normal = normalize(normal + tdir * tw.x * 0.16 * cf); }
if (gFlake > 0.01) { vec3 fl = vec3(hh(floor(vO * 700.0)), hh(floor(vO * 700.0) + 3.0), hh(floor(vO * 700.0) + 9.0)) - 0.5; normal = normalize(normal + fl * 0.16 * gFlake); }`
    : kind === 'rubber'
      ? 'vec3 rb = vec3(hh(floor(vO * 160.0)), hh(floor(vO * 160.0) + 3.0), hh(floor(vO * 160.0) + 9.0)) - 0.5; normal = normalize(normal + rb * 0.13);'
      : ''
}`,
      )
      .replace(
        '#include <aomap_fragment>',
        `float av = clamp(vAO, 0.0, 1.0); float ao = mix(0.10, 1.0, pow(av, 1.6));
reflectedLight.indirectDiffuse *= ao;
reflectedLight.indirectSpecular *= ao;
reflectedLight.directDiffuse *= mix(1.0, av, 0.55);
reflectedLight.directSpecular *= mix(1.0, av, 0.7);
#ifdef USE_CLEARCOAT
clearcoatSpecularIndirect *= ao; clearcoatSpecularDirect *= mix(1.0, av, 0.7) * (1.0 - gGapC);
#endif`,
      );
  };
  m.customProgramCacheKey = () => `car-${kind}`;
  return m;
}

/** Sidewall print: a compound band and lettering that follows the wall. */
function sidewall(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const x = c.getContext('2d')!;
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  const draw = () => {
    x.clearRect(0, 0, 1024, 1024);
    const arc = (r: number, w: number, a: number, b: number, col: string) => {
      x.beginPath();
      x.arc(512, 512, r, a, b);
      x.lineWidth = w;
      x.strokeStyle = col;
      x.stroke();
    };
    const round = (s: string, r: number, size: number, mid: number, col: string) => {
      x.font = `850 ${size}px 'Anybody Variable', 'Archivo Variable', sans-serif`;
      x.fillStyle = col;
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      const w = [...s].map((ch) => x.measureText(ch).width + size * 0.05);
      const total = w.reduce((p, q) => p + q, 0);
      let a = mid - total / r / 2;
      [...s].forEach((ch, i) => {
        a += w[i] / r / 2;
        x.save();
        x.translate(512 + Math.cos(a) * r, 512 + Math.sin(a) * r);
        x.rotate(a + Math.PI / 2);
        x.fillText(ch, 0, 0);
        x.restore();
        a += w[i] / r / 2;
      });
    };
    for (const k of [0, Math.PI]) {
      arc(478, 13, k + 0.62, k + Math.PI - 0.62, '#d3180d');
      round('DOUBLE APEX', 440, 58, k - Math.PI / 2 + Math.PI / 2, '#e9e6df');
      round('305/720-18', 432, 26, k + Math.PI / 2, 'rgba(233,230,223,0.55)');
    }
    arc(372, 2, 0, Math.PI * 2, 'rgba(255,255,255,0.10)');
    arc(398, 1.5, 0, Math.PI * 2, 'rgba(255,255,255,0.07)');
    t.needsUpdate = true;
  };
  draw();
  void document.fonts?.ready.then(draw);
  return t;
}

function tyre(width: number, radius: number) {
  const h = width / 2;
  const rim = 0.235;
  const V = (r: number, y: number) => new THREE.Vector2(r, y);
  const pts: THREE.Vector2[] = [V(rim, -h * 0.8), V(rim + 0.012, -h * 0.93), V(rim + 0.03, -h * 0.985)];
  // Wall bulges, shoulder rolls over, tread crowns very slightly.
  for (let i = 0; i <= 5; i++) pts.push(V(rim + 0.03 + ((radius - rim - 0.075) * i) / 5, -h * (0.985 + 0.02 * Math.sin((i / 5) * Math.PI))));
  for (let i = 1; i <= 9; i++) {
    const a = -Math.PI / 2 + (i / 9) * (Math.PI / 2);
    pts.push(V(radius - 0.045 + Math.cos(a) * 0.042, -h * 0.985 + 0.045 + Math.sin(a) * 0.045));
  }
  pts.push(V(radius, -h * 0.45), V(radius + 0.0025, 0));
  const all = [...pts, ...pts.slice(0, -1).reverse().map((q) => V(q.x, -q.y))];
  const rubber = new THREE.LatheGeometry(all, 72);
  rubber.rotateX(Math.PI / 2);

  const wall = new THREE.RingGeometry(rim + 0.03, radius - 0.036, 72, 1);
  const p = wall.attributes.position;
  const uv = wall.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getX(i) / (2 * radius), 0.5 + p.getY(i) / (2 * radius));
  wall.translate(0, 0, h * 1.008 + 0.0015);

  // Dished wheel cover with a stepped lip, open slots and a single nut.
  const L = (list: number[][], seg = 72) => {
    const g = new THREE.LatheGeometry(list.map(([r, y]) => V(r, y)), seg);
    g.rotateX(Math.PI / 2);
    return g;
  };
  const cover = L([[0.034, h * 0.55], [0.05, h * 0.56], [0.075, h * 0.63], [0.15, h * 0.78], [0.196, h * 0.87], [0.203, h * 0.84], [0.216, h * 0.84], [0.22, h * 0.92], [rim, h * 0.95], [rim + 0.004, h * 0.8], [rim, -h * 0.8], [rim - 0.012, -h * 0.9], [0.17, -h * 0.86], [0.06, -h * 0.7]]);
  const lip = L([[0.2215, h * 0.925], [0.2265, h * 0.948], [0.2335, h * 0.955], [0.2365, h * 0.935]]);
  const slots: THREE.BufferGeometry[] = [];
  const fins: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 10; i++) {
    const b = new THREE.CylinderGeometry(0.0115, 0.0165, 0.078, 14);
    b.scale(1, 1, 0.26);
    b.rotateX(0.16);
    b.translate(0, 0.137, h * 0.765);
    b.rotateZ((i / 10) * Math.PI * 2);
    slots.push(b);
    const f = new THREE.BoxGeometry(0.004, 0.092, 0.012);
    f.rotateX(0.16);
    f.translate(0, 0.137, h * 0.775);
    f.rotateZ(((i + 0.5) / 10) * Math.PI * 2);
    fins.push(f);
  }
  const nut = new THREE.CylinderGeometry(0.027, 0.031, 0.05, 6);
  nut.rotateX(Math.PI / 2);
  nut.translate(0, 0, h * 0.6);
  const hub = new THREE.CylinderGeometry(0.036, 0.036, 0.02, 24);
  hub.rotateX(Math.PI / 2);
  hub.translate(0, 0, h * 0.55);
  return { rubber, wall, cover, slots: clean(slots), metal: clean([lip, nut, ...fins]), hub };
}

export type Car = {
  group: THREE.Group;
  /** Rolls the wheels by a distance (court metres) and steers the fronts. */
  update: (dist: number, steer: number, roll: number, pitch: number, braking: boolean, time: number) => void;
};

type V3 = [number, number, number];
const tube = (pts: V3[], r: number, seg = 48, round = 12) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q))), seg, r, round);

/** Plate with rounded corners, bent along its depth: endplates and turning vanes. */
function vane(pts: [number, number, number][], t: number, bend: (x: number, y: number) => number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const n = pts.length;
  const P = (i: number) => new THREE.Vector2(pts[(i + n) % n][0], pts[(i + n) % n][1]);
  for (let i = 0; i < n; i++) {
    const c = P(i);
    const a = P(i - 1).sub(c);
    const b = P(i + 1).sub(c);
    const r = pts[i][2];
    const p0 = c.clone().addScaledVector(a.clone().normalize(), Math.min(r, a.length() * 0.48));
    const p1 = c.clone().addScaledVector(b.clone().normalize(), Math.min(r, b.length() * 0.48));
    if (i) s.lineTo(p0.x, p0.y);
    else s.moveTo(p0.x, p0.y);
    s.quadraticCurveTo(c.x, c.y, p1.x, p1.y);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 10, steps: 1 });
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + bend(p.getX(i), p.getY(i)));
  g.computeVertexNormals();
  return smoothNormals(g, 0.7);
}

/** Every solid on the car, in build order. Shared by the page and the occlusion bake. */
export function carParts() {
  const paint: THREE.BufferGeometry[] = [];
  const carbon: THREE.BufferGeometry[] = [];
  const dark: THREE.BufferGeometry[] = [];
  const red: THREE.BufferGeometry[] = [];
  const white: THREE.BufferGeometry[] = [];
  const metal: THREE.BufferGeometry[] = [];

  // Nose and survival cell: flat-topped, tight under the chin.
  paint.push(
    loft(
      [
        { x: 2.6, w: 0.11, h: 0.05, y: 0.205, n: 2.6 },
        { x: 2.53, w: 0.165, h: 0.085, y: 0.213, n: 2.8 },
        { x: 2.3, w: 0.205, h: 0.125, y: 0.248, n: 3.2 },
        { x: 1.98, w: 0.255, h: 0.185, y: 0.315, n: 3.6, under: 0.1 },
        { x: 1.62, w: 0.315, h: 0.255, y: 0.385, n: 4, under: 0.2 },
        { x: 1.22, w: 0.385, h: 0.315, y: 0.428, n: 4.2, under: 0.28 },
        { x: 0.86, w: 0.46, h: 0.365, y: 0.44, n: 4.2, under: 0.3 },
        { x: 0.5, w: 0.55, h: 0.4, y: 0.44, n: 4, under: 0.28 },
        { x: 0.1, w: 0.6, h: 0.42, y: 0.43, n: 3.6, under: 0.2 },
        { x: -0.35, w: 0.54, h: 0.43, y: 0.405, n: 3, under: 0.1 },
        { x: -0.95, w: 0.38, h: 0.38, y: 0.375, n: 2.7 },
        { x: -1.55, w: 0.22, h: 0.27, y: 0.36, n: 2.5 },
        { x: -2.12, w: 0.12, h: 0.13, y: 0.355, n: 2.3 },
      ],
      48,
      10,
    ),
  );
  // Airbox and engine cover: a blade on top of a narrow back.
  paint.push(
    loft(
      [
        { x: 0.05, w: 0.24, h: 0.2, y: 0.855, n: 3 },
        { x: -0.05, w: 0.285, h: 0.285, y: 0.825, n: 2.8, over: 0.06 },
        { x: -0.32, w: 0.36, h: 0.5, y: 0.71, n: 2.5, over: 0.34 },
        { x: -0.72, w: 0.4, h: 0.56, y: 0.61, n: 2.3, over: 0.6 },
        { x: -1.15, w: 0.33, h: 0.5, y: 0.535, n: 2.2, over: 0.66 },
        { x: -1.6, w: 0.2, h: 0.36, y: 0.46, n: 2.1, over: 0.5 },
        { x: -2.06, w: 0.1, h: 0.17, y: 0.395, n: 2.1 },
      ],
      44,
      10,
    ),
    vane([[-0.7, 0.85, 0.12], [-1.72, 0.805, 0.07], [-1.86, 0.62, 0.06], [-1.62, 0.5, 0.05], [-0.95, 0.6, 0.05]], 0.012, () => -0.006),
  );
  // Sidepods: wide letterbox mouth, deep undercut, a slide down to the floor.
  const pod = loft(
    [
      { x: 0.66, w: 0.43, h: 0.155, y: 0.575, z: 0.485, n: 4.2, under: 0.08 },
      { x: 0.6, w: 0.46, h: 0.2, y: 0.558, z: 0.488, n: 4.2, under: 0.24 },
      { x: 0.38, w: 0.5, h: 0.33, y: 0.495, z: 0.485, n: 3.8, under: 0.62 },
      { x: 0.0, w: 0.51, h: 0.425, y: 0.425, z: 0.465, n: 3.6, under: 0.74 },
      { x: -0.45, w: 0.49, h: 0.42, y: 0.355, z: 0.42, n: 3.4, under: 0.6 },
      { x: -0.92, w: 0.4, h: 0.32, y: 0.275, z: 0.345, n: 3, under: 0.3 },
      { x: -1.35, w: 0.28, h: 0.21, y: 0.205, z: 0.265, n: 2.7, under: 0.08 },
      { x: -1.72, w: 0.17, h: 0.12, y: 0.155, z: 0.205, n: 2.4 },
    ],
    48,
    10,
  );
  paint.push(...both(pod));

  // Mouths, and what is behind them.
  const mouth = (x: number, y: number, z: number, w: number, h: number, n: number) => dark.push(loft([{ x: x - 0.05, w: w * 0.86, h: h * 0.8, y, z, n }, { x: x + 0.004, w, h, y, z, n }], 40, 2));
  mouth(0.055, 0.857, 0, 0.196, 0.158, 3);
  mouth(0.664, 0.576, 0.485, 0.395, 0.12, 4.4);
  mouth(0.664, 0.576, -0.485, 0.395, 0.12, 4.4);
  for (const z of [-0.485, 0.485]) metal.push(strut([0.672, 0.52, z], [0.672, 0.632, z], 0.004, 2.4));
  metal.push(strut([0.062, 0.79, 0], [0.062, 0.925, 0], 0.004, 2.4));

  // Cockpit: opening, foam headrest, seat back, wheel with a lit screen.
  const well = new THREE.SphereGeometry(1, 48, 20);
  well.scale(0.44, 0.022, 0.205);
  well.translate(0.45, 0.632, 0);
  dark.push(well);
  dark.push(tube([[0.78, 0.635, 0.182], [0.46, 0.66, 0.222], [0.12, 0.715, 0.2], [0.0, 0.74, 0], [0.12, 0.715, -0.2], [0.46, 0.66, -0.222], [0.78, 0.635, -0.182]], 0.034, 56));
  const yoke = new THREE.BoxGeometry(0.03, 0.095, 0.19, 1, 1, 1);
  yoke.rotateZ(-0.35);
  yoke.translate(0.735, 0.662, 0);
  dark.push(yoke, tube([[0.72, 0.71, 0.1], [0.73, 0.66, 0.125], [0.745, 0.61, 0.095]], 0.014, 14, 8), tube([[0.72, 0.71, -0.1], [0.73, 0.66, -0.125], [0.745, 0.61, -0.095]], 0.014, 14, 8));
  // Gloves on the wheel, arms going back into the dark.
  for (const z of [0.115, -0.115]) {
    const g = new THREE.SphereGeometry(0.034, 14, 10);
    g.scale(1.1, 1, 0.85);
    g.translate(0.722, 0.682, z);
    white.push(g);
    dark.push(tube([[0.7, 0.672, z], [0.6, 0.63, z * 1.35], [0.45, 0.6, z * 1.3]], 0.03, 12, 8));
  }

  // Halo with its fairing.
  carbon.push(
    tube([[-0.02, 0.735, 0.262], [0.1, 0.81, 0.272], [0.36, 0.862, 0.262], [0.66, 0.862, 0.218], [0.88, 0.85, 0.12], [0.94, 0.846, 0], [0.88, 0.85, -0.12], [0.66, 0.862, -0.218], [0.36, 0.862, -0.262], [0.1, 0.81, -0.272], [-0.02, 0.735, -0.262]], 0.0255, 84, 14),
    strut([0.94, 0.845, 0], [1.1, 0.6, 0], 0.014, 2.6),
    tube([[0.7, 0.888, 0.2], [0.89, 0.876, 0.11], [0.95, 0.872, 0], [0.89, 0.876, -0.11], [0.7, 0.888, -0.2]], 0.008, 28, 6),
  );

  // Floor with a raised, slotted edge, plank, bib and diffuser.
  carbon.push(
    floorPlate([[1.12, 0.12], [1.0, 0.36], [0.84, 0.6], [0.6, 0.71], [0.2, 0.755], [-0.45, 0.77], [-0.95, 0.735], [-1.2, 0.56], [-1.4, 0.485], [-2.05, 0.47]], 0.05, 0.016),
    ...both(tube([[0.62, 0.066, 0.715], [0.2, 0.082, 0.762], [-0.45, 0.09, 0.778], [-0.95, 0.075, 0.742]], 0.0105, 30, 8)),
  );
  for (let i = 0; i < 5; i++) {
    const x = 0.86 - i * 0.055;
    const z = 0.3 + i * 0.095;
    carbon.push(...both(vane([[x + 0.16, 0.05, 0.02], [x - 0.22, 0.05, 0.02], [x - 0.2, 0.17 - i * 0.012, 0.05], [x + 0.1, 0.19 - i * 0.012, 0.06]], 0.006, (X) => z + (x - X) * 0.32)));
  }
  carbon.push(...both(vane([[-0.7, 0.07, 0.02], [-1.12, 0.07, 0.02], [-1.14, 0.17, 0.05], [-0.85, 0.15, 0.06]], 0.006, () => 0.738)));
  // Diffuser: curved roof, side walls, strakes.
  const roof: THREE.BufferGeometry = new THREE.PlaneGeometry(0.62, 0.94, 14, 6);
  {
    const p = roof.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = (0.31 - p.getX(i)) / 0.62;
      const z = p.getY(i);
      p.setXYZ(i, -1.62 - t * 0.62, 0.065 + 0.205 * Math.sin(t * 1.45) - 0.03 * (z / 0.47) ** 2 * t, z);
    }
    roof.computeVertexNormals();
  }
  carbon.push(roof, ...both(vane([[-1.66, 0.055, 0.02], [-2.24, 0.055, 0.03], [-2.27, 0.265, 0.05], [-1.98, 0.215, 0.12]], 0.008, () => 0.462)));
  for (const z of [0.09, 0.2, 0.31]) carbon.push(...both(vane([[-1.74, 0.06, 0.02], [-2.2, 0.07, 0.02], [-2.22, 0.245, 0.03], [-1.95, 0.18, 0.12]], 0.005, () => z)));

  // Front wing: main plane and three flaps, gaps and all, blending into the endplates.
  const fw = (dx: number, dy: number, chord: number, pitch: number, inner = 0) => {
    const half = [
      { z: 0.935, x: 2.36 + dx, y: 0.115 + dy * 0.86, chord: chord * 0.66, pitch: pitch * 0.55 },
      { z: 0.8, x: 2.4 + dx, y: 0.1 + dy, chord: chord * 0.86, pitch: pitch * 0.86 },
      { z: 0.55, x: 2.475 + dx, y: 0.095 + dy, chord, pitch },
      { z: 0.3, x: 2.56 + dx, y: 0.108 + dy * 0.8, chord: chord * 0.94, pitch: pitch * 0.72 },
      { z: inner ? 0.105 : 0.12, x: 2.61 + dx, y: 0.128 + dy * 0.62, chord: chord * 0.84, pitch: pitch * 0.5 },
    ].reverse();
    return inner ? half : [...half.map((q) => ({ ...q, z: -q.z })).reverse(), { z: 0, x: 2.625 + dx, y: 0.133 + dy * 0.6, chord: chord * 0.8, pitch: pitch * 0.45 }, ...half];
  };
  carbon.push(wing(fw(0, 0, 0.24, 0.07), 0.085, 6));
  const flap = (dx: number, dy: number, ch: number, pt: number) => both(wing(fw(dx, dy, ch, pt, 1), 0.075, 7));
  carbon.push(...flap(-0.185, 0.032, 0.155, 0.3));
  red.push(...flap(-0.302, 0.075, 0.135, 0.5));
  white.push(...flap(-0.396, 0.128, 0.115, 0.7));
  carbon.push(
    ...both(vane([[2.4, 0.055, 0.03], [1.93, 0.055, 0.03], [1.88, 0.2, 0.05], [1.94, 0.305, 0.05], [2.1, 0.31, 0.09], [2.34, 0.15, 0.08]], 0.009, (x, y) => 0.935 - 0.05 * Math.max(0, (y - 0.12) / 0.2) ** 2 + 0.02 * Math.max(0, (2.1 - x) / 0.2))),
    ...both(tube([[2.4, 0.055, 0.95], [2.15, 0.05, 0.965], [1.94, 0.058, 0.96]], 0.01, 14, 8)),
  );
  for (const z of [0.34, 0.62]) metal.push(...both(strut([2.36, 0.12, z], [2.02, 0.262, z - 0.01], 0.0035, 3)));

  // Rear wing: two elements between endplates that roll over into them, on swan necks.
  const rw = (x: number, y: number, chord: number, pitch: number, half = 0.5) =>
    wing([-1, -0.86, -0.4, 0, 0.4, 0.86, 1].map((k) => ({ z: k * half, x, y: y - 0.012 * (1 - k * k) + (Math.abs(k) > 0.95 ? -0.006 : 0), chord, pitch })), 0.1, 4);
  carbon.push(rw(-1.98, 0.75, 0.29, 0.13));
  red.push(rw(-2.225, 0.835, 0.165, 0.56, 0.485));
  paint.push(
    ...both(
      vane([[-1.9, 0.885, 0.09], [-1.93, 0.66, 0.12], [-2.04, 0.44, 0.12], [-2.2, 0.31, 0.05], [-2.33, 0.31, 0.05], [-2.34, 0.52, 0.12], [-2.44, 0.72, 0.1], [-2.42, 0.905, 0.06]], 0.011, (_, y) => 0.505 - 0.028 * Math.max(0, (y - 0.78) / 0.12) ** 2 - 0.05 * Math.max(0, (0.55 - y) / 0.25)),
    ),
  );
  carbon.push(rw(-2.02, 0.4, 0.15, 0.22, 0.46), rw(-2.12, 0.455, 0.1, 0.5, 0.46));
  carbon.push(...both(tube([[-1.98, 0.4, 0.05], [-1.86, 0.6, 0.055], [-1.9, 0.8, 0.06], [-2.02, 0.815, 0.06], [-2.08, 0.775, 0.06]], 0.0115, 26, 8)));
  const pod2 = new THREE.CapsuleGeometry(0.018, 0.12, 6, 12);
  pod2.rotateZ(Math.PI / 2);
  pod2.translate(-2.17, 0.86, 0);
  carbon.push(pod2);
  // Tail pipe and gearbox crash structure.
  const pipe = new THREE.CylinderGeometry(0.052, 0.046, 0.16, 28, 1, true);
  pipe.rotateZ(Math.PI / 2);
  pipe.translate(-2.14, 0.445, 0);
  metal.push(pipe);
  const bore = new THREE.CircleGeometry(0.047, 24);
  bore.rotateY(-Math.PI / 2);
  bore.translate(-2.1, 0.445, 0);
  dark.push(bore);

  // Suspension, brake drums, mirrors, antennae.
  for (const s of [1, -1]) {
    const f = (a: V3, b: V3, r = 0.013, k = 2.6) => carbon.push(strut([a[0], a[1], a[2] * s], [b[0], b[1], b[2] * s], r, k));
    f([1.96, 0.4, 0.12], [1.72, 0.475, 0.7]);
    f([1.4, 0.45, 0.17], [1.68, 0.475, 0.7]);
    f([2.0, 0.25, 0.1], [1.72, 0.215, 0.7]);
    f([1.36, 0.28, 0.15], [1.68, 0.215, 0.7]);
    f([1.6, 0.5, 0.15], [1.7, 0.235, 0.67], 0.01, 1.4);
    f([1.86, 0.36, 0.12], [1.85, 0.36, 0.7], 0.009, 2.8);
    f([-1.22, 0.42, 0.14], [-1.68, 0.47, 0.6]);
    f([-1.98, 0.42, 0.06], [-1.72, 0.47, 0.6]);
    f([-1.15, 0.24, 0.17], [-1.68, 0.2, 0.6]);
    f([-2.02, 0.25, 0.07], [-1.72, 0.2, 0.6]);
    f([-1.4, 0.24, 0.14], [-1.69, 0.44, 0.58], 0.01, 1.4);
    f([-1.7, 0.33, 0.06], [-1.7, 0.36, 0.7], 0.017, 1);
    for (const [ax, z, w] of [[1.7, 0.655, 0.1], [-1.7, 0.57, 0.11]]) {
      const drum = new THREE.CylinderGeometry(0.205, 0.19, w, 40);
      drum.rotateX((Math.PI / 2) * s);
      drum.translate(ax, ax > 0 ? 0.352 : 0.36, z * s);
      carbon.push(drum);
      carbon.push(loft([{ x: ax + 0.1, w: 0.05, h: 0.12, y: 0.36, z: (z - 0.06) * s, n: 3.2 }, { x: ax + 0.23, w: 0.066, h: 0.15, y: 0.37, z: (z - 0.075) * s, n: 3.2 }], 20, 4));
    }
    f([0.95, 0.585, 0.22], [0.87, 0.655, 0.5], 0.006, 2.4);
    f([0.82, 0.585, 0.24], [0.84, 0.655, 0.5], 0.006, 2.4);
    const mir = loft([{ x: 0.8, w: 0.17, h: 0.062, y: 0.675, z: 0.535 * s, n: 3.4 }, { x: 0.86, w: 0.165, h: 0.066, y: 0.676, z: 0.535 * s, n: 3 }, { x: 0.915, w: 0.09, h: 0.03, y: 0.676, z: 0.53 * s, n: 2.4 }], 28, 6);
    red.push(mir);
    const glass = new THREE.PlaneGeometry(0.145, 0.045);
    glass.rotateY(-Math.PI / 2);
    glass.translate(0.7985, 0.675, 0.535 * s);
    metal.push(glass);
  }
  carbon.push(loft([{ x: -0.13, w: 0.1, h: 0.03, y: 0.99, n: 3 }, { x: -0.06, w: 0.15, h: 0.045, y: 0.99, n: 3.4 }, { x: 0.02, w: 0.13, h: 0.036, y: 0.988, n: 3 }], 24, 5), strut([-0.06, 0.93, 0], [-0.06, 0.98, 0], 0.014, 1.6));
  carbon.push(strut([1.33, 0.585, 0], [1.315, 0.74, 0], 0.0042, 1), strut([2.02, 0.4, 0], [2.08, 0.47, 0], 0.0045, 1), strut([2.08, 0.47, 0], [2.14, 0.47, 0], 0.0035, 1));

  const weld = (l: THREE.BufferGeometry[]) => mergeVertices(clean(l), 1e-4);
  return { paint: weld(paint), carbon: weld(carbon), dark: weld(dark), red: weld(red), white: weld(white), metal: weld(metal) };
}

/** Occlusion for each part, 0–255 per vertex, base64. */
type Baked = Partial<Record<string, string>>;
function occlusion(g: THREE.BufferGeometry, key: string): void {
  const n = g.attributes.position.count;
  const a = new Float32Array(n).fill(1);
  const b = (ao as Baked)[key];
  if (b) {
    const raw = atob(b);
    if (raw.length === n) for (let i = 0; i < n; i++) a[i] = raw.charCodeAt(i) / 255;
    else console.warn(`car occlusion is stale for ${key}`);
  }
  g.setAttribute('aAO', new THREE.BufferAttribute(a, 1));
}

export function buildCar(): Car {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const parts = carParts();
  const gloss = { clearcoat: 1, clearcoatRoughness: 0.03 };
  const mats = {
    paint: skin('livery', { color: '#fff', ...gloss, envMapIntensity: 1.5 }),
    carbon: skin('carbon', { color: '#0b0b0d', roughness: 0.42, clearcoat: 0.75, clearcoatRoughness: 0.12, envMapIntensity: 1.15 }),
    dark: skin('plain', { color: '#08080a', roughness: 0.95 }),
    red: skin('plain', { color: '#c01409', roughness: 0.34, metalness: 0.35, ...gloss, envMapIntensity: 1.3 }),
    white: skin('plain', { color: '#dcdde2', roughness: 0.36, ...gloss, envMapIntensity: 1.2 }),
    metal: skin('plain', { color: '#b9bcc4', roughness: 0.24, metalness: 1, envMapIntensity: 1.4 }),
    rubber: skin('rubber', { color: '#121214', roughness: 0.86 }),
  };
  const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = body, key = '') => {
    occlusion(g, key);
    const o = new THREE.Mesh(g, m);
    o.castShadow = o.receiveShadow = true;
    parent.add(o);
    return o;
  };
  for (const k of ['paint', 'carbon', 'dark', 'red', 'white', 'metal'] as const) add(parts[k], mats[k], body, k);

  // Driver.
  const at = (g: THREE.BufferGeometry) => {
    g.scale(1.13, 1.04, 0.95);
    g.translate(0.36, 0.735, 0);
    return g;
  };
  const shell = new THREE.SphereGeometry(0.133, 44, 32);
  const helmet = new THREE.MeshPhysicalMaterial({ color: '#fff', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.3 });
  helmet.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = (position - vec3(0.36, 0.735, 0.0)) / 0.133;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vO;\nfloat cut(float d){ return smoothstep(-fwidth(d), fwidth(d), d); }').replace(
      '#include <color_fragment>',
      `float a = abs(vO.z);
vec3 c = vec3(0.70, 0.02, 0.012);
c = mix(c, vec3(0.86), cut(0.20 - a) * cut(vO.y - 0.1));
c = mix(c, vec3(0.01, 0.035, 0.34), cut(0.11 - a) * cut(vO.y - 0.1));
c = mix(c, vec3(0.86), cut(-0.42 - vO.y));
c = mix(c, vec3(0.012), cut(-0.60 - vO.y));
diffuseColor.rgb = c;`,
    );
  };
  add(at(shell), helmet);
  const visor = new THREE.SphereGeometry(0.1355, 44, 14, Math.PI * 0.64, Math.PI * 0.72, 1.24, 0.44);
  add(at(visor), new THREE.MeshPhysicalMaterial({ color: '#07060c', roughness: 0.05, metalness: 0.9, clearcoat: 1, clearcoatRoughness: 0.01, envMapIntensity: 2.2, iridescence: 0.7, iridescenceIOR: 1.9, side: THREE.DoubleSide }));
  const strip = new THREE.SphereGeometry(0.1362, 44, 4, Math.PI * 0.64, Math.PI * 0.72, 1.24, 0.09);
  add(at(strip), mats.white);
  const screen = new THREE.PlaneGeometry(0.075, 0.04);
  screen.rotateY(-Math.PI / 2);
  screen.rotateZ(-0.35);
  screen.translate(0.716, 0.672, 0);
  add(screen, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 1.5, 0.9), side: THREE.DoubleSide }));

  // Soft contact shade: the light the floor never gets.
  const sc = document.createElement('canvas');
  sc.width = 256;
  sc.height = 128;
  const c2 = sc.getContext('2d')!;
  c2.filter = 'blur(12px)';
  c2.fillStyle = 'rgba(0,0,0,0.85)';
  c2.fillRect(36, 36, 176, 56);
  c2.filter = 'blur(6px)';
  c2.fillStyle = '#000';
  for (const [x, y, w] of [[196, 17, 26], [196, 90, 26], [30, 16, 28], [30, 88, 28]]) c2.fillRect(x, y, w, 23);
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 2.9), new THREE.MeshBasicMaterial({ color: '#04030a', map: new THREE.CanvasTexture(sc), transparent: true, opacity: 0.94, depthWrite: false, depthTest: false }));
  shade.rotation.x = -Math.PI / 2;
  shade.position.x = 0.1;
  shade.renderOrder = -900;
  group.add(shade);
  group.userData.shade = shade;

  // Rain light: fifteen LEDs, not a red block.
  const lamp = new THREE.MeshStandardMaterial({ color: '#2a0503', emissive: '#ff1a08', emissiveIntensity: 0, roughness: 0.4 });
  const leds: THREE.BufferGeometry[] = [];
  for (let r = 0; r < 5; r++)
    for (let c = 0; c < 3; c++) {
      const d = new THREE.CylinderGeometry(0.0072, 0.0072, 0.012, 10);
      d.rotateZ(Math.PI / 2);
      d.translate(-2.235, 0.285 + r * 0.021, (c - 1) * 0.021);
      leds.push(d);
    }
  const back = new THREE.BoxGeometry(0.03, 0.125, 0.082);
  back.translate(-2.218, 0.327, 0);
  add(back, mats.dark);
  add(clean(leds), lamp);

  // Wheels.
  const wheels: { spin: THREE.Group; r: number; front: boolean; hub: THREE.Group }[] = [];
  const print = new THREE.MeshStandardMaterial({ map: sidewall(), transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 });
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
      add(t.rubber, mats.rubber, spin);
      const wl = new THREE.Mesh(t.wall, print);
      spin.add(wl);
      add(t.cover, mats.carbon, spin);
      add(t.slots, mats.dark, spin);
      add(t.metal, mats.metal, spin);
      add(t.hub, mats.red, spin);
      group.add(hub);
      wheels.push({ spin, r: k.r, front: k.front, hub });
    }
  }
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
      lamp.emissiveIntensity = braking && Math.floor(time * 12) % 2 === 0 ? 7 : 0;
    },
  };
}

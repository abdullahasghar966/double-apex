import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BALL_R, BOARD_HIGH, BOARD_LOW, BOARD_U, RIM, RIM_R, WIRE_R } from '../sim/shot.ts';
import { grainTexture } from './paint.ts';
import { INK, STAIN, WHITE } from './palette.ts';

type V2 = [number, number];
export type Ball = { mesh: THREE.Mesh; shade: THREE.Mesh; /** Contact shade tightens as the ball nears the floor. */ ground: () => void; spinTo: (a: number) => void };

/** Bakes every still mesh under `root` into one per material. Meshes named "live" are left alone. */
function fuse(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const sets = new Map<string, THREE.Mesh[]>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || o.name === 'live' || (o.material as THREE.MeshBasicMaterial).map) return;
    for (let p = o.parent; p && p !== root; p = p.parent) if (p.name === 'live') return;
    const k = `${o.material.uuid} ${o.castShadow}`;
    sets.set(k, [...(sets.get(k) ?? []), o]);
  });
  for (const set of sets.values()) {
    if (set.length < 2) continue;
    const parts = set.map((o) => {
      const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()) as THREE.BufferGeometry;
      for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'normal') g.deleteAttribute(a);
      return g.applyMatrix4(inverse.clone().multiply(o.matrixWorld));
    });
    const one = new THREE.Mesh(mergeGeometries(parts)!, set[0].material);
    one.castShadow = set[0].castShadow;
    one.receiveShadow = true;
    set.forEach((o) => o.removeFromParent());
    root.add(one);
  }
}

/** Moulded pebbles: round bumps in loose rows. RG = slope, B = height. */
function pebbles(size = 512, cells = 40): THREE.DataTexture {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const px: number[] = [];
  const py: number[] = [];
  const pr: number[] = [];
  for (let i = 0; i < cells * cells; i++) {
    px.push(0.5 + (rnd() - 0.5) * 0.46);
    py.push(0.5 + (rnd() - 0.5) * 0.46);
    pr.push(0.46 + rnd() * 0.12);
  }
  const h = new Float32Array(size * size);
  const k = cells / size;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const gx = x * k;
      const gy = y * k;
      const cx = Math.floor(gx);
      const cy = Math.floor(gy);
      let v = 0;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const c = ((cy + j + cells) % cells) * cells + ((cx + i + cells) % cells);
          const d = Math.hypot(cx + i + px[c] - gx, cy + j + py[c] - gy) / pr[c];
          if (d < 1) v = Math.max(v, Math.sqrt(1 - d * d));
        }
      h[y * size + x] = v;
    }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const r = h[y * size + ((x + 1) % size)] - h[y * size + ((x - 1 + size) % size)];
      const u = h[((y + 1) % size) * size + x] - h[((y - 1 + size) % size) * size + x];
      data.set([128 + Math.max(-1, Math.min(1, r * 1.4)) * 127, 128 + Math.max(-1, Math.min(1, u * 1.4)) * 127, h[i] * 255, 255], i * 4);
    }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Foil-stamped name on the cheek of the ball. */
function stamp(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const x = c.getContext('2d')!;
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  const draw = () => {
    x.fillStyle = '#000';
    x.fillRect(0, 0, 1024, 512);
    x.fillStyle = '#fff';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = "850 118px 'Anybody Variable', sans-serif";
    x.fillText('DOUBLE', 512, 150);
    x.fillText('APEX', 512, 268);
    x.font = "700 42px 'Archivo Variable', sans-serif";
    x.fillText('GAME BALL   SIZE 7', 512, 376);
    t.needsUpdate = true;
  };
  draw();
  void document.fonts?.ready.then(draw);
  return t;
}

export function buildBall(): Ball {
  const m = new THREE.MeshPhysicalMaterial({ color: '#a8431a', roughness: 0.58, clearcoat: 0.22, clearcoatRoughness: 0.42, envMapIntensity: 0.9, sheen: 0.25, sheenRoughness: 0.5, sheenColor: '#ff9a5c' });
  m.onBeforeCompile = (s) => {
    s.uniforms.uPeb = { value: pebbles() };
    s.uniforms.uStamp = { value: stamp() };
    s.uniforms.uGrain = { value: grainTexture() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vT; varying vec3 vB; varying vec3 vW;').replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nvO = normalize(position); vT = normalMatrix * vec3(1.0, 0.0, 0.0); vB = normalMatrix * vec3(0.0, 1.0, 0.0); vW = normalMatrix * vec3(0.0, 0.0, 1.0);',
    );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vO; varying vec3 vT; varying vec3 vB; varying vec3 vW; uniform sampler2D uPeb, uStamp, uGrain;
/* Distance to the nearest channel in radians, with its direction across the surface. */
vec4 channel(vec3 p){
  vec4 best = vec4(9.0);
  vec3 g; float d;
  g = vec3(0.0, sign(p.y), 0.0); g -= p * dot(g, p); d = abs(p.y) / max(length(g), 0.05); if (d < best.w) best = vec4(normalize(g), d);
  g = vec3(0.0, 0.0, sign(p.z)); g -= p * dot(g, p); d = abs(p.z) / max(length(g), 0.05); if (d < best.w) best = vec4(normalize(g), d);
  float A = 1.0 / (0.94 * 0.94), B = 1.0 / (0.60 * 0.60);
  float e = sqrt(p.y * p.y * A + p.z * p.z * B);
  g = vec3(0.0, p.y * A, p.z * B) / max(e, 0.001); g -= p * dot(g, p);
  float gl = max(length(g), 0.12); d = (e - 1.0) / gl;
  if (abs(d) < best.w) best = vec4(normalize(g) * sign(d), abs(d));
  return best;
}
vec3 gW; vec4 gCh; float gGroove; float gInk; vec3 gPx, gPy, gPz;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
gCh = channel(vO);
float aa = fwidth(gCh.w) + 1e-5;
gGroove = 1.0 - smoothstep(0.024 - aa, 0.024 + aa, gCh.w);
gW = pow(abs(vO), vec3(7.0)); gW /= gW.x + gW.y + gW.z;
gPx = texture2D(uPeb, vO.yz * 1.35).rgb; gPy = texture2D(uPeb, vO.xz * 1.35).rgb; gPz = texture2D(uPeb, vO.xy * 1.35).rgb;
float hgt = gPx.b * gW.x + gPy.b * gW.y + gPz.b * gW.z;
float mott = texture2D(uGrain, vO.yz * 0.16 + 0.2).g * gW.x + texture2D(uGrain, vO.xz * 0.16).g * gW.y + texture2D(uGrain, vO.xy * 0.16 + 0.5).g * gW.z;
diffuseColor.rgb *= mix(0.52, 1.08, smoothstep(0.0, 0.75, hgt)) * mix(0.86, 1.1, mott);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.62, 0.6), smoothstep(0.085, 0.024, gCh.w) * 0.7);
vec2 sp = vec2(-vO.z * sign(vO.x) / 0.92, vO.y / 0.62) + 0.5;
gInk = (abs(vO.x) > 0.6 && sp.x > 0.0 && sp.x < 1.0 && sp.y > 0.0 && sp.y < 1.0) ? texture2D(uStamp, sp).r * smoothstep(0.05, 0.4, hgt) : 0.0;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.03, 0.024), gInk * 0.9);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.013, 0.011, 0.012), gGroove);`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor + 0.16 * (1.0 - hgt), 0.5, gGroove); roughnessFactor = mix(roughnessFactor, 0.42, gInk);')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
mat3 toView = mat3(normalize(vT), normalize(vB), normalize(vW));
vec3 sl = vec3(0.0, gPx.rg - 0.5) * gW.x + vec3(gPy.r - 0.5, 0.0, gPy.g - 0.5) * gW.y + vec3(gPz.rg - 0.5, 0.0) * gW.z;
float peb = 1.0 - gGroove;
// The leather rolls down into each channel and is flat along the bottom.
float wall = smoothstep(0.052, 0.026, gCh.w) * smoothstep(0.010, 0.022, gCh.w);
normal = normalize(normal - toView * sl * 0.95 * peb - toView * gCh.xyz * wall * 0.62);`,
      );
  };
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 72, 48), m);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const sc = document.createElement('canvas');
  sc.width = sc.height = 64;
  const sx = sc.getContext('2d')!;
  const sg = sx.createRadialGradient(32, 32, 2, 32, 32, 32);
  sg.addColorStop(0, 'rgba(0,0,0,1)');
  sg.addColorStop(0.35, 'rgba(0,0,0,0.7)');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  sx.fillStyle = sg;
  sx.fillRect(0, 0, 64, 64);
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthTest: false, depthWrite: false }));
  shade.rotation.x = -Math.PI / 2;
  shade.renderOrder = -900;
  const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.45, 0.6, 0.2));
  const q = new THREE.Quaternion();
  const z = new THREE.Vector3(0, 0, 1);
  const ground = () => {
    const h = Math.max(0, mesh.position.y - BALL_R);
    shade.position.set(mesh.position.x, 0, mesh.position.z);
    shade.scale.setScalar(0.24 + h * 0.7);
    (shade.material as THREE.MeshBasicMaterial).opacity = 0.9 / (1 + h * 9);
    shade.visible = mesh.visible && h < 1.5;
  };
  return { mesh, shade, ground, spinTo: (a) => mesh.quaternion.copy(q.setFromAxisAngle(z, a)).multiply(tilt) };
}

export type Hoop = {
  group: THREE.Group;
  lights: (n: number) => void;
  clock: (s: string) => void;
  /** Kick the net. `amount` is ball speed in m/s. */
  splash: (amount: number, ballV?: number) => void;
  rattle: (amount: number) => void;
  update: (dt: number, ball: THREE.Vector3 | null) => void;
  readonly moving: boolean;
};

const STRANDS = 12;
const RINGS = 7;
const NET = 0.45;

export function buildHoop(): Hoop {
  const group = new THREE.Group();
  const white = new THREE.MeshPhysicalMaterial({ color: WHITE, roughness: 0.4, clearcoat: 0.5 });
  const blue = new THREE.MeshPhysicalMaterial({ color: STAIN, roughness: 0.5, clearcoat: 0.35 });
  const ink = new THREE.MeshStandardMaterial({ color: INK, roughness: 0.6 });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, p: THREE.Object3D = group) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    p.add(o);
    return o;
  };

  // Board, with the shooter's square on the face.
  const bh = BOARD_HIGH - BOARD_LOW;
  const glass = new THREE.MeshPhysicalMaterial({ color: '#dfe9ff', roughness: 0.04, transparent: true, opacity: 0.13, clearcoat: 1, envMapIntensity: 1.6, depthWrite: false });
  add(new RoundedBoxGeometry(0.03, bh, 1.83, 4, 0.012), glass, BOARD_U + 0.016, BOARD_LOW + bh / 2, 0).castShadow = false;
  for (const z of [-0.915, 0.915]) add(new RoundedBoxGeometry(0.05, bh, 0.035, 3, 0.01), white, BOARD_U + 0.027, BOARD_LOW + bh / 2, z);
  add(new RoundedBoxGeometry(0.05, 0.035, 1.86, 3, 0.01), white, BOARD_U + 0.027, BOARD_HIGH, 0);
  const line = new THREE.MeshStandardMaterial({ color: WHITE, roughness: 0.5, side: THREE.DoubleSide });
  const frame = (w: number, h: number, t: number, y: number) => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, -h / 2);
    s.lineTo(w / 2, -h / 2);
    s.lineTo(w / 2, h / 2);
    s.lineTo(-w / 2, h / 2);
    const i = new THREE.Path();
    i.moveTo(-w / 2 + t, -h / 2 + t);
    i.lineTo(-w / 2 + t, h / 2 - t);
    i.lineTo(w / 2 - t, h / 2 - t);
    i.lineTo(w / 2 - t, -h / 2 + t);
    s.holes.push(i);
    const g = new THREE.ShapeGeometry(s);
    g.rotateY(-Math.PI / 2);
    const o = add(g, line, BOARD_U + 0.0005, y, 0);
    o.castShadow = false;
  };
  frame(0.61, 0.46, 0.05, RIM.v + 0.2);
  frame(1.8, bh - 0.03, 0.045, BOARD_LOW + bh / 2);
  add(new RoundedBoxGeometry(0.09, 0.07, 1.85, 4, 0.03), blue, BOARD_U + 0.027, BOARD_LOW, 0);

  // Clamps and the padded foot of the glass.
  const steel = new THREE.MeshPhysicalMaterial({ color: '#8d9098', roughness: 0.32, metalness: 0.95 });
  const pad = new THREE.MeshPhysicalMaterial({ color: '#0d1238', roughness: 0.62, clearcoat: 0.25, clearcoatRoughness: 0.5 });
  for (const z of [-0.62, 0.62]) for (const y of [BOARD_LOW + 0.1, BOARD_HIGH - 0.1]) add(new RoundedBoxGeometry(0.05, 0.09, 0.07, 2, 0.01), steel, BOARD_U + 0.055, y, z);

  // Rim: bright hoop, breakaway housing, net hooks.
  const rim = new THREE.Group();
  rim.name = 'live';
  rim.position.set(BOARD_U, RIM.v, 0);
  group.add(rim);
  const orange = new THREE.MeshPhysicalMaterial({ color: '#d2360c', roughness: 0.34, metalness: 0.25, clearcoat: 0.7, clearcoatRoughness: 0.2 });
  const t = new THREE.TorusGeometry(RIM_R + WIRE_R, WIRE_R, 18, 96);
  t.rotateX(Math.PI / 2);
  add(t, orange, RIM.u - BOARD_U, 0, 0, rim);
  const rod = new THREE.TorusGeometry(RIM_R + 0.009, 0.004, 8, 96);
  rod.rotateX(Math.PI / 2);
  add(rod, orange, RIM.u - BOARD_U, -0.016, 0, rim);
  for (let i = 0; i < 12; i++) {
    const h = (i / 12) * Math.PI * 2;
    const k = new THREE.TorusGeometry(0.0085, 0.0022, 6, 12, Math.PI * 1.4);
    k.rotateY(-h);
    add(k, orange, RIM.u - BOARD_U + Math.cos(h) * (RIM_R + 0.009), -0.02, Math.sin(h) * (RIM_R + 0.009), rim);
  }
  add(new RoundedBoxGeometry(0.15, 0.016, 0.13, 3, 0.006), orange, -0.082, 0.002, 0, rim);
  add(new RoundedBoxGeometry(0.1, 0.075, 0.115, 3, 0.012), orange, -0.052, -0.045, 0, rim);
  add(new RoundedBoxGeometry(0.018, 0.17, 0.17, 3, 0.006), orange, -0.004, -0.035, 0, rim);
  for (const z of [-0.06, 0.06]) for (const y of [0.03, -0.1]) {
    const bolt = new THREE.CylinderGeometry(0.009, 0.009, 0.01, 6);
    bolt.rotateZ(Math.PI / 2);
    add(bolt, steel, -0.017, y, z, rim);
  }

  // The stand: a weighted, padded base and a long braced boom. The track runs underneath.
  const bar = (a: V2, b: V2, h: number, w: number, m: THREE.Material, z = 0) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const o = add(new RoundedBoxGeometry(d, h, w, 3, Math.min(h, w) * 0.16), m, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z);
    o.rotation.z = Math.atan2(b[1] - a[1], b[0] - a[0]);
    return o;
  };
  const foot: V2 = [8.75, 0.78];
  bar([BOARD_U + 0.34, 3.36], foot, 0.2, 0.17, blue);
  bar([BOARD_U + 0.3, 3.08], [8.62, 0.52], 0.09, 0.085, blue, 0.1);
  bar([BOARD_U + 0.3, 3.08], [8.62, 0.52], 0.09, 0.085, blue, -0.1);
  // Padding on the underside of the boom, where players come down.
  bar([BOARD_U + 1.1, 2.74], [7.2, 1.3], 0.12, 0.26, pad);
  // Head: yoke that carries the glass.
  add(new RoundedBoxGeometry(0.3, 0.42, 0.2, 3, 0.03), blue, BOARD_U + 0.24, 3.24, 0);
  add(new RoundedBoxGeometry(0.07, 0.12, 1.3, 3, 0.02), blue, BOARD_U + 0.1, 3.42, 0);
  add(new RoundedBoxGeometry(0.07, 0.1, 1.0, 3, 0.02), blue, BOARD_U + 0.1, 3.02, 0);
  bar([BOARD_U + 0.36, 3.3], [BOARD_U + 0.1, 3.86], 0.05, 0.05, blue, 0.42);
  bar([BOARD_U + 0.36, 3.3], [BOARD_U + 0.1, 3.86], 0.05, 0.05, blue, -0.42);
  bar([8.15, 1.32], [9.35, 0.9], 0.09, 0.09, steel);
  // Base.
  add(new RoundedBoxGeometry(1.95, 0.72, 1.18, 6, 0.09), pad, 9.32, 0.44, 0);
  add(new RoundedBoxGeometry(0.34, 1.02, 1.12, 6, 0.1), pad, 8.36, 0.6, 0);
  add(new RoundedBoxGeometry(1.6, 0.1, 1.0, 4, 0.03), blue, 9.4, 0.84, 0);
  for (const x of [8.7, 10.1]) for (const z of [-0.5, 0.5]) {
    const w = new THREE.CylinderGeometry(0.075, 0.075, 0.06, 24);
    w.rotateX(Math.PI / 2);
    add(w, ink, x, 0.075, z);
  }
  // Name across the front pad.
  const label = document.createElement('canvas');
  label.width = 512;
  label.height = 512;
  const lx = label.getContext('2d')!;
  const lt = new THREE.CanvasTexture(label);
  lt.colorSpace = THREE.SRGBColorSpace;
  lt.anisotropy = 8;
  const letter = () => {
    lx.clearRect(0, 0, 512, 512);
    lx.fillStyle = '#eceae4';
    lx.textAlign = 'center';
    lx.textBaseline = 'middle';
    lx.font = "850 104px 'Anybody Variable', sans-serif";
    lx.fillText('DOUBLE', 256, 190);
    lx.fillText('APEX', 256, 300);
    lt.needsUpdate = true;
  };
  letter();
  void document.fonts?.ready.then(letter);
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.62), new THREE.MeshStandardMaterial({ map: lt, transparent: true, roughness: 0.6 }));
  plate.rotation.y = -Math.PI / 2;
  plate.position.set(8.186, 0.36, 0);
  group.add(plate);

  // Shot clock and start lights share one housing on top of the board.
  const top = new THREE.Group();
  top.position.set(BOARD_U + 0.05, BOARD_HIGH, 0);
  group.add(top);
  add(new RoundedBoxGeometry(0.12, 0.42, 0.62, 4, 0.03), ink, 0.05, 0.62, 0, top);
  add(new RoundedBoxGeometry(0.1, 0.25, 1.5, 4, 0.04), ink, 0.05, 0.21, 0, top);
  add(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 8), ink, 0.05, 0.05, 0.4, top);
  add(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 8), ink, 0.05, 0.05, -0.4, top);
  const lamps: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < 5; i++) {
    const m = new THREE.MeshStandardMaterial({ color: '#3a0f12', emissive: '#ff1408', emissiveIntensity: 0, roughness: 0.3 });
    lamps.push(m);
    const g = new THREE.CylinderGeometry(0.085, 0.085, 0.03, 32);
    g.rotateZ(Math.PI / 2);
    add(g, m, -0.005, 0.21, (i - 2) * 0.27, top);
  }
  // Every reading from 0 to 24 is drawn once, on one sheet. Changing digit only moves the
  // window: uploading a fresh picture mid-scroll made the graphics chip stop and wait.
  const cv = document.createElement('canvas');
  cv.width = 1280;
  cv.height = 800;
  const cx = cv.getContext('2d')!;
  // Seven bars per digit, each a row of LEDs.
  const BARS: Record<string, string> = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abfgcd' };
  const SEG: Record<string, [number, number, number, number]> = { a: [0, 0, 1, 0], b: [1, 0, 1, 1], c: [1, 1, 1, 2], d: [0, 2, 1, 2], e: [0, 1, 0, 2], f: [0, 0, 0, 1], g: [0, 1, 1, 1] };
  cx.fillStyle = '#050508';
  cx.fillRect(0, 0, 1280, 800);
  for (let n = 0; n < 25; n++) {
    const digits = [...String(n)];
    const w = 66;
    const h = 52;
    const between = 34;
    const x0 = (n % 5) * 256 + 128 - (digits.length * w + (digits.length - 1) * between) / 2;
    const y0 = Math.floor(n / 5) * 160 + 28;
    digits.forEach((d, i) => {
      for (const [k, [ax, ay, bx, by]] of Object.entries(SEG)) {
        cx.fillStyle = BARS[d].includes(k) ? '#ff3a1c' : '#1d0c0a';
        for (let q = 0; q <= 6; q++) {
          cx.beginPath();
          cx.arc(x0 + i * (w + between) + (ax + ((bx - ax) * q) / 6) * w, y0 + (ay + ((by - ay) * q) / 6) * h, 4.6, 0, 7);
          cx.fill();
        }
      }
    });
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(0.2, 0.2);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.35), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(2.4, 2.4, 2.4) }));
  face.rotation.y = -Math.PI / 2;
  face.position.set(-0.0125, 0.62, 0);
  top.add(face);
  const clock = (s: string) => {
    const n = Math.min(24, Math.max(0, Number(s) || 0));
    tex.offset.set((n % 5) * 0.2, 0.8 - Math.floor(n / 5) * 0.2);
  };
  clock('24');

  // Net: a diamond mesh of knots, sprung, drawn as one instanced cord.
  const n = STRANDS * RINGS;
  const rest = new Float32Array(n * 3);
  const pos = new Float32Array(n * 3);
  const vel = new Float32Array(n * 3);
  for (let r = 0; r < RINGS; r++) {
    const q = r / (RINGS - 1);
    const rad = RIM_R * (1 - 0.42 * q ** 0.8) + 0.004;
    for (let i = 0; i < STRANDS; i++) {
      const a = ((i + (r % 2) * 0.5) / STRANDS) * Math.PI * 2;
      const k = (r * STRANDS + i) * 3;
      rest[k] = Math.cos(a) * rad;
      rest[k + 1] = -0.012 - NET * q;
      rest[k + 2] = Math.sin(a) * rad;
    }
  }
  pos.set(rest);
  const links: [number, number][] = [];
  for (let r = 0; r < RINGS - 1; r++)
    for (let i = 0; i < STRANDS; i++) {
      const a = r * STRANDS + i;
      const odd = r % 2;
      links.push([a, (r + 1) * STRANDS + i]);
      links.push([a, (r + 1) * STRANDS + ((i + (odd ? 1 : -1) + STRANDS) % STRANDS)]);
    }
  const cord = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0046, 0.0046, 1, 7), new THREE.MeshStandardMaterial({ color: '#f4f4f4', roughness: 0.75 }), links.length);
  cord.castShadow = true;
  cord.frustumCulled = false;
  cord.position.set(RIM.u, RIM.v, 0);
  group.add(cord);
  const A = new THREE.Vector3();
  const B = new THREE.Vector3();
  const D = new THREE.Vector3();
  const Q = new THREE.Quaternion();
  const U = new THREE.Vector3(0, 1, 0);
  const S = new THREE.Vector3();
  const M = new THREE.Matrix4();
  const draw = () => {
    links.forEach(([a, b], i) => {
      A.fromArray(pos, a * 3);
      B.fromArray(pos, b * 3);
      D.subVectors(B, A);
      const l = D.length();
      Q.setFromUnitVectors(U, D.divideScalar(l));
      M.compose(A.add(B).multiplyScalar(0.5), Q, S.set(1, l, 1));
      cord.setMatrixAt(i, M);
    });
    cord.instanceMatrix.needsUpdate = true;
  };
  draw();

  // The rim shakes on its own; everything else never moves again.
  fuse(rim);
  fuse(group);

  let awake = 0;
  let shake = 0;
  let shakeV = 0;
  return {
    group,
    get moving() {
      return awake > 0;
    },
    clock,
    lights: (k) => lamps.forEach((m, i) => (m.emissiveIntensity = i < k ? 6 : 0)),
    splash(amount) {
      awake = 2.4;
      for (let i = STRANDS; i < n; i++) {
        const q = Math.floor(i / STRANDS) / (RINGS - 1);
        vel[i * 3 + 1] -= amount * 0.32 * q;
      }
    },
    rattle(amount) {
      shakeV += amount * 0.35;
      awake = 2.4;
      for (let i = STRANDS; i < n; i++) {
        vel[i * 3] += amount * 0.1;
        vel[i * 3 + 1] += amount * 0.06;
      }
    },
    update(dt, ball) {
      if (ball) {
        const near = Math.abs(ball.x - RIM.u) < 0.4 && ball.y < RIM.v + 0.2 && ball.y > RIM.v - 0.8;
        if (near) awake = 2.2;
      }
      if (awake <= 0) return;
      awake -= dt;
      const steps = 3;
      const h = Math.min(0.033, dt) / steps;
      for (let s = 0; s < steps; s++) {
        for (let i = STRANDS; i < n; i++) {
          const k = i * 3;
          const q = Math.floor(i / STRANDS) / (RINGS - 1);
          const stiff = 420 - 250 * q;
          for (let c = 0; c < 3; c++) {
            vel[k + c] += (rest[k + c] - pos[k + c]) * stiff * h;
            vel[k + c] *= 1 - 7.5 * h;
            pos[k + c] += vel[k + c] * h;
          }
          if (ball) {
            // The ball pushes the cords out as it drops through.
            const dx = pos[k] + RIM.u - ball.x;
            const dy = pos[k + 1] + RIM.v - ball.y;
            const dz = pos[k + 2] - ball.z;
            const d = Math.hypot(dx, dy, dz);
            const R = BALL_R + 0.012;
            if (d < R && Math.hypot(ball.x - RIM.u, ball.z) < RIM_R) {
              const f = (R - d) / (d || 1);
              pos[k] += dx * f;
              pos[k + 1] += dy * f * 0.3;
              pos[k + 2] += dz * f;
              vel[k] += dx * f * 14;
              vel[k + 2] += dz * f * 14;
              vel[k + 1] -= 1.1 * q;
            }
          }
        }
      }
      shakeV += (-shake * 900 - shakeV * 9) * dt;
      shake += shakeV * dt;
      rim.rotation.z = -Math.max(-0.06, Math.min(0.06, shake));
      draw();
    },
  };
}

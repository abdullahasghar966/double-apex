import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BALL_R, BOARD_HIGH, BOARD_LOW, BOARD_U, RIM, RIM_R } from '../sim/shot.ts';
import { grainTexture, text, textWidth } from './paint.ts';
import { INK, RED, STAIN, WHITE } from './palette.ts';

export type Ball = { mesh: THREE.Mesh; shade: THREE.Mesh; /** Contact shade tightens as the ball nears the floor. */ ground: () => void; spinTo: (a: number) => void };

export function buildBall(): Ball {
  const m = new THREE.MeshPhysicalMaterial({ color: '#b8481a', roughness: 0.56, clearcoat: 0.18, clearcoatRoughness: 0.5 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uGrain = { value: grainTexture() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = normalize(position);');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vO; uniform sampler2D uGrain;
float seam(vec3 p){
  float d = min(abs(p.y), abs(p.z));
  float e = sqrt((p.y*p.y)/(0.93*0.93) + (p.z*p.z)/(0.60*0.60));
  float g = max(0.6, length(vec2(p.y/(0.93*0.93), p.z/(0.60*0.60)) / max(e, 0.001)));
  return min(d, abs(e - 1.0) / g);
}
vec4 pebble(vec3 p){
  vec3 w = pow(abs(p), vec3(6.0)); w /= w.x + w.y + w.z;
  return texture2D(uGrain, p.yz * 0.75) * w.x + texture2D(uGrain, p.xz * 0.75) * w.y + texture2D(uGrain, p.xy * 0.75) * w.z;
}
float gSeam; vec4 gPeb;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float d = seam(vO); float aa = fwidth(d);
gSeam = 1.0 - smoothstep(0.016 - aa, 0.016 + aa, d);
gPeb = pebble(vO);
diffuseColor.rgb *= 0.86 + 0.26 * gPeb.r;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.018, 0.014, 0.02), gSeam);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
vec3 bump = vec3(gPeb.b - 0.5, gPeb.a - 0.5, 0.0) * 0.5 * (1.0 - gSeam);
normal = normalize(normal - bump);`,
      );
  };
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 64, 48), m);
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
  const red = new THREE.MeshPhysicalMaterial({ color: RED, roughness: 0.35, clearcoat: 0.8 });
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

  // Rim and bracket.
  const rim = new THREE.Group();
  rim.position.set(BOARD_U, RIM.v, 0);
  group.add(rim);
  const t = new THREE.TorusGeometry(RIM_R + 0.009, 0.0095, 16, 72);
  t.rotateX(Math.PI / 2);
  add(t, red, RIM.u - BOARD_U, 0, 0, rim);
  add(new RoundedBoxGeometry(0.17, 0.02, 0.16, 3, 0.008), red, -0.08, -0.004, 0, rim);
  add(new RoundedBoxGeometry(0.03, 0.14, 0.2, 3, 0.01), red, -0.012, -0.05, 0, rim);

  // Boom and post. Long reach, because the track runs underneath it.
  const px = 8.7;
  const beam = (a: THREE.Vector3, b: THREE.Vector3, w: number, m: THREE.Material) => {
    const d = a.distanceTo(b);
    const o = add(new RoundedBoxGeometry(d, w, w, 3, w * 0.2), m, (a.x + b.x) / 2, (a.y + b.y) / 2, 0);
    o.rotation.z = Math.atan2(b.y - a.y, b.x - a.x);
  };
  beam(new THREE.Vector3(BOARD_U + 0.05, 3.55, 0), new THREE.Vector3(px, 3.3, 0), 0.16, blue);
  beam(new THREE.Vector3(BOARD_U + 0.05, 3.1, 0), new THREE.Vector3(px, 2.1, 0), 0.1, blue);
  add(new RoundedBoxGeometry(0.26, 3.5, 0.26, 4, 0.05), blue, px, 1.75, 0);
  add(new RoundedBoxGeometry(0.44, 1.9, 0.44, 5, 0.08), blue, px, 0.95, 0);
  add(new RoundedBoxGeometry(1.1, 0.1, 1.1, 3, 0.03), ink, px, 0.05, 0);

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
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 160;
  const cx = cv.getContext('2d')!;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.35), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
  face.rotation.y = -Math.PI / 2;
  face.position.set(-0.0125, 0.62, 0);
  top.add(face);
  let shown = '';
  const clock = (s: string) => {
    if (s === shown) return;
    shown = s;
    cx.setTransform(1, 0, 0, 1, 0, 0);
    cx.fillStyle = INK;
    cx.fillRect(0, 0, 256, 160);
    cx.fillStyle = RED;
    const w = textWidth(s, 'wide', -0.03);
    const k = Math.min(210 / w, 120);
    cx.setTransform(k, 0, 0, -k * 1.2, 128 - (w * k) / 2, 80 + k * 0.42);
    for (const sh of text(s, 'wide', -0.03)) {
      cx.beginPath();
      for (const pts of [sh.getPoints(10), ...sh.holes.map((h) => h.getPoints(10))]) {
        pts.forEach((p, i) => (i ? cx.lineTo(p.x, p.y) : cx.moveTo(p.x, p.y)));
        cx.closePath();
      }
      cx.fill('evenodd');
    }
    tex.needsUpdate = true;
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
  const cord = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0042, 0.0042, 1, 6), new THREE.MeshStandardMaterial({ color: '#f4f4f4', roughness: 0.75 }), links.length);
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

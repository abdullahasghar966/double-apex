import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { People, STAIRS, type Tier } from './people.ts';

/** The building: stands full of people, LED boards, and a ring of floodlights. */
export type Arena = { group: THREE.Group; people: People; rig: THREE.Group; update: (t: number, dt: number) => void; /** The building gets loud. */ cheer: (k: number) => void };

function ledTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 96;
  const x = c.getContext('2d')!;
  x.fillStyle = '#05060c';
  x.fillRect(0, 0, 2048, 96);
  const g = x.createLinearGradient(0, 0, 2048, 0);
  g.addColorStop(0, '#070a24');
  g.addColorStop(0.5, '#101a66');
  g.addColorStop(1, '#070a24');
  x.fillStyle = g;
  x.fillRect(0, 0, 2048, 96);
  x.fillStyle = '#d3180c';
  x.fillRect(0, 86, 2048, 6);
  for (let k = 0; k < 9; k++) {
    x.fillStyle = `rgba(255,255,255,${0.10 + 0.09 * k})`;
    const q = 820 + k * 44;
    x.beginPath();
    x.moveTo(q, 16);
    x.lineTo(q + 20, 16);
    x.lineTo(q + 44, 45);
    x.lineTo(q + 20, 74);
    x.lineTo(q, 74);
    x.lineTo(q + 24, 45);
    x.fill();
  }
  // The gaps between LEDs.
  x.fillStyle = 'rgba(0,0,0,0.42)';
  for (let y = 0; y < 96; y += 4) x.fillRect(0, y, 2048, 1);
  for (let y = 0; y < 2048; y += 4) x.fillRect(y, 0, 1, 96);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Rounded-rectangle ring, extruded between two profiles. */
function band(rx0: number, rz0: number, y0: number, rx1: number, rz1: number, y1: number, n = 160): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const turn: number[] = [];
  const idx: number[] = [];
  const e = 2 / 5;
  let run = 0;
  let px = 0;
  let pz = 0;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const X = Math.sign(c) * Math.abs(c) ** e;
    const Z = Math.sign(s) * Math.abs(s) ** e;
    if (i) run += Math.hypot(X * rx0 - px, Z * rz0 - pz);
    px = X * rx0;
    pz = Z * rz0;
    pos.push(X * rx0, y0, Z * rz0, X * rx1, y1, Z * rz1);
    uv.push(run, 0, run, Math.hypot(rx1 - rx0, y1 - y0));
    turn.push(run, run);
    if (i < n) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('turn', new THREE.Float32BufferAttribute(turn.map((d) => d / run), 1));
  g.setIndex(idx);
  return g;
}

/** Two bowls of seats behind a wall, and one row on the floor right behind the boards. */
const TIERS: Tier[] = [
  { rx: 20.35, rz: 12.6, y: 0.28, rows: 1, run: 1, rise: 0, seat: 0.6, full: 0.995, aisles: false, lit: 0.62 },
  { rx: 22.1, rz: 16.3, y: 1.62, rows: 17, run: 0.8, rise: 0.47, lit: 0.58 },
  { rx: 37.2, rz: 31.2, y: 13.3, rows: 17, run: 0.76, rise: 0.66, lit: 0.27 },
];

/** Concrete steps under a tier, with a pale nosing on the stairs. */
function terrace(t: Tier): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let r = 0; r < t.rows; r++) {
    const rx = t.rx + (r - 0.45) * t.run;
    const rz = t.rz + (r - 0.45) * t.run;
    const y = t.y + r * t.rise;
    parts.push(band(rx, rz, y - t.rise, rx, rz, y, 96), band(rx, rz, y, rx + t.run, rz + t.run, y, 96));
  }
  return mergeGeometries(parts)!;
}

export function buildArena(): Arena {
  const group = new THREE.Group();
  group.position.x = -5;
  const people = new People(TIERS);
  group.add(people.mesh);

  const steps = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: 'attribute float turn; varying float a; varying vec2 u; varying vec3 n; varying float h; void main(){ a = turn; u = uv; h = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying float a; varying vec2 u; varying float h;
void main(){
  float s = abs(fract(a * ${STAIRS}.0) - 0.5);
  float stair = 1.0 - smoothstep(0.075, 0.085, s);
  vec3 c = vec3(0.0055, 0.006, 0.011);
  c = mix(c, vec3(0.020, 0.020, 0.024), stair);
  // Lit nosings, so the stairs read as stairs and not as gaps.
  c += stair * vec3(0.085, 0.075, 0.055) * (1.0 - smoothstep(0.02, 0.06, u.y));
  gl_FragColor = vec4(c * exp(-max(h - 2.0, 0.0) * 0.06), 1.0);
}`,
  });
  for (const t of TIERS.slice(1)) group.add(new THREE.Mesh(terrace(t), steps));

  const dark = (side: THREE.Side) => new THREE.MeshBasicMaterial({ color: '#05060b', side });
  const wall = dark(THREE.DoubleSide);
  // The padded wall in front of the first row, with its rail, and the fascia of the upper bowl.
  const pads = new THREE.MeshBasicMaterial({ color: '#060a1c', side: THREE.BackSide });
  const steel = new THREE.MeshBasicMaterial({ color: '#23252e', side: THREE.BackSide });
  const L = TIERS[1];
  const U = TIERS[2];
  const back = (t: Tier) => [t.rx + t.rows * t.run, t.rz + t.rows * t.run, t.y + (t.rows - 1) * t.rise] as const;
  const [lx, lz, ly] = back(L);
  const [ux, uz, uy] = back(U);
  group.add(
    new THREE.Mesh(band(21.4, 15.6, 0, 21.4, 15.6, 2.35), pads),
    new THREE.Mesh(band(21.36, 15.56, 2.3, 21.36, 15.56, 2.4), steel),
    new THREE.Mesh(band(lx, lz, ly - 0.5, lx, lz, ly + 2.4), wall),
    new THREE.Mesh(band(lx, lz, ly + 2.4, U.rx - 0.7, U.rz - 0.7, U.y - 0.9), wall),
    new THREE.Mesh(band(U.rx - 0.7, U.rz - 0.7, U.y - 0.9, U.rx - 0.7, U.rz - 0.7, U.y + 0.75), pads),
    new THREE.Mesh(band(ux, uz, uy, ux, uz, uy + 3), wall),
    new THREE.Mesh(band(ux, uz, uy + 3, 1, 1, 31), wall),
  );

  // LED: courtside boards and the ribbon between the tiers.
  const tex = ledTexture();
  const led = (k: number, rep: number, speed: number) => {
    const t = tex.clone();
    t.needsUpdate = true;
    t.repeat.set(rep, 1);
    const m = new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(k, k, k), side: THREE.DoubleSide });
    anim.push((s) => (t.offset.x = (s * speed) % 1));
    return m;
  };
  const anim: ((s: number) => void)[] = [];
  const rib = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const ribbon = new THREE.Mesh(band(U.rx - 0.74, U.rz - 0.74, U.y - 0.62, U.rx - 0.74, U.rz - 0.74, U.y - 0.38), rib);
  group.add(ribbon);
  const face = led(0.85, 1 / 9.2, 0.012);
  face.side = THREE.BackSide;
  group.add(new THREE.Mesh(band(19.4, 11.6, 0.05, 19.4, 11.6, 0.92), face));
  group.add(new THREE.Mesh(band(19.37, 11.57, 0.92, 19.6, 11.8, 0.985), new THREE.MeshStandardMaterial({ color: '#15161c', roughness: 0.5, metalness: 0.6, side: THREE.BackSide })));

  // Floodlight rig. Hidden from cameras that fly above it.
  const rig = new THREE.Group();
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 8.8, 8.4), side: THREE.DoubleSide, fog: false });
  // Glare around each bank: soft cards that always face the lens, in one draw.
  const glare: number[] = [];
  const bars = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.5, 0.62), lamp, 44);
  const M = new THREE.Matrix4();
  const P = new THREE.Vector3();
  const Q = new THREE.Quaternion();
  const T = new THREE.Vector3(5, 0, 0);
  const Y = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    P.set(Math.sign(c) * Math.abs(c) ** 0.45 * 21, 17.6, Math.sign(s) * Math.abs(s) ** 0.45 * 15);
    M.lookAt(T, P, Y);
    Q.setFromRotationMatrix(M);
    M.compose(P, Q, new THREE.Vector3(1, 1, 1));
    bars.setMatrixAt(i, M);
    if (i % 2 === 0) glare.push(P.x, P.y, P.z);
  }
  const gg = new THREE.InstancedBufferGeometry();
  gg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  gg.setIndex([0, 1, 2, 0, 2, 3]);
  gg.setAttribute('at', new THREE.InstancedBufferAttribute(new Float32Array(glare), 3));
  const glow = new THREE.Mesh(
    gg,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: 'attribute vec3 at; varying vec2 p; void main(){ p = position.xy; vec4 q = modelViewMatrix * vec4(at, 1.0); q.xy += position.xy * 3.2; gl_Position = projectionMatrix * q; }',
      fragmentShader: 'varying vec2 p; void main(){ float r = length(p); float a = 0.5 * exp(-r * r * 26.0) + 0.10 * pow(max(0.0, 1.0 - r), 2.5); gl_FragColor = vec4(vec3(1.0, 0.97, 0.92) * a, 1.0); }',
    }),
  );
  glow.frustumCulled = false;
  const truss = new THREE.MeshBasicMaterial({ color: '#0c0d14' });
  rig.add(bars, glow, new THREE.Mesh(band(21.4, 15.4, 17.9, 21.4, 15.4, 18.7), truss));
  group.add(rig);

  return {
    group,
    rig,
    people,
    cheer(k) {
      people.loud.value = Math.max(people.loud.value, k);
    },
    update(t, dt) {
      people.update(t, dt);
      const l = people.loud.value;
      rib.color.setRGB(0.75 + 2.2 * l, 0.05 + 1.2 * l, 0.03 + 0.3 * l);
      anim.forEach((f) => f(t));
    },
  };
}

import * as THREE from 'three';
import { COLS, People, ROWS } from './people.ts';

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
    if (i < n) {
      const k = i * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export function buildArena(): Arena {
  const group = new THREE.Group();
  const time = { value: 0 };
  const loud = { value: 0 };
  group.position.x = -5;

  const people = new People();
  const crowdMat = (front: boolean) =>
    new THREE.ShaderMaterial({
      // The near side is only ever seen from behind, by a camera that is standing in it.
      side: front ? THREE.BackSide : THREE.DoubleSide,
      uniforms: { t: time, loud, map: { value: people.texture }, seated: people.seated },
      vertexShader: 'varying vec2 u; varying float d; void main(){ u = uv; vec4 m = modelViewMatrix * vec4(position,1.0); d = -m.z; gl_Position = projectionMatrix * m; }',
      fragmentShader: `varying vec2 u; varying float d; uniform float t; uniform float loud; uniform float seated; uniform sampler2D map;
float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
const float SEAT = 0.50; const float PITCH = ${front ? '1.4' : '0.92'}; const float TALL = ${front ? '1.28' : '2.2'}; const float WIDE = 0.64;
vec4 person(vec2 id, vec2 p, vec2 gx, vec2 gy){
  float a = h(id), b = h(id + 41.0), c = h(id + 87.0);
  if (b < 0.045) return vec4(0.0);
  p.x += (b - 0.5) * 0.05;
  p.y -= 0.012 * sin(t * (0.6 + a) + a * 40.0) + loud * 0.17 * abs(sin(t * (5.0 + 2.5 * a) + b * 6.3));
  vec2 f = vec2(p.x / WIDE + 0.5, p.y / TALL);
  if (f.x < 0.0 || f.x > 1.0 || f.y < 0.0 || f.y > 1.0) return vec4(0.0);
  if (c > 0.5) { f.x = 1.0 - f.x; gx.x = -gx.x; gy.x = -gy.x; }
  vec2 cell = vec2(floor(a * ${COLS}.0), floor(h(id + 143.0) * ${ROWS}.0));
  vec2 k = vec2(1.0 / (WIDE * ${COLS}.0), 1.0 / (TALL * ${ROWS}.0));
  // The lens is focused on the floor, so the stands are always a stop or so soft.
  vec4 s = textureGrad(map, (cell + f) / vec2(${COLS}.0, ${ROWS}.0), gx * k * ${front ? '1.15' : '1.45'}, gy * k * ${front ? '1.15' : '1.45'});
  s.a *= seated;
  s.rgb *= 0.72 + 0.5 * h(id + 5.0);
  return s;
}
void main(){
  vec2 gx = dFdx(u), gy = dFdy(u);
  float row = floor(u.y / PITCH);
  vec3 col = vec3(0.006, 0.0065, 0.012) * (0.5 + 0.9 * fract(u.y / PITCH));
  float A = 0.0;
  for (int i = ${front ? '0' : '2'}; i >= 0; i--) {
    float r = row - float(i);
    if (r < 0.0) continue;
    float sx = u.x / SEAT + 0.5 * mod(r, 2.0);
    float id = floor(sx);
    ${front ? '' : 'if (mod(id, 24.0) < 1.5) continue;'}
    vec4 s = person(vec2(id, r + ${front ? '300.0' : '0.0'}), vec2((fract(sx) - 0.5) * SEAT, u.y - r * PITCH), gx, gy);
    float occ = mix(0.34, 1.0, smoothstep(0.05, 0.62, (u.y - r * PITCH) / TALL));
    col = A < 0.01 ? s.rgb * occ * s.a + col * (1.0 - s.a) : mix(s.rgb * occ * s.a + col * (1.0 - s.a), col, A);
    A = A + s.a * (1.0 - A);
  }
  ${front ? 'if (A < 0.4) discard;' : ''}
  // Spill from the court fades up the bowl.
  float lit = ${front ? '0.62' : '0.50 * exp(-u.y * 0.085) + 0.06'};
  col *= lit * (1.0 + 0.55 * loud);
  // Clothes on television are never as bright as they are in the shop.
  col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, 0.78);
  ${front ? '' : `// A padded wall in front of the first row, with a steel rail along it.
  if (u.y < 1.12) { col = vec3(0.008, 0.010, 0.026) * (0.7 + 0.5 * smoothstep(0.0, 1.0, u.y)); col += vec3(0.10, 0.105, 0.12) * smoothstep(0.035, 0.0, abs(u.y - 1.07)); col += vec3(0.02) * smoothstep(0.012, 0.0, abs(fract(u.x / 2.4) - 0.5) * 2.4); }`}
  // Phones and cameras.
  vec2 id = floor(vec2(u.x / SEAT, u.y / PITCH)); float a = h(id + 3.0);
  vec2 f = fract(vec2(u.x / SEAT, u.y / PITCH)) - vec2(0.5, 0.45);
  float tick = floor(t * 1.3 + a * 60.0) + floor(t * 9.0 + a * 9.0) * step(0.02, loud);
  float flash = step(0.9985 - loud * 0.045, h(id + tick * 3.1));
  float phone = step(0.978, h(id + 13.0));
  float fw = fwidth(u.x) * 1.5;
  float spot = 1.0 - smoothstep(0.03, 0.09 + fw, length(f * vec2(1.0, 0.8)));
  ${front ? '' : 'spot *= step(1.2, u.y);'}
  col += spot * (phone * vec3(0.20, 0.26, 0.36) + flash * vec3(9.0, 9.4, 10.0));
  col = mix(col, vec3(0.010, 0.011, 0.020), smoothstep(26.0, 84.0, d) * 0.6);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
  const crowd = crowdMat(false);
  // The front row sits on the floor, right behind the boards.
  group.add(new THREE.Mesh(band(20.25, 12.5, 0.3, 20.25, 12.5, 1.58), crowdMat(true)));
  const wallIn = new THREE.MeshBasicMaterial({ color: '#07080f', side: THREE.BackSide });
  const lower = new THREE.Mesh(band(21, 15.2, 1.2, 35, 29, 9.6), crowd);
  const upper = new THREE.Mesh(band(35.5, 29.5, 12.4, 50, 44, 25), crowd);
  const wall = new THREE.MeshBasicMaterial({ color: '#07080f', side: THREE.DoubleSide });
  group.add(lower, upper, new THREE.Mesh(band(21, 15.2, 0, 21, 15.2, 1.2), wallIn), new THREE.Mesh(band(35, 29, 9.6, 35.5, 29.5, 12.4), wall));
  const roof = new THREE.Mesh(band(50, 44, 25, 1, 1, 30), wall);
  group.add(roof);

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
  const ribbon = new THREE.Mesh(band(34.6, 28.6, 10.6, 34.6, 28.6, 10.85), rib);
  group.add(ribbon);
  const face = led(0.85, 1 / 9.2, 0.012);
  face.side = THREE.BackSide;
  group.add(new THREE.Mesh(band(19.4, 11.6, 0.05, 19.4, 11.6, 0.92), face));
  group.add(new THREE.Mesh(band(19.37, 11.57, 0.92, 19.6, 11.8, 0.985), new THREE.MeshStandardMaterial({ color: '#15161c', roughness: 0.5, metalness: 0.6, side: THREE.BackSide })));

  // Floodlight rig. Hidden from cameras that fly above it.
  const rig = new THREE.Group();
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 8.8, 8.4), side: THREE.DoubleSide, fog: false });
  const glowC = document.createElement('canvas');
  glowC.width = glowC.height = 128;
  const gx = glowC.getContext('2d')!;
  const gr = gx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,250,238,0.95)');
  gr.addColorStop(0.12, 'rgba(255,246,230,0.42)');
  gr.addColorStop(0.4, 'rgba(190,205,255,0.10)');
  gr.addColorStop(1, 'rgba(150,170,255,0)');
  gx.fillStyle = gr;
  gx.fillRect(0, 0, 128, 128);
  const glow = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(glowC), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
  const steel = new THREE.MeshBasicMaterial({ color: '#0c0d14' });
  const bars = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.5, 0.62), lamp, 44);
  const M = new THREE.Matrix4();
  const P = new THREE.Vector3();
  const Q = new THREE.Quaternion();
  const T = new THREE.Vector3(5, 0, 0);
  const U = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    P.set(Math.sign(c) * Math.abs(c) ** 0.45 * 21, 17.6, Math.sign(s) * Math.abs(s) ** 0.45 * 15);
    M.lookAt(T, P, U);
    Q.setFromRotationMatrix(M);
    M.compose(P, Q, new THREE.Vector3(1, 1, 1));
    bars.setMatrixAt(i, M);
    if (i % 2 === 0) {
      const g = new THREE.Sprite(glow);
      g.position.copy(P);
      g.scale.setScalar(6.5);
      rig.add(g);
    }
  }
  rig.add(bars, new THREE.Mesh(band(21.4, 15.4, 17.9, 21.4, 15.4, 18.7), steel));
  group.add(rig);

  return {
    group,
    rig,
    people,
    cheer(k) {
      loud.value = Math.max(loud.value, k);
    },
    update(t, dt) {
      time.value = t;
      loud.value *= Math.exp(-dt * 0.75);
      if (loud.value < 0.01) loud.value = 0;
      rib.color.setRGB(0.75 + 2.2 * loud.value, 0.05 + 1.2 * loud.value, 0.03 + 0.3 * loud.value);
      anim.forEach((f) => f(t));
    },
  };
}

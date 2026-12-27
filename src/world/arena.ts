import * as THREE from 'three';

/** The building: stands full of people, LED boards, and a ring of floodlights. */
export type Arena = { group: THREE.Group; rig: THREE.Group; update: (t: number, dt: number) => void; /** The building gets loud. */ cheer: (k: number) => void };

function ledTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 96;
  const x = c.getContext('2d')!;
  x.fillStyle = '#05060c';
  x.fillRect(0, 0, 2048, 96);
  // A thin racing stripe, broken by braking chevrons.
  x.fillStyle = '#e0190c';
  x.fillRect(0, 84, 2048, 5);
  for (const p of [200, 1224]) {
    for (let k = 0; k < 6; k++) {
      x.fillStyle = k % 2 ? '#ffffff' : '#ff2a18';
      x.beginPath();
      const q = p + k * 30;
      x.moveTo(q, 24);
      x.lineTo(q + 14, 24);
      x.lineTo(q + 30, 48);
      x.lineTo(q + 14, 72);
      x.lineTo(q, 72);
      x.lineTo(q + 16, 48);
      x.fill();
    }
  }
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

  const crowd = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { t: time, loud },
    vertexShader: 'varying vec2 u; varying float d; void main(){ u = uv; vec4 m = modelViewMatrix * vec4(position,1.0); d = -m.z; gl_Position = projectionMatrix * m; }',
    fragmentShader: `varying vec2 u; varying float d; uniform float t; uniform float loud;
float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec2 cell = vec2(u.x / 0.56, u.y / 0.92);
  vec2 id = floor(cell);
  float a = h(id), b = h(id + 41.0), c = h(id + 87.0);
  // Aisles every sixteen seats.
  float aisle = step(mod(id.x, 17.0), 0.5);
  vec2 f = fract(cell) - vec2(0.5, 0.34);
  f.x += (b - 0.5) * 0.16; f.y += (c - 0.5) * 0.08 + 0.015 * sin(t * (1.0 + 2.0 * a) + a * 40.0) - loud * 0.2 * abs(sin(t * (5.0 + 2.5 * a) + b * 6.3));
  // Always a little out of focus: the eye belongs on the floor.
  float fw = clamp(fwidth(cell.x) * 1.4 + 0.13, 0.13, 0.6);
  float body = 1.0 - smoothstep(0.30 - fw, 0.30 + fw, length(f * vec2(1.0, 0.85) - vec2(0.0, -0.12)));
  float head = 1.0 - smoothstep(0.13 - fw * 0.6, 0.13 + fw * 0.6, length((f - vec2(0.0, 0.30)) * vec2(1.0, 0.9)));
  vec3 shirt = a < 0.30 ? vec3(0.42, 0.05, 0.04) : a < 0.52 ? vec3(0.05, 0.09, 0.36) : a < 0.74 ? vec3(0.30, 0.30, 0.33) : a < 0.88 ? vec3(0.05, 0.05, 0.07) : vec3(0.36, 0.25, 0.09);
  vec3 skin = mix(vec3(0.10, 0.055, 0.035), vec3(0.42, 0.26, 0.19), c);
  float seat = step(0.1, b) * (1.0 - aisle);
  vec3 col = vec3(0.010, 0.011, 0.02) * (0.6 + 0.6 * fract(cell.y));
  col = mix(col, shirt * (0.55 + 0.45 * b), body * seat);
  col = mix(col, skin, head * seat);
  col += aisle * vec3(0.03, 0.028, 0.022) * step(0.8, fract(cell.y));
  // Light falls off up the bowl.
  col *= (0.26 + 0.14 * loud) * exp(-u.y * 0.075);
  // Phones and cameras.
  float tick = floor(t * (1.7 + 0.0 * loud) + a * 60.0) + floor(t * 9.0 + a * 9.0) * step(0.02, loud);
  float flash = step(0.9975 - loud * 0.05, h(id + tick * 3.1)) * seat;
  float phone = step(0.965, h(id + 13.0)) * seat;
  float spot = 1.0 - smoothstep(0.02, 0.10 + fw * 0.5, length(f - vec2(0.05, 0.08)));
  col += spot * (phone * vec3(0.16, 0.2, 0.28) + flash * vec3(2.6, 2.7, 3.0));
  col = mix(col, vec3(0.012, 0.013, 0.024), smoothstep(24.0, 78.0, d) * 0.72);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const lower = new THREE.Mesh(band(21, 15.2, 1.2, 35, 29, 9.6), crowd);
  const upper = new THREE.Mesh(band(35.5, 29.5, 12.4, 50, 44, 25), crowd);
  const wall = new THREE.MeshBasicMaterial({ color: '#07080f', side: THREE.DoubleSide });
  group.add(lower, upper, new THREE.Mesh(band(21, 15.2, 0, 21, 15.2, 1.2), wall), new THREE.Mesh(band(35, 29, 9.6, 35.5, 29.5, 12.4), wall));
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
  const board = (x: number, z: number, w: number, ry: number) => {
    const g = new THREE.PlaneGeometry(w, 0.86);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * w);
    const m = new THREE.Mesh(g, led(0.62, 1 / 18.4, 0.02));
    m.position.set(x, 0.47, z);
    m.rotation.y = ry;
    const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.94, 0.12), wall);
    back.position.set(x - Math.sin(ry) * 0.07, 0.47, z - Math.cos(ry) * 0.07);
    back.rotation.y = ry;
    group.add(m, back);
  };
  board(1, -11.6, 34, 0);
  board(19.4, 0, 20, -Math.PI / 2);
  board(-19.4, 0, 20, Math.PI / 2);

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

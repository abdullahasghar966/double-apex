import * as THREE from 'three';

/** The crowd sheet: twelve across, six down. Sculpted and lit by scripts/crowd.ts. */
const COLS = 12;
const ROWS = 6;
/** One portrait covers this much of the world, in metres. */
const WIDE = 0.64;
const TALL = 1.28;

/** A rounded-rectangle ring, walked at even steps. `t` is 0–1 of the way round. */
export function walk(rx: number, rz: number, step: number, visit: (x: number, z: number, t: number, i: number) => void): void {
  const N = 720;
  const e = 2 / 5;
  const pts: [number, number, number][] = [];
  let run = 0;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const x = Math.sign(c) * Math.abs(c) ** e * rx;
    const z = Math.sign(s) * Math.abs(s) ** e * rz;
    if (i) run += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
    pts.push([x, z, run]);
  }
  const n = Math.floor(run / step);
  let k = 1;
  for (let i = 0; i < n; i++) {
    const d = (i + 0.5) * (run / n);
    while (pts[k][2] < d) k++;
    const f = (d - pts[k - 1][2]) / (pts[k][2] - pts[k - 1][2]);
    visit(pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f, d / run, i);
  }
}

/** Stairs every so often, radial, a little over a metre wide. */
export const STAIRS = 26;
export const inAisle = (t: number, around: number) => Math.abs((((t * STAIRS) % 1) + 1) % 1 - 0.5) * (around / STAIRS) < 0.62;

export type Tier = { rx: number; rz: number; y: number; rows: number; run: number; rise: number; seat?: number; full?: number; aisles?: boolean; lit: number };

/**
 * Everyone in the building. Each spectator is their own upright card that turns to
 * face the camera, so they sit up straight from every angle, and the whole crowd
 * is a single draw.
 */
export class People {
  readonly mesh: THREE.Mesh;
  readonly texture: THREE.Texture;
  readonly seated = { value: 0 };
  readonly ready: Promise<void>;
  readonly time = { value: 0 };
  readonly loud = { value: 0 };
  private here = false;

  constructor(tiers: Tier[]) {
    let arrived = () => {};
    // Resolves even if the picture fails: an empty stand is no reason to hold the door.
    this.ready = new Promise((ok) => (arrived = ok));
    this.texture = new THREE.TextureLoader().load(
      '/crowd.webp',
      () => {
        this.here = true;
        arrived();
      },
      undefined,
      () => arrived(),
    );
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 2;

    let seed = 77;
    const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const at: number[] = [];
    const who: number[] = [];
    const recent: number[] = [];
    for (const t of tiers)
      for (let row = 0; row < t.rows; row++) {
        const rx = t.rx + row * t.run;
        const rz = t.rz + row * t.run;
        const around = 6.9 * (rx + rz) * 0.5;
        walk(rx, rz, t.seat ?? 0.52, (x, z, k) => {
          if (t.aisles !== false && inAisle(k, around)) return;
          if (r() > (t.full ?? 0.97)) return;
          // Never the same face twice within a dozen seats.
          let p = 0;
          do p = Math.floor(r() * COLS * ROWS);
          while (recent.includes(p));
          recent.push(p);
          if (recent.length > 14) recent.shift();
          const light = t.lit * (0.62 + 0.55 * r()) * Math.exp(-row * 0.045);
          at.push(x + (r() - 0.5) * 0.07, t.y + row * t.rise - 0.02 * r(), z + (r() - 0.5) * 0.07, light);
          who.push(p, r(), 0.93 + r() * 0.14, r());
        });
      }

    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('seat', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
    g.setAttribute('who', new THREE.InstancedBufferAttribute(new Float32Array(who), 4));
    g.instanceCount = at.length / 4;
    const m = new THREE.ShaderMaterial({
      uniforms: { map: { value: this.texture }, t: this.time, loud: this.loud, seated: this.seated },
      vertexShader: `attribute vec4 seat, who; uniform float t, loud; varying vec2 v; varying vec2 f; varying vec4 w; varying float lit; varying float far;
void main(){
  vec3 c = (modelMatrix * vec4(seat.xyz, 1.0)).xyz;
  // Turn about the vertical only: people do not lie back to look at a camera above them.
  vec2 d = cameraPosition.xz - c.xz; d /= max(length(d), 0.001);
  vec3 right = vec3(d.y, 0.0, -d.x);
  float up = loud * 0.17 * abs(sin(t * (5.0 + 2.5 * who.y) + who.w * 6.3)) + 0.006 * sin(t * (0.7 + who.y) + who.w * 40.0);
  vec3 p = c + right * position.x * ${WIDE} * who.z + vec3(0.0, position.y * ${TALL} * who.z + up, 0.0);
  vec4 q = viewMatrix * vec4(p, 1.0);
  far = -q.z; lit = seat.w; w = who;
  f = vec2(position.x + 0.5, position.y);
  vec2 cell = vec2(mod(who.x, ${COLS}.0), floor(who.x / ${COLS}.0));
  v = (cell + vec2(who.w > 0.5 ? f.x : 1.0 - f.x, f.y)) / vec2(${COLS}.0, ${ROWS}.0);
  gl_Position = projectionMatrix * q;
  // Cameras stand among the near seats. Nobody is drawn from behind.
  if (dot(d, normalize(-seat.xz)) < 0.05) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`,
      fragmentShader: `uniform sampler2D map; uniform float t, loud, seated; varying vec2 v; varying vec2 f; varying vec4 w; varying float lit; varying float far;
void main(){
  vec4 s = texture2D(map, v, 0.35);
  if (s.a * seated < 0.5) discard;
  vec3 c = s.rgb;
  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 0.8);
  // Shoulders and heads catch the light from the floor. Laps are behind the row in front.
  c *= lit * mix(0.35, 1.0, smoothstep(0.18, 0.66, f.y)) * (1.0 + 0.55 * loud);
  // Phones and cameras.
  float phone = step(0.965, w.y);
  float tick = fract(sin(floor(t * 1.3 + w.y * 60.0) * 12.99 + w.w * 78.2) * 43758.5) + loud * 0.035;
  float spot = 1.0 - smoothstep(0.02, 0.055, length((f - vec2(0.5, 0.6)) * vec2(0.5, 1.0)));
  c += spot * (phone * vec3(0.22, 0.28, 0.38) + step(0.9992, tick) * vec3(8.0, 8.4, 9.0));
  c = mix(c, vec3(0.010, 0.011, 0.020), smoothstep(26.0, 84.0, far) * 0.55);
  gl_FragColor = vec4(c, 1.0);
}`,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
  }

  /** Fades the stands in once the picture has arrived. */
  update(t: number, dt: number): void {
    this.time.value = t;
    if (this.here) this.seated.value = Math.min(1, this.seated.value + dt * 1.6);
    this.loud.value *= Math.exp(-dt * 0.75);
    if (this.loud.value < 0.01) this.loud.value = 0;
  }
}

import * as THREE from 'three';
import type { Line } from '../sim/line.ts';
import { heading, sample } from '../sim/line.ts';
import glyphs from './glyphs.json';
import { TAR } from './palette.ts';

/**
 * Painted asphalt. Every marking is real geometry, so edges stay sharp at any
 * distance, and all of them share one shader: stones poke through the paint,
 * and the paint wears off the high ones first.
 */

function aggregate(size = 512, cells = 46): THREE.DataTexture {
  const h = new Float32Array(size * size);
  const tone = new Float32Array(size * size);
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const px: number[] = [];
  const py: number[] = [];
  const pr: number[] = [];
  const pt: number[] = [];
  for (let i = 0; i < cells * cells; i++) {
    px.push(rnd());
    py.push(rnd());
    pr.push(0.55 + rnd() * 0.65);
    pt.push(rnd());
  }
  const k = cells / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = x * k;
      const gy = y * k;
      const cx = Math.floor(gx);
      const cy = Math.floor(gy);
      let best = 9;
      let id = 0;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const c = ((cy + j + cells) % cells) * cells + ((cx + i + cells) % cells);
          const dx = cx + i + px[c] - gx;
          const dy = cy + j + py[c] - gy;
          const d = Math.sqrt(dx * dx + dy * dy) / pr[c];
          if (d < best) {
            best = d;
            id = c;
          }
        }
      h[y * size + x] = Math.max(0, 1 - best * best * 1.25) * (0.5 + 0.5 * pt[id]);
      tone[y * size + x] = pt[id];
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const r = h[y * size + ((x + 1) % size)] - h[y * size + ((x - 1 + size) % size)];
      const u = h[((y + 1) % size) * size + x] - h[((y - 1 + size) % size) * size + x];
      data[i * 4] = h[i] * 255;
      data[i * 4 + 1] = tone[i] * 255;
      data[i * 4 + 2] = 128 + Math.max(-1, Math.min(1, r)) * 127;
      data[i * 4 + 3] = 128 + Math.max(-1, Math.min(1, u)) * 127;
    }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

let grain: THREE.DataTexture | null = null;
export const grainTexture = () => (grain ??= aggregate());

export type PaintOptions = {
  color: string;
  layer: number;
  /** wood = lacquered maple, stain = colour soaked into it, coat = opaque court paint, tar = asphalt, mark = road paint. */
  kind: 'wood' | 'stain' | 'coat' | 'tar' | 'mark';
  /** A thin line: geometry carries `aOut`, and the line is never drawn under a pixel wide, only fainter. */
  thin?: boolean;
  /** Marks its pixels so lines painted under it stay under it. */
  covers?: boolean;
  wear?: number;
  /** Multiply by the `aTint` vertex attribute (rubber on the racing line). */
  tint?: boolean;
  /** Direction the paint is laid down in, for the reveal. */
  sweep?: THREE.Vector2;
};

export type Paint = THREE.MeshStandardMaterial & { reveal: { value: number } };

/** Set once by the stage, before the first compile. */
export const mirrorUniforms: Record<string, { value: unknown }> = {};

/** Size of the picture in pixels, for lines. */
export const resolution = { value: new THREE.Vector2(1, 1) };

export function paint(o: PaintOptions): Paint {
  const rough = o.kind === 'tar' || o.kind === 'mark';
  const boards = o.kind === 'wood' || o.kind === 'stain';
  const m = new THREE.MeshStandardMaterial({ color: o.color, roughness: rough ? 0.88 : 0.34, metalness: 0 }) as Paint;
  m.depthTest = false;
  m.depthWrite = false;
  // Floor layers are drawn top first. The stencil keeps lower ones from shading pixels nobody will see.
  m.stencilWrite = true;
  m.stencilRef = 1;
  m.stencilFunc = THREE.GreaterStencilFunc;
  m.stencilZPass = THREE.ReplaceStencilOp;
  if (o.covers) {
    // Passes on untouched pixels only (bit 0 clear), and leaves a 2 behind.
    m.stencilRef = 2;
    m.stencilFunc = THREE.EqualStencilFunc;
    m.stencilFuncMask = 1;
  }
  if (o.thin) {
    // Blended, but kept among the opaque things so it stays under the car.
    m.blending = THREE.CustomBlending;
    m.stencilRef = 2;
    m.stencilFunc = THREE.NotEqualStencilFunc;
    m.stencilZPass = THREE.KeepStencilOp;
  }
  m.envMapIntensity = rough ? 0.45 : 0.12;
  m.reveal = { value: 1e4 };
  const sweep = o.sweep ?? new THREE.Vector2(1, 0);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, mirrorUniforms);
    s.uniforms.uGrain = { value: grainTexture() };
    s.uniforms.uWear = { value: o.wear ?? 0.25 };
    s.uniforms.uTar = { value: new THREE.Color(TAR) };
    s.uniforms.uReveal = m.reveal;
    s.uniforms.uSweep = { value: sweep };
    if (o.thin) s.uniforms.uRes = resolution;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vGround;${o.tint ? '\nattribute float aTint; varying float vTint;' : ''}${o.thin ? '\nattribute vec3 aOut; varying float vThin; uniform vec2 uRes;' : ''}`)
      .replace(
        '#include <begin_vertex>',
        o.thin
          ? `#include <begin_vertex>
{
  float half0 = length(aOut); vec3 dir = aOut / max(half0, 1e-6);
  vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.0), b = projectionMatrix * modelViewMatrix * vec4(position + dir * 0.01, 1.0);
  // Width is what the camera sees across the line, not along it.
  vec4 c = projectionMatrix * modelViewMatrix * vec4(position + vec3(-dir.z, 0.0, dir.x) * 0.02, 1.0);
  vec2 across = (b.xy / b.w - a.xy / a.w) * uRes, along = normalize((c.xy / c.w - a.xy / a.w) * uRes + 1e-9);
  float ppm = abs(across.x * along.y - across.y * along.x) * 0.5 / 0.01;
  float half1 = max(half0, 0.7 / max(ppm, 0.05));
  transformed += dir * min(half1 - half0, 1.2);
  vThin = a.w > 0.05 ? half0 / half1 : 1.0;
}`
          : '#include <begin_vertex>',
      )
      .replace('#include <project_vertex>', `#include <project_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;${o.tint ? '\nvTint = aTint;' : ''}`);
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vGround;
${o.tint ? 'varying float vTint;' : ''}${o.thin ? 'varying float vThin;' : ''}
uniform sampler2D uGrain; uniform float uWear; uniform vec3 uTar; uniform float uReveal; uniform vec2 uSweep;
uniform sampler2D uMirror; uniform mat4 uMirrorM; uniform float uMirrorK;
vec4 gGrain; float gBare; float gBoard; float gGap;
float h11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
${rough || o.sweep ? `gGrain = texture2D(uGrain, vGround * 3.7);
float blotch = texture2D(uGrain, vGround * 0.031 + 0.3).g * 0.5 + texture2D(uGrain, vGround.yx * 0.083).r * 0.5;
float streak = texture2D(uGrain, vGround * vec2(0.21, 0.013) + 0.7).r;
float along = dot(vGround, uSweep) + (gGrain.r - 0.5) * 0.25 + (streak - 0.4) * 0.9;
if (along > uReveal) discard;` : ''}
gBoard = 0.5; gGap = 0.0; gBare = 0.0;
${
  rough
    ? ''
    : `// Maple strips, 57 mm wide, random lengths, laid along the court.
float row = floor(vGround.y / 0.057);
float len = 0.9 + 1.5 * h11(row);
float col = floor(vGround.x / len + h11(row + 9.0) * 7.0);
gBoard = h21(vec2(row, col));
vec2 e = vec2(fract(vGround.x / len + h11(row + 9.0) * 7.0) * len, fract(vGround.y / 0.057) * 0.057);
vec2 fw = fwidth(vGround) + 1e-5;
float gy = 1.0 - smoothstep(0.0005, 0.0005 + fw.y * 1.2, min(e.y, 0.057 - e.y));
float gx = 1.0 - smoothstep(0.0004, 0.0004 + fw.x * 1.2, min(e.x, len - e.x));
gGap = max(gy * clamp(0.0022 / fw.y, 0.0, 1.0), gx * clamp(0.0022 / fw.x, 0.0, 1.0));
vec2 gp = vec2(vGround.x * 0.9 + gBoard * 31.0, vGround.y * 26.0 + gBoard * 17.0);
float fig = texture2D(uGrain, gp * vec2(0.45, 0.16)).r * 0.6 + texture2D(uGrain, gp * vec2(1.7, 0.6)).r * 0.4;`
}
${
  boards
    ? `diffuseColor.rgb *= mix(0.84, 1.12, gBoard) * mix(0.78, 1.14, fig);
diffuseColor.rgb *= mix(vec3(1.0), vec3(1.05, 0.95, 0.86), h11(gBoard * 91.0));
diffuseColor.rgb *= 1.0 - 0.5 * gGap;`
    : o.kind === 'coat'
      ? `diffuseColor.rgb *= mix(0.94, 1.05, gBoard) * mix(0.95, 1.03, fig) * (1.0 - 0.28 * gGap);`
      : o.kind === 'tar'
        ? `gBare = 1.0;
float stone = gGrain.g * gGrain.r;
diffuseColor.rgb *= 0.55 + 0.95 * stone + 0.25 * blotch;
diffuseColor.rgb += vec3(0.10, 0.10, 0.095) * smoothstep(0.62, 0.95, stone);`
        : `float film = gGrain.r * 0.66 + blotch * 0.5 + streak * 0.12;
gBare = smoothstep(1.02 - uWear * 0.62, 1.1 - uWear * 0.62, film);
diffuseColor.rgb *= 0.80 + 0.2 * gGrain.g * gGrain.r + 0.12 * blotch;
diffuseColor.rgb = mix(diffuseColor.rgb, uTar * (0.8 + 0.5 * gGrain.g), gBare * 0.85);`
}
${o.tint ? 'diffuseColor.rgb *= vTint;' : ''}${o.thin ? 'diffuseColor.a = clamp(vThin, 0.0, 1.0);' : ''}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
${rough ? '' : 'roughnessFactor = 0.26 + 0.07 * gBoard;'}
${o.tint ? 'roughnessFactor = mix(0.62, roughnessFactor, smoothstep(0.6, 1.0, vTint));' : ''}`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
${
  rough
    ? `vec2 slope = (gGrain.ba - 0.5) * 2.0;
vec3 bumped = normalize(vec3(-slope.x, 1.0 / ${o.kind === 'tar' ? '1.7' : '1.0'}, -slope.y));`
    : `vec3 bumped = normalize(vec3((gBoard - 0.5) * 0.006, 1.0, (h11(gBoard * 57.0) - 0.5) * 0.012));`
}
normal = normalize(mat3(viewMatrix) * bumped);`,
      )
      .replace(
        '#include <opaque_fragment>',
        `${
          rough
            ? ''
            : `outgoingLight -= reflectedLight.directSpecular * 0.8;
if (uMirrorK > 0.01) {
  vec3 wp = vec3(vGround.x, 0.0, vGround.y);
  vec4 mc = uMirrorM * vec4(wp, 1.0);
  vec2 mu = mc.xy / mc.w + vec2(gBoard - 0.5, h11(gBoard * 57.0) - 0.5) * vec2(0.0012, 0.0022);
  // Lacquer has a brushed grain: light smears towards the viewer, less where it was buffed.
  float buff = 0.65 + 0.9 * texture2D(uGrain, vGround * vec2(0.11, 0.19)).g;
  vec3 vd = normalize(cameraPosition - wp);
  float fr = 0.05 + 0.95 * pow(1.0 - clamp(vd.y, 0.0, 1.0), 4.0);
  vec2 st = vec2(0.0, 0.0052) * buff;
  vec3 r = textureLod(uMirror, mu, 0.6).rgb * 0.34 + (textureLod(uMirror, mu + st, 1.2).rgb + textureLod(uMirror, mu - st, 1.2).rgb) * 0.18 + (textureLod(uMirror, mu + st * 3.0, 2.4).rgb + textureLod(uMirror, mu - st * 3.0, 2.4).rgb) * 0.15;
  outgoingLight += r * fr * uMirrorK * (1.0 - 0.5 * gGap);
}`
        }
#include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => `paint-${o.kind}-${o.tint ? 1 : 0}-${o.sweep ? 1 : 0}-${o.thin ? 1 : 0}`;
  return m;
}

/** Tells a thin geometry which way is out. `f` maps a ground point to the outward half-width vector. */
export function outward(g: THREE.BufferGeometry, f: (x: number, z: number, i: number) => [number, number]): THREE.BufferGeometry {
  const p = g.attributes.position;
  const a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const [x, z] = f(p.getX(i), p.getZ(i), i);
    a[i * 3] = x;
    a[i * 3 + 2] = z;
  }
  g.setAttribute('aOut', new THREE.BufferAttribute(a, 3));
  return g;
}

/** Lays a flat geometry (authored in x, z) on the ground at a layer. */
export function lay(geo: THREE.BufferGeometry, mat: THREE.Material, layer: number): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = -1000 - layer;
  m.receiveShadow = true;
  m.frustumCulled = false;
  return m;
}

/** Turns XY shapes into ground geometry. Shape y becomes −z (up the page). */
export function flat(shape: THREE.Shape | THREE.Shape[], segments = 48): THREE.BufferGeometry {
  const g = new THREE.ShapeGeometry(shape, segments);
  g.rotateX(-Math.PI / 2);
  return g;
}

export function rect(x0: number, z0: number, x1: number, z1: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(Math.abs(x1 - x0), Math.abs(z1 - z0));
  g.rotateX(-Math.PI / 2);
  g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  return g;
}

/** Arc or ring drawn on the ground. Angles in radians, measured towards −z. */
export function ring(cx: number, cz: number, r0: number, r1: number, a0 = 0, a1 = Math.PI * 2): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(r0, r1, 96, 1, a0, a1 - a0);
  g.rotateX(-Math.PI / 2);
  g.translate(cx, 0, cz);
  return g;
}

/** Ribbon that follows a line between two offsets. Tint is sampled per vertex. */
export function ribbon(
  line: Line,
  o0: number,
  o1: number,
  opt: { from?: number; to?: number; cols?: number; tint?: (s: number, o: number) => number; step?: number } = {},
): THREE.BufferGeometry {
  const from = opt.from ?? 0;
  const to = opt.to ?? line.len;
  const cols = opt.cols ?? 1;
  const rows = Math.max(1, Math.ceil((to - from) / (opt.step ?? 0.06)));
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const tint: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const s = from + ((to - from) * i) / rows;
    const p = sample(line, s);
    const h = heading(line, s);
    for (let c = 0; c <= cols; c++) {
      const o = o0 + ((o1 - o0) * c) / cols;
      pos.push(p.u - Math.sin(h) * o, 0, -(p.v + Math.cos(h) * o));
      nor.push(0, 1, 0);
      uv.push(s, o);
      tint.push(opt.tint ? opt.tint(s, o) : 1);
    }
  }
  const w = cols + 1;
  for (let i = 0; i < rows; i++)
    for (let c = 0; c < cols; c++) {
      const a = i * w + c;
      idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 1));
  // Face up whichever side the offsets were given in.
  if (o1 < o0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  g.setIndex(idx);
  return g;
}

type Glyph = { w: number; o: (string | number)[][] };
type Cut = Record<string, Glyph>;

export function textWidth(text: string, cut: 'wide' | 'slim' = 'wide', track = 0): number {
  const f = glyphs[cut] as unknown as Cut;
  return [...text].reduce((w, c) => w + f[c].w + track, -track);
}

/** Outlines as shapes, 1 em tall, baseline at y = 0. */
export function text(str: string, cut: 'wide' | 'slim' = 'wide', track = 0, sx = 1, sy = 1): THREE.Shape[] {
  const f = glyphs[cut] as unknown as Cut;
  const out: THREE.Shape[] = [];
  let x = 0;
  for (const ch of str) {
    const g = f[ch];
    const path = new THREE.ShapePath();
    for (const op of g.o) {
      const n = op.slice(1) as number[];
      const X = (i: number) => (n[i] + x) * sx;
      const Y = (i: number) => n[i + 1] * sy;
      if (op[0] === 'M') path.moveTo(X(0), Y(0));
      else if (op[0] === 'L') path.lineTo(X(0), Y(0));
      else if (op[0] === 'Q') path.quadraticCurveTo(X(0), Y(0), X(2), Y(2));
      else if (op[0] === 'C') path.bezierCurveTo(X(0), Y(0), X(2), Y(2), X(4), Y(4));
    }
    out.push(...path.toShapes());
    x += g.w + track;
  }
  return out;
}

import * as THREE from 'three';

/**
 * The camera. The scene is rendered in linear light, bright things bleed a
 * little through the glass, and the picture is graded and given fine grain.
 */
export class Lens {
  readonly rt: THREE.WebGLRenderTarget;
  /**
   * Share of the full resolution in use. The buffers never change size, only the
   * corner of them that is drawn into, so this can move every frame for free.
   */
  scale = 1;
  private levels: THREE.WebGLRenderTarget[] = [];
  private quad: THREE.Mesh;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private downM: THREE.ShaderMaterial;
  private upM: THREE.ShaderMaterial;
  private out: THREE.ShaderMaterial;
  private aaM: THREE.ShaderMaterial;
  /** The graded picture, before edges are smoothed. Alpha carries luma. */
  private ldr = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });

  constructor() {
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat, samples: 0, stencilBuffer: true });
    for (let i = 0; i < 4; i++) this.levels.push(new THREE.WebGLRenderTarget(4, 4, { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat, depthBuffer: false }));
    const vs = 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    const base = { vertexShader: vs, depthTest: false, depthWrite: false, toneMapped: false };
    this.downM = new THREE.ShaderMaterial({
      ...base,
      uniforms: { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 }, k: { value: new THREE.Vector2(1, 1) } },
      fragmentShader: `varying vec2 v; uniform sampler2D t; uniform vec2 px, k; uniform float first;
vec3 s(vec2 o){ vec3 c = clamp(texture2D(t, min(v * k + o * px, k - px)).rgb, vec3(0.0), vec3(24.0)); if (!(c.r + c.g + c.b < 80.0)) c = vec3(0.0); if (first > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(0.75, 2.2, l) / (1.0 + l * 0.05); } return c; }
void main(){ gl_FragColor = vec4((s(vec2(0.0)) * 4.0 + s(vec2(-1.0, -1.0)) + s(vec2(1.0, -1.0)) + s(vec2(-1.0, 1.0)) + s(vec2(1.0, 1.0))) / 8.0, 1.0); }`,
    });
    this.upM = new THREE.ShaderMaterial({
      ...base,
      blending: THREE.AdditiveBlending,
      transparent: true,
      uniforms: { t: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } },
      fragmentShader: `varying vec2 v; uniform sampler2D t; uniform vec2 px; uniform float k;
void main(){ vec3 c = vec3(0.0); for (int i = 0; i < 8; i++) { float a = float(i) * 0.7854; c += texture2D(t, v + vec2(cos(a), sin(a)) * px * 1.3).rgb; } gl_FragColor = vec4(c / 8.0 * k, 1.0); }`,
    });
    this.out = new THREE.ShaderMaterial({
      ...base,
      toneMapped: false,
      uniforms: { t: { value: null }, b: { value: null }, k: { value: new THREE.Vector2(1, 1) }, toneMappingExposure: { value: 1.02 }, box: { value: new THREE.Vector4(0, 0, 0, 0) } },
      fragmentShader: `varying vec2 v; uniform sampler2D t, b; uniform vec4 box; uniform vec2 k;
#include <tonemapping_pars_fragment>
void main(){
  vec2 d = v - 0.5;
  bool inset = v.x > box.x && v.x < box.z && v.y > box.y && v.y < box.w;
  vec2 ca = inset ? vec2(0.0) : d * dot(d, d) * 0.0016;
  vec2 lim = k - 0.0008;
  vec3 c = vec3(texture2D(t, min((v + ca) * k, lim)).r, texture2D(t, min(v * k, lim)).g, texture2D(t, min((v - ca) * k, lim)).b);
  c += texture2D(b, v).rgb * (inset ? 0.0 : 0.075);
  if (!inset) c *= 1.0 - 0.42 * smoothstep(0.28, 0.95, length(d * vec2(1.0, 0.86)) * 1.25);
  // Cool the shadows, keep the mids honest.
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c * vec3(0.93, 0.98, 1.10), c, smoothstep(0.0, 0.22, l));
  c = mix(vec3(l), c, 1.06);
  gl_FragColor = vec4(c, 1.0);
  gl_FragColor.rgb = sRGBTransferOETF(vec4(ACESFilmicToneMapping(gl_FragColor.rgb), 1.0)).rgb;
  gl_FragColor.a = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
}`,
    });
    // Edge smoothing after Timothy Lottes' FXAA, console-quality variant with a wider search,
    // then the grain, so the grain itself stays crisp.
    this.aaM = new THREE.ShaderMaterial({
      ...base,
      vertexShader: vs.replaceAll('varying vec2 v;', 'varying vec2 v0;').replace('v = uv', 'v0 = uv'),
      uniforms: { t: { value: null }, px: { value: new THREE.Vector2() }, seed: { value: 0 }, on: { value: 1 }, k: { value: new THREE.Vector2(1, 1) } },
      fragmentShader: `varying vec2 v0; uniform sampler2D t; uniform vec2 px, k; uniform float seed, on;
float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec2 v = min(v0 * k, k - px * 0.5);
  vec4 m = texture2D(t, v); vec3 c = m.rgb;
  if (on > 0.5) {
    float n = texture2D(t, v + vec2(0.0, px.y)).a, s = texture2D(t, v - vec2(0.0, px.y)).a, e = texture2D(t, v + vec2(px.x, 0.0)).a, w = texture2D(t, v - vec2(px.x, 0.0)).a;
    float hi = max(m.a, max(max(n, s), max(e, w))), lo = min(m.a, min(min(n, s), min(e, w))), range = hi - lo;
    if (range > max(0.035, hi * 0.11)) {
      float nw = texture2D(t, v + vec2(-px.x, px.y)).a, ne = texture2D(t, v + px).a, sw = texture2D(t, v - px).a, se = texture2D(t, v + vec2(px.x, -px.y)).a;
      float eh = abs(nw + sw - 2.0 * w) + 2.0 * abs(n + s - 2.0 * m.a) + abs(ne + se - 2.0 * e);
      float ev = abs(nw + ne - 2.0 * n) + 2.0 * abs(w + e - 2.0 * m.a) + abs(sw + se - 2.0 * s);
      bool horz = eh >= ev;
      float a = horz ? n : e, b = horz ? s : w;
      float ga = abs(a - m.a), gb = abs(b - m.a);
      float step1 = horz ? px.y : px.x; float mean = 0.5 * (a + m.a);
      if (gb > ga) { step1 = -step1; mean = 0.5 * (b + m.a); }
      vec2 q = v + (horz ? vec2(0.0, step1 * 0.5) : vec2(step1 * 0.5, 0.0));
      vec2 d = horz ? vec2(px.x, 0.0) : vec2(0.0, px.y);
      float lim = 0.25 * max(ga, gb);
      vec2 p1 = q, p2 = q; float e1 = 0.0, e2 = 0.0; bool f1 = false, f2 = false; float k = 1.0;
      for (int i = 0; i < 9; i++) {
        if (!f1) { p1 += d * k; e1 = texture2D(t, p1).a - mean; f1 = abs(e1) >= lim; }
        if (!f2) { p2 -= d * k; e2 = texture2D(t, p2).a - mean; f2 = abs(e2) >= lim; }
        if (f1 && f2) break;
        k = i < 3 ? 1.0 : i < 6 ? 2.0 : 5.0;
      }
      float d1 = horz ? p1.x - v.x : p1.y - v.y, d2 = horz ? v.x - p2.x : v.y - p2.y;
      bool near = d1 < d2; float dm = min(d1, d2), len = d1 + d2;
      bool good = ((near ? e1 : e2) < 0.0) != (m.a - mean < 0.0);
      float off = good ? 0.5 - dm / len : 0.0;
      float avg = (2.0 * (n + s + e + w) + nw + ne + sw + se) / 12.0;
      float sub = smoothstep(0.0, 1.0, clamp(abs(avg - m.a) / range, 0.0, 1.0)); off = max(off, sub * sub * 0.55);
      c = texture2D(t, v + (horz ? vec2(0.0, off * step1) : vec2(off * step1, 0.0))).rgb;
    }
  }
  float g = h(gl_FragCoord.xy + seed) + h(gl_FragCoord.xy * 1.7 + seed * 3.1) - 1.0;
  gl_FragColor = vec4(c + g * 0.018 * (1.0 - 0.6 * m.a), 1.0);
}`,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.out);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  resize(w: number, h: number): void {
    this.rt.setSize(w, h);
    this.ldr.setSize(w, h);
    this.levels.forEach((l, i) => l.setSize(Math.max(2, w >> (i + 2)), Math.max(2, h >> (i + 2))));
  }

  /** Hardware edge smoothing: lovely, and far too dear for integrated graphics. */
  multisample(on: boolean): void {
    const n = on ? 4 : 0;
    if (this.rt.samples === n) return;
    this.rt.samples = n;
    this.rt.dispose();
  }

  private pass(r: THREE.WebGLRenderer, m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.quad.material = m;
    r.setRenderTarget(to);
    r.render(this.scene, this.cam);
  }

  /** The part of the target in use, in pixels. */
  get size(): [number, number] {
    return [Math.round(this.rt.width * this.scale), Math.round(this.rt.height * this.scale)];
  }

  /** Points the target at its live corner. Call before drawing the scene. */
  aim(): void {
    const [w, h] = this.size;
    this.rt.viewport.set(0, 0, w, h);
    this.rt.scissor.set(0, 0, w, h);
    this.rt.scissorTest = this.scale < 1;
  }

  /** `box` is the inset picture, in 0–1 from the bottom left, which skips the lens effects. */
  present(r: THREE.WebGLRenderer, box: [number, number, number, number], seed: number): void {
    const auto = r.autoClear;
    r.autoClear = false;
    const [w, h] = this.size;
    const k = new THREE.Vector2(w / this.rt.width, h / this.rt.height);
    const one = new THREE.Vector2(1, 1);
    let src = this.rt;
    this.levels.forEach((l, i) => {
      this.downM.uniforms.t.value = src.texture;
      // The first step drops to a quarter size, so its taps sit two pixels apart.
      this.downM.uniforms.px.value.set((i ? 1 : 2) / src.width, (i ? 1 : 2) / src.height);
      this.downM.uniforms.k.value.copy(i ? one : k);
      this.downM.uniforms.first.value = i ? 0 : 1;
      this.pass(r, this.downM, l);
      src = l;
    });
    for (let i = this.levels.length - 1; i > 0; i--) {
      this.upM.uniforms.t.value = this.levels[i].texture;
      this.upM.uniforms.px.value.set(1 / this.levels[i].width, 1 / this.levels[i].height);
      this.upM.uniforms.k.value = 0.9;
      this.pass(r, this.upM, this.levels[i - 1]);
    }
    this.out.uniforms.t.value = this.rt.texture;
    this.out.uniforms.b.value = this.levels[0].texture;
    this.out.uniforms.box.value.set(...box);
    this.out.uniforms.k.value.copy(k);
    this.ldr.viewport.set(0, 0, w, h);
    this.pass(r, this.out, this.ldr);
    this.aaM.uniforms.k.value.copy(k);
    this.aaM.uniforms.t.value = this.ldr.texture;
    this.aaM.uniforms.px.value.set(1 / this.ldr.width, 1 / this.ldr.height);
    this.aaM.uniforms.seed.value = seed;
    this.aaM.uniforms.on.value = this.rt.samples ? 0 : 1;
    this.pass(r, this.aaM, null);
    r.autoClear = auto;
  }
}

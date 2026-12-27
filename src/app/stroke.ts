import * as THREE from 'three';
import type { P } from '../sim/shot.ts';

/** Bright enough to come through the lens at the colour it was picked. */
const lit = (hex: string) => {
  const c = new THREE.Color(hex);
  return new THREE.Color(c.r * 1.75, c.g * 1.42, c.b * 1.2);
};

/**
 * 0 while the lines lie on the road, 1 once they hang in the air. On the road they
 * are paint; in the air each one turns to face the camera, so it reads from any side.
 */
export const standing = { value: 0 };

/** A band that follows a path through the plane of the curve, or out of it. */
export class Stroke {
  readonly mesh: THREE.Mesh;
  shown = 0;
  private pos: Float32Array;
  private side: Float32Array;
  private along: Float32Array;
  private geo = new THREE.BufferGeometry();
  private count = 0;
  private max: number;
  private width: number;
  private dash: number;

  constructor(color: string, width: number, max = 720, dash = 0, shadow = true) {
    this.max = max;
    this.width = width;
    this.dash = dash;
    this.pos = new Float32Array(max * 6);
    this.side = new Float32Array(max * 8);
    this.along = new Float32Array(max * 6);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('side', new THREE.BufferAttribute(this.side, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('along', new THREE.BufferAttribute(this.along, 3).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < max - 1; i++) {
      if (dash && i % (dash * 2) >= dash) continue;
      idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    this.geo.setIndex(idx);
    this.geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(
      this.geo,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { color: { value: lit(color) }, standing },
        vertexShader: `attribute vec4 side; attribute vec3 along; uniform float standing;
void main(){
  vec4 mid = modelMatrix * vec4(position - side.xyz, 1.0);
  vec3 flat_ = mat3(modelMatrix) * side.xyz;
  vec3 face = cross(normalize(cameraPosition - mid.xyz), mat3(modelMatrix) * along);
  face = normalize(face + vec3(0.0, 1e-5, 0.0)) * length(side.xyz) * side.w;
  gl_Position = projectionMatrix * viewMatrix * (mid + vec4(mix(flat_, face, standing), 0.0));
}`,
        fragmentShader: 'uniform vec3 color; void main(){ gl_FragColor = vec4(color, 1.0); }',
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadow;
    this.mesh.visible = false;
  }

  /** `w` is how far a point lies out of the plane. */
  set(p: (P & { w?: number })[]): void {
    const n = Math.min(this.max, p.length);
    const h = this.width * 0.5;
    for (let i = 0; i < n; i++) {
      const a = p[Math.max(0, i - 1)];
      const b = p[Math.min(n - 1, i + 1)];
      const du = b.u - a.u;
      const dv = b.v - a.v;
      const dw = (b.w ?? 0) - (a.w ?? 0);
      const l = Math.hypot(du, dv) || 1;
      const l3 = Math.hypot(du, dv, dw) || 1;
      const nu = (-dv / l) * h;
      const nv = (du / l) * h;
      const w = p[i].w ?? 0;
      this.pos.set([p[i].u + nu, p[i].v + nv, w, p[i].u - nu, p[i].v - nv, w], i * 6);
      this.side.set([nu, nv, 0, 1, -nu, -nv, 0, -1], i * 8);
      this.along.set([du / l3, dv / l3, dw / l3, du / l3, dv / l3, dw / l3], i * 6);
    }
    this.count = n;
    for (const k of ['position', 'side', 'along']) this.geo.attributes[k].needsUpdate = true;
    this.show(1);
  }

  /** Reveal a share of the line, from the start. */
  show(t: number): void {
    this.shown = t;
    const quads = Math.max(0, Math.floor((this.count - 1) * t));
    const drawn = this.dash ? Math.ceil(quads / (this.dash * 2)) * this.dash : quads;
    this.geo.setDrawRange(0, Math.min(quads, drawn || quads) * 6);
    this.mesh.visible = quads > 0;
  }

  hide(): void {
    this.mesh.visible = false;
  }
}

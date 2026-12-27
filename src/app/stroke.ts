import * as THREE from 'three';
import type { P } from '../sim/shot.ts';

/** Bright enough to come through the lens at the colour it was picked. */
const lit = (hex: string) => {
  const c = new THREE.Color(hex);
  return new THREE.Color(c.r * 1.75, c.g * 1.42, c.b * 1.2);
};

/** A flat band that lives in the plane of the curve and always faces the camera. */
export class Stroke {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private geo = new THREE.BufferGeometry();
  private count = 0;
  shown = 0;
  private max: number;
  private width: number;
  private dash: number;

  constructor(color: string, width: number, max = 720, dash = 0, shadow = true) {
    this.max = max;
    this.width = width;
    this.dash = dash;
    this.pos = new Float32Array(max * 6);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < max - 1; i++) {
      if (dash && i % (dash * 2) >= dash) continue;
      idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    this.geo.setIndex(idx);
    this.geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color: lit(color), side: THREE.DoubleSide, fog: false }));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadow;
    this.mesh.visible = false;
  }

  set(p: P[]): void {
    const n = Math.min(this.max, p.length);
    for (let i = 0; i < n; i++) {
      const a = p[Math.max(0, i - 1)];
      const b = p[Math.min(n - 1, i + 1)];
      const du = b.u - a.u;
      const dv = b.v - a.v;
      const l = Math.hypot(du, dv) || 1;
      const nu = (-dv / l) * this.width * 0.5;
      const nv = (du / l) * this.width * 0.5;
      this.pos.set([p[i].u + nu, p[i].v + nv, 0, p[i].u - nu, p[i].v - nv, 0], i * 6);
    }
    this.count = n;
    this.geo.attributes.position.needsUpdate = true;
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

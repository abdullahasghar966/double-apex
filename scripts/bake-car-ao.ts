/**
 * Bakes how much of the sky each vertex of the car can see into src/world/car-ao.json.
 * Run after changing the bodywork: npm run bake
 */
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, Worker, workerData } from 'node:worker_threads';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';
import { carParts } from '../src/world/car.ts';

const parts = carParts();
const bare = (g: THREE.BufferGeometry) => {
  const n = g.index ? g.toNonIndexed() : g.clone();
  for (const k of Object.keys(n.attributes)) if (k !== 'position') n.deleteAttribute(k);
  return n;
};
const solid = Object.values(parts).map(bare);
for (const [x, z, w, r] of [[1.7, 0.81, 0.28, 0.352], [-1.7, 0.765, 0.375, 0.36]])
  for (const s of [1, -1]) {
    const c = new THREE.CylinderGeometry(r, r, w, 32);
    c.rotateX(Math.PI / 2);
    c.translate(x, r, z * s);
    solid.push(bare(c));
  }
const bvh = new MeshBVH(mergeGeometries(solid)!);

const N = 64;
const dirs = Array.from({ length: N }, (_, i) => {
  const a = i * 2.399963;
  const r = Math.sqrt((i + 0.5) / N);
  return new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - (i + 0.5) / N));
});
const ray = new THREE.Ray();
const q = new THREE.Quaternion();
const Z = new THREE.Vector3(0, 0, 1);
const see = (P: THREE.Vector3, M: THREE.Vector3) => {
  q.setFromUnitVectors(Z, M);
  let lit = 0;
  for (const d of dirs) {
    ray.direction.copy(d).applyQuaternion(q);
    ray.origin.copy(P).addScaledVector(M, 0.004).addScaledVector(ray.direction, 0.002);
    const h = bvh.raycastFirst(ray, THREE.DoubleSide, 0, 1.6);
    if (h) lit += 0.55 * Math.min(1, h.distance / 1.6) ** 1.5;
    // The floor gives a little light back.
    else lit += ray.direction.y < 0 ? 0.42 : 1;
  }
  return lit / N;
};
const total = Object.values(parts).reduce((a, g) => a + g.attributes.position.count, 0);

if (isMainThread) {
  const T = Math.max(2, Math.min(6, availableParallelism() - 2));
  const all = new Uint8Array(new SharedArrayBuffer(total));
  await Promise.all(
    Array.from({ length: T }, (_, k) => new Promise((ok, no) => new Worker(new URL(import.meta.url), { workerData: { k, T, all } }).on('exit', ok).on('error', no))),
  );
  const out: Record<string, string> = {};
  let at = 0;
  for (const [name, g] of Object.entries(parts)) {
    const b = all.slice(at, (at += g.attributes.position.count));
    out[name] = Buffer.from(b).toString('base64');
    console.log(name.padEnd(7), String(b.length).padStart(6), 'verts  mean', (b.reduce((x, y) => x + y, 0) / b.length / 255).toFixed(2));
  }
  writeFileSync('src/world/car-ao.json', JSON.stringify(out) + '\n');
} else {
  const { k, T, all } = workerData as { k: number; T: number; all: Uint8Array };
  const P = new THREE.Vector3();
  const M = new THREE.Vector3();
  let i = 0;
  for (const g of Object.values(parts))
    for (let v = 0; v < g.attributes.position.count; v++, i++) {
      if (i % T !== k) continue;
      P.fromBufferAttribute(g.attributes.position, v);
      M.fromBufferAttribute(g.attributes.normal, v).normalize();
      // Thin sheets are seen from both sides; keep the brighter one.
      const a = see(P, M);
      all[i] = Math.round(255 * (a > 0.3 ? a : Math.max(a, see(P, M.negate()))));
    }
}

import * as THREE from 'three';

/**
 * Finds coincident vertices by hashing whole numbers instead of building strings,
 * which is some twenty times quicker and matters while a visitor is waiting.
 * Returns, for every row of `data`, the index of the first row equal to it.
 */
export function match(data: Int32Array, width: number): Int32Array {
  const n = data.length / width;
  let size = 1;
  while (size < n * 2) size <<= 1;
  const table = new Int32Array(size).fill(-1);
  const first = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    let h = 0;
    for (let k = 0; k < width; k++) h = Math.imul(h ^ data[i * width + k], 0x9e3779b1) ^ (h >>> 15);
    let s = (h ^ (h >>> 13)) & (size - 1);
    for (;;) {
      const j = table[s];
      if (j < 0) {
        table[s] = i;
        first[i] = i;
        break;
      }
      let same = true;
      for (let k = 0; k < width && same; k++) same = data[j * width + k] === data[i * width + k];
      if (same) {
        first[i] = j;
        break;
      }
      s = (s + 1) & (size - 1);
    }
  }
  return first;
}

/** Position and normal only, unindexed in, indexed out. */
export function weld(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.attributes.position.array;
  const q = g.attributes.normal.array;
  const n = g.attributes.position.count;
  const key = new Int32Array(n * 6);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) {
      key[i * 6 + k] = Math.round(p[i * 3 + k] * 1e4);
      key[i * 6 + 3 + k] = Math.round(q[i * 3 + k] * 500);
    }
  const first = match(key, 6);
  const at = new Int32Array(n);
  const index = new Uint32Array(n);
  let m = 0;
  for (let i = 0; i < n; i++) {
    if (first[i] === i) at[i] = m++;
    index[i] = at[first[i]];
  }
  const P = new Float32Array(m * 3);
  const Q = new Float32Array(m * 3);
  for (let i = 0; i < n; i++)
    if (first[i] === i)
      for (let k = 0; k < 3; k++) {
        P[at[i] * 3 + k] = p[i * 3 + k];
        Q[at[i] * 3 + k] = q[i * 3 + k];
      }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(Q, 3));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}

/** Averages normals of coincident vertices whose faces meet within the crease angle. */
export function soften(g: THREE.BufferGeometry, cosLimit: number): THREE.BufferGeometry {
  const p = g.attributes.position.array;
  const attr = g.attributes.normal;
  const n = attr.count;
  const key = new Int32Array(n * 3);
  for (let i = 0; i < n * 3; i++) key[i] = Math.round(p[i] * 2e4);
  const first = match(key, 3);
  // Each set of coincident vertices as a linked list.
  const next = new Int32Array(n).fill(-1);
  for (let i = n - 1; i >= 0; i--)
    if (first[i] !== i) {
      next[i] = next[first[i]];
      next[first[i]] = i;
    }
  const src = (attr.array as Float32Array).slice();
  for (let i = 0; i < n; i++) {
    let x = 0;
    let y = 0;
    let z = 0;
    for (let j = first[i]; j >= 0; j = next[j]) {
      if (src[i * 3] * src[j * 3] + src[i * 3 + 1] * src[j * 3 + 1] + src[i * 3 + 2] * src[j * 3 + 2] <= cosLimit) continue;
      x += src[j * 3];
      y += src[j * 3 + 1];
      z += src[j * 3 + 2];
    }
    const l = Math.hypot(x, y, z) || 1;
    attr.setXYZ(i, x / l, y / l, z / l);
  }
  return g;
}

import * as THREE from 'three';

/**
 * What the lacquer sees. The scene is drawn once more from under the floor at
 * reduced size, and the floor shader reads it back softened by mip level.
 */
export class Mirror {
  readonly uniforms = {
    uMirror: { value: null as THREE.Texture | null },
    uMirrorM: { value: new THREE.Matrix4() },
    uMirrorK: { value: 0 },
  };
  private rt: THREE.WebGLRenderTarget;
  private cam = new THREE.PerspectiveCamera();
  private hidden: THREE.Object3D[];
  /** Left out of the reflection when the camera is too far away to make it out. */
  far: THREE.Object3D[] = [];

  constructor(hidden: THREE.Object3D[]) {
    this.hidden = hidden;
    this.rt = new THREE.WebGLRenderTarget(512, 256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, samples: 0 });
    this.uniforms.uMirror.value = this.rt.texture;
  }

  resize(w: number, h: number): void {
    const k = Math.min(1, 640 / Math.max(w, h));
    this.rt.setSize(Math.max(64, Math.round(w * k)), Math.max(64, Math.round(h * k)));
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, strength: number): void {
    this.uniforms.uMirrorK.value = strength;
    if (strength <= 0.01) return;
    const c = this.cam;
    const p = camera.position;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const u = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    c.position.set(p.x, -p.y, p.z);
    c.up.set(u.x, -u.y, u.z);
    c.lookAt(p.x + f.x, -p.y - f.y, p.z + f.z);
    c.projectionMatrix.copy(camera.projectionMatrix);
    c.updateMatrixWorld();
    c.matrixWorldInverse.copy(c.matrixWorld).invert();

    // Clip everything under the floor by bending the near plane onto it.
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.001).applyMatrix4(c.matrixWorldInverse);
    const clip = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const m = c.projectionMatrix;
    const e = m.elements;
    const q = new THREE.Vector4((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x;
    e[6] = clip.y;
    e[10] = clip.z + 1;
    e[14] = clip.w;
    c.projectionMatrixInverse.copy(m).invert();

    this.uniforms.uMirrorM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(m).multiply(c.matrixWorldInverse);

    const was = this.hidden.map((o) => o.visible);
    this.hidden.forEach((o) => (o.visible = false));
    const small = this.far.map((o) => o.visible && o.position.distanceTo(p) > 9);
    this.far.forEach((o, i) => small[i] && (o.visible = false));
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(scene, c);
    renderer.setRenderTarget(null);
    this.hidden.forEach((o, i) => (o.visible = was[i]));
    this.far.forEach((o, i) => small[i] && (o.visible = true));
  }
}

import * as THREE from 'three';

/** The crowd sheet: twelve across, six down. Sculpted and lit by scripts/crowd.ts. */
export const COLS = 12;
export const ROWS = 6;

export class People {
  readonly texture: THREE.Texture;
  /** 0 until everyone has taken their seat. */
  readonly seated = { value: 0 };
  private here = false;
  /** Resolves when the picture is in, or has failed: an empty stand is no reason to hold the door. */
  readonly ready: Promise<void>;

  constructor() {
    let arrived = () => {};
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
    this.texture.anisotropy = 4;
  }

  /** Fades the stands in once the picture has arrived. */
  seat(dt: number): void {
    if (this.here) this.seated.value = Math.min(1, this.seated.value + dt * 1.4);
  }
}

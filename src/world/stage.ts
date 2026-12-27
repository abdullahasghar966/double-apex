import * as THREE from 'three';
import { NIGHT } from './palette.ts';
import { Lens } from './lens.ts';
import { Mirror } from './mirror.ts';
import { mirrorUniforms, resolution } from './paint.ts';

export type Stage = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Points the shadow map at what matters. */
  focus: (x: number, z: number, half: number) => void;
  resize: () => void;
  /** Fraction of full resolution to draw at, 0.5–1. */
  quality: (scale: number) => void;
  /** Objects too small to reflect from a distance. */
  small: THREE.Object3D[];
  lens: Lens;
  /** Objects the floor should not see. */
  unmirrored: THREE.Object3D[];
  /** Draws the scene into the camera. Follow with `inset` if wanted, then `present`. */
  render: () => void;
  present: () => void;
  /** Second camera in a box, given in CSS pixels from the top left. */
  inset: (cam: THREE.PerspectiveCamera, x: number, y: number, w: number, h: number) => void;
  /** Redraw shadows on the next frame. */
  disturb: () => void;
};

/** What metal and lacquer reflect: a dark bowl with banks of floodlights. */
function surroundings(renderer: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene();
  s.background = new THREE.Color(0.012, 0.013, 0.022);
  const panel = (x: number, y: number, z: number, w: number, h: number, k: number, tint = [1, 0.97, 0.92]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k * tint[0], k * tint[1], k * tint[2]), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    panel(Math.cos(a) * 9, 6.8, Math.sin(a) * 7, 1.15, 0.42, 26);
  }
  // Two long banks run the length of the floor: they draw the highlight along a flank.
  panel(0, 6.2, 4.6, 13, 0.34, 17);
  panel(0, 7.4, -3.2, 13, 0.42, 15);
  panel(0, 9, 0.6, 11, 0.26, 12);
  panel(0, 2.6, 9.2, 15, 0.5, 1.1, [0.8, 0.88, 1]);
  // Stands, faintly lit, and the LED boards.
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    panel(Math.cos(a) * 9.5, 1.9, Math.sin(a) * 9.5, 3.4, 2.4, 0.075, [1, 0.85, 0.9]);
  }
  panel(0, 0.35, -9, 14, 0.45, 1.3, [1, 0.5, 0.45]);
  panel(9, 0.35, 0, 10, 0.4, 0.9, [0.6, 0.7, 1]);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(9, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.09, 0.062, 0.042) }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.6;
  s.add(floor);
  const g = new THREE.PMREMGenerator(renderer);
  const t = g.fromScene(s, 0.004, 0.1, 100, { size: 512 }).texture;
  g.dispose();
  return t;
}

export function buildStage(canvas: HTMLCanvasElement): Stage {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(NIGHT);
  scene.fog = new THREE.Fog('#0a0b15', 30, 90);
  scene.environment = surroundings(renderer);
  scene.environmentIntensity = 0.9;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 200);

  // Two banks of floodlights. Only the brighter one throws a shadow: the second cost a whole pass and barely showed.
  const bank = (color: string, k: number, dir: THREE.Vector3, size: number, radius: number) => {
    const l = new THREE.DirectionalLight(color, k);
    l.castShadow = size > 0;
    l.shadow.mapSize.set(size, size);
    l.shadow.bias = -0.0004;
    l.shadow.normalBias = 0.005;
    l.shadow.radius = radius;
    scene.add(l, l.target);
    return { l, dir: dir.normalize(), size };
  };
  const banks = [bank('#fff4e2', 2.35, new THREE.Vector3(-0.5, 1, -0.42), 2048, 3), bank('#cfdcff', 1.15, new THREE.Vector3(0.75, 1, -0.2), 0, 0)];
  scene.add(new THREE.HemisphereLight('#aab6e8', '#6b4526', 0.3));
  const kick = new THREE.DirectionalLight('#ffe9d2', 0.5);
  kick.position.set(0.1, 0.55, 1);
  scene.add(kick);

  const unmirrored: THREE.Object3D[] = [];
  const mirror = new Mirror(unmirrored);
  const lens = new Lens();
  let box: [number, number, number, number] = [0, 0, 0, 0];
  let shot = 0;
  let turn = 0;
  let lastK = -1;
  let stale = true;
  Object.assign(mirrorUniforms, mirror.uniforms);

  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  const resize = () => {
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    mirror.resize(w, h);
    lens.resize(Math.round(w * dpr), Math.round(h * dpr));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  let last = '';
  let lx = 0;
  let lz = 0;
  const f = new THREE.Vector3();
  return {
    renderer,
    scene,
    camera,
    resize,
    unmirrored,
    small: mirror.far,
    lens,
    quality(v) {
      lens.scale = Math.min(1, Math.max(0.5, v));
    },
    focus(x, z, half) {
      const key = half.toFixed(2);
      for (const b of banks) {
        // Snap to shadow texels so edges don't crawl as the focus moves.
        const t = (half * 2) / (b.size || 2048);
        const X = Math.round(x / t) * t;
        const Z = Math.round(z / t) * t;
        b.l.target.position.set(X, 0, Z);
        b.l.position.set(X, 0, Z).addScaledVector(b.dir, 30);
        if (key !== last && b.size) {
          const c = b.l.shadow.camera;
          c.left = c.bottom = -half;
          c.right = c.top = half;
          c.near = 5;
          c.far = 60;
          c.updateProjectionMatrix();
        }
      }
      if (key !== last || x !== lx || z !== lz) stale = true;
      last = key;
      lx = x;
      lz = z;
    },
    inset(cam, x, y, w, h) {
      const H = canvas.clientHeight || window.innerHeight;
      const k = mirror.uniforms.uMirrorK.value;
      mirror.uniforms.uMirrorK.value = 0;
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
      const W = canvas.clientWidth;
      const rt = lens.rt;
      const v = [x, H - y - h, w, h].map((n) => Math.round(n * dpr * lens.scale)) as [number, number, number, number];
      rt.scissorTest = true;
      rt.scissor.set(...v);
      rt.viewport.set(...v);
      renderer.setRenderTarget(rt);
      renderer.render(scene, cam);
      renderer.setRenderTarget(null);
      lens.aim();
      box = [x / W, (H - y - h) / H, (x + w) / W, (H - y) / H];
      mirror.uniforms.uMirrorK.value = k;
    },
    disturb() {
      stale = true;
    },
    render() {
      camera.getWorldDirection(f);
      // Looking straight down there is nothing to see in the lacquer but glare.
      const k = Math.min(1, Math.max(0, (0.93 + f.y) / 0.2));
      const [pw, ph] = lens.size;
      resolution.value.set(pw, ph);
      // Shadows are drawn once per frame, by whichever pass comes first.
      // The reflection is stored with its own projection, so it stays put on the floor when it is a frame old.
      // Shadows take the frames in between, so no single frame carries both.
      const even = turn++ % 2 === 0;
      const reflect = k > 0.01 && (even || lastK <= 0.01);
      if (stale && (!even || !reflect || turn < 4)) {
        renderer.shadowMap.needsUpdate = true;
        stale = false;
      }
      if (reflect) mirror.render(renderer, scene, camera, k);
      else mirror.uniforms.uMirrorK.value = k > 0.01 ? k : 0;
      lastK = k;
      lens.aim();
      box = [0, 0, 0, 0];
      renderer.setRenderTarget(lens.rt);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
    },
    present() {
      lens.present(renderer, box, (shot = (shot + 17.31) % 600));
    },
  };
}

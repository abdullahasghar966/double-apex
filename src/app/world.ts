import * as THREE from 'three';
import { buildStage } from '../world/stage.ts';
import { buildCourt, paintTitle } from '../world/court.ts';
import { buildArena } from '../world/arena.ts';
import { buildCar } from '../world/car.ts';
import { buildBall, buildHoop } from '../world/hoop.ts';
import { BALL_R, RIM, RIM_R, type P } from '../sim/shot.ts';
import { standing } from './stroke.ts';
import { heading, sample, type Line } from '../sim/line.ts';
import { clamp, damp } from './math.ts';

export type World = Awaited<ReturnType<typeof buildWorld>>;

/** Lets the browser draw a frame between two heavy jobs. */
export const breathe = () => new Promise<void>((ok) => (document.hidden ? setTimeout(ok, 0) : requestAnimationFrame(() => setTimeout(ok, 0))));

/** Builds the place piece by piece, reporting 0–1 as each one is finished. */
export async function buildWorld(canvas: HTMLCanvasElement, report: (k: number) => void) {
  let n = 0;
  const part = async <T>(make: () => T): Promise<T> => {
    const made = make();
    report(++n / 7);
    await breathe();
    return made;
  };
  const stage = await part(() => buildStage(canvas));
  const court = await part(buildCourt);
  const title = paintTitle(court);
  const car = await part(buildCar);
  const ball = await part(buildBall);
  const hoop = await part(buildHoop);
  /** Everything drawn as a line lives in here and turns with the hinge. */
  const plane = new THREE.Group();
  /** A ring on the line where the ball left it. */
  const letGo = new THREE.Mesh(new THREE.RingGeometry(0.075, 0.115, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.5, 1.5), side: THREE.DoubleSide, fog: false }));
  letGo.visible = false;
  // The rim laid flat on the road: where to finish for a straight shot. It stands up with the line and becomes the real one.
  const mark = new THREE.Mesh(new THREE.RingGeometry(RIM_R - 0.035, RIM_R + 0.012, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 0.42, 0.08), side: THREE.DoubleSide, fog: false }));
  mark.position.set(RIM.u, RIM.v, 0.001);
  mark.visible = false;
  plane.add(letGo, mark);
  const arena = await part(buildArena);
  stage.unmirrored.push(court.group, plane, ball.shade, car.group.userData.shade as THREE.Object3D);
  stage.small.push(car.group);
  stage.scene.add(arena.group, court.kerbs, court.group, car.group, ball.shade, ball.mesh, hoop.group, plane);

  let roll = 0;
  let pitch = 0;
  let steer = 0;
  let lastV = 0;
  let spin = 0;
  let flying: number | null = null;
  const lastBall = new THREE.Vector3();
  const v3 = new THREE.Vector3();

  return {
    stage,
    court,
    arena,
    letGo,
    mark,
    title,
    car,
    ball,
    hoop,
    plane,

    hinge(theta: number) {
      plane.rotation.x = theta - Math.PI / 2;
      standing.value = clamp((theta - 0.5) / 0.7);
      plane.position.set(0, 0.003 * Math.cos(theta), 0);
    },

    /** Puts the car at a distance along a line. Body motion follows from speed and curvature. */
    placeCar(line: Line, s: number, v: number, dt: number, time: number, look = 0) {
      const p = sample(line, s);
      const h = heading(line, s, 0.14);
      const a = heading(line, s - 0.12, 0.1);
      let b = heading(line, s + 0.12, 0.1) - a;
      b = Math.atan2(Math.sin(b), Math.cos(b));
      const k = b / 0.24;
      const acc = dt > 0 ? (v - lastV) / dt : 0;
      lastV = v;
      const f = dt > 0 ? 1 : 0;
      roll = damp(roll, clamp(k * v * v * 0.00011, -0.03, 0.03) * f, 12, dt);
      pitch = damp(pitch, clamp(acc * 0.00045, -0.016, 0.012), 10, dt);
      steer = damp(steer, clamp(Math.atan(0.34 * k) * 1.25 + look, -0.42, 0.42), 14, dt);
      car.group.position.set(p.u, 0, -p.v);
      car.group.rotation.y = h + clamp(k * 0.05, -0.05, 0.05);
      car.update(s, steer, roll, pitch, acc < -14, time);
    },

    /**
     * Ball at (u, v) on the hinged plane. On the ground it rests on its own radius.
     * In flight `turn` is the simulated rotation, so the spin you see is the spin that bounced.
     */
    placeBall(p: P & { w?: number }, theta: number, turn?: number) {
      const s = Math.sin(theta);
      const c = Math.cos(theta);
      v3.set(p.u, p.v * s + BALL_R * c, -p.v * c + (p.w ?? 0) * s);
      if (turn === undefined) {
        flying = null;
        this.ballAt(v3);
        return;
      }
      flying ??= spin - turn;
      lastBall.copy(v3);
      spin = flying + turn;
      ball.mesh.position.copy(v3);
      ball.spinTo(spin);
      ball.ground();
    },

    ballAt(p: THREE.Vector3) {
      const du = p.x - lastBall.x;
      const d = Math.hypot(du, p.z - lastBall.z);
      if (d < 1) spin += (p.y < BALL_R * 1.4 ? -du / BALL_R : du * 1.9);
      lastBall.copy(p);
      ball.mesh.position.copy(p);
      ball.spinTo(spin);
      ball.ground();
    },
  };
}

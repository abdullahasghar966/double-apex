import * as THREE from 'three';
import { buildStage } from '../world/stage.ts';
import { buildCourt, paintTitle } from '../world/court.ts';
import { buildArena } from '../world/arena.ts';
import { buildCar } from '../world/car.ts';
import { buildBall, buildHoop } from '../world/hoop.ts';
import { BALL_R, type P } from '../sim/shot.ts';
import { heading, sample, type Line } from '../sim/line.ts';
import { clamp, damp } from './math.ts';

export type World = ReturnType<typeof buildWorld>;

export function buildWorld(canvas: HTMLCanvasElement) {
  const stage = buildStage(canvas);
  const court = buildCourt();
  const title = paintTitle(court);
  const car = buildCar();
  const ball = buildBall();
  const hoop = buildHoop();
  /** Everything drawn as a line lives in here and turns with the hinge. */
  const plane = new THREE.Group();
  const arena = buildArena();
  stage.unmirrored.push(court.group, plane, ball.shade, car.group.userData.shade as THREE.Object3D);
  stage.scene.add(arena.group, court.kerbs, court.group, car.group, ball.shade, ball.mesh, hoop.group, plane);

  let roll = 0;
  let pitch = 0;
  let steer = 0;
  let lastV = 0;
  let spin = 0;
  const lastBall = new THREE.Vector3();
  const v3 = new THREE.Vector3();

  return {
    stage,
    court,
    arena,
    title,
    car,
    ball,
    hoop,
    plane,

    hinge(theta: number) {
      plane.rotation.x = theta - Math.PI / 2;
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

    /** Ball at (u, v) on the hinged plane. On the ground it rests on its own radius. */
    placeBall(p: P, theta: number, up = 0) {
      const s = Math.sin(theta);
      const c = Math.cos(theta);
      v3.set(p.u, p.v * s + (BALL_R + up) * c, -p.v * c);
      this.ballAt(v3);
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

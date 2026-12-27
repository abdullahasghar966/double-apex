import * as THREE from 'three';
import { TITLE } from '../world/court.ts';
import { lerp } from './math.ts';

export type Pose = { pos: THREE.Vector3; quat: THREE.Quaternion; fov: number };

const m = new THREE.Matrix4();
function look(pos: THREE.Vector3, target: THREE.Vector3, up: THREE.Vector3, fov: number): Pose {
  m.lookAt(pos, target, up);
  return { pos, quat: new THREE.Quaternion().setFromRotationMatrix(m), fov };
}
const Y = new THREE.Vector3(0, 1, 0);

export function mix(a: Pose, b: Pose, t: number, arc = 0): Pose {
  const pos = a.pos.clone().lerp(b.pos, t);
  pos.y += Math.sin(t * Math.PI) * arc;
  return { pos, quat: a.quat.clone().slerp(b.quat, t), fov: lerp(a.fov, b.fov, t) };
}

/** Lens that fits a width (or height) at a fixed distance. The arena walls set how far back we can stand. */
const lens = (w: number, h: number, d: number, aspect: number) => (2 * Math.atan(Math.max(h, w / aspect) / 2 / d) * 180) / Math.PI;

/** Down on the hardwood, name and car filling the width. */
export function heroPose(aspect: number, close = 0): Pose {
  const wide = aspect > 1;
  const d = lerp(wide ? 4.1 : 5.6, 1.7, close);
  const fov = wide ? lens(4.0, 1.8, 4.1, aspect) : lens(3.75, 2, 5.6, aspect);
  const pitch = (lerp(wide ? 13 : 20, 6, close) * Math.PI) / 180;
  // The opening waits where the car will stop, then backs away to show the name.
  const t = new THREE.Vector3(lerp(TITLE.x + TITLE.w / 2 + 0.1, TITLE.x + 2.3, close), 0, TITLE.z + lerp(0.35, 0.8, close));
  const yaw = lerp(-0.14, 0.5, close);
  const pos = t.clone().add(new THREE.Vector3(yaw * d, Math.sin(pitch) * d, Math.cos(pitch) * d * (1 - 0.12 * close)));
  const aim = t.clone();
  // Aim above the lettering so it sits in the lower part of the frame.
  aim.y += lerp(Math.tan((fov * Math.PI) / 360) * d * (wide ? 0.6 : 0.12), 0.16, close);
  return look(pos, aim, Y, fov);
}

/** Up in the stands: the reveal. */
export function cranePose(aspect: number, drift: number): Pose {
  const wide = aspect > 1;
  const d = wide ? 25 : 27;
  const fov = lens(wide ? 27 : 17, 13, d, aspect);
  const yaw = lerp(-0.42, -0.2, drift);
  const pitch = lerp(0.36, 0.5, drift);
  const t = new THREE.Vector3(wide ? -0.8 : 0.4, 0, 0.6);
  const pos = t.clone().add(new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d));
  t.y += wide ? 1.4 : 2.2;
  return look(pos, t, Y, fov);
}

export type Frame = { u: number; v: number; w: number; h: number };

export const FILM: Frame = { u: -0.65, v: 2.95, w: 9.4, h: 6.9 };
export const GAME: Frame = { u: -0.75, v: 3.35, w: 9.2, h: 6.2 };
/** Portrait screens lift the curve so copy and controls fit beneath it. */
export const lift = (aspect: number) => (aspect < 1 ? 1 : 0);

/**
 * Looks straight at the plane of the curve. At 0 the plane lies on the ground
 * and this is a map; at 90° it stands on its edge and this is a side view.
 * The camera turns with the plane, so on screen the curve never moves.
 */
export function planePose(theta: number, f: Frame, aspect: number): Pose {
  const d = 14.4;
  const fov = lens(f.w, f.h, d, aspect);
  const s = Math.sin(theta);
  const c = Math.cos(theta);
  const v = f.v + lift(aspect) * 1.9;
  const at = new THREE.Vector3(aspect < 1 ? 0.1 : f.u, v * s, -v * c);
  const pos = at.clone().add(new THREE.Vector3(0, c * d, s * d));
  return look(pos, at, new THREE.Vector3(0, s, -c), fov);
}

/** How the finished shot is being looked at. Turn is degrees round from the side, towards the shooter's back. */
export type Look = { turn: number; tilt: number };
export const VIEWS: Record<'side' | 'angle' | 'behind' | 'above', Look> = {
  side: { turn: 0, tilt: 0 },
  angle: { turn: 52, tilt: 13 },
  behind: { turn: 86, tilt: 9 },
  above: { turn: 24, tilt: 68 },
};

/**
 * Walks round the shot. At 0, 0 this is exactly the flat side view the curve
 * arrives in, so the picture opens into depth without a cut.
 */
export function orbitPose(l: Look, aspect: number): Pose {
  const k = Math.min(1, Math.max(Math.abs(l.turn) / 40, l.tilt / 30));
  const e = k * k * (3 - 2 * k);
  const wide = aspect > 1;
  const v0 = FILM.v + lift(aspect) * 1.9;
  const at = new THREE.Vector3(lerp(wide ? FILM.u : 0.1, wide ? 0.75 : 0.6, e), lerp(v0, wide ? 2.75 : 3.6, e), 0);
  const d = lerp(14.4, 11.6, e);
  const yaw = (l.turn * Math.PI) / 180;
  const pitch = (l.tilt * Math.PI) / 180;
  const pos = at.clone().add(new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch) * d, Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d));
  // The whole arc has to stay in frame while it is seen end on or square on.
  const seen = 9.4 * Math.abs(Math.cos(yaw)) + 5.2 * Math.abs(Math.sin(yaw));
  const fov = lerp(lens(FILM.w, FILM.h, 14.4, aspect), lens(wide ? seen * 1.45 : seen * 1.02, wide ? 6.7 : 6, d, aspect), e);
  // Slide the shot clear of the words on the left.
  const pose = look(pos, at, Y, fov);
  if (wide) {
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(pose.quat);
    pose.pos.addScaledVector(right, -1.05 * e);
  }
  return pose;
}

export const mixFrame = (a: Frame, b: Frame, t: number): Frame => ({ u: lerp(a.u, b.u, t), v: lerp(a.v, b.v, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t) });

export function apply(cam: THREE.PerspectiveCamera, p: Pose): void {
  cam.position.copy(p.pos);
  cam.quaternion.copy(p.quat);
  if (cam.fov !== p.fov) {
    cam.fov = p.fov;
    cam.updateProjectionMatrix();
  }
  cam.updateMatrixWorld();
}

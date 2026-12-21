import * as T from "three";
import {
  ANKLE_HEIGHT, FOREARM, SHIN, SHOULDER_RISE, THIGH, UPPER_ARM,
  emptyJoints, hipPoint, shoulderPoint, type Joints, type Side,
} from "./rig";

// MediaPipe Pose landmark indices. Odd = the person's left.
export const L = {
  shoulder: { left: 11, right: 12 }, elbow: { left: 13, right: 14 }, wrist: { left: 15, right: 16 },
  hip: { left: 23, right: 24 }, knee: { left: 25, right: 26 }, ankle: { left: 27, right: 28 },
  heel: { left: 29, right: 30 }, toe: { left: 31, right: 32 },
} as const;

export type Point = { x: number; y: number; z: number; visibility?: number };

// World landmarks: metres around the hips, x toward image right, y down, z away from the camera.
// Character space: y up, faces +Z (toward the camera). Image right is the person's left = +X.
export function toCharacter(p: Point, out = new T.Vector3()) {
  return out.set(p.x, -p.y, -p.z);
}

export type Calibration = { hipX: number; invTorso: number; focal: number; tilt: T.Quaternion };

// Image metrics are in pixels so the camera's aspect ratio drops out.
export function imageMetrics(image: Point[], width: number, height: number) {
  const hipX = (image[23].x + image[24].x) / 2 * width;
  const hipY = (image[23].y + image[24].y) / 2 * height;
  const shoulderX = (image[11].x + image[12].x) / 2 * width;
  const shoulderY = (image[11].y + image[12].y) / 2 * height;
  return { hipX, torso: Math.hypot(shoulderX - hipX, shoulderY - hipY) };
}

// The pad's front camera is roughly 65 degrees wide. Only depth travel depends on it.
export function focalPixels(width: number, fieldOfView = 65 * Math.PI / 180) {
  return width / 2 / Math.tan(fieldOfView / 2);
}

// Root travel in character metres. The torso's pixel length converts pixels to metres,
// so the student's real size cancels out; its change over time gives depth.
export function rootTravel(image: Point[], width: number, height: number, calib: Calibration) {
  const { hipX, torso } = imageMetrics(image, width, height);
  const x = (hipX - calib.hipX) * SHOULDER_RISE / torso;
  const z = -calib.focal * SHOULDER_RISE * (1 / torso - calib.invTorso);
  return { x: T.MathUtils.clamp(x, -2, 2), z: T.MathUtils.clamp(z, -1.6, 1.6) };
}

export type Memory = Record<"thigh" | "shin" | "upperArm" | "forearm", Record<Side, T.Vector3>>;
export function freshMemory(): Memory {
  const down = () => new T.Vector3(0, -1, 0);
  return {
    thigh: { left: down(), right: down() }, shin: { left: down(), right: down() },
    upperArm: { left: down(), right: down() }, forearm: { left: down(), right: down() },
  };
}

const a = new T.Vector3(), b = new T.Vector3();
function direction(world: Point[], from: number, to: number, keep: T.Vector3, minVisibility: number) {
  const seen = Math.min(world[from].visibility ?? 1, world[to].visibility ?? 1);
  if (seen >= minVisibility) {
    toCharacter(world[from], a);
    toCharacter(world[to], b);
    b.sub(a);
    if (b.lengthSq() > 1e-6) keep.copy(b.normalize());
  }
  return keep;
}

let tilt = new T.Quaternion();
function corrected(p: Point, q: T.Quaternion, out = new T.Vector3()) {
  return toCharacter(p, out).applyQuaternion(q);
}

// The model's depth is biased by the camera height: an upright student reads as leaning
// toward or away from the lens. Measured while standing straight, this rotation straightens
// the trunk only: on synthetic video, rotating the limbs too made them less accurate.
export function tiltCorrection(upright: T.Vector3) {
  return new T.Quaternion().setFromUnitVectors(upright.clone().normalize(), new T.Vector3(0, 1, 0));
}

export function trunkUp(world: Point[], out = new T.Vector3()) {
  const shoulder = toCharacter(world[L.shoulder.left]).add(toCharacter(world[L.shoulder.right]));
  const hip = toCharacter(world[L.hip.left]).add(toCharacter(world[L.hip.right]));
  return out.subVectors(shoulder, hip).normalize();
}

// Bone directions come from the camera; bone lengths stay the character's own.
// The lower foot is then put on the floor, so lifts and pivots read naturally.
export function retarget(world: Point[], travel: { x: number; z: number }, memory: Memory,
  out: Joints = emptyJoints(), correction: T.Quaternion = new T.Quaternion(), minVisibility = 0.5) {
  tilt = correction;
  const hipL = corrected(world[L.hip.left], tilt), hipR = corrected(world[L.hip.right], tilt);
  const shoulderMid = corrected(world[L.shoulder.left], tilt).add(corrected(world[L.shoulder.right], tilt)).multiplyScalar(0.5);
  const hipMid = hipL.clone().add(hipR).multiplyScalar(0.5);
  out.up.subVectors(shoulderMid, hipMid);
  if (out.up.lengthSq() < 1e-6) out.up.set(0, 1, 0);
  out.up.normalize();
  // Which way the trunk faces comes from depth, the model's weakest reading. The shoulder line
  // is half again as wide as the hip line, so adding it steadies the heading.
  out.left.subVectors(hipL, hipR)
    .add(corrected(world[L.shoulder.left], tilt)).sub(corrected(world[L.shoulder.right], tilt));
  if (out.left.lengthSq() < 1e-6) out.left.set(1, 0, 0);
  out.left.normalize();
  out.pelvis.set(0, 0, 0);

  const hip = new T.Vector3(), shoulder = new T.Vector3();
  for (const side of ["left", "right"] as const) {
    hipPoint(out, side, hip);
    const thigh = direction(world, L.hip[side], L.knee[side], memory.thigh[side], minVisibility);
    const shin = direction(world, L.knee[side], L.ankle[side], memory.shin[side], minVisibility);
    out.knee[side].copy(hip).addScaledVector(thigh, THIGH);
    out.ankle[side].copy(out.knee[side]).addScaledVector(shin, SHIN);

    shoulderPoint(out, side, shoulder);
    const upper = direction(world, L.shoulder[side], L.elbow[side], memory.upperArm[side], minVisibility * 0.8);
    const fore = direction(world, L.elbow[side], L.wrist[side], memory.forearm[side], minVisibility * 0.8);
    out.elbow[side].copy(shoulder).addScaledVector(upper, UPPER_ARM);
    out.hand[side].copy(out.elbow[side]).addScaledVector(fore, FOREARM);

    const heel = world[L.heel[side]], toe = world[L.toe[side]];
    if (Math.min(heel.visibility ?? 1, toe.visibility ?? 1) >= minVisibility) {
      toCharacter(heel, a);
      toCharacter(toe, b);
      b.sub(a);
      const flat = Math.hypot(b.x, b.z);
      if (flat > 1e-3) out.foot[side].yaw = Math.atan2(b.x, b.z);
      out.foot[side].pitch = T.MathUtils.clamp(Math.atan2(-b.y, Math.max(flat, 1e-3)) - 0.1, 0, 0.7);
    }
  }

  const lowest = Math.min(out.ankle.left.y, out.ankle.right.y) - ANKLE_HEIGHT;
  const shift = new T.Vector3(travel.x, -lowest, travel.z);
  for (const point of [out.pelvis, out.knee.left, out.knee.right, out.ankle.left, out.ankle.right,
    out.elbow.left, out.elbow.right, out.hand.left, out.hand.right]) point.add(shift);
  return out;
}

/** How far the trunk turned about the vertical between two sets of world landmarks, in radians. */
export function turnBetween(before: Point[], after: Point[]) {
  const heading = (w: Point[]) => Math.atan2(
    (w[L.hip.left].z - w[L.hip.right].z) + (w[L.shoulder.left].z - w[L.shoulder.right].z),
    (w[L.hip.left].x - w[L.hip.right].x) + (w[L.shoulder.left].x - w[L.shoulder.right].x));
  const turn = heading(after) - heading(before);
  return Math.atan2(Math.sin(turn), Math.cos(turn));
}

// The landmarks needed before the character is drawn at all.
export function bodyVisible(image: Point[], minVisibility = 0.5) {
  return [11, 12, 23, 24].every(i => (image[i]?.visibility ?? 0) >= minVisibility);
}

export function feetVisible(image: Point[], minVisibility = 0.5) {
  return [25, 26, 27, 28].every(i => (image[i]?.visibility ?? 0) >= minVisibility &&
    image[i].y > 0.01 && image[i].y < 0.99 && image[i].x > 0.01 && image[i].x < 0.99);
}

// Square to the camera: the hip line has little depth compared with its width.
export function facingCamera(world: Point[]) {
  const dx = world[23].x - world[24].x, dz = world[23].z - world[24].z;
  return Math.abs(dz) < Math.abs(dx) * 0.45;
}

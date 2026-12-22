import * as T from "three";
import { bodySpan } from "./body-span";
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

export type StepReading = { lift: number; leftDepth: number; rightDepth: number };
export type Calibration = { hipX: number; invTorso: number; invSpan: number; focal: number; tilt: T.Quaternion; standing: StepReading };

// Image metrics are in pixels so the camera's aspect ratio drops out.
export function imageMetrics(image: Point[], width: number, height: number) {
  const hipX = (image[23].x + image[24].x) / 2 * width;
  const hipY = (image[23].y + image[24].y) / 2 * height;
  const shoulderX = (image[11].x + image[12].x) / 2 * width;
  const shoulderY = (image[11].y + image[12].y) / 2 * height;
  return { hipX, torso: Math.max(1, Math.hypot(shoulderX - hipX, shoulderY - hipY)) };
}

// The pad's front camera is roughly 65 degrees wide. Only depth travel depends on it.
export function focalPixels(width: number, fieldOfView = 65 * Math.PI / 180) {
  return width / 2 / Math.tan(fieldOfView / 2);
}

// Root travel in character metres. The torso's pixel length converts pixels to metres,
// so the student's real size cancels out; its change over time gives depth.
export function rootTravel(image: Point[], width: number, height: number, calib: Calibration, feet = feetVisible(image)) {
  const { hipX, torso } = imageMetrics(image, width, height);
  const x = (hipX - calib.hipX) * SHOULDER_RISE / torso;
  let z = calib.focal * SHOULDER_RISE * (calib.invTorso - 1 / torso);
  // A few pixels of hip bob can cancel the entire first stride. Prefer the
  // longer span, but limit its influence when bending down or losing a shoe.
  const span = feet ? bodySpan(image) * height : 0;
  if (span > torso && calib.invSpan > 0) {
    const standingHeight = SHOULDER_RISE + THIGH + SHIN - 0.05;
    const fromGround = calib.focal * standingHeight * (calib.invSpan - 1 / span);
    z += 0.72 * T.MathUtils.clamp(fromGround - z, -0.3, 0.3);
  }
  // Make short steps readable without amplifying standing jitter or long walks.
  z += Math.sign(z) * T.MathUtils.clamp((Math.abs(z) - 0.025) * 0.45, 0, 0.17);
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

// Signed ankle height difference in character metres. Using the full measured
// leg length keeps a short dancer's step visible without scaling the whole body.
export function measureStep(world: Point[]): StepReading {
  const length = (i: number, j: number) => toCharacter(world[i], a).distanceTo(toCharacter(world[j], b));
  const legs = (length(23, 25) + length(25, 27) + length(24, 26) + length(26, 28)) / 2;
  const scale = T.MathUtils.clamp((THIGH + SHIN) / legs, 0.85, 1.35);
  return {
    lift: (world[L.ankle.right].y - world[L.ankle.left].y) * scale,
    leftDepth: (world[L.hip.left].z - world[L.ankle.left].z) * scale,
    rightDepth: (world[L.hip.right].z - world[L.ankle.right].z) * scale,
  };
}

// Normalising each leg bone separately loses much of a short walking step.
// Keep the lateral stride and bend the knees to reach the measured heights.
function matchStep(j: Joints, lift: number, standing: StepReading) {
  const sides = ["left", "right"] as const;
  const hips = { left: hipPoint(j, "left"), right: hipPoint(j, "right") };
  const axis = new T.Vector3(), bend = new T.Vector3();
  const forward = new T.Vector3().crossVectors(j.left, j.up).normalize();
  // A low or high camera can put both ankles behind the hips at rest.
  // Fade out this front-view correction when turning into a pivot.
  const facing = Math.max(0, forward.z) ** 2;
  const reach = THIGH + SHIN;
  const height = (side: Side) => Math.max(0, side === "left" ? lift : -lift);
  let floor = Math.min(j.ankle.left.y, j.ankle.right.y);
  for (const side of sides) {
    const foot = j.ankle[side], hip = hips[side];
    const depth = side === "left" ? standing.leftDepth : standing.rightDepth;
    const maxDepth = Math.sqrt(Math.max(0, reach ** 2 - (foot.x - hip.x) ** 2));
    foot.z = hip.z + T.MathUtils.clamp(foot.z - hip.z - depth * facing, -maxDepth, maxDepth);
    const horizontalSq = (foot.x - hip.x) ** 2 + (foot.z - hip.z) ** 2;
    const vertical = Math.sqrt(Math.max(0, reach ** 2 - horizontalSq));
    floor = Math.max(floor, hip.y - vertical - height(side));
  }
  for (const side of sides) {
    const foot = j.ankle[side], knee = j.knee[side], hip = hips[side];
    foot.y = floor + height(side);
    axis.subVectors(foot, hip);
    const distance = axis.length();
    if (distance < 1e-5) continue;
    axis.divideScalar(distance);
    // Keep the tracked knee direction, with a forward bias near full extension.
    bend.subVectors(knee, hip).projectOnPlane(axis);
    if (bend.dot(forward) < 0) bend.set(0, 0, 0);
    bend.addScaledVector(forward, 0.08).projectOnPlane(axis).normalize();
    const along = (THIGH ** 2 - SHIN ** 2 + distance ** 2) / (2 * distance);
    knee.copy(hip).addScaledVector(axis, along).addScaledVector(bend, Math.sqrt(Math.max(0, THIGH ** 2 - along ** 2)));
  }
}

// Bone directions come from the camera; bone lengths stay the character's own.
// The lower foot is then put on the floor, so lifts and pivots read naturally.
export function retarget(world: Point[], travel: { x: number; z: number }, memory: Memory,
  out: Joints = emptyJoints(), correction: T.Quaternion = new T.Quaternion(), minVisibility = 0.5,
  step?: { lift?: number; standing: StepReading }) {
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

  if (step) {
    // When an ankle disappears use the last trusted bone directions, but
    // keep the depth correction so the shoe doesn't jump towards the camera.
    let lift = out.ankle.left.y - out.ankle.right.y;
    if (step.lift !== undefined && Number.isFinite(step.lift)) {
      const delta = step.lift - step.standing.lift;
      // Suppress standing jitter without exaggerating large lifts.
      const amount = Math.max(0, Math.abs(delta) - 0.016);
      lift = Math.sign(delta) * Math.min(0.55, amount + Math.min(0.01, amount * 0.2));
    }
    matchStep(out, lift, step.standing);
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

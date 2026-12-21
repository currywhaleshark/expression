import * as T from "three";
import type { SequenceBlock } from "./choreography";
import type { DancePose } from "./dance-motion";
import { ANKLE_HEIGHT, FOREARM, HIP_HALF, SHOULDER_HALF, SHOULDER_RISE, THIGH, UPPER_ARM, emptyJoints, sideSign, type Joints } from "./rig";

export type LessonId = "conga" | "crossPoint" | "hully" | "grapevine" | "pivot";

// The five textbook steps. Each lesson travels out and back so it loops in place.
export const lessons: { id: LessonId; name: string; sequence: SequenceBlock[] }[] = [
  { id: "conga", name: "콩가 워크", sequence: [{ uid: "c", moveId: "conga", counts: 8, facing: "front" }] },
  { id: "crossPoint", name: "크로스 포인트", sequence: [
    { uid: "x1", moveId: "crossPoint", counts: 4, facing: "front" },
    { uid: "x2", moveId: "crossPoint", counts: 4, facing: "front", opposite: true }] },
  { id: "hully", name: "헐리걸리", sequence: [{ uid: "h", moveId: "hully", counts: 8, facing: "front" }] },
  { id: "grapevine", name: "바인 스텝", sequence: [{ uid: "g", moveId: "grapevine", counts: 8, facing: "front" }] },
  // Four left quarter-turns make one full turn, as in the textbook video.
  { id: "pivot", name: "피벗", sequence: [{ uid: "p", moveId: "pivot", counts: 8, facing: "front" }] },
];

const yAxis = new T.Vector3(0, 1, 0);

// Hands on the waist, elbows bent out to the side and a little back (pelvis-local, +x = left).
const akimbo = Object.fromEntries((["left", "right"] as const).map(side => {
  const sign = sideSign[side];
  const shoulder = new T.Vector3(sign * SHOULDER_HALF, SHOULDER_RISE, 0);
  const hand = new T.Vector3(sign * 0.215, 0.1, 0.02);
  const reach = shoulder.distanceTo(hand);
  const along = (UPPER_ARM ** 2 - FOREARM ** 2 + reach ** 2) / (2 * reach);
  const axis = hand.clone().sub(shoulder).normalize();
  const pole = new T.Vector3(sign, 0, -0.35);
  pole.addScaledVector(axis, -pole.dot(axis)).normalize();
  const elbow = shoulder.clone().addScaledVector(axis, along)
    .addScaledVector(pole, Math.sqrt(Math.max(0, UPPER_ARM ** 2 - along ** 2)));
  return [side, { elbow, hand }];
})) as Record<"left" | "right", { elbow: T.Vector3; hand: T.Vector3 }>;

// Same pelvis drop, knee bend and arm swing as the editor's 3D demo, expressed as joints.
// Arms swing only in the hully gully; every other textbook step keeps the hands on the hips.
export function demoJoints(pose: DancePose, out: Joints = emptyJoints()): Joints {
  let hipY = 0.895 - pose.arc * 0.025;
  for (const side of ["left", "right"] as const) {
    const hipX = pose.center.x + Math.cos(pose.yaw) * sideSign[side] * HIP_HALF;
    const hipZ = pose.center.z - Math.sin(pose.yaw) * sideSign[side] * HIP_HALF;
    const horizontal = Math.hypot(hipX - pose[side].x, hipZ - pose[side].z);
    hipY = Math.min(hipY, pose[side].y + ANKLE_HEIGHT + Math.sqrt(Math.max(0.01, 0.85 ** 2 - horizontal ** 2)));
  }
  out.pelvis.set(pose.center.x, hipY, pose.center.z);
  out.up.set(0, 1, 0);
  out.left.set(Math.cos(pose.yaw), 0, -Math.sin(pose.yaw));
  const toWorld = (local: T.Vector3, target: T.Vector3) =>
    target.copy(local).applyAxisAngle(yAxis, pose.yaw).add(out.pelvis);
  const ankle = new T.Vector3(), hip = new T.Vector3(), axis = new T.Vector3(), bend = new T.Vector3();
  const knee = new T.Vector3(), local = new T.Vector3();
  for (const side of ["left", "right"] as const) {
    const foot = pose[side], sign = sideSign[side];
    const heelRise = Math.sin(foot.pitch) * 0.165;
    ankle.set(foot.x, foot.y + heelRise + ANKLE_HEIGHT, foot.z).sub(out.pelvis).applyAxisAngle(yAxis, -pose.yaw);
    hip.set(sign * HIP_HALF, 0, 0);
    axis.subVectors(ankle, hip);
    const distance = axis.length();
    axis.normalize();
    bend.set(0, 0, 1).addScaledVector(axis, -axis.z).normalize();
    knee.copy(hip).lerp(ankle, 0.5).addScaledVector(bend, Math.sqrt(Math.max(0, THIGH ** 2 - (distance / 2) ** 2)));
    toWorld(knee, out.knee[side]);
    toWorld(ankle, out.ankle[side]);
    if (pose.handsOnHips) {
      toWorld(akimbo[side].elbow, out.elbow[side]);
      toWorld(akimbo[side].hand, out.hand[side]);
    } else {
      const swing = T.MathUtils.clamp(-ankle.z * 0.68, -0.14, 0.14) + pose.arm * sign;
      toWorld(local.set(sign * 0.272, 0.22, swing - 0.015), out.elbow[side]);
      toWorld(local.set(sign * 0.28, 0.02 + Math.abs(swing) * 0.3, 0.075 + swing * 1.35), out.hand[side]);
    }
    out.foot[side].yaw = foot.yaw;
    out.foot[side].pitch = foot.pitch;
  }
  return out;
}

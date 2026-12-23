import type { Point } from "./retarget";
import type { Joints } from "./rig";

export const CROP_MS = 1500;
const COAST_MS = 360;
const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

type Spot = { x: number; y: number };
export function inFrame(p: Spot) {
  return p.x > .01 && p.x < .99 && p.y > .01 && p.y < .99;
}

/** Shoulders may also be above the picture when the missing upper body was filled in. */
export function shoulderInFrame(p: Spot, filled: boolean) {
  return inFrame(p) || (filled && p.x > .01 && p.x < .99 && p.y <= .01);
}

// Use visible joints only. A low-confidence ankle in the middle of the
// picture is not evidence of stepping out of the frame.
export function legView(p: Point[], world: Point[], filled = false) {
  const seen = (i: number) => p[i] && inFrame(p[i]) && (p[i].visibility ?? 0) >= .5;
  if (![23, 24].every(seen) || ![11, 12].every(i => p[i] && shoulderInFrame(p[i], filled) && (p[i].visibility ?? 0) >= .5)) return;
  const hip = (p[23].y + p[24].y) / 2;
  const torso = hip - (p[11].y + p[12].y) / 2;
  if (torso < .05) return;
  const cropped = !seen(27) || !seen(28);
  if (cropped && ![27, 28].some(i => !seen(i) && p[i] &&
    (p[i].y >= .92 || p[i].x <= .08 || p[i].x >= .92))) return;
  const dx = world[11].x - world[12].x, dz = world[11].z - world[12].z;
  if (!(Math.hypot(dx, dz) > .12)) return;
  const knees = seen(25) && seen(26);
  return { torso, hipX: -(p[23].x + p[24].x) / 2, yaw: Math.atan2(dz, dx), cropped,
    knee: knees ? (p[25].y - p[26].y) / torso : undefined,
    gap: knees ? p[25].x - p[26].x : undefined };
}
export type LegView = NonNullable<ReturnType<typeof legView>> & { croppedSince?: number };

// This state belongs to the display only. Never feed predicted joints back
// into calibration, the landmark filters, or the judge.
export class PoseBridge {
  private lastFeet = -Infinity;
  private lift = 0;
  private lastBody = -Infinity;
  private lastDraw = 0;
  private x = 0;
  private z = 0;
  private vx = 0;
  private vz = 0;

  reset() {
    this.lastFeet = this.lastBody = -Infinity;
    this.vx = this.vz = 0;
  }

  // Signed ankle lift is positive on the left. Image Y grows downwards.
  footLift(time: number, view: LegView | undefined, measured: number | undefined, restKnee: number) {
    if (measured !== undefined) {
      this.lastFeet = time;
      this.lift = measured;
      return measured;
    }
    const age = time - this.lastFeet;
    if (!view?.cropped || age < 0 || age > CROP_MS || view.knee === undefined) return;
    const fromKnees = clamp((restKnee - view.knee) * .85, .24);
    return fromKnees + (this.lift - fromKnees) * Math.exp(-age / 100);
  }

  remember(time: number, joints: Joints) {
    const { x, z } = joints.pelvis;
    const dt = time - this.lastBody;
    if (dt > 0 && dt <= COAST_MS) {
      const weight = 1 - Math.exp(-dt / 95);
      this.vx += (clamp((x - this.x) * 1000 / dt, 1.4) - this.vx) * weight;
      this.vz += (clamp((z - this.z) * 1000 / dt, 1.4) - this.vz) * weight;
    } else this.vx = this.vz = 0;
    this.x = x;
    this.z = z;
    this.lastDraw = this.lastBody = time;
  }

  // Coast to a stop on a brief dropout. Keep bone lengths and the floor
  // intact, and measure the timeout from the last real pose, never a guess.
  coast(time: number, joints: Joints) {
    const age = time - this.lastBody;
    if (time < this.lastDraw || age > COAST_MS) {
      this.reset();
      return null;
    }
    const distance = .12 * (Math.exp((this.lastBody - this.lastDraw) / 120) - Math.exp(-age / 120));
    this.lastDraw = time;
    for (const p of [joints.pelvis, joints.knee.left, joints.knee.right, joints.ankle.left, joints.ankle.right,
      joints.elbow.left, joints.elbow.right, joints.hand.left, joints.hand.right]) {
      p.x += this.vx * distance;
      p.z += this.vz * distance;
    }
    return joints;
  }
}

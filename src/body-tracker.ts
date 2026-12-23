import * as T from "three";
import { OneEuro } from "./one-euro";
import { bodySpan } from "./body-span";
import { inFrame, legView, shoulderInFrame, PoseBridge, type LegView } from "./occlusion";
import {
  bodyVisible, facingCamera, feetVisible, focalPixels, freshMemory, imageMetrics, retarget, rootTravel, turnBetween,
  measureStep, tiltCorrection, trunkUp, type Calibration, type Point, type StepReading,
} from "./retarget";
import { emptyJoints, type Joints } from "./rig";

export type TrackStatus = "none" | "many" | "partial" | "feet" | "calibrating" | "ok";
export type TrackFrame = {
  joints: Joints | null;
  status: TrackStatus;
  image: Point[] | null;
  calibrated: boolean;
  view?: LegView;
  /** The head was out of the picture and an earlier upper body stood in for it. */
  filled: boolean;
  /** When the frame was captured, on the performance.now() clock. */
  time: number;
  /** Unfiltered model output for every person seen: the judges read these. */
  people: Point[][];
  world: Point[][];
};

const CALIBRATION_FRAMES = 15;
// A quick half turn takes about half a second, some 15 degrees a frame. Four times that is a glitch.
const MAX_TURN_PER_FRAME = 60 * Math.PI / 180;
const MAX_DOUBTED = 8;

// Turns what the pose model saw into the drawn body and the frame the judges read. It
// touches neither the camera nor the page, so recorded landmarks can be replayed through it.
export function createBodyTracker() {
  const worldFilters = Array.from({ length: 33 * 3 }, () => new OneEuro(1.4, 0.6));
  // A short step can peak between two frames on a tablet. Follow the ankle
  // difference faster than the torso without speeding up the entire skeleton.
  const liftFilter = new OneEuro(3.2, 1.5);
  const travelFilters = [new OneEuro(0.9, 0.8), new OneEuro(0.7, 0.85)];
  const memory = freshMemory();
  const joints = emptyJoints();
  const bridge = new PoseBridge();
  let croppedSince: number | undefined;
  let restKnee = 0;
  let calib: Calibration | null = null;
  let samples: (StepReading & { hipX: number; invTorso: number; invSpan: number; knee: number; up: T.Vector3 })[] = [];
  // The last landmarks that were believed, and how many frames in a row were not.
  let trusted: Point[] | null = null, doubted = 0;

  function recalibrate() {
    calib = null;
    samples = [];
    trusted = null;
    doubted = 0;
    croppedSince = undefined;
    bridge.reset();
    liftFilter.reset();
    travelFilters.forEach(f => f.reset());
  }

  /** `time` is when the frame was captured, `seconds` when it was read: always increasing. */
  function read(people: Point[][], worlds: Point[][], time: number, seconds: number, width: number, height: number,
    filled = false): TrackFrame {
    const raw = { time, people, world: worlds, calibrated: !!calib, filled };
    // Preserve the start of a dropout even when a new four-beat window begins.
    croppedSince ??= time;
    if (people.length === 0) return { ...raw, joints: bridge.coast(time, joints), status: "none", image: null };
    const image = people[0];
    if (people.length > 1) {
      bridge.reset();
      return { ...raw, joints: null, status: "many", image };
    }
    if (!bodyVisible(image) || ![23, 24].every(i => inFrame(image[i])) ||
      ![11, 12].every(i => shoulderInFrame(image[i], filled))) {
      return { ...raw, joints: bridge.coast(time, joints), status: "partial", image };
    }

    // Now and then the model swaps left and right for a frame, which reads as the body
    // spinning half a turn in a thirtieth of a second. Nobody turns that fast: such a frame
    // is not drawn, and the body holds its last pose. A turn that stays is believed after
    // a moment, so a real pivot still comes through.
    let seen = worlds[0];
    // A filled-in upper body always faces the camera, so there any reversed frame is a swap.
    const glitch = trusted && (filled ? seen[11].x < seen[12].x
      : doubted < MAX_DOUBTED && Math.abs(turnBetween(trusted, seen)) > MAX_TURN_PER_FRAME);
    if (trusted && glitch) {
      doubted++;
      seen = trusted;
    } else {
      doubted = 0;
      trusted = seen;
    }
    const world = seen.map((p, i) => {
      // The model may still emit high-confidence coordinates outside the
      // image. Don't let those pull a limb away or bias its return.
      if (i >= 25 && (!inFrame(image[i]) || (image[i].visibility ?? 1) < .5)) {
        for (let k = 0; k < 3; k++) worldFilters[i * 3 + k].reset();
        return { ...p, visibility: 0 };
      }
      return {
        x: worldFilters[i * 3].filter(p.x, seconds),
        y: worldFilters[i * 3 + 1].filter(p.y, seconds),
        z: worldFilters[i * 3 + 2].filter(p.z, seconds),
        visibility: image[i].visibility ?? p.visibility,
      };
    });
    const feet = feetVisible(image);
    const view: LegView | undefined = legView(image, raw.world[0], filled);
    if (view?.cropped) view.croppedSince = croppedSince;
    else if (view || feet) croppedSince = undefined;
    const step = feet ? measureStep(seen) : null;

    if (!calib) {
      if (step && facingCamera(world)) {
        const { hipX, torso } = imageMetrics(image, width, height);
        samples.push({ hipX, invTorso: 1 / torso, invSpan: 1 / Math.max(1, bodySpan(image) * height),
          knee: view?.knee ?? 0, up: trunkUp(world), ...step });
      } else samples = [];
      if (samples.length >= CALIBRATION_FRAMES) {
        const mean = (key: Exclude<keyof typeof samples[number], "up">) => samples.reduce((s, v) => s + v[key], 0) / samples.length;
        restKnee = mean("knee");
        const up = samples.reduce((sum, v) => sum.add(v.up), new T.Vector3());
        calib = { hipX: mean("hipX"), invTorso: mean("invTorso"), invSpan: mean("invSpan"), focal: focalPixels(width), tilt: tiltCorrection(up),
          standing: {
            lift: T.MathUtils.clamp(mean("lift"), -0.035, 0.035),
            leftDepth: T.MathUtils.clamp(mean("leftDepth"), -0.22, 0.22),
            rightDepth: T.MathUtils.clamp(mean("rightDepth"), -0.22, 0.22),
          } };
      }
    }
    const root = calib ? rootTravel(image, width, height, calib, feet) : { x: 0, z: 0 };
    const travel = { x: travelFilters[0].filter(root.x, seconds), z: travelFilters[1].filter(root.z, seconds) };
    const lift = calib ? bridge.footLift(time, view, step ? step.lift - calib.standing.lift : undefined, restKnee) : undefined;
    if (lift === undefined) liftFilter.reset();
    retarget(world, travel, memory, joints, calib?.tilt, 0.5,
      calib ? { lift: lift === undefined ? undefined : liftFilter.filter(lift, seconds) + calib.standing.lift,
        standing: calib.standing } : undefined);
    if (calib) bridge.remember(time, joints);
    return { ...raw, joints, view, status: !feet ? "feet" : calib ? "ok" : "calibrating", image, calibrated: !!calib };
  }

  return { read, recalibrate };
}

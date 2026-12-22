import { startPoseRunner } from "./pose-runner";
import type { PoseData } from "./pose-detector";
import * as T from "three";
import { OneEuro } from "./one-euro";
import { bodySpan } from "./body-span";
import { inFrame, legView, PoseBridge, type LegView } from "./occlusion";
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
  /** When the frame was captured, on the performance.now() clock. */
  time: number;
  /** Unfiltered model output for every person seen: the judges read these. */
  people: Point[][];
  world: Point[][];
};

export type TrackerStats = { poseFps: number; inferenceMs: number; delegate: "GPU" | "CPU"; threaded: boolean };

const CALIBRATION_FRAMES = 15;
// A quick half turn takes about half a second, some 15 degrees a frame. Four times that is a glitch.
const MAX_TURN_PER_FRAME = 60 * Math.PI / 180;
const MAX_DOUBTED = 8;

export async function startTracker(video: HTMLVideoElement, source: MediaStream,
  onFrame: (frame: TrackFrame) => void, preferCpu = false, poll = false, lite = false) {
  video.srcObject = source;
  video.muted = true;
  video.playsInline = true;
  await video.play();

  let runner = await startPoseRunner(preferCpu, lite);
  const stats: TrackerStats = { poseFps: 0, inferenceMs: 0, delegate: runner.delegate, threaded: runner.threaded };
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
  let stopped = false, callback: number | undefined, raf = 0;
  let lastMedia = -1, frameCount = 0, windowStart = performance.now(), lastStamp = 0;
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

  let busy = false;
  async function analyse(now: number, time = now) {
    // Skip stale frames instead of queuing work behind a slow inference.
    // Bound the local fallback even if the first (warm-up) frame took seconds.
    const interval = runner.threaded ? (lite ? 48 : 24) : Math.min(125, Math.max(60, stats.inferenceMs + 16));
    if (busy || now - lastStamp < interval) return;
    busy = true;
    const stamp = Math.max(now, lastStamp + 1);
    lastStamp = stamp;
    const began = performance.now();
    let result: PoseData;
    try {
      result = await runner.detect(video, stamp, lite);
    } catch (error) {
      if (stopped) return;
      if (!runner.threaded) throw error;
      console.warn("Pose frame transfer failed, using local detection", error);
      const fallback = await startPoseRunner(preferCpu, lite, false);
      if (stopped) { fallback.close(); return; }
      runner.close();
      runner = fallback;
      stats.delegate = runner.delegate;
      stats.threaded = false;
      return;
    } finally {
      busy = false;
    }
    if (stopped) return;
    const spent = performance.now() - began;
    stats.inferenceMs = stats.inferenceMs ? stats.inferenceMs * 0.9 + spent * 0.1 : spent;
    frameCount++;
    if (began - windowStart >= 1000) {
      stats.poseFps = frameCount * 1000 / (began - windowStart);
      frameCount = 0;
      windowStart = began;
    }
    const raw = { time, people: result.landmarks as Point[][], world: result.worldLandmarks as Point[][], calibrated: !!calib };
    const people = result.landmarks.length;
    // Preserve the start of a dropout even when a new four-beat window begins.
    croppedSince ??= time;
    if (people === 0) return onFrame({ ...raw, joints: bridge.coast(time, joints), status: "none", image: null });
    const image = result.landmarks[0] as Point[];
    if (people > 1) {
      bridge.reset();
      return onFrame({ ...raw, joints: null, status: "many", image });
    }
    if (!bodyVisible(image) || ![11,12,23,24].every(i => inFrame(image[i]))) {
      return onFrame({ ...raw, joints: bridge.coast(time, joints), status: "partial", image });
    }

    const seconds = stamp / 1000;
    // Now and then the model swaps left and right for a frame, which reads as the body
    // spinning half a turn in a thirtieth of a second. Nobody turns that fast: such a frame
    // is not drawn, and the body holds its last pose. A turn that stays is believed after
    // a moment, so a real pivot still comes through.
    let seen = result.worldLandmarks[0] as Point[];
    if (trusted && doubted < MAX_DOUBTED && Math.abs(turnBetween(trusted, seen)) > MAX_TURN_PER_FRAME) {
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
    const width = video.videoWidth || 640, height = video.videoHeight || 480;
    const feet = feetVisible(image);
    const view: LegView | undefined = legView(image, raw.world[0]);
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
    onFrame({ ...raw, joints, view, status: !feet ? "feet" : calib ? "ok" : "calibrating", image, calibrated: !!calib });
  }

  function onVideoFrame(now: number, metadata: VideoFrameCallbackMetadata) {
    if (stopped) return;
    // Judge a movement by when the camera saw it, not when the frame reached the page.
    const capture = metadata.captureTime;
    const time = capture !== undefined && capture > 0 && capture <= now ? capture : metadata.presentationTime;
    void analyse(now, time).catch(console.error);
    callback = video.requestVideoFrameCallback(onVideoFrame);
  }
  function onAnimation(now: number) {
    if (stopped) return;
    if (video.readyState >= 2 && video.currentTime !== lastMedia) {
      lastMedia = video.currentTime;
      void analyse(now).catch(console.error);
    }
    raf = nextFrame(onAnimation);
  }
  // `poll` reads frames on a timer: a page that is not being drawn gets no frame callbacks.
  const nextFrame = (run: FrameRequestCallback) =>
    poll ? window.setTimeout(() => run(performance.now()), 16) : requestAnimationFrame(run);
  if (!poll && typeof video.requestVideoFrameCallback === "function") callback = video.requestVideoFrameCallback(onVideoFrame);
  else raf = nextFrame(onAnimation);

  return {
    stats,
    recalibrate,
    setLite(on: boolean) { lite = on; },
    stop() {
      stopped = true;
      if (callback !== undefined) video.cancelVideoFrameCallback(callback);
      cancelAnimationFrame(raf);
      clearTimeout(raf);
      runner.close();
      source.getTracks().forEach(track => track.stop());
      video.srcObject = null;
    },
  };
}
export type Tracker = Awaited<ReturnType<typeof startTracker>>;

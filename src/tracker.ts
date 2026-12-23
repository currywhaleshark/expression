import { startPoseRunner } from "./pose-runner";
import type { PoseData } from "./pose-detector";
import { createBodyTracker, type TrackFrame } from "./body-tracker";
import type { Point } from "./retarget";
import { createTopFill, sameDancer } from "./top-fill";

export type { TrackFrame, TrackStatus } from "./body-tracker";
export type TrackerStats = { poseFps: number; inferenceMs: number; delegate: "GPU" | "CPU"; threaded: boolean };

export async function startTracker(video: HTMLVideoElement, source: MediaStream,
  onFrame: (frame: TrackFrame) => void, preferCpu = false, poll = false, lite = false) {
  video.srcObject = source;
  video.muted = true;
  video.playsInline = true;
  await video.play();

  let runner = await startPoseRunner(preferCpu, lite);
  const stats: TrackerStats = { poseFps: 0, inferenceMs: 0, delegate: runner.delegate, threaded: runner.threaded };
  let stopped = false, callback: number | undefined, raf = 0;
  let lastMedia = -1, frameCount = 0, windowStart = performance.now(), lastStamp = 0;
  const body = createBodyTracker(), top = createTopFill();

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
    const picture = top.draw(video, time);
    let result: PoseData;
    try {
      result = await runner.detect(picture.canvas, stamp, lite);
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
    let people = top.toFrame(result.landmarks as Point[][]), world = result.worldLandmarks as Point[][];
    if (picture.filled && sameDancer(people)) { people = people.slice(0, 1); world = world.slice(0, 1); }
    const frame = body.read(people, world, time, stamp / 1000, video.videoWidth || 640, video.videoHeight || 480, picture.filled);
    if (people.length === 1) top.follow(people[0], world[0], time, frame.status === "ok");
    onFrame(frame);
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
    recalibrate() { body.recalibrate(); top.reset(); },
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

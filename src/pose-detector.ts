import type { PoseLandmarkerResult } from "@mediapipe/tasks-vision";

export type Delegate = "GPU" | "CPU";
export type PoseData = Pick<PoseLandmarkerResult, "landmarks" | "worldLandmarks">;
export type PoseRequest =
  | { type: "init"; root: string; preferCpu: boolean }
  | { type: "frame"; image: VideoFrame | ImageBitmap; stamp: number };
export type PoseReply =
  | { type: "ready"; delegate: Delegate }
  | { type: "result"; pose: PoseData }
  | { type: "error"; message: string };

export async function loadDetector(root: string, preferCpu: boolean) {
  const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
  const files = await FilesetResolver.forVisionTasks(root);
  const create = (delegate: Delegate) => PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: root + "/pose_landmarker_lite.task", delegate },
    runningMode: "VIDEO", numPoses: 2, outputSegmentationMasks: false,
  });
  if (!preferCpu) {
    try { return { detector: await create("GPU"), delegate: "GPU" as const }; }
    catch { /* Some devices support WebGL but not the GPU delegate. */ }
  }
  return { detector: await create("CPU"), delegate: "CPU" as const };
}

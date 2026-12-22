import type { PoseLandmarkerResult, ImageSource } from "@mediapipe/tasks-vision";

export type Delegate = "GPU" | "CPU";
export type PoseData = Pick<PoseLandmarkerResult, "landmarks" | "worldLandmarks">;
export type PoseRequest =
  | { type: "init"; root: string; preferCpu: boolean; lite: boolean }
  | { type: "frame"; image: VideoFrame | ImageBitmap; stamp: number; lite: boolean };
export type PoseReply =
  | { type: "ready"; delegate: Delegate }
  | { type: "result"; pose: PoseData }
  | { type: "error"; message: string };

export async function loadDetector(root: string, preferCpu: boolean, lite: boolean) {
  const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
  const files = await FilesetResolver.forVisionTasks(root);
  const create = (delegate: Delegate) => PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: root + "/pose_landmarker_lite.task", delegate },
    runningMode: "VIDEO", numPoses: lite ? 1 : 2, outputSegmentationMasks: false,
  });
  let delegate: Delegate = preferCpu ? "CPU" : "GPU";
  let detector;
  try { detector = await create(delegate); }
  catch (error) {
    if (preferCpu) throw error;
    delegate = "CPU";
    detector = await create(delegate);
  }
  return {
    delegate,
    async detect(image: ImageSource, stamp: number, nextLite: boolean): Promise<PoseData> {
      // Only change the graph between frames, never during an in-flight detection.
      if (nextLite !== lite) {
        await detector.setOptions({ numPoses: nextLite ? 1 : 2 });
        lite = nextLite;
      }
      return detector.detectForVideo(image, stamp);
    },
    close() { detector.close(); },
  };
}

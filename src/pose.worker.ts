let detector: import("@mediapipe/tasks-vision").PoseLandmarker;
const reply = (message: import("./pose-detector").PoseReply) => self.postMessage(message);

// MediaPipe loads its local WASM glue with importScripts, so this is a classic worker.
self.onmessage = async ({ data }: MessageEvent<import("./pose-detector").PoseRequest>) => {
  try {
    if (data.type === "init") {
      const { loadDetector } = await import("./pose-detector");
      const loaded = await loadDetector(data.root, data.preferCpu);
      detector = loaded.detector;
      reply({ type: "ready", delegate: loaded.delegate });
    } else {
      const { landmarks, worldLandmarks } = detector.detectForVideo(data.image, data.stamp);
      reply({ type: "result", pose: { landmarks, worldLandmarks } });
    }
  } catch (error) {
    reply({ type: "error", message: String(error) });
  } finally {
    if (data.type === "frame") data.image.close();
  }
};

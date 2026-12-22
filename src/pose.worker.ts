let detector: Awaited<ReturnType<typeof import("./pose-detector").loadDetector>>;
const reply = (message: import("./pose-detector").PoseReply) => self.postMessage(message);

// MediaPipe loads its local WASM glue with importScripts, so this is a classic worker.
self.onmessage = async ({ data }: MessageEvent<import("./pose-detector").PoseRequest>) => {
  try {
    if (data.type === "init") {
      const { loadDetector } = await import("./pose-detector");
      detector = await loadDetector(data.root, data.preferCpu, data.lite);
      reply({ type: "ready", delegate: detector.delegate });
    } else {
      const { landmarks, worldLandmarks } = await detector.detect(data.image, data.stamp, data.lite);
      reply({ type: "result", pose: { landmarks, worldLandmarks } });
    }
  } catch (error) {
    reply({ type: "error", message: String(error) });
  } finally {
    if (data.type === "frame") data.image.close();
  }
};

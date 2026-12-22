import { loadDetector, type Delegate, type PoseData, type PoseReply, type PoseRequest } from "./pose-detector";

type Runner = {
  delegate: Delegate;
  threaded: boolean;
  detect(video: HTMLVideoElement, stamp: number): Promise<PoseData>;
  close(): void;
};

export async function startPoseRunner(preferCpu: boolean, useWorker = true): Promise<Runner> {
  const root = new URL("pose", document.baseURI).href;
  if (useWorker && typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined") {
    try { return await startWorker(root, preferCpu); }
    catch (error) { console.warn("Pose worker unavailable, using local detection", error); }
  }
  const { detector, delegate } = await loadDetector(root, preferCpu);
  return {
    delegate, threaded: false,
    async detect(video, stamp) { return detector.detectForVideo(video, stamp); },
    close() { detector.close(); },
  };
}

async function startWorker(root: string, preferCpu: boolean): Promise<Runner> {
  const worker = new Worker(new URL("./pose.worker.ts", import.meta.url));
  let closed = false;
  // The tracker allows only one request at a time, so replies cannot queue up.
  function request(data: PoseRequest) {
    return new Promise<PoseReply>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<PoseReply>) =>
        data.type === "error" ? reject(new Error(data.message)) : resolve(data);
      worker.onerror = event => {
        event.preventDefault();
        reject(new Error(event.message));
      };
      worker.onmessageerror = () => reject(new Error("Invalid pose worker reply"));
      worker.postMessage(data, data.type === "frame" ? [data.image] : []);
    });
  }
  try {
    const init = await request({ type: "init", root, preferCpu });
    if (init.type !== "ready") throw new Error("Pose worker did not start");
    return {
      delegate: init.delegate, threaded: true,
      async detect(video, stamp) {
        const image = typeof VideoFrame === "function"
          ? new VideoFrame(video, { timestamp: Math.round(stamp * 1000) })
          : await createImageBitmap(video);
        try {
          if (closed) throw new Error("Stopped");
          const reply = await request({ type: "frame", image, stamp });
          if (reply.type !== "result") throw new Error("Missing pose result");
          return reply.pose;
        } finally {
          image.close(); // Also release the local frame if transfer failed.
        }
      },
      close() { closed = true; worker.terminate(); },
    };
  } catch (error) {
    worker.terminate();
    throw error;
  }
}

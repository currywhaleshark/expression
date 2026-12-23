import { loadDetector, type Delegate, type PoseData, type PoseReply, type PoseRequest } from "./pose-detector";

type Runner = {
  delegate: Delegate;
  threaded: boolean;
  detect(picture: HTMLCanvasElement, stamp: number, lite: boolean): Promise<PoseData>;
  close(): void;
};

export async function startPoseRunner(preferCpu: boolean, lite: boolean, useWorker = true): Promise<Runner> {
  const root = new URL("pose", document.baseURI).href;
  if (useWorker && typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined") {
    try { return await startWorker(root, preferCpu, lite); }
    catch (error) { console.warn("Pose worker unavailable, using local detection", error); }
  }
  return { ...await loadDetector(root, preferCpu, lite), threaded: false };
}

async function startWorker(root: string, preferCpu: boolean, lite: boolean): Promise<Runner> {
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
    const init = await request({ type: "init", root, preferCpu, lite });
    if (init.type !== "ready") throw new Error("Pose worker did not start");
    let useFrames = typeof VideoFrame === "function";
    async function send(image: VideoFrame | ImageBitmap, stamp: number, lite: boolean) {
      try {
        if (closed) throw new Error("Stopped");
        const reply = await request({ type: "frame", image, stamp, lite });
        if (reply.type !== "result") throw new Error("Missing pose result");
        return reply.pose;
      } finally {
        image.close(); // Also release the local frame if transfer failed.
      }
    }
    return {
      delegate: init.delegate, threaded: true,
      async detect(picture, stamp, lite) {
        if (useFrames) {
          try {
            return await send(new VideoFrame(picture, { timestamp: Math.round(stamp * 1000) }), stamp, lite);
          } catch (error) {
            // Some mobile browsers expose VideoFrame but cannot transfer it.
            // Try a bitmap before giving up the worker entirely.
            if (closed || typeof createImageBitmap !== "function") throw error;
            useFrames = false;
            stamp++;
          }
        }
        return send(await createImageBitmap(picture), stamp, lite);
      },
      close() { closed = true; worker.terminate(); },
    };
  } catch (error) {
    worker.terminate();
    throw error;
  }
}

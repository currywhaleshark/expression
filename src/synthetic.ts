import * as T from "three";
import { makeRoom } from "./stage";
import { createCharacter, type Joints } from "./rig";

// Test input without a webcam: a fixed classroom camera films a 3D dancer and the
// canvas stream is fed to the pose model like a real camera. Open with ?source=synthetic.
export function createSyntheticCamera(width = 640, height = 480) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  Object.assign(canvas.style, { position: "fixed", left: "0", top: "0", width: "160px", height: "120px",
    opacity: "0.01", pointerEvents: "none", zIndex: "-1" });
  document.body.append(canvas);
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(width, height, false);
  const scene = new T.Scene();
  makeRoom(scene, 0xf2f2ee);
  const dancer = createCharacter(scene, 0x5a6fd6);
  const camera = new T.PerspectiveCamera(49, width / height, 0.05, 30);
  camera.position.set(0, 1.0, 3.9);
  camera.lookAt(0, 0.86, 0);
  const stream = canvas.captureStream(30);
  return {
    stream,
    draw(j: Joints) { dancer.draw(j); renderer.render(scene, camera); },
    dispose() { renderer.dispose(); canvas.remove(); },
  };
}

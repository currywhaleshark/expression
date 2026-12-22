import * as T from "three";
import { createBlockyCharacter } from "./blocky";
import { paintBackdrop } from "./backdrop";
import { disposeBody } from "./characters";
import { createCharacter, type Joints } from "./rig";

export type Body = {
  root: T.Object3D; draw(j: Joints): void; setGhost(on: boolean): void;
};

export function makeRoom(scene: T.Scene, background = 0xe9f0ef) {
  scene.background = new T.Color(background);
  scene.fog = new T.Fog(background, 6, 13);
  scene.add(new T.HemisphereLight(0xfff8ed, 0xb2cac6, 2.25));
  const sun = new T.DirectionalLight(0xfff2d9, 2.2);
  sun.position.set(-3, 5, 3);
  scene.add(sun);
  const floor = new T.Mesh(new T.PlaneGeometry(40, 40), new T.MeshStandardMaterial({ color: 0xc6d9d5, roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const grid = new T.GridHelper(32, 64, 0x729b94, 0xabcbc5);
  grid.position.y = 0.002;
  scene.add(grid);
}

function panel(shirtColor: number, coach = false) {
  const scene = new T.Scene();
  scene.add(new T.HemisphereLight(0xfff8fb, 0xc3c1ff, 2.15));
  const key = new T.DirectionalLight(0xfff0da, 2.1);
  key.position.set(-3, 5, 4);
  const rim = new T.DirectionalLight(coach ? 0x28edff : 0xff59de, 3.3);
  rim.position.set(2, 2, -4);
  scene.add(key, rim);
  // The body can be swapped for a loaded model; callers keep talking to `character`.
  let body: Body = coach ? createBlockyCharacter(scene, {
    skin: 0xbf7751, hair: 0x221937, shirt: 0x00bbca, pants: 0x443580,
    accent: 0x50ffed, face: "shades", top: "headphones", badge: "bolt",
  }) : createCharacter(scene, shirtColor);
  let ghost = false;
  const character = {
    draw: (j: Joints) => body.draw(j),
    setGhost(on: boolean) { ghost = on; body.setGhost(on); },
  };
  function setBody(make: (scene: T.Scene, color: number) => Body) {
    const next = make(scene, shirtColor);
    scene.remove(body.root);
    disposeBody(body);
    body = next;
    body.setGhost(ghost);
  }
  const camera = new T.PerspectiveCamera(34, 1, 0.05, 30);
  // Aimed below the waist and a step back, so the floor under the feet stays clear of the cue.
  const target = new T.Vector3(0, 0.90, 0);
  // The camera only drifts once the dancer leaves the middle, so travel stays visible.
  function follow(center: T.Vector3) {
    const dx = center.x - target.x;
    const travel = T.MathUtils.clamp(camera.aspect - .38, .17, .55);
    if (Math.abs(dx) > travel) target.x += (dx - Math.sign(dx) * travel) * 0.25;
    // Leave the first strides visible. Return to the same view on the way
    // back instead of keeping the offset from the farthest forward step.
    const followZ = center.z - T.MathUtils.clamp(center.z, -0.8, 0.8);
    target.z += (followZ - target.z) * 0.2;
    camera.position.set(target.x, 1.62, target.z + 5.4);
    camera.lookAt(target);
  }
  follow(target);
  return { scene, camera, character, follow, setBody };
}

export function createStage(host: HTMLElement, lite = false) {
  paintBackdrop(host.querySelector<HTMLCanvasElement>("#backdrop")!);
  const renderer = new T.WebGLRenderer({ antialias: !lite, alpha: true });
  const displayRatio = Math.min(window.devicePixelRatio, 1.5);
  let tracking = false;
  renderer.setScissorTest(true);
  host.appendChild(renderer.domElement);
  const demo = panel(0x167d79, true);
  const me = panel(0xd9822b);
  let mirrored = true;

  // The beat indicators change every frame. Reading layout after those writes
  // would force the browser to recalculate styles before drawing the stage.
  let width = 0, height = 0;
  function measureStage() {
    width = host.clientWidth;
    height = host.clientHeight;
    host.style.setProperty("--sw", width / 100 + "px");
    host.style.setProperty("--sh", height / 100 + "px");
    updateResolution();
  }
  function updateResolution() {
    const normal = tracking ? Math.min(displayRatio, 1) : displayRatio;
    const ratio = lite ? Math.min(0.75, 840 / Math.max(width, height, 1)) : normal;
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
  }
  measureStage();
  new ResizeObserver(measureStage).observe(host);

  function render() {
    if (!width || !height) return;
    const canvas = renderer.domElement;
    if (canvas.width !== Math.floor(width * renderer.getPixelRatio()) ||
      canvas.height !== Math.floor(height * renderer.getPixelRatio())) renderer.setSize(width, height, false);
    const half = Math.floor(width / 2);
    // When mirrored the whole canvas is flipped with CSS, so the demo is drawn on the right half.
    const order = mirrored ? [me, demo] : [demo, me];
    order.forEach((p, i) => {
      const x = i * half, w = i ? width - half : half;
      renderer.setViewport(x, 0, w, height);
      renderer.setScissor(x, 0, w, height);
      p.camera.aspect = w / height;
      // Keep a side step in frame on a tall, narrow phone.
      p.camera.zoom = Math.min(1, p.camera.aspect * 1.52);
      p.camera.updateProjectionMatrix();
      renderer.render(p.scene, p.camera);
    });
  }

  return {
    demo, me, render,
    // Leave the score and other DOM text at native resolution.
    setTracking(on: boolean) { tracking = on; updateResolution(); },
    setLite(on: boolean) { lite = on; updateResolution(); },
    drawDemo(j: Joints) { demo.character.draw(j); demo.follow(j.pelvis); },
    drawMe(j: Joints) { me.character.draw(j); me.follow(j.pelvis); },
    /** Gives "me" another body. The demo keeps the built-in one. */
    setMyBody(make: (scene: T.Scene, color: number) => Body) { me.setBody(make); },
    setMirror(on: boolean) {
      mirrored = on;
      renderer.domElement.style.transform = on ? "scaleX(-1)" : "";
    },
  };
}

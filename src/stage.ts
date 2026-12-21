import * as T from "three";
import { disposeBody } from "./characters";
import { createCharacter, type Joints } from "./rig";

export type Body = {
  root: T.Object3D; draw(j: Joints): void; setGhost(on: boolean): void;
  /** How much smaller than the joints the body is drawn. Its steps shrink with it. */
  size?: number;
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

function panel(shirtColor: number) {
  const scene = new T.Scene();
  makeRoom(scene);
  // The body can be swapped for a loaded model; callers keep talking to `character`.
  let body: Body = createCharacter(scene, shirtColor), ghost = false;
  const character = {
    draw: (j: Joints) => body.draw(j),
    size: () => body.size ?? 1,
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
  const target = new T.Vector3(0, 0.82, 0);
  // The camera only drifts once the dancer leaves the middle, so travel stays visible.
  function follow(center: T.Vector3) {
    const dx = center.x - target.x, dz = center.z - target.z;
    if (Math.abs(dx) > 0.55) target.x += (dx - Math.sign(dx) * 0.55) * 0.2;
    if (Math.abs(dz) > 0.6) target.z += (dz - Math.sign(dz) * 0.6) * 0.2;
    camera.position.set(target.x, 1.62, target.z + 4.9);
    camera.lookAt(target);
  }
  follow(target);
  return { scene, camera, character, follow, setBody };
}

export function createStage(host: HTMLElement) {
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setScissorTest(true);
  host.appendChild(renderer.domElement);
  const demo = panel(0x167d79);
  const me = panel(0xd9822b);
  let mirrored = true, demoInset = 0;
  const center = new T.Vector3();

  function render() {
    const width = host.clientWidth, height = host.clientHeight;
    if (!width || !height) return;
    const canvas = renderer.domElement;
    if (canvas.width !== Math.round(width * renderer.getPixelRatio()) ||
      canvas.height !== Math.round(height * renderer.getPixelRatio())) renderer.setSize(width, height, false);
    const half = Math.floor(width / 2);
    // When mirrored the whole canvas is flipped with CSS, so the demo is drawn on the right half.
    const order = mirrored ? [me, demo] : [demo, me];
    order.forEach((p, i) => {
      const x = i * half, w = i ? width - half : half;
      renderer.setViewport(x, 0, w, height);
      renderer.setScissor(x, 0, w, height);
      p.camera.aspect = w / height;
      // Something covers the left edge of the demo's side: centre the demo in what is left.
      // The mirrored canvas is flipped afterwards, so there the picture moves the other way.
      const shift = p === demo ? Math.min(demoInset, w * 0.6) / 2 : 0;
      if (shift) p.camera.setViewOffset(w, height, mirrored ? shift : -shift, 0, w, height);
      else p.camera.clearViewOffset();
      p.camera.updateProjectionMatrix();
      renderer.render(p.scene, p.camera);
    });
  }

  return {
    demo, me, render,
    drawDemo(j: Joints) { demo.character.draw(j); demo.follow(j.pelvis); },
    drawMe(j: Joints) { me.character.draw(j); me.follow(center.copy(j.pelvis).multiplyScalar(me.character.size())); },
    /** Gives "me" another body. The demo keeps the built-in one. */
    setMyBody(make: (scene: T.Scene, color: number) => Body) { me.setBody(make); },
    /** Width in CSS pixels that an overlay takes from the left edge of the demo's side. */
    setDemoInset(width: number) { demoInset = width; },
    setMirror(on: boolean) {
      mirrored = on;
      renderer.domElement.style.transform = on ? "scaleX(-1)" : "";
    },
  };
}

import * as T from "three";
import { createCharacter, type Joints } from "./rig";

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
  const character = createCharacter(scene, shirtColor);
  const camera = new T.PerspectiveCamera(34, 1, 0.05, 30);
  const target = new T.Vector3(0, 0.94, 0);
  // The camera only drifts once the dancer leaves the middle, so travel stays visible.
  function follow(center: T.Vector3) {
    const dx = center.x - target.x, dz = center.z - target.z;
    if (Math.abs(dx) > 0.55) target.x += (dx - Math.sign(dx) * 0.55) * 0.2;
    if (Math.abs(dz) > 0.6) target.z += (dz - Math.sign(dz) * 0.6) * 0.2;
    camera.position.set(target.x, 1.62, target.z + 4.4);
    camera.lookAt(target);
  }
  follow(target);
  return { scene, camera, character, follow };
}

export function createStage(host: HTMLElement) {
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setScissorTest(true);
  host.appendChild(renderer.domElement);
  const demo = panel(0x167d79);
  const me = panel(0xd9822b);
  let mirrored = true;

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
      p.camera.updateProjectionMatrix();
      renderer.render(p.scene, p.camera);
    });
  }

  return {
    demo, me, render,
    drawDemo(j: Joints) { demo.character.draw(j); demo.follow(j.pelvis); },
    drawMe(j: Joints) { me.character.draw(j); me.follow(j.pelvis); },
    setMirror(on: boolean) {
      mirrored = on;
      renderer.domElement.style.transform = on ? "scaleX(-1)" : "";
    },
  };
}

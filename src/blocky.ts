import * as T from "three";
import { ANKLE_HEIGHT, hipPoint, shoulderPoint, trunkBasis, type Joints, type Side } from "./rig";

// A character built from boxes, moved by the same joints as the others.
// Every part is a scaled copy of one cube, so a whole avatar costs about thirty boxes.

export type BlockLook = {
  skin: number; shirt: number; pants: number; hair: number; accent: number;
  face: "smile" | "wink" | "shades" | "cat" | "robot";
  top: "hair" | "cap" | "cat" | "crown" | "headphones" | "pigtails" | "antenna";
  badge: "star" | "heart" | "bolt" | "stripe";
};

const LIMB = 0.118, LEG = 0.15, OVERLAP = 0.035;
const HEAD = { w: 0.34, h: 0.3, d: 0.3, y: 0.7 };
const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

function picture(width: number, height: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  draw(canvas.getContext("2d")!);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  return texture;
}

function faceTexture(look: BlockLook) {
  return picture(136, 120, c => {
    c.fillStyle = hex(look.skin); c.fillRect(0, 0, 136, 120);
    c.lineCap = "round"; c.lineJoin = "round";
    const dark = look.face === "robot" ? "#1d2a33" : "#2a2224";
    c.fillStyle = c.strokeStyle = dark;
    const eye = (x: number) => { c.beginPath(); c.roundRect(x - 7, 46, 14, 22, 6); c.fill(); };
    if (look.face === "robot") {
      c.fillRect(22, 40, 92, 34);
      c.fillStyle = "#5fe3d2"; c.fillRect(34, 48, 20, 18); c.fillRect(82, 48, 20, 18);
      c.fillStyle = dark; for (let i = 0; i < 5; i++) c.fillRect(42 + i * 11, 88, 7, 12);
      return;
    }
    if (look.face === "shades") {
      c.beginPath(); c.roundRect(20, 42, 44, 26, 7); c.roundRect(72, 42, 44, 26, 7); c.fill();
      c.fillRect(60, 48, 16, 7);
    } else {
      eye(42);
      if (look.face === "wink") { c.lineWidth = 6; c.beginPath(); c.moveTo(84, 60); c.quadraticCurveTo(94, 50, 104, 60); c.stroke(); }
      else eye(94);
    }
    c.lineWidth = 6;
    if (look.face === "cat") {
      c.beginPath(); c.moveTo(62, 76); c.lineTo(74, 76); c.lineTo(68, 83); c.closePath(); c.fill();
      c.lineWidth = 4;
      c.beginPath(); c.moveTo(68, 83); c.quadraticCurveTo(60, 96, 50, 88); c.moveTo(68, 83); c.quadraticCurveTo(76, 96, 86, 88); c.stroke();
      c.lineWidth = 3;
      for (const s of [-1, 1]) for (const dy of [-5, 5]) { c.beginPath(); c.moveTo(68 + s * 30, 84); c.lineTo(68 + s * 56, 84 + dy); c.stroke(); }
    } else {
      c.beginPath(); c.moveTo(48, 84); c.quadraticCurveTo(68, 104, 88, 84); c.stroke();
    }
  });
}

function shirtTexture(look: BlockLook) {
  return picture(144, 184, c => {
    c.fillStyle = hex(look.shirt); c.fillRect(0, 0, 144, 184);
    c.fillStyle = "#fff8e6";
    const x = 72, y = 84;
    c.beginPath();
    if (look.badge === "stripe") { c.fillRect(0, 62, 144, 20); c.fillRect(0, 94, 144, 20); return; }
    if (look.badge === "star") {
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 15 : 36, a = -Math.PI / 2 + i * Math.PI / 5;
        c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
    } else if (look.badge === "heart") {
      c.moveTo(x, y + 32);
      c.bezierCurveTo(x - 62, y - 8, x - 26, y - 50, x, y - 18);
      c.bezierCurveTo(x + 26, y - 50, x + 62, y - 8, x, y + 32);
    } else {
      c.moveTo(x + 10, y - 40); c.lineTo(x - 26, y + 6); c.lineTo(x - 2, y + 6);
      c.lineTo(x - 12, y + 42); c.lineTo(x + 26, y - 8); c.lineTo(x + 2, y - 8);
    }
    c.closePath(); c.fill();
  });
}

export function createBlockyCharacter(parent: T.Object3D, look: BlockLook) {
  const paint = (color: number) => new T.MeshStandardMaterial({ color, roughness: 0.8 });
  const skin = paint(look.skin), shirt = paint(look.shirt), pants = paint(look.pants);
  const hair = paint(look.hair), accent = paint(look.accent), sole = paint(0x363e4b);
  const cube = new T.BoxGeometry(1, 1, 1);
  const root = new T.Group(), torso = new T.Group();
  root.add(torso);
  parent.add(root);

  function box(at: T.Object3D, material: T.Material | T.Material[], w: number, h: number, d: number, x = 0, y = 0, z = 0) {
    const mesh = new T.Mesh(cube, material);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    at.add(mesh);
    return mesh;
  }
  // Box faces are ordered +x, -x, +y, -y, +z, -z: the picture goes on the front.
  const front = (plain: T.Material, texture: T.Texture) =>
    [plain, plain, plain, plain, new T.MeshStandardMaterial({ map: texture, roughness: 0.8 }), plain];

  box(torso, pants, 0.36, 0.14, 0.2, 0, 0, 0);
  box(torso, front(shirt, shirtTexture(look)), 0.36, 0.46, 0.2, 0, 0.3, 0);
  const head = new T.Group();
  head.position.y = HEAD.y;
  torso.add(head);
  box(head, front(skin, faceTexture(look)), HEAD.w, HEAD.h, HEAD.d);

  if (look.top !== "antenna") {
    box(head, hair, 0.36, 0.1, 0.32, 0, 0.12, 0);
    box(head, hair, 0.36, 0.24, 0.06, 0, 0.03, -0.14);
  }
  if (look.top === "cap") {
    box(head, accent, 0.37, 0.09, 0.33, 0, 0.135, 0);
    box(head, accent, 0.3, 0.026, 0.15, 0, 0.1, 0.22);
  } else if (look.top === "cat") {
    for (const s of [-1, 1]) box(head, accent, 0.09, 0.09, 0.07, s * 0.115, 0.21, 0);
  } else if (look.top === "crown") {
    box(head, accent, 0.3, 0.05, 0.26, 0, 0.19, 0);
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) box(head, accent, 0.06, 0.06, 0.06, sx * 0.12, 0.24, sz * 0.1);
  } else if (look.top === "headphones") {
    box(head, sole, 0.4, 0.03, 0.06, 0, 0.185, 0);
    for (const s of [-1, 1]) {
      box(head, sole, 0.03, 0.14, 0.06, s * 0.185, 0.12, 0);
      box(head, accent, 0.05, 0.13, 0.13, s * 0.195, 0, 0);
    }
  } else if (look.top === "pigtails") {
    for (const s of [-1, 1]) {
      box(head, accent, 0.05, 0.05, 0.05, s * 0.19, 0.07, -0.04);
      box(head, hair, 0.09, 0.2, 0.09, s * 0.225, -0.03, -0.04);
    }
  } else {
    box(head, sole, 0.025, 0.1, 0.025, 0, 0.2, 0);
    box(head, accent, 0.065, 0.065, 0.065, 0, 0.27, 0);
    for (const s of [-1, 1]) box(head, sole, 0.04, 0.09, 0.09, s * 0.19, 0, 0);
  }

  return bindBlockBody(root, torso, () => ({
    thigh: box(root, pants, 1, 1, 1), calf: box(root, pants, 1, 1, 1),
    sleeve: box(root, shirt, 1, 1, 1), forearm: box(root, skin, 1, 1, 1), hand: box(root, skin, 1, 1, 1),
  }));
}

type BlockLimbs = { thigh: T.Mesh; calf: T.Mesh; sleeve: T.Mesh; forearm: T.Mesh; hand: T.Mesh };

// Both block styles use centred unit cubes for limbs. Keep the same joints, stride and
// coloured shoes as the coach, including when one foot crosses in front of the other.
export function bindBlockBody(root: T.Group, torso: T.Group, makeLimbs: (side: Side) => BlockLimbs) {
  const cube = new T.BoxGeometry(1, 1, 1);
  function makeSide(side: Side, shoeColor: number) {
    const shoe = new T.Group();
    root.add(shoe);
    function layer(color: number, height: number, y: number) {
      const mesh = new T.Mesh(cube, new T.MeshStandardMaterial({ color, roughness: 0.8 }));
      mesh.scale.set(0.156, height, 0.27);
      mesh.position.set(0, y, 0.045);
      shoe.add(mesh);
    }
    layer(0x363e4b, 0.03, 0.015);
    layer(shoeColor, 0.085, 0.072);
    const shadow = new T.Mesh(new T.CircleGeometry(1, 20),
      new T.MeshBasicMaterial({ color: 0x59766d, transparent: true, opacity: 0.19, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(0.1, 0.17, 1);
    root.add(shadow);
    return { ...makeLimbs(side), shoe, shadow };
  }
  const parts = { left: makeSide("left", 0x245fa4), right: makeSide("right", 0xd45130) };

  const X = new T.Vector3(), Y = new T.Vector3(), Z = new T.Vector3(), M = new T.Matrix4();
  const hip = new T.Vector3(), shoulder = new T.Vector3();
  let forward = new T.Vector3(), up = new T.Vector3();
  // Stretches a box from a to b. Its front keeps facing the way the trunk faces; a limb that
  // points that way itself leans on "up" instead, so the box never spins around its own length.
  function connect(mesh: T.Mesh, a: T.Vector3, b: T.Vector3, width: number, before = OVERLAP, after = OVERLAP) {
    Y.subVectors(b, a);
    const length = Y.length();
    if (length < 1e-5) return;
    Y.divideScalar(length);
    Z.copy(forward).addScaledVector(Y, -forward.dot(Y)).addScaledVector(up, 0.2).addScaledVector(Y, -0.2 * up.dot(Y));
    if (Z.lengthSq() < 1e-8) Z.set(1, 0, 0).addScaledVector(Y, -Y.x);
    Z.normalize();
    X.crossVectors(Y, Z);
    mesh.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, Z));
    mesh.position.copy(a).lerp(b, 0.5).addScaledVector(Y, (after - before) / 2);
    mesh.scale.set(width, length + before + after, width);
  }

  function draw(j: Joints) {
    const basis = trunkBasis(j.up, j.left);
    forward = basis.z; up = basis.y;
    torso.quaternion.setFromRotationMatrix(M.makeBasis(basis.x, basis.y, basis.z));
    torso.position.copy(j.pelvis);
    for (const side of ["left", "right"] as const) {
      const p = parts[side];
      hipPoint(j, side, hip);
      shoulderPoint(j, side, shoulder);
      connect(p.thigh, hip, j.knee[side], LEG, 0);
      connect(p.calf, j.knee[side], j.ankle[side], LEG, OVERLAP, 0);
      connect(p.sleeve, shoulder, j.elbow[side], LIMB, 0.05);
      connect(p.forearm, j.elbow[side], j.hand[side], LIMB - 0.012, OVERLAP, 0);
      connect(p.hand, j.elbow[side], j.hand[side], LIMB, 0, 0.09);
      // The hand is the last stretch of the forearm, a little wider than it.
      p.hand.scale.y = 0.1;
      p.hand.position.copy(j.hand[side]).addScaledVector(Y, 0.04);
      const foot = j.foot[side];
      p.shoe.position.set(j.ankle[side].x, j.ankle[side].y - ANKLE_HEIGHT, j.ankle[side].z);
      p.shoe.rotation.set(foot.pitch, foot.yaw, 0, "YXZ");
      p.shadow.position.set(j.ankle[side].x, 0.004, j.ankle[side].z + 0.03);
      p.shadow.rotation.z = foot.yaw;
    }
  }

  let ghost: boolean | null = null;
  function setGhost(on: boolean) {
    if (ghost === on) return;
    ghost = on;
    root.traverse(object => {
      if (!(object instanceof T.Mesh)) return;
      for (const material of (Array.isArray(object.material) ? object.material : [object.material]) as T.Material[]) {
        if (material.userData.baseOpacity === undefined) material.userData.baseOpacity = material.opacity;
        material.transparent = on || material.userData.baseOpacity < 1;
        material.opacity = on ? Math.min(0.28, material.userData.baseOpacity) : material.userData.baseOpacity;
        material.depthWrite = !on && material.userData.baseOpacity === 1;
      }
    });
  }

  return { root, draw, setGhost };
}

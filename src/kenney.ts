import * as T from "three";
import { ANKLE_HEIGHT, HIP_HALF, SHIN, THIGH, hipPoint, shoulderPoint, trunkBasis, type Joints } from "./rig";

// Kenney's "Blocky Characters" (CC0, www.kenney.nl): six textured boxes with no knees or elbows.
// Each leg and arm box is cut in two here, so the avatar bends where the dance bends, and it
// is scaled so its legs are as long as the built-in character's. That makes it a tall, broad
// figure, so the whole avatar is then drawn smaller (`size`) to stand like the others.

type UV = [number, number];
type Part = { min: T.Vector3; max: T.Vector3; uv: Map<string, UV> };
export type KenneyModel = { parts: Map<string, Part>; texture: T.Texture };

const AXES = ["x", "y", "z"] as const;
const cornerKey = (axis: number, side: number, b: number, c: number) => `${axis}${side > 0 ? "+" : "-"}${b > 0 ? "+" : "-"}${c > 0 ? "+" : "-"}`;

// Reads the boxes of an OBJ file: for every part its bounds and the texture point at each
// corner of each of its six faces.
function parseParts(text: string) {
  const positions: number[][] = [], uvs: UV[] = [];
  const triangles = new Map<string, [number, number][][]>();
  let group = "";
  for (const line of text.split("\n")) {
    const [kind, ...rest] = line.trim().split(/\s+/);
    if (kind === "v") positions.push(rest.slice(0, 3).map(Number));
    else if (kind === "vt") uvs.push([Number(rest[0]), Number(rest[1])]);
    else if (kind === "g") group = rest[0];
    else if (kind === "f") {
      if (!triangles.has(group)) triangles.set(group, []);
      triangles.get(group)!.push(rest.map(corner => {
        const [v, vt] = corner.split("/").map(Number);
        return [v - 1, vt - 1];
      }));
    }
  }
  const parts = new Map<string, Part>();
  for (const [name, list] of triangles) {
    const min = new T.Vector3(Infinity, Infinity, Infinity), max = min.clone().negate(), p = new T.Vector3();
    for (const triangle of list) for (const [v] of triangle) { p.fromArray(positions[v]); min.min(p); max.max(p); }
    const uv = new Map<string, UV>();
    for (const triangle of list) {
      // The face a triangle lies on is the axis along which its three corners agree.
      const axis = [0, 1, 2].find(a => triangle.every(([v]) => Math.abs(positions[v][a] - positions[triangle[0][0]][a]) < 1e-4));
      if (axis === undefined) continue;
      const [b, c] = [0, 1, 2].filter(a => a !== axis);
      const middle = (a: number) => (min.getComponent(a) + max.getComponent(a)) / 2;
      for (const [v, vt] of triangle) {
        const at = positions[v];
        uv.set(cornerKey(axis, at[axis] - middle(axis), at[b] - middle(b), at[c] - middle(c)), uvs[vt]);
      }
    }
    parts.set(name, { min, max, uv });
  }
  return parts;
}

export async function loadKenney(objUrl: string, textureUrl: string): Promise<KenneyModel> {
  const [text, image] = await Promise.all([
    fetch(objUrl).then(response => {
      if (!response.ok) throw new Error(`${objUrl}: ${response.status}`);
      return response.text();
    }),
    new T.ImageLoader().loadAsync(textureUrl),
  ]);
  // The pictures are 1024 pixels square. Half that is plenty at this size and a quarter of the memory.
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  canvas.getContext("2d")!.drawImage(image, 0, 0, 512, 512);
  const texture = new T.Texture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapS = texture.wrapT = T.RepeatWrapping; // the file's texture points run below zero
  texture.needsUpdate = true;
  return { parts: parseParts(text), texture };
}

// The slice of a part between two heights, as a box around `pivot`. A limb's slice is turned
// half a turn about the front-back axis, so its +y runs down the limb from the pivot.
function slice(part: Part, top: number, bottom: number, pivot: T.Vector3, limb: boolean) {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  const lo = [part.min.x, bottom, part.min.z], hi = [part.max.x, top, part.max.z];
  const pivotAt = pivot.toArray(), turn = limb ? -1 : 1;
  const height = part.max.y - part.min.y;
  // The texture point on a face at a corner (signs b, c on the face's other two axes) and height y.
  function texturePoint(axis: number, side: number, b: number, c: number, y: number): UV {
    if (axis === 1) {
      // A cut end has no picture of its own: it takes the colour of the front at that height.
      const real = side > 0 ? Math.abs(y - part.max.y) < 1e-4 : Math.abs(y - part.min.y) < 1e-4;
      if (real) return part.uv.get(cornerKey(1, side, b, c))!;
      const left = texturePoint(2, 1, -1, 0, y), right = texturePoint(2, 1, 1, 0, y);
      return [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2];
    }
    // Side faces: axis 0 has other axes (y, z), axis 2 has (x, y). `b` is the sign on the
    // horizontal one; the vertical position comes from y.
    const key = (vertical: number) => axis === 0 ? cornerKey(0, side, vertical, b) : cornerKey(2, side, b, vertical);
    const up = part.uv.get(key(1))!, down = part.uv.get(key(-1))!;
    const t = (part.max.y - y) / height;
    return [up[0] + (down[0] - up[0]) * t, up[1] + (down[1] - up[1]) * t];
  }
  for (const axis of [0, 1, 2]) {
    const [b, c] = [0, 1, 2].filter(a => a !== axis);
    for (const side of [-1, 1]) {
      const start = position.length / 3, corners: T.Vector3[] = [];
      for (const [sb, sc] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const at = [0, 0, 0];
        at[axis] = side > 0 ? hi[axis] : lo[axis];
        at[b] = sb > 0 ? hi[b] : lo[b];
        at[c] = sc > 0 ? hi[c] : lo[c];
        // On a side face the horizontal axis is whichever of b, c is not y.
        const horizontal = axis === 0 ? sc : sb;
        const point = axis === 1 ? texturePoint(1, side, sb, sc, at[1]) : texturePoint(axis, side, horizontal, 0, at[1]);
        const local = new T.Vector3((at[0] - pivotAt[0]) * turn, (at[1] - pivotAt[1]) * turn, at[2] - pivotAt[2]);
        corners.push(local);
        position.push(local.x, local.y, local.z);
        uv.push(point[0], point[1]);
      }
      const out = new T.Vector3().setComponent(axis, side * (axis === 2 ? 1 : turn));
      for (let i = 0; i < 4; i++) normal.push(out.x, out.y, out.z);
      const facing = new T.Vector3().subVectors(corners[1], corners[0]).cross(new T.Vector3().subVectors(corners[2], corners[0])).dot(out);
      index.push(...(facing > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map(i => start + i));
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new T.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

export function createKenneyCharacter(parent: T.Object3D, model: KenneyModel) {
  const part = (name: string) => {
    const found = model.parts.get(name);
    if (!found) throw new Error(`캐릭터 파일에 ${name} 부분이 없어요.`);
    return found;
  };
  const leg = part("leg-left"), arm = part("arm-left"), trunk = part("torso");
  // File units to metres: the leg box runs from the hip to the sole.
  const unit = (THIGH + SHIN + ANKLE_HEIGHT) / (leg.max.y - leg.min.y);
  const knee = leg.max.y - THIGH / unit;
  const shoulderDrop = 0.1, armHalf = (arm.max.y - shoulderDrop - arm.min.y) / 2;
  const elbow = arm.max.y - shoulderDrop - armHalf;
  const height = (part("head").max.y - leg.min.y) * unit;
  /** Drawn smaller than it is built, so it stands about as tall as the built-in character. */
  const size = 1.82 / height;

  const material = new T.MeshStandardMaterial({ map: model.texture, roughness: 0.9 });
  const materials: T.Material[] = [material];
  const paint = (color: number) => { const m = new T.MeshStandardMaterial({ color, roughness: 0.8 }); materials.push(m); return m; };
  const root = new T.Group(), torso = new T.Group();
  root.scale.setScalar(size);
  root.add(torso);
  parent.add(root);
  const add = (at: T.Object3D, geometry: T.BufferGeometry) => {
    const mesh = new T.Mesh(geometry, material);
    mesh.scale.setScalar(unit);
    at.add(mesh);
    return mesh;
  };
  const pelvis = new T.Vector3(0, leg.max.y, 0);
  add(torso, slice(trunk, trunk.max.y, trunk.min.y, pelvis, false));
  add(torso, slice(part("head"), part("head").max.y, part("head").min.y, pelvis, false));

  const cube = new T.BoxGeometry(1, 1, 1), sole = paint(0x363e4b);
  const legWidth = (leg.max.x - leg.min.x) * unit, legDepth = (leg.max.z - leg.min.z) * unit;
  function makeSide(side: "left" | "right", shoeColor: number) {
    const legPart = part(`leg-${side}`), armPart = part(`arm-${side}`);
    const middle = (p: Part) => new T.Vector3((p.min.x + p.max.x) / 2, 0, (p.min.z + p.max.z) / 2);
    const hip = middle(legPart).setY(legPart.max.y), shoulder = middle(armPart).setY(armPart.max.y - shoulderDrop);
    const shoe = new T.Group();
    root.add(shoe);
    const box = (m: T.Material, w: number, h: number, d: number, y: number) => {
      const mesh = new T.Mesh(cube, m);
      mesh.scale.set(w, h, d);
      mesh.position.set(0, y, 0.06);
      shoe.add(mesh);
    };
    box(sole, legWidth + 0.03, 0.04, legDepth + 0.15, 0.02);
    box(paint(shoeColor), legWidth + 0.03, 0.13, legDepth + 0.15, 0.105);
    const shadow = new T.Mesh(new T.CircleGeometry(1, 20),
      new T.MeshBasicMaterial({ color: 0x59766d, transparent: true, opacity: 0.19, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(legWidth * 0.62, (legDepth + 0.15) * 0.62, 1);
    root.add(shadow);
    return {
      thigh: add(root, slice(legPart, legPart.max.y, knee, hip, true)),
      calf: add(root, slice(legPart, knee, legPart.min.y, hip.clone().setY(knee), true)),
      upper: add(root, slice(armPart, armPart.max.y, elbow, shoulder, true)),
      fore: add(root, slice(armPart, elbow, armPart.min.y, shoulder.clone().setY(elbow), true)),
      // Where this side's hip and shoulder sit in the trunk, in metres from the pelvis.
      hip: hip.clone().sub(pelvis).multiplyScalar(unit), shoulder: shoulder.clone().sub(pelvis).multiplyScalar(unit),
      shoe, shadow,
    };
  }
  const parts = { left: makeSide("left", 0x245fa4), right: makeSide("right", 0xd45130) };
  const armPiece = armHalf * unit;

  const X = new T.Vector3(), Y = new T.Vector3(), Z = new T.Vector3(), M = new T.Matrix4();
  let basis = trunkBasis(new T.Vector3(0, 1, 0), new T.Vector3(1, 0, 0));
  // Points a limb piece from `from` along `along`. Its front keeps facing the way the trunk
  // faces; a limb that points that way itself leans on "up" instead, so it never spins.
  function aim(mesh: T.Mesh, from: T.Vector3, along: T.Vector3) {
    Y.copy(along);
    Z.copy(basis.z).addScaledVector(Y, -basis.z.dot(Y)).addScaledVector(basis.y, 0.2).addScaledVector(Y, -0.2 * basis.y.dot(Y));
    if (Z.lengthSq() < 1e-8) Z.copy(basis.x);
    Z.normalize();
    X.crossVectors(Y, Z);
    mesh.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, Z));
    mesh.position.copy(from);
  }
  const inTrunk = (offset: T.Vector3, out: T.Vector3, j: Joints) =>
    out.copy(j.pelvis).addScaledVector(basis.x, offset.x).addScaledVector(basis.y, offset.y).addScaledVector(basis.z, offset.z);

  const a = new T.Vector3(), b = new T.Vector3(), d = new T.Vector3(), ours = new T.Vector3(), wide = new T.Vector3();
  function draw(j: Joints) {
    basis = trunkBasis(j.up, j.left);
    torso.quaternion.setFromRotationMatrix(M.makeBasis(basis.x, basis.y, basis.z));
    torso.position.copy(j.pelvis);
    for (const side of ["left", "right"] as const) {
      const p = parts[side], sign = side === "left" ? 1 : -1;
      // These legs are thick and sit further apart than the built-in ones: the whole leg
      // moves out by the difference, so feet together means legs side by side.
      wide.copy(basis.x).multiplyScalar(sign * (Math.abs(p.hip.x) - HIP_HALF));
      hipPoint(j, side, a).add(wide);
      b.copy(j.knee[side]).add(wide);
      aim(p.thigh, a, d.subVectors(b, a).normalize());
      a.copy(j.ankle[side]).add(wide);
      aim(p.calf, b, d.subVectors(a, b).normalize());
      const foot = j.foot[side];
      p.shoe.position.set(a.x, a.y - ANKLE_HEIGHT, a.z);
      p.shoe.rotation.set(foot.pitch, foot.yaw, 0, "YXZ");
      p.shadow.position.set(a.x, 0.004, a.z + 0.04);
      p.shadow.rotation.z = foot.yaw;
      // Arms keep the directions of ours, at this avatar's own shoulder and arm length.
      shoulderPoint(j, side, ours);
      inTrunk(p.shoulder, a, j);
      d.subVectors(j.elbow[side], ours).normalize();
      aim(p.upper, a, d);
      b.copy(a).addScaledVector(d, armPiece);
      aim(p.fore, b, d.subVectors(j.hand[side], j.elbow[side]).normalize());
    }
  }

  let ghost: boolean | null = null;
  function setGhost(on: boolean) {
    if (ghost === on) return;
    ghost = on;
    for (const m of materials) {
      m.transparent = on;
      m.opacity = on ? 0.28 : 1;
      m.depthWrite = !on;
    }
    for (const side of ["left", "right"] as const) parts[side].shadow.visible = !on;
  }

  return { root, draw, setGhost, size };
}

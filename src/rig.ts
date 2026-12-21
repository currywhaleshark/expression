import * as T from "three";

// Character space: +Y up, the character faces +Z, and its own left side is +X.
// The trunk is one rigid piece. Hips and shoulders hang off the pelvis frame;
// knees, ankles, elbows and hands are free points supplied by the caller.
export const HIP_HALF = 0.112;
export const SHOULDER_HALF = 0.205;
export const SHOULDER_RISE = 0.438;
export const THIGH = 0.43;
export const SHIN = 0.43;
export const UPPER_ARM = 0.23;
export const FOREARM = 0.21;
export const ANKLE_HEIGHT = 0.091;

export type Side = "left" | "right";
export type Limb = Record<Side, T.Vector3>;
export type Joints = {
  pelvis: T.Vector3;
  up: T.Vector3;
  left: T.Vector3;
  knee: Limb;
  ankle: Limb;
  elbow: Limb;
  hand: Limb;
  foot: Record<Side, { yaw: number; pitch: number }>;
};

export const sideSign: Record<Side, number> = { left: 1, right: -1 };

export function emptyJoints(): Joints {
  const v = () => new T.Vector3();
  return {
    pelvis: v(), up: new T.Vector3(0, 1, 0), left: new T.Vector3(1, 0, 0),
    knee: { left: v(), right: v() }, ankle: { left: v(), right: v() },
    elbow: { left: v(), right: v() }, hand: { left: v(), right: v() },
    foot: { left: { yaw: 0, pitch: 0 }, right: { yaw: 0, pitch: 0 } },
  };
}

// Orthonormal trunk frame. `left` is re-projected so it is perpendicular to `up`.
export function trunkBasis(up: T.Vector3, left: T.Vector3) {
  const y = up.clone().normalize();
  const x = left.clone().addScaledVector(y, -left.dot(y));
  if (x.lengthSq() < 1e-6) x.set(1, 0, 0);
  x.normalize();
  const z = new T.Vector3().crossVectors(x, y);
  return { x, y, z };
}

export function hipPoint(j: Joints, side: Side, out = new T.Vector3()) {
  const { x } = trunkBasis(j.up, j.left);
  return out.copy(j.pelvis).addScaledVector(x, sideSign[side] * HIP_HALF);
}

export function shoulderPoint(j: Joints, side: Side, out = new T.Vector3()) {
  const { x, y } = trunkBasis(j.up, j.left);
  return out.copy(j.pelvis).addScaledVector(y, SHOULDER_RISE).addScaledVector(x, sideSign[side] * SHOULDER_HALF);
}

export type Character = ReturnType<typeof createCharacter>;

export function createCharacter(parent: T.Object3D, shirtColor: number) {
  const paint = (color: number) => new T.MeshStandardMaterial({ color, roughness: 0.84 });
  const skin = paint(0xbc815e), hair = paint(0x352b31), shirt = paint(shirtColor);
  const trim = paint(0xe5f0db), pants = paint(0x273954), white = paint(0xfff6df);
  const rubber = paint(0x363e4b), rightColor = paint(0xd45130), leftColor = paint(0x245fa4);
  const sphere = new T.SphereGeometry(1, 20, 16);
  const limbGeo = new T.CylinderGeometry(0.86, 1, 1, 16);
  const root = new T.Group();
  parent.add(root);
  const torso = new T.Group();
  root.add(torso);

  function oval(at: T.Object3D, material: T.Material, x: number, y: number, z: number, w: number, h: number, d: number) {
    const mesh = new T.Mesh(sphere, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    at.add(mesh);
    return mesh;
  }
  function rod(material: T.Material) {
    const mesh = new T.Mesh(limbGeo, material);
    root.add(mesh);
    return mesh;
  }
  const yAxis = new T.Vector3(0, 1, 0), axis = new T.Vector3();
  function connect(mesh: T.Mesh, a: T.Vector3, b: T.Vector3, radius: number) {
    axis.subVectors(b, a);
    mesh.position.copy(a).lerp(b, 0.5);
    mesh.scale.set(radius, Math.max(axis.length(), 1e-4), radius);
    if (axis.lengthSq() > 1e-8) mesh.quaternion.setFromUnitVectors(yAxis, axis.normalize());
  }

  oval(torso, pants, 0, 0.03, 0, 0.195, 0.16, 0.14);
  oval(torso, shirt, 0, 0.28, 0, 0.235, 0.31, 0.153);
  oval(torso, trim, 0, 0.52, 0, 0.116, 0.046, 0.10);
  oval(torso, skin, 0, 0.56, 0, 0.075, 0.09, 0.071);
  oval(torso, skin, 0, 0.732, 0.009, 0.151, 0.187, 0.14);
  oval(torso, hair, 0, 0.831, -0.016, 0.157, 0.115, 0.146);
  oval(torso, hair, -0.074, 0.81, 0.081, 0.087, 0.055, 0.054);
  oval(torso, skin, 0, 0.717, 0.146, 0.034, 0.032, 0.035);
  for (const sign of [-1, 1]) {
    oval(torso, skin, sign * 0.148, 0.731, 0, 0.028, 0.045, 0.03);
    oval(torso, hair, sign * 0.055, 0.756, 0.133, 0.014, 0.019, 0.009);
    oval(torso, shirt, sign * SHOULDER_HALF, SHOULDER_RISE, 0, 0.083, 0.088, 0.08);
  }

  function makeSide(color: T.Material) {
    const thigh = rod(pants), calf = rod(pants);
    const knee = oval(root, pants, 0, 0, 0, 0.076, 0.076, 0.076);
    const sleeve = rod(shirt), forearm = rod(skin);
    const elbow = oval(root, skin, 0, 0, 0, 0.054, 0.054, 0.054);
    const hand = oval(root, skin, 0, 0, 0, 0.049, 0.067, 0.047);
    const shoe = new T.Group();
    root.add(shoe);
    oval(shoe, rubber, 0, 0.027, 0.035, 0.078, 0.027, 0.144);
    oval(shoe, color, 0, 0.063, 0.034, 0.075, 0.055, 0.138);
    oval(shoe, white, 0, 0.107, 0.052, 0.044, 0.011, 0.041);
    const shadow = oval(root, new T.MeshBasicMaterial({ color: 0x59766d, transparent: true, opacity: 0.19, depthWrite: false }),
      0, 0.004, 0, 0.093, 0.002, 0.166);
    return { thigh, calf, knee, sleeve, forearm, elbow, hand, shoe, shadow };
  }
  const parts = { right: makeSide(rightColor), left: makeSide(leftColor) };
  const basis = new T.Matrix4(), hip = new T.Vector3(), shoulder = new T.Vector3();

  function draw(j: Joints) {
    const { x, y, z } = trunkBasis(j.up, j.left);
    basis.makeBasis(x, y, z);
    torso.quaternion.setFromRotationMatrix(basis);
    torso.position.copy(j.pelvis);
    for (const side of ["left", "right"] as const) {
      const p = parts[side];
      hipPoint(j, side, hip);
      shoulderPoint(j, side, shoulder);
      connect(p.thigh, hip, j.knee[side], 0.098);
      connect(p.calf, j.knee[side], j.ankle[side], 0.072);
      p.knee.position.copy(j.knee[side]);
      connect(p.sleeve, shoulder, j.elbow[side], 0.079);
      connect(p.forearm, j.elbow[side], j.hand[side], 0.05);
      p.elbow.position.copy(j.elbow[side]);
      p.hand.position.copy(j.hand[side]);
      const foot = j.foot[side];
      p.shoe.position.set(j.ankle[side].x, j.ankle[side].y - ANKLE_HEIGHT, j.ankle[side].z);
      p.shoe.rotation.set(foot.pitch, foot.yaw, 0, "YXZ");
      p.shadow.position.set(j.ankle[side].x, 0.004, j.ankle[side].z + 0.028);
      p.shadow.rotation.y = foot.yaw;
    }
  }

  let ghost: boolean | null = null;
  function setGhost(on: boolean) {
    if (ghost === on) return;
    ghost = on;
    root.traverse(object => {
      if (!(object instanceof T.Mesh)) return;
      const material = object.material as T.MeshStandardMaterial | T.MeshBasicMaterial;
      if (material.userData.baseOpacity === undefined) material.userData.baseOpacity = material.opacity;
      material.transparent = on || material.userData.baseOpacity < 1;
      material.opacity = on ? Math.min(0.28, material.userData.baseOpacity) : material.userData.baseOpacity;
      material.depthWrite = !on && material.userData.baseOpacity === 1;
    });
  }

  return { root, draw, setGhost };
}

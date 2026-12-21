import * as T from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { ANKLE_HEIGHT, SHIN, THIGH, shoulderPoint, trunkBasis, type Joints, type Side } from "./rig";

// A rigged character from Mixamo, driven by the same joints as the built-in one.
// Every Mixamo character shares one skeleton, so this works for any of them:
// the pelvis is placed and turned, the legs reach for the ankle positions (so feet land
// where the step says), and the arms copy the directions of the upper arm and forearm.

const sides = ["left", "right"] as const;
const boneSide = { left: "Left", right: "Right" } as const;
const LEFT_SHOE = new T.Color(0x245fa4), RIGHT_SHOE = new T.Color(0xd45130);

export async function loadModel(url: string): Promise<T.Object3D> {
  const model = await new FBXLoader().loadAsync(url);
  model.animations = [];
  return model;
}

type Limb = { bone: T.Bone; bindQ: T.Quaternion; bindFrame: T.Quaternion; parentBindQ: T.Quaternion };

const X = new T.Vector3(), Y = new T.Vector3(), Z = new T.Vector3(), M = new T.Matrix4();
// Rotation whose X axis is `along` and whose Y axis is `hinge` (perpendicular unit vectors).
function frame(along: T.Vector3, hinge: T.Vector3, out: T.Quaternion) {
  X.copy(along); Y.copy(hinge); Z.crossVectors(X, Y);
  return out.setFromRotationMatrix(M.makeBasis(X, Y, Z));
}

export function createSkinnedCharacter(parent: T.Object3D, source: T.Object3D, tint: number) {
  const root = new T.Group(), holder = new T.Group();
  const model = cloneSkinned(source);
  holder.add(model);
  root.add(holder);
  parent.add(root);

  // This file's skin is bound to an extra, childless copy of each bone hanging under the real
  // one. The real bone is the one whose parent has a different name.
  const bones = new Map<string, T.Bone>();
  model.traverse(object => {
    if (object instanceof T.Bone && object.parent?.name !== object.name && !bones.has(object.name)) {
      bones.set(object.name.replace(/^mixamorig:?/, ""), object);
    }
  });
  const bone = (name: string) => {
    const found = bones.get(name);
    if (!found) throw new Error(`Mixamo 뼈대가 아니에요: ${name} 뼈가 없어요.`);
    return found;
  };
  const at = (name: string, out = new T.Vector3()) => bone(name).getWorldPosition(out);

  // Scale so the legs are as long as the built-in character's: the ankles can then be reached.
  model.updateMatrixWorld(true);
  const nativeLeg = at("LeftUpLeg").distanceTo(at("LeftLeg")) + at("LeftLeg").distanceTo(at("LeftFoot"));
  holder.scale.setScalar((THIGH + SHIN) / nativeLeg);
  root.updateMatrixWorld(true);

  // ---- bind pose (T-pose, facing +Z) ----------------------------------------
  const forward = new T.Vector3(0, 0, 1);
  const hips = bone("Hips"), hipsBindQ = hips.getWorldQuaternion(new T.Quaternion());
  const hipsParentQ = hips.parent!.getWorldQuaternion(new T.Quaternion()).invert();
  // From the hips bone to the point midway between the two leg joints, which is our pelvis point.
  const toPelvis = at("LeftUpLeg").add(at("RightUpLeg")).multiplyScalar(0.5).sub(at("Hips"));
  // The model's ankle joint sits at a different height above the sole than ours.
  const lift = at("LeftFoot").y - ANKLE_HEIGHT;

  function limb(name: string, child: string, bend: T.Vector3): Limb {
    const b = bone(name), along = at(child).sub(at(name)).normalize();
    const hinge = new T.Vector3().crossVectors(bend, along).normalize();
    return { bone: b, bindQ: b.getWorldQuaternion(new T.Quaternion()), bindFrame: frame(along, hinge, new T.Quaternion()),
      parentBindQ: b.parent!.getWorldQuaternion(new T.Quaternion()) };
  }
  function makeSide(side: Side) {
    const s = boneSide[side];
    const footBone = bone(`${s}Foot`);
    return {
      // In the bind pose a knee would bend forward and an elbow backward.
      thigh: limb(`${s}UpLeg`, `${s}Leg`, forward), shin: limb(`${s}Leg`, `${s}Foot`, forward),
      upperArm: limb(`${s}Arm`, `${s}ForeArm`, forward.clone().negate()),
      forearm: limb(`${s}ForeArm`, `${s}Hand`, forward.clone().negate()),
      hip: bone(`${s}UpLeg`), foot: footBone, footBindQ: footBone.getWorldQuaternion(new T.Quaternion()),
      thighLength: at(`${s}UpLeg`).distanceTo(at(`${s}Leg`)), shinLength: at(`${s}Leg`).distanceTo(at(`${s}Foot`)),
      shadow: new T.Mesh(new T.SphereGeometry(1, 16, 8),
        new T.MeshBasicMaterial({ color: 0x59766d, transparent: true, opacity: 0.19, depthWrite: false })),
    };
  }
  const rig = { left: makeSide("left"), right: makeSide("right") };
  for (const side of sides) {
    rig[side].shadow.scale.set(0.093, 0.002, 0.166);
    root.add(rig[side].shadow);
  }

  // ---- colours: body in the character's colour, left foot blue, right foot red ----
  const base = new T.Color(tint);
  const materials: T.Material[] = [];
  model.traverse(object => {
    if (!(object instanceof T.SkinnedMesh)) return;
    object.frustumCulled = false; // the bind-pose bounds do not follow the dance
    const names = object.skeleton.bones.map(b => b.name);
    const geometry = object.geometry.clone();
    const index = geometry.getAttribute("skinIndex"), weight = geometry.getAttribute("skinWeight");
    // A textured character keeps its own look and only gets the coloured feet; a plain one
    // is painted in the character's colour, except dark trim such as Y Bot's joints.
    const first = (Array.isArray(object.material) ? object.material[0] : object.material) as T.MeshPhongMaterial;
    const lightness = first.color.getHSL({ h: 0, s: 0, l: 0 }, T.SRGBColorSpace).l;
    const paint = first.map ? "feet" : lightness < 0.2 ? "none" : "all";
    const body = paint === "all" ? base : new T.Color(0xffffff);
    const colors = new Float32Array(index.count * 3);
    for (let v = 0; v < index.count; v++) {
      let strongest = 0;
      for (let k = 1; k < 4; k++) if (weight.getComponent(v, k) > weight.getComponent(v, strongest)) strongest = k;
      const name = names[index.getComponent(v, strongest)] ?? "";
      const color = /Left(Foot|Toe)/.test(name) ? LEFT_SHOE : /Right(Foot|Toe)/.test(name) ? RIGHT_SHOE : body;
      color.toArray(colors, v * 3);
    }
    geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
    object.geometry = geometry;
    const list = (Array.isArray(object.material) ? object.material : [object.material]).map(material => {
      const own = material.clone() as T.MeshPhongMaterial;
      if (paint !== "none") { own.vertexColors = true; own.color.set(0xffffff); }
      materials.push(own);
      return own;
    });
    object.material = Array.isArray(object.material) ? list : list[0];
  });

  // ---- posing -----------------------------------------------------------------
  const trunkQ = new T.Quaternion(), targetFrame = new T.Quaternion(), worldQ = new T.Quaternion(), parentQ = new T.Quaternion();
  const a = new T.Vector3(), target = new T.Vector3(), reach = new T.Vector3(), pole = new T.Vector3(), knee = new T.Vector3();
  const d1 = new T.Vector3(), d2 = new T.Vector3(), hinge = new T.Vector3(), shoulder = new T.Vector3(), euler = new T.Euler();
  const offset = new T.Vector3(), thighQ = new T.Quaternion(), footQ = new T.Quaternion();

  // Turns `limb` so it lies along `along` with its bend axis on `hinge`; returns its world rotation.
  function aim(limb: Limb, along: T.Vector3, hingeAxis: T.Vector3, parentWorld: T.Quaternion, out: T.Quaternion) {
    frame(along, hingeAxis, targetFrame);
    out.copy(limb.bindFrame).invert().premultiply(targetFrame).multiply(limb.bindQ);
    limb.bone.quaternion.copy(parentQ.copy(parentWorld).invert()).multiply(out);
    return out;
  }

  function draw(j: Joints) {
    const { x, y, z } = trunkBasis(j.up, j.left);
    trunkQ.setFromRotationMatrix(M.makeBasis(x, y, z));
    // The spine, head and shoulders are never touched: they ride on the hips as one rigid trunk.
    hips.quaternion.copy(hipsParentQ).multiply(worldQ.copy(trunkQ).multiply(hipsBindQ));
    offset.copy(toPelvis).applyQuaternion(trunkQ);
    hips.parent!.worldToLocal(hips.position.set(j.pelvis.x, j.pelvis.y + lift, j.pelvis.z).sub(offset));
    hips.updateWorldMatrix(false, true);

    for (const side of sides) {
      const r = rig[side];
      // Legs: two-bone reach from the model's own hip joint to our ankle, bending toward our knee.
      r.hip.getWorldPosition(a);
      target.copy(j.ankle[side]); target.y += lift;
      const full = r.thighLength + r.shinLength;
      const distance = Math.min(Math.max(reach.subVectors(target, a).length(), 1e-4), full * 0.999);
      reach.normalize();
      pole.copy(j.knee[side]); pole.y += lift; pole.sub(a);
      pole.addScaledVector(reach, -pole.dot(reach));
      if (pole.lengthSq() < 1e-6) pole.copy(z).addScaledVector(reach, -z.dot(reach));
      pole.normalize();
      const along = (r.thighLength ** 2 - r.shinLength ** 2 + distance ** 2) / (2 * distance);
      knee.copy(a).addScaledVector(reach, along).addScaledVector(pole, Math.sqrt(Math.max(0, r.thighLength ** 2 - along ** 2)));
      d1.subVectors(knee, a).normalize();
      d2.copy(a).addScaledVector(reach, distance).sub(knee).normalize();
      hinge.crossVectors(pole, reach).normalize();
      aim(r.thigh, d1, hinge, worldQ.copy(trunkQ).multiply(r.thigh.parentBindQ), thighQ);
      aim(r.shin, d2, hinge, thighQ, worldQ);
      // The foot keeps the heading and heel lift the step asks for, whatever the shin does.
      const foot = j.foot[side];
      footQ.setFromEuler(euler.set(foot.pitch, foot.yaw, 0, "YXZ")).multiply(r.footBindQ);
      r.foot.quaternion.copy(worldQ.invert()).multiply(footQ);
      r.shadow.position.set(j.ankle[side].x, 0.004, j.ankle[side].z + 0.028);
      r.shadow.rotation.y = foot.yaw;

      // Arms: the same directions as our upper arm and forearm, so the pose keeps its shape
      // even though this character's arms are a different length.
      shoulderPoint(j, side, shoulder);
      d1.subVectors(j.elbow[side], shoulder).normalize();
      d2.subVectors(j.hand[side], j.elbow[side]).normalize();
      // Which way the forearm folds. A straight arm has no fold: lean on "forward" so it does not spin.
      pole.copy(d2).addScaledVector(d1, -d2.dot(d1)).addScaledVector(z, 0.15).addScaledVector(d1, -0.15 * z.dot(d1));
      if (pole.lengthSq() < 1e-6) pole.copy(y);
      hinge.crossVectors(d1, pole).normalize();
      aim(r.upperArm, d1, hinge, worldQ.copy(trunkQ).multiply(r.upperArm.parentBindQ), thighQ);
      hinge.addScaledVector(d2, -hinge.dot(d2)).normalize(); // the same axis, made square to the forearm
      aim(r.forearm, d2, hinge, thighQ, worldQ);
    }
  }

  let ghost: boolean | null = null;
  function setGhost(on: boolean) {
    if (ghost === on) return;
    ghost = on;
    for (const material of materials) {
      material.transparent = on;
      material.opacity = on ? 0.28 : 1;
      material.depthWrite = !on;
    }
    for (const side of sides) rig[side].shadow.visible = !on;
  }

  return { root, draw, setGhost };
}

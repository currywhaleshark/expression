import * as T from "three";
import { bindBlockBody } from "./blocky";

// Kenney's "Blocky Characters" (CC0, www.kenney.nl) are six textured boxes.
// Transfer their face and clothing textures to the coach's proportions.

type UV = [number, number];
type Part = Map<string, UV>;
export type KenneyModel = { parts: Map<string, Part>; texture: T.Texture };

const cornerKey = (axis: number, side: number, b: number, c: number) => `${axis}${side > 0 ? "+" : "-"}${b > 0 ? "+" : "-"}${c > 0 ? "+" : "-"}`;

// Read the texture coordinates at each corner of each box face.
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
    parts.set(name, uv);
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

// Map a vertical section of the original artwork to a centred unit cube.
// Fractions run from the top (0) to the bottom (1) of the source part.
function slice(part: Part, top: number, bottom: number, limb: boolean) {
  const geometry = new T.BoxGeometry(1, 1, 1);
  const { position, normal, uv } = geometry.attributes;
  function sidePoint(axis: number, side: number, horizontal: number, t: number): UV {
    const corner = (v: number) => part.get(axis === 0
      ? cornerKey(0, side, v, horizontal) : cornerKey(2, side, horizontal, v))!;
    const a = corner(1), b = corner(-1);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    const t = position.getY(i) > 0 ? top : bottom;
    const nx = normal.getX(i), ny = normal.getY(i), nz = normal.getZ(i);
    if (nx) uv.setXY(i, ...sidePoint(0, nx, z, t));
    else if (nz) uv.setXY(i, ...sidePoint(2, nz, x, t));
    else if (t === 0 || t === 1) uv.setXY(i, ...part.get(cornerKey(1, ny, x, z))!);
    else {
      // A cut end takes the colour at the middle of the front edge.
      const a = sidePoint(2, 1, -1, t), b = sidePoint(2, 1, 1, t);
      uv.setXY(i, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
  }
  // The rig points local +Y down each limb, from shoulder to hand or hip to ankle.
  if (limb) geometry.rotateZ(Math.PI);
  return geometry;
}

export function createKenneyCharacter(parent: T.Object3D, model: KenneyModel) {
  const material = new T.MeshStandardMaterial({ map: model.texture, roughness: 0.9 });
  const root = new T.Group(), torso = new T.Group();
  root.add(torso);
  function piece(at: T.Group, name: string, top = 0, bottom = 1) {
    const part = model.parts.get(name);
    if (!part) throw new Error(`캐릭터 파일에 ${name} 부분이 없어요.`);
    const mesh = new T.Mesh(slice(part, top, bottom, at === root), material);
    at.add(mesh);
    return mesh;
  }
  const trunk = piece(torso, "torso"), head = piece(torso, "head");
  trunk.scale.set(0.36, 0.6, 0.2);
  trunk.position.y = 0.23;
  head.scale.set(0.36, 0.36, 0.34);
  head.position.y = 0.71;

  const body = bindBlockBody(root, torso, side => {
    const leg = `leg-${side}`, arm = `arm-${side}`;
    return {
      thigh: piece(root, leg, 0, 0.5), calf: piece(root, leg, 0.5, 1),
      sleeve: piece(root, arm, 0, 0.5), forearm: piece(root, arm, 0.5, 0.82),
      hand: piece(root, arm, 0.82, 1),
    };
  });
  parent.add(root);
  return body;
}

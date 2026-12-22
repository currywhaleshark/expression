import * as T from "three";
import { createBlockyCharacter, type BlockLook } from "./blocky";
import { createCharacter, type Joints } from "./rig";
import type { Body } from "./stage";

// The avatars a dancer can pick for "me". Four kinds:
// - the built-in round character,
// - block avatars, drawn from boxes with the colours and extras listed in `look`,
// - Kenney's Blocky Characters: textured boxes read from public/characters/kenney (CC0),
// - a rigged model file with a Mixamo skeleton in public/characters. Mixamo's own characters
//   may not be handed out as files (Adobe terms), so those are `local`: shown only when the
//   app runs on this computer, and their files are kept out of the repository.
// Kenney's Blocky Characters a to r (CC0), in the order of their files in public/characters/kenney.
const kenneyNames = ["수염 아저씨", "빨간 후드티", "게임 티셔츠", "실험 인형", "보라 티셔츠", "초록 티셔츠", "빨간 로봇", "보라 로봇",
  "안경 할아버지", "경찰관", "콧수염 아저씨", "좀비", "탐험가", "초록 옷 소녀", "초록 괴물", "해적", "정장 신사", "닌자"];
type Entry = { id: string; name: string; look?: BlockLook; file?: string; kenney?: string; local?: boolean };
const onThisComputer = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
export const characters: Entry[] = ([
  { id: "basic", name: "기본" },
  { id: "block-cap", name: "모자", look: { skin: 0xf2c49b, shirt: 0xf0a23a, pants: 0x3d5a78, hair: 0x4a3226, accent: 0x3f86b8, face: "smile", top: "cap", badge: "star" } },
  { id: "block-cat", name: "고양이", look: { skin: 0xf7d3b0, shirt: 0xef86ac, pants: 0x6a4fa3, hair: 0x2b2b33, accent: 0x2b2b33, face: "cat", top: "cat", badge: "heart" } },
  { id: "block-headphones", name: "헤드폰", look: { skin: 0xa9724f, shirt: 0x2c2f3a, pants: 0x4c5566, hair: 0x1d1a1a, accent: 0x39d0c0, face: "shades", top: "headphones", badge: "bolt" } },
  { id: "block-crown", name: "왕관", look: { skin: 0xe8b48a, shirt: 0x7a3fb0, pants: 0x2e2a4a, hair: 0xd9a441, accent: 0xf5c531, face: "wink", top: "crown", badge: "stripe" } },
  { id: "block-pigtails", name: "양갈래", look: { skin: 0xf2c49b, shirt: 0xf2b632, pants: 0x2f6f5e, hair: 0x7a3b1d, accent: 0xe4507a, face: "smile", top: "pigtails", badge: "heart" } },
  { id: "block-robot", name: "로봇", look: { skin: 0xb8c4cc, shirt: 0x8fa3ad, pants: 0x5d6c75, hair: 0x5d6c75, accent: 0xf2643b, face: "robot", top: "antenna", badge: "bolt" } },
  ...kenneyNames.map((name, i): Entry => {
    const letter = String.fromCharCode(97 + i);
    return { id: `kenney-${letter}`, name, kenney: letter };
  }),
  { id: "ybot", name: "Y 봇", file: "characters/ybot.fbx", local: true },
] satisfies Entry[]).filter((entry: Entry) => !entry.local || onThisComputer);

const SAVED = "line-dance-character";
type Maker = (scene: T.Object3D, color: number) => Body;

const makers = new Map<string, Promise<Maker>>();
function makerOf(id: string): Promise<Maker> {
  let maker = makers.get(id);
  if (maker) return maker;
  const entry = characters.find(c => c.id === id);
  if (!entry) return Promise.reject(new Error(`없는 캐릭터: ${id}`));
  const look = entry.look, letter = entry.kenney;
  maker = letter ? import("./kenney").then(async ({ createKenneyCharacter, loadKenney }) => {
    const at = (file: string) => new URL(`characters/kenney/${file}`, document.baseURI).href;
    const model = await loadKenney(at(`character-${letter}.obj`), at(`texture-${letter}.png`));
    return (scene: T.Object3D) => createKenneyCharacter(scene, model);
  }) : look ? Promise.resolve<Maker>(scene => createBlockyCharacter(scene, look))
    : !entry.file ? Promise.resolve<Maker>((scene, color) => createCharacter(scene, color))
    : import("./skinned").then(async ({ createSkinnedCharacter, loadModel }) => {
      const model = await loadModel(new URL(entry.file!, document.baseURI).href);
      return (scene, color) => createSkinnedCharacter(scene, model, color);
    });
  maker.catch(() => makers.delete(id)); // a failed download can be tried again
  makers.set(id, maker);
  return maker;
}

/** Frees what a body holds on the graphics card. */
export function disposeBody(body: Body) {
  body.root.traverse(object => {
    if (!(object instanceof T.Mesh)) return;
    object.geometry.dispose();
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      // Pictures drawn for this body go with it; a model file's own textures are shared and stay.
      const map = (material as T.MeshStandardMaterial).map;
      if (map instanceof T.CanvasTexture) map.dispose();
      material.dispose();
    }
    if (object instanceof T.SkinnedMesh) object.skeleton.dispose();
  });
}

// Small pictures for the cards, drawn once with a renderer that is thrown away afterwards.
async function drawPictures(ids: string[], pose: Joints, inUse: (id: string) => boolean,
  show: (id: string, picture: string | null) => void) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(250, 300, false);
  const scene = new T.Scene();
  scene.add(new T.HemisphereLight(0xfff8ed, 0xb2cac6, 2.25));
  const sun = new T.DirectionalLight(0xfff2d9, 2.2);
  sun.position.set(-3, 5, 3);
  scene.add(sun);
  const camera = new T.PerspectiveCamera(30, 250 / 300, 0.05, 30);
  camera.position.set(0, 1.05, 3.9);
  camera.lookAt(0, 0.95, 0);
  for (const id of ids) {
    try {
      const body = (await makerOf(id))(scene, 0xd9822b);
      body.draw(pose);
      renderer.render(scene, camera);
      show(id, renderer.domElement.toDataURL("image/png"));
      scene.remove(body.root);
      disposeBody(body);
      // A file fetched only for its picture is let go; picking the card fetches it again from the browser's cache.
      if (!inUse(id)) makers.delete(id);
    } catch (error) {
      console.error(error);
      show(id, null);
    }
  }
  renderer.dispose();
  renderer.forceContextLoss();
}

export function createCharacterPicker(options: {
  /** Puts the chosen avatar on the stage as "me". */
  apply(make: Maker): void;
  /** A standing pose for the pictures on the cards. */
  pose(): Joints;
  /** Asked for by the address, for example ?character=ybot. It is used once and not saved. */
  requested?: string | null;
}) {
  const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
  const button = $<HTMLButtonElement>("character"), panel = $("characterPanel");
  const cards = $("characterCards"), status = $("characterStatus"), music = $<HTMLButtonElement>("music");
  const known = (id: string | null | undefined) => characters.some(c => c.id === id);
  const HINT = "내 캐릭터가 고른 모습으로 바뀌어요. 시범은 그대로예요.";
  let current = "basic", wanted = "basic", pictured = false;
  const unpictured = new Set<string>();

  const cardOf = new Map(characters.map(({ id, name }) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "card";
    const picture = document.createElement("span");
    picture.className = "picture";
    const label = document.createElement("b");
    label.textContent = name;
    card.append(picture, label);
    card.onclick = () => void choose(id, true);
    cards.append(card);
    return [id, { card, picture }];
  }));

  function render() {
    for (const [id, { card }] of cardOf) {
      card.setAttribute("aria-pressed", String(id === current));
      card.classList.toggle("busy", id === wanted && id !== current);
    }
  }

  async function choose(id: string, save: boolean) {
    if (id === current && id === wanted) return;
    wanted = id;
    status.textContent = id === current ? HINT : "캐릭터를 불러오는 중이에요…";
    render();
    try {
      const make = await makerOf(id);
      if (wanted !== id) return; // another card was tapped while this one was loading
      if (id !== current) options.apply(make);
      current = id;
      status.textContent = HINT;
      if (save) localStorage.setItem(SAVED, id);
      if (unpictured.has(id)) picture([id]); // its picture failed earlier, and now the file is here
    } catch (error) {
      console.error(error);
      if (wanted !== id) return;
      wanted = current;
      status.textContent = "이 캐릭터를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.";
    }
    render();
  }

  function picture(ids: string[]) {
    void drawPictures(ids, options.pose(), id => id === current || id === wanted, (id, data) => {
      const holder = cardOf.get(id)!.picture;
      if (!data) { unpictured.add(id); holder.textContent = "?"; return; }
      unpictured.delete(id);
      const image = new Image();
      image.alt = "";
      image.src = data;
      holder.replaceChildren(image);
    });
  }
  function open(on: boolean) {
    panel.hidden = !on;
    button.setAttribute("aria-expanded", String(on));
    if (!on || pictured) return;
    pictured = true;
    picture(characters.map(c => c.id));
  }
  button.onclick = () => {
    // The two windows share a corner: opening one closes the other.
    if (panel.hidden && music.getAttribute("aria-expanded") === "true") music.click();
    open(panel.hidden);
  };
  music.addEventListener("click", () => open(false));
  $("characterClose").onclick = () => open(false);

  status.textContent = HINT;
  render();
  const saved = localStorage.getItem(SAVED);
  const first = known(options.requested) ? options.requested! : known(saved) ? saved! : "block-cap";
  if (first !== "basic") void choose(first, false);

  return { current: () => current, close: () => open(false) };
}

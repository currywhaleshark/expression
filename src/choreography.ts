export const activities = { "jump-rope": "음악줄넘기", "line-dance": "라인댄스" } as const;
export type Activity = keyof typeof activities;
export const facingNames = { front: "정면", right: "오른쪽", back: "뒤쪽", left: "왼쪽" } as const;
export type Facing = keyof typeof facingNames;

const ropeMoves = [
  { id: "stopF", name: "앞멈춤", tag: "시작·끝", color: "#ffe1a8" },
  { id: "stopB", name: "뒤멈춤", tag: "시작·끝", color: "#ffd6b7" },
  { id: "double", name: "양발모아 2박자", tag: "1회선 2도약", color: "#d8d0ff" },
  { id: "single", name: "양발모아 1박자", tag: "기본", color: "#c9e5ff" },
  { id: "du", name: "이중뛰기", tag: "응용", color: "#f6c7ff" },
  { id: "alt", name: "번갈아 뛰기", tag: "구보", color: "#c8f0dd" },
  { id: "alt2", name: "번갈아 2박자", tag: "4박", color: "#bdebd5" },
  { id: "cross", name: "십(+)자 뛰기", tag: "이동", color: "#ffdfc2" },
  { id: "rps", name: "가위바위보", tag: "발 모양", color: "#ffe3ef" },
  { id: "swingF", name: "앞 흔들어 뛰기", tag: "흔들기", color: "#d5efff" },
  { id: "swingB", name: "뒤들어 모아 뛰기", tag: "흔들기", color: "#d8f1ed" },
  { id: "swingS", name: "옆 흔들어 뛰기", tag: "흔들기", color: "#e0ddff" },
  { id: "xhold", name: "X자 유지 뛰기", tag: "응용", color: "#ffcfd9" },
  { id: "xfold", name: "엇걸었다 풀어 뛰기", tag: "엇걸기", color: "#ffc8d8" },
  { id: "eight", name: "8자 돌리기", tag: "넘지 않음", color: "#f9efb8" },
  { id: "rebound", name: "되돌리기", tag: "넘지 않음", color: "#d8e4ff" },
] as const;

// Side and diagonal targets are relative to the moving foot and the block's facing.
export const footNames = { right: "오른발", left: "왼발" } as const;
export const stepActions = {
  forward: "앞으로 걷기", backward: "뒤로 걷기", side: "옆으로 딛기",
  touch: "반대 발 옆에 터치", diagonal: "앞 대각선으로 딛기", home: "제자리로 돌아오기",
  close: "반대 발 옆에 모으기", crossBehind: "반대 발 뒤로 교차",
  toeFront: "앞쪽에 발끝 찍기", toeBack: "뒤쪽에 발끝 찍기", crossFront: "반대 발 앞으로 교차",
  toeSide: "옆으로 발끝 찍기", lift: "뒷발에 체중을 싣고 무릎 들기",
  turnRight: "들고 뒷발 축으로 오른쪽 ¼회전", lower: "발 내려놓기",
  turnLeft: "들고 뒷발 축으로 왼쪽 ¼회전", diagonalBack: "뒤 대각선으로 딛기",
  crossBackTravel: "뒤로 이동하며 반대 발 뒤로 교차", toeSideBack: "옆으로 발끝 찍기",
} as const;
type Footstep = readonly [foot: keyof typeof footNames, action: keyof typeof stepActions];
const danceMoves = [
  { id: "walk", name: "워크", tag: "앞뒤 이동", color: "#d4e9ff",
    beats: [["right", "forward"], ["left", "forward"], ["right", "forward"], ["left", "forward"],
      ["right", "backward"], ["left", "backward"], ["right", "backward"], ["left", "backward"]] },
  { id: "stepTouch", name: "스텝 터치", tag: "옆으로 걷고 터치", color: "#c9eae2",
    beats: [["right", "side"], ["left", "touch"], ["left", "side"], ["right", "touch"]] },
  { id: "vStep", name: "V스텝", tag: "대각선 이동", color: "#ffe3be",
    beats: [["right", "diagonal"], ["left", "diagonal"], ["right", "home"], ["left", "close"]] },
  { id: "grapevine", name: "그레이프바인", tag: "옆으로 교차", color: "#ebdbff",
    beats: [["right", "side"], ["left", "crossBehind"], ["right", "side"], ["left", "touch"],
      ["left", "side"], ["right", "crossBehind"], ["left", "side"], ["right", "touch"]] },
  { id: "conga", name: "콩가 워크", tag: "세 걸음과 발끝", color: "#ffdeb5",
    beats: [["right","forward"],["left","forward"],["right","forward"],["left","toeFront"],
      ["left","backward"],["right","backward"],["left","backward"],["right","toeBack"]] },
  { id: "crossPoint", name: "크로스 포인트", tag: "앞 교차와 옆 발끝", color: "#c9e7ff",
    beats: [["right","crossFront"],["left","toeSide"],["left","crossFront"],["right","toeSide"]] },
  { id: "hully", name: "헐리걸리", tag: "팔을 흔들며 옆걸음", color: "#ffdee6",
    beats: [["right","side"],["left","close"],["right","side"],["left","touch"],
      ["left","side"],["right","close"],["left","side"],["right","touch"]] },
  { id: "pivot", name: "피벗", tag: "축발과 방향 전환", color: "#dedcff",
    // Textbook video: step forward, rock back onto the rear foot lifting the front leg, turn ¼ toward it.
    beats: [["left","forward"],["left","turnLeft"]] },
] as const;

export type MoveId = (typeof ropeMoves | typeof danceMoves)[number]["id"];
type Move = { id: MoveId; name: string; tag: string; color: string; beats?: readonly Footstep[] };
export const libraries: Record<Activity, readonly Move[]> = { "jump-rope": ropeMoves, "line-dance": danceMoves };

export type SequenceBlock = {
  uid: string;
  moveId: MoveId;
  counts: 4 | 8;
  facing?: Facing;
  opposite?: boolean;
};

// Facing chooses the wall. Travel changes the steps relative to that wall.
export function danceBeats(block: SequenceBlock): readonly Footstep[] {
  const beats = libraries["line-dance"].find(move => move.id === block.moveId)?.beats ?? [];
  if (!block.opposite) return beats;
  const reverseActions: Partial<Record<Footstep[1], Footstep[1]>> = {
    forward:"backward", backward:"forward", toeFront:"toeBack", toeBack:"toeFront",
    crossFront:"crossBackTravel", toeSide:"toeSideBack", diagonal:"diagonalBack", turnRight:"turnLeft", turnLeft:"turnRight",
  };
  const swap = ["stepTouch","grapevine","hully","conga","pivot"].includes(block.moveId);
  return beats.map(([foot,action]) => [swap ? (foot === "right" ? "left" : "right") : foot,
    block.moveId === "pivot" && action === "forward" ? action : reverseActions[action] ?? action]);
}

export type Member = {
  id: number;
  x: number;
  y: number;
  name: string;
  color: string;
};

const DEFAULT_SEQUENCE: SequenceBlock[] = [
  { uid: "b1", moveId: "stopF", counts: 4 },
  { uid: "b2", moveId: "single", counts: 8 },
  { uid: "b3", moveId: "alt", counts: 8 },
  { uid: "b4", moveId: "rps", counts: 8 },
  { uid: "b5", moveId: "eight", counts: 4 },
];

const FORMATION_COLORS = ["#6246ea", "#ff6b7a", "#26b986", "#ff9f43", "#3987ea", "#a855d6"];
const DEFAULT_NAMES = ["유나", "민준", "서연", "도윤", "하린", "지후"];

export function formation(
  count: number,
  preset: "line" | "v" | "circle",
  existing: Member[] = [],
): Member[] {
  const identity = (index: number) => ({
    name: existing[index]?.name || DEFAULT_NAMES[index],
    color: existing[index]?.color || FORMATION_COLORS[index],
  });
  if (preset === "line") {
    return Array.from({ length: count }, (_, index) => ({
      id: index + 1,
      x: count === 1 ? 50 : 15 + (70 * index) / (count - 1),
      y: 52,
      ...identity(index),
    }));
  }
  if (preset === "v") {
    return Array.from({ length: count }, (_, index) => {
      const center = (count - 1) / 2;
      const distance = Math.abs(index - center);
      return {
        id: index + 1,
        x: count === 1 ? 50 : 18 + (64 * index) / (count - 1),
        y: 28 + distance * 18,
        ...identity(index),
      };
    });
  }
  return Array.from({ length: count }, (_, index) => {
    const angle = -Math.PI / 2 + (Math.PI * 2 * index) / count;
    return {
      id: index + 1,
      x: 50 + Math.cos(angle) * 30,
      y: 50 + Math.sin(angle) * 31,
      ...identity(index),
    };
  });
}


export type ChoreographyPlan = {
  schemaVersion: 2;
  activity: Activity;
  groupName: string;
  bpm: number;
  videoUrl: string;
  songStart: number;
  songEnd: number | null;
  countIn: 0 | 4 | 8;
  syncOffsetMs: number;
  sequence: SequenceBlock[];
  members: Member[];
};

export const storageKeys: Record<Activity, string> = {
  "jump-rope": "music-jump-rope-plan-v1",
  "line-dance": "movement-lab-line-dance-plan-v2",
};

export function defaultPlan(activity: Activity): ChoreographyPlan {
  return {
    schemaVersion: 2, activity, groupName: "무지개 모둠", bpm: 92, videoUrl: "",
    songStart: 0, songEnd: null, countIn: 4, syncOffsetMs: 0,
    sequence: activity === "jump-rope" ? DEFAULT_SEQUENCE : [],
    members: formation(4, "line"),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function readPlan(raw: string, activity: Activity): ChoreographyPlan {
  const saved: unknown = JSON.parse(raw);
  if (!isRecord(saved)) throw new Error("저장 형식을 읽을 수 없습니다.");
  const legacy = saved.schemaVersion === undefined && saved.activity === undefined && activity === "jump-rope";
  if (!legacy && (saved.schemaVersion !== 2 || saved.activity !== activity)) {
    throw new Error("저장 버전 또는 종목이 일치하지 않습니다.");
  }
  const plan = defaultPlan(activity);
  if (Array.isArray(saved.sequence)) {
    plan.sequence = saved.sequence.map((block: unknown) => {
      if (!isRecord(block)) throw new Error("동작 블록을 읽을 수 없습니다.");
      const move = libraries[activity].find(item => item.id === block.moveId);
      if (!move || typeof block.uid !== "string" || (block.counts !== 4 && block.counts !== 8)) {
        throw new Error("동작 또는 박 수를 읽을 수 없습니다.");
      }
      const result: SequenceBlock = { uid: block.uid, moveId: move.id, counts: block.counts };
      if (activity === "line-dance") {
        const facing = block.facing ?? "front";
        if (typeof facing !== "string" || !Object.hasOwn(facingNames, facing)) throw new Error("방향을 읽을 수 없습니다.");
        result.facing = facing as Facing;
        if (block.opposite === true) result.opposite = true;
      }
      return result;
    });
  }
  if (typeof saved.groupName === "string") plan.groupName = saved.groupName;
  if (typeof saved.videoUrl === "string") plan.videoUrl = saved.videoUrl;
  plan.bpm = finite(saved.bpm, plan.bpm);
  plan.songStart = finite(saved.songStart, plan.songStart);
  if (typeof saved.songEnd === "number") plan.songEnd = finite(saved.songEnd, 0);
  if (saved.countIn === 0 || saved.countIn === 4 || saved.countIn === 8) plan.countIn = saved.countIn;
  plan.syncOffsetMs = finite(saved.syncOffsetMs, plan.syncOffsetMs);
  if (Array.isArray(saved.members) && saved.members.length) {
    plan.members = saved.members.slice(0, 6).map((member: unknown, index) => {
      if (!isRecord(member)) throw new Error("모둠원 정보를 읽을 수 없습니다.");
      return {
        id: index + 1, x: finite(member.x, 20 + index * 13), y: finite(member.y, 52),
        name: typeof member.name === "string" ? member.name : DEFAULT_NAMES[index],
        color: typeof member.color === "string" ? member.color : FORMATION_COLORS[index],
      };
    });
  }
  return plan;
}

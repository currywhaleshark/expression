import { danceBeats, libraries, type Facing, type SequenceBlock, type footNames, type stepActions } from "./choreography";

type Foot = keyof typeof footNames;
type Action = keyof typeof stepActions;
type Point = { x: number; z: number };
type Feet = Record<Foot, Point>;
const halfStance = 0.105;
// Stage front is +Z. A dancer facing the audience steps to -X with their right foot.
export const headings: Record<Facing, number> = { front: 0, right: -Math.PI / 2, back: Math.PI, left: Math.PI / 2 };

function place(origin: Point, heading: number, right: number, forward: number): Point {
  return {
    x: origin.x - right * Math.cos(heading) + forward * Math.sin(heading),
    z: origin.z + right * Math.sin(heading) + forward * Math.cos(heading),
  };
}

function mix(a: number, b: number, t: number) { return a + (b - a) * t; }
function between(a: Point, b: Point, t: number) { return { x: mix(a.x, b.x, t), z: mix(a.z, b.z, t) }; }
function shortestTurn(from: number, to: number) { return Math.atan2(Math.sin(to - from), Math.cos(to - from)); }

function landing(action: Action, foot: Foot, feet: Feet, home: Point, heading: number): Point {
  const sign = foot === "right" ? 1 : -1;
  const support = feet[foot === "right" ? "left" : "right"];
  const lead = (support.x - home.x) * Math.sin(heading) + (support.z - home.z) * Math.cos(heading);
  const side = -(support.x - home.x) * Math.cos(heading) + (support.z - home.z) * Math.sin(heading);
  const current = (feet[foot].x - home.x) * Math.sin(heading) + (feet[foot].z - home.z) * Math.cos(heading);
  switch (action) {
    case "forward": return place(home, heading, sign * halfStance, Math.max(current + 0.145, lead + 0.29));
    case "backward": return place(home, heading, sign * halfStance, Math.min(current - 0.145, lead - 0.29));
    case "diagonal": return place(home, heading, sign * 0.28, 0.32);
    case "diagonalBack": return place(home, heading, sign * 0.28, -0.32);
    case "home": return place(home, heading, sign * halfStance, 0);
    case "close":
    case "touch": return place(support, heading, sign * 2 * halfStance, 0);
    case "side": return place(home, heading, side + sign * 0.48, 0);
    case "crossBehind": return place(support, heading, -sign * 0.14, -0.19);
    case "crossFront": return place(support, heading, -sign * 0.13, 0.25);
    case "crossBackTravel": return place(support, heading, -sign * 0.13, -0.25);
    case "toeSideBack": return place(support, heading, sign * 0.46, 0.04);
    case "toeSide": return place(support, heading, sign * 0.46, -0.04);
    case "toeFront": return place(support, heading, sign * 0.19, 0.22);
    case "toeBack": return place(support, heading, sign * 0.19, -0.22);
    case "lift": return place(support, heading, sign * 0.19, 0.14);
    // A pivot lifts the front foot, turns on the rear one and sets it down beside it.
    case "turnLeft":
    case "turnRight":
    case "lower": return place(support, heading, sign * 2 * halfStance, 0);
  }
}

export type DanceCount = {
  uid: string; name: string; facing: Facing; foot: Foot; action: Action;
  local: number; start: number; end: number;
  from: Feet; to: Feet; fromYaw: number; yaw: number;
  soleYaw: Record<Foot, number>;
  fromHeight: Record<Foot, number>; height: Record<Foot, number>; armSwing: boolean;
  fromPitch: Record<Foot, number>; pitch: Record<Foot, number>;
};

export function compileDance(sequence: readonly SequenceBlock[]): DanceCount[] {
  const counts: DanceCount[] = [];
  let yaw = headings[sequence[0]?.facing ?? "front"];
  const origin = { x: 0, z: 0 };
  let feet: Feet = { right: place(origin, yaw, halfStance, 0), left: place(origin, yaw, -halfStance, 0) };
  let soleYaw = { right: yaw, left: yaw };
  let height = { right: 0, left: 0 };
  let pitch = { right: 0, left: 0 };
  let previous: SequenceBlock | undefined;
  let previousHome = origin;
  for (const block of sequence) {
    const move = libraries["line-dance"].find(item => item.id === block.moveId);
    if (!move?.beats) continue;
    const facing = block.facing ?? "front";
    const beats = danceBeats(block);
    const paired = previous?.moveId === block.moveId && (previous.facing ?? "front") === facing &&
      !!previous.opposite !== !!block.opposite;
    let heading = block.moveId === "pivot" && paired ? yaw : headings[facing];
    previous = block;
    const start = counts.length;
    let home = block.moveId === "conga" && paired ? previousHome : between(feet.right, feet.left, 0.5);
    previousHome = home;
    for (let i = 0; i < block.counts; i++) {
      const j = i % beats.length;
      if (i > 0 && j === 0) home = between(feet.right, feet.left, 0.5);
      const [foot, action] = beats[j];
      const turning = action === "turnRight" || action === "turnLeft";
      if (turning) heading += (action === "turnLeft" ? 1 : -1) * Math.PI / 2;
      const next = { ...feet, [foot]: landing(action, foot, feet, home, heading) };
      const nextHeight = { ...height, [foot]: action === "lift" ? 0.22 : 0 };
      const nextPitch = { ...pitch, [foot]: action.startsWith("toe") ? .46 : 0 };
      const directions = ["front","right","back","left"] as const;
      const currentFacing = directions[((Math.round(-heading / (Math.PI / 2)) % 4) + 4) % 4];
      counts.push({ uid: block.uid, name: move.name + (block.opposite ? " · 반대 방향" : ""), facing: currentFacing, foot, action, local: i + 1,
        start, end: start + block.counts, from: feet, to: next, fromYaw: yaw, yaw: heading, soleYaw,
        fromHeight: height, height: nextHeight, fromPitch:pitch, pitch:nextPitch, armSwing: move.id === "hully" });
      feet = next;
      height = nextHeight;
      pitch = nextPitch;
      soleYaw = turning ? { left: heading, right: heading } : { ...soleYaw, [foot]: heading };
      yaw = heading;
    }
  }
  return counts;
}

// Integer positions are landings. Between them only the designated foot leaves the floor.
export function sampleDance(counts: DanceCount[], position: number) {
  const time = Math.max(0, Math.min(counts.length, position));
  const index = Math.max(0, Math.ceil(time) - 1);
  const count = counts[index];
  const phase = time - index;
  const ease = phase * phase * (3 - 2 * phase);
  const arc = phase === 1 ? 0 : Math.sin(Math.PI * phase);
  const turning = count.action === "turnRight" || count.action === "turnLeft";
  function shoe(side: Foot) {
    return {
      ...between(count.from[side], count.to[side], ease),
      y: mix(count.fromHeight[side],count.height[side],ease) + (count.foot === side ? arc * (count.action === "touch" ? 0.075 : turning ? 0.22 : 0.145) : 0),
      yaw: count.soleYaw[side] + (count.foot === side || turning ? shortestTurn(count.soleYaw[side], count.yaw) * ease : 0),
      pitch: mix(count.fromPitch[side], count.pitch[side], ease),
    };
  }
  const left = shoe("left"), right = shoe("right");
  const center = between(left, right, 0.5 + (count.foot === "left" ? 1 : -1) * arc * 0.13 - (right.y-left.y) * (count.action === "lift" || turning || count.action === "lower" ? 1.35 : 0));
  const arm = count.armSwing ? Math.sin((count.local - 1 + phase) * Math.PI) * 0.22 : 0;
  // Textbook videos keep both hands on the hips except in the hully gully.
  return { left, right, center, yaw: count.fromYaw + shortestTurn(count.fromYaw, count.yaw) * ease, arc, arm,
    handsOnHips: !count.armSwing };
}
export type DancePose = ReturnType<typeof sampleDance>;

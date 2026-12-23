import { libraries, type footNames } from "./choreography";
import { bodySpan } from "./body-span";
import { inFrame, shoulderInFrame, type LegView } from "./occlusion";
import type { TrackFrame } from "./tracker";

export type Drill = "stepTouch" | "grapevine";
type Foot = keyof typeof footNames;
type Feet = Record<Foot, number>;
type Landmark = { x: number; y: number; visibility?: number };
export type Body = Feet & { width: number; hip: number; ankleY: number; heelSpread?: number };
export type Motion = { left: number; right: number; depth: number; lift: number; yaw: number;
  floorY:number; span?:number; bothFeet: boolean; anklesVisible:boolean; pivotFoot: boolean };
export type Observation = { t: number; body: Body | null; motion?: Motion | null; view?: LegView; multiple?: boolean;
  /** The shoulders were out of the picture and filled in: only the hips and legs were really seen. */
  filled?: boolean };

export function readObservation(frame: TrackFrame): Observation {
  return { t: frame.time, body: observe(frame.people), motion: motionObservation(frame.people, frame.world, frame.filled),
    view: frame.view, multiple: frame.status === "many", 
    filled: frame.filled && frame.people.length === 1 && ![11, 12].every(i => inFrame(frame.people[0][i])) };
}
export function motionObservation(people: Landmark[][], world: (Landmark & { z: number })[][], filled = false): Motion | null {
  if (people.length !== 1 || world.length !== 1) return null;
  const p = people[0], w = world[0];
  const visible=(i:number,threshold=.50)=>w[i] && p[i] && (p[i].visibility ?? 0) >= threshold &&
      p[i].x > .01 && p[i].x < .99 && p[i].y > .01 && p[i].y < .99;
  if (!w[28] || !w[27] || !p[28] || !p[27] || ![23,24].every(i=>visible(i,.40)) ||
      ![11,12].every(i=>w[i] && (p[i].visibility ?? 0) >= .40 && shoulderInFrame(p[i], filled)) ||
      !(visible(27) || visible(28))) return null;
  const width = Math.hypot(w[12].x-w[11].x,w[12].z-w[11].z);
  if (!(width > .12)) return null;
  return { left: -p[27].x, right: -p[28].x, depth:(w[27].z-w[28].z)/width,
    lift:(w[27].y-w[28].y)/width, yaw:Math.atan2(w[11].z-w[12].z,w[11].x-w[12].x),
    floorY:(p[27].y+p[28].y)/2, span:bodySpan(p), bothFeet:[25,26,27,28].every(i=>visible(i)),
    anklesVisible:visible(27) && visible(28),pivotFoot:visible(27) };
}
export type Baseline = Feet & { width: number };
export const drills = libraries["line-dance"].filter(move => move.id === "stepTouch" || move.id === "grapevine");
export const calibrationMs = 1200;

// Input is the unmirrored camera image. For a dancer facing the lens, anatomical right is -x.
export function observe(people: Landmark[][]): Body | null {
  if (people.length !== 1) return null;
  const p = people[0];
  if (![0, 11, 12, 23, 24, 25, 26, 27, 28].every(i => p[i] && (p[i].visibility ?? 0) >= 0.55
    && p[i].x > 0.01 && p[i].x < 0.99 && p[i].y > 0.01 && p[i].y < 0.99)) return null;
  const width = p[11].x - p[12].x;
  const hipY = (p[23].y + p[24].y) / 2;
  if (width < 0.035 || p[23].x <= p[24].x || Math.min(p[27].y, p[28].y) <= hipY) return null;
  const heelsVisible = [29, 30].every(i => p[i] && (p[i].visibility ?? 0) >= 0.60 &&
    p[i].y > hipY && p[i].x > 0.01 && p[i].x < 0.99);
  return { left: -p[27].x, right: -p[28].x, width, hip: -(p[23].x + p[24].x) / 2,
    ankleY: (p[27].y + p[28].y) / 2, heelSpread: heelsVisible ? p[29].x - p[30].x : undefined };
}

function median(values: number[]) {
  const a = [...values].sort((x, y) => x - y);
  return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2;
}

export class StartingPose {
  private samples: { t: number; body: Body }[] = [];
  progress = 0;
  add({ t, body }: Observation): Baseline | null {
    const first = this.samples[0], last = this.samples[this.samples.length - 1];
    if (!body || (last && t - last.t > 300) || (first && body &&
        (Math.abs(body.width / first.body.width - 1) > 0.18 ||
         (["right", "left", "hip", "ankleY"] as const).some(k =>
           Math.abs(body[k] - first.body[k]) > first.body.width * 0.17)))) {
      this.samples = []; this.progress = 0;
    }
    if (!body || body.right - body.left < body.width * 0.12 || body.right - body.left > body.width * 1.6) {
      this.samples = []; this.progress = 0;
      return null;
    }
    this.samples.push({ t, body });
    this.progress = Math.min(1, (t - this.samples[0].t) / calibrationMs);
    if (this.progress < 1 || this.samples.length < 7) return null;
    const middle = (k: keyof Baseline) => median(this.samples.map(s => s.body[k]));
    return { left: middle("left"), right: middle("right"), width: middle("width") };
  }
}

export type Verdict = "정박" | "동작 성공" | "리듬 성공" | "교차 연습" | "반대 방향" | "정지" | "한 박 늦음" | "박자 다시 확인" | "동작 다시 확인" | "인식 불확실";
export type Recognition = { verdict: Verdict; offsets: number[]; timingShift?: number };
type Sample = Feet & { t: number; crossed: boolean; ankleSpread: number };

// Times below are measured in beats. Time 1 is the first landing, time 4 the last.
export function recognize(drill: Drill, base: Baseline, frames: Observation[], start: number, beatMs: number,
  lead: Foot = "right", relaxed = false): Recognition {
  const result = (verdict: Verdict, offsets: number[] = []): Recognition => ({ verdict, offsets });
  const points: Sample[] = frames.flatMap(({ t, body }) => {
    if (!body || Math.abs(body.width / base.width - 1) > 0.4) return [];
    const ankleSpread = (body.right - body.left) / base.width;
    const crossed = ankleSpread < -0.02 || (ankleSpread < 0.08 &&
      body.heelSpread !== undefined && body.heelSpread / base.width < -0.07);
    return [{ t: (t - start) / beatMs, crossed, ankleSpread, left: (body.left - base.left) / base.width,
      right: (body.right - base.right) / base.width }];
  });
  function covered(begin: number, end: number) {
    const gap = Math.min(relaxed ? 0.82 : 0.64, 450 / beatMs);
    const visible = points.filter(p => p.t >= begin - 0.2 && p.t <= end + 0.2);
    return visible.length >= 12 && visible[0].t <= begin + gap / 2 && visible.at(-1)!.t >= end - gap / 2 &&
      visible.every((p, i) => !i || p.t - visible[i - 1].t <= gap);
  }
  const coverage = points.filter(p => p.t >= 0 && p.t <= 4);
  if (!covered(0, 4)) return result("인식 불확실");
  const smooth = points.map((p, i) => {
    const neighbors = points.slice(Math.max(0, i - 1), i + 2);
    return { t: p.t, right: median(neighbors.map(s => s.right)), left: median(neighbors.map(s => s.left)) };
  });
  function at(t: number, foot: Foot) {
    let lo = 0, hi = smooth.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (smooth[mid].t < t) lo = mid; else hi = mid; }
    const a = smooth[lo], b = smooth[hi];
    const f = Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t || 1)));
    return a[foot] + (b[foot] - a[foot]) * f;
  }
  if (["right", "left"].every(f => {
    const values = coverage.map(p => p[f as Foot]).sort((a, b) => a - b);
    return values[Math.floor(values.length * 0.95)] - values[Math.floor(values.length * 0.05)] < 0.18;
  })) return result("정지");

  const steps = drills.find(m => m.id === drill)!.beats!.slice(0, 4);
  const stance = (base.right - base.left) / base.width;
  const vine = drill === "grapevine";
  // A wide or narrow starting pose should not dictate the size of every side step.
  const landingStance = vine ? Math.max(0.35, Math.min(0.65, stance)) : stance;
  const other = (f: Foot): Foot => f === "right" ? "left" : "right";
  let best: { quality: number; reversed: boolean; offsets: number[]; crossed: boolean; close: boolean } | null = null;
  for (const reversed of [false, true]) {
    for (let k = -4; k <= 14; k++) {
      const shift = k / 10;
      if (!covered(shift, shift + 4)) continue;
      if (vine) {
        const advance = (foot: Foot) => at(shift + 4, foot) - at(shift, foot);
        const travel = (advance("right") + advance("left")) / 2;
        if ((reversed ? -travel : travel) < 0.4) continue;
      }
      const offsets: number[] = [];
      let quality = 0;
      let crossed = false, close = false;
      for (const [i, [normalFoot, action]] of steps.entries()) {
        const foot = reversed ? other(normalFoot) : normalFoot, support = other(foot);
        const direction = (drill === "stepTouch" && i >= 2 ? -1 : 1) * (reversed ? -1 : 1);
        const begin = i + shift, end = begin + 1;
        const from = at(begin, foot), to = at(end, foot);
        const travel = (to - from) * direction;
        const supportTravel = Math.abs(at(end, support) - at(begin, support));
        const spread = stance + at(end, "right") - at(end, "left");
        if (travel < (relaxed ? 0.14 : 0.22) || supportTravel > Math.max(relaxed ? 0.26 : 0.20, travel * 0.62)) continue;
        if (action === "crossBehind") {
          // A front camera can see the ankles merge or briefly lose the rear foot.
          // Only two actual reversals qualify for perfect, never an interpolated one.
          const landing = points.filter(p => Math.abs(p.t - end) <= 0.35);
          crossed = landing.filter(p => p.crossed && Math.abs(p.t - end) <= 0.25).length >= 2;
          close = crossed || landing.filter(p => p.ankleSpread <= 0.30).length >= 2;
          if (!close) continue;
        }
        if (action === "side" && spread < (relaxed ? 0.38 : Math.max(0.32, landingStance + 0.10))) continue;
        if (action === "touch" && (spread < -0.06 || spread > landingStance + (relaxed ? 0.4 : 0.24))) continue;
        let arrival = end;
        for (let j = 1; j <= 20; j++) {
          const t = begin + j / 20;
          if ((at(t, foot) - from) * direction >= travel * 0.9) { arrival = t; break; }
        }
        offsets.push(arrival - (i + 1));
        quality += Math.min(1.8, travel) - supportTravel -
          Math.abs(at(end + 0.10, foot) - at(end - 0.10, foot));
      }
      if (offsets.length < (vine ? 3 : 4)) continue;
      // Prefer complete sequences before comparing how cleanly the feet landed.
      if (!best || offsets.length > best.offsets.length ||
          (offsets.length === best.offsets.length && quality > best.quality)) {
        best = { quality, reversed, offsets, crossed, close };
      }
    }
  }
  if (!best) return result("동작 다시 확인");
  if (best.reversed !== (lead === "left")) return result("반대 방향", best.offsets);
  const matchesTiming = (target: number) => Math.abs(median(best!.offsets) - target) <= 0.35 &&
    best!.offsets.every(d => Math.abs(d - target) <= 0.48);
  if (vine && !best.close) return result("교차 연습", best.offsets);
  if (matchesTiming(0)) {
    const perfect = !vine || (best.crossed && best.offsets.length === 4);
    return result(perfect ? "정박" : "리듬 성공", best.offsets);
  }
  if (matchesTiming(1)) return result("한 박 늦음", best.offsets);
  return result("박자 다시 확인", best.offsets);
}

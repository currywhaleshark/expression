import type { Baseline, Observation } from "./dance-recognition";
import type { PracticePhrase } from "./dance-practice";
import { CROP_MS } from "./occlusion";
import { recognizePivot } from "./pivot-recognition";

// Good-only retry. Use real shoulder, hip and knee measurements, never the
// avatar's predicted positions. The dancer must come back into view.
export function matchesAtEdge(phrase: PracticePhrase, base: Baseline, frames: Observation[], start: number, period: number) {
  const end = start + period * 4;
  const first = frames.findIndex(f => f.t >= start && f.t <= end && f.view?.cropped);
  if (first < 0) return false;
  let last = frames.length - 1;
  while (last > first && (frames[last].t > end || !frames[last].view?.cropped)) last--;
  let before = first - 1, after = last + 1;
  while (before >= 0 && !frames[before].motion?.anklesVisible) before--;
  while (after < frames.length && !frames[after].motion?.anklesVisible) after++;
  if (after === frames.length) return false;
  const since = Math.min(frames[before + 1].t, frames[first].view?.croppedSince ?? Infinity);
  if (frames.some(f => f.multiple && f.t >= Math.min(start, since) && f.t <= Math.max(end, frames[after].t))) return false;
  const duration = frames[after].t - since;
  if (duration > Math.min(CROP_MS, 2 * period)) return false;

  // In profile the pivot detector may still see the shoulders when the
  // farther leg is obscured. Count the same measurements it uses below.
  const inside = frames.filter(f => f.t >= start && f.t <= end && (f.view || (phrase.drill === "pivot" && f.motion)));
  const gap = Math.min(550, period * .75);
  if (inside.length < 8 || inside[0].t - start > gap || end - inside.at(-1)!.t > gap ||
    inside.some((f, i) => i && f.t - inside[i - 1].t > gap) ||
    inside.filter(f => f.motion?.anklesVisible).length < inside.length / 2) return false;

  if (phrase.drill === "pivot") {
    const result = recognizePivot(phrase.counts, frames, start, period, true, true);
    return result.timingShift !== undefined && result.verdict !== "반대 방향";
  }
  // Compare the actual alternation and travel around each beat. A sway,
  // a zoom, or a single raised knee alone should not complete the sequence.
  const views = inside.map(f => ({ beat: (f.t - start) / period, ...f.view!,
    depth: f.motion?.anklesVisible ? f.motion.depth : undefined }));
  // Arm swings sometimes swap the left/right labels briefly. Ignore isolated
  // flips and use median separation so one bad frame can't invent a crossing.
  if (views.filter(v => Math.abs(v.yaw) > 1.05).length > views.length * .2) return false;
  function median(beat: number, key: "torso" | "hipX" | "knee" | "gap" | "depth") {
    const values: number[] = [];
    for (const v of views) {
      const value = v[key];
      if (value !== undefined && Math.abs(v.beat - beat) <= .31) values.push(key === "gap" ? Math.abs(value) : value);
    }
    if (!values.length) return NaN;
    values.sort((a, b) => a - b);
    return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
  }
  const lead = phrase.counts[0].foot === "right" ? 1 : -1;
  const travel = (median(3.8, "hipX") - median(.2, "hipX")) / base.width;
  const depth = median(3.8, "torso") / median(.2, "torso") - 1;
  if (phrase.drill === "conga") {
    const direction = phrase.counts[0].action === "forward" ? 1 : -1;
    const middle = median(1.5, "knee");
    const knees = lead * (median(.5, "knee") - middle) > .035 && lead * (median(2.5, "knee") - middle) > .035;
    // Low steps can still have three clearly observed ankle landings.
    const second = median(2, "depth");
    const strides = lead * direction * (median(1, "depth") - second) > .12 &&
      lead * direction * (median(3, "depth") - second) > .12;
    return direction * depth >= .04 && Math.abs(travel) < .8 && (knees || strides);
  }
  const [one, two, three, four] = [1, 2, 3, 3.9].map(beat => median(beat, "gap") / base.width);
  if (phrase.drill === "crossPoint") {
    const direction = phrase.counts[0].action === "crossBackTravel" ? -1 : 1;
    return direction * depth > .015 && Math.max(one, three) < .5 &&
      Math.min(two, four) - Math.max(one, three) > .18;
  }
  if (phrase.drill === "grapevine" || phrase.drill === "hully") {
    // Both side steps must widen the stance. At the edge the last touch
    // can be cut off; in that case require two clear openings around beat 2.
    const firstOpen = one - two, secondOpen = three - two;
    const opens = Number.isFinite(four)
      ? Math.min(firstOpen, secondOpen, three - four) > .05 && firstOpen + three - four > .3
      : Math.min(firstOpen, secondOpen) > .2;
    return lead * travel > .4 && opens && (phrase.drill === "grapevine" ? two < .43 : two >= .3);
  }
  return false;
}

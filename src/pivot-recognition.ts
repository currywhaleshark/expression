import { sampleDance, type DanceCount } from "./dance-motion";
import type { Observation, Recognition } from "./dance-recognition";

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const mean = (v: number[]) => v.reduce((sum, n) => sum + n, 0) / v.length;

function similarity(a: number[], b: number[]) {
  const ma = mean(a), mb = mean(b);
  let aa = 0, bb = 0, ab = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] - ma, y = b[i] - mb;
    aa += x * x; bb += y * y; ab += x * y;
  }
  return ab / Math.sqrt(aa * bb || 1);
}

// The textbook pivot: two quarter turns in four beats, so each phrase is a half turn.
// Seen from behind, the pose model sometimes swaps left and right, which reads as a
// half-turn jump. cos(2·turn) is the same either way: +1 facing front or back, -1 in profile.
export function recognizePivot(counts: DanceCount[], frames: Observation[], start: number, period: number, relaxed = false, useShoulders = false): Recognition {
  const answer = (verdict: Recognition["verdict"], timingShift?: number): Recognition => ({ verdict, offsets: [], timingShift });
  const heading = counts[0].fromYaw;
  const samples = frames.flatMap(f => {
    const yaw = f.motion?.yaw ?? (useShoulders ? f.view?.yaw : undefined);
    return yaw === undefined ? [] : [{ t: (f.t - start) / period, turn: wrap(yaw - heading) }];
  });
  const times = Array.from({ length: 33 }, (_, i) => i / 8);
  const target = times.map(t => wrap(sampleDance(counts, t).yaw - heading));
  const targetWide = target.map(turn => Math.cos(2 * turn));

  function at(t: number) {
    let lo = 0, hi = samples.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (samples[mid].t < t) lo = mid; else hi = mid; }
    const a = samples[lo], b = samples[hi];
    // The far shoulder can drop out in profile, so allow a longer gap than the other steps.
    if (!a || !b || t < a.t - 0.13 || t > b.t + 0.13 || b.t - a.t > 1) return null;
    const f = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t || 1)));
    return {
      wide: Math.cos(2 * a.turn) * (1 - f) + Math.cos(2 * b.turn) * f,
      side: Math.sin(a.turn) * (1 - f) + Math.sin(b.turn) * f,
    };
  }

  const core = times.map(at);
  if (core.some(p => !p)) return answer("인식 불확실");
  const steady = core.map(p => p!.wide);
  if (Math.max(...steady) - Math.min(...steady) < 0.5) return answer("정지");

  // Whether the dancer faces the same way (front or back) as the demo around beat `t`.
  // Front views are read reliably, so a dancer who never turned their back scores near 0.
  function facingAgrees(t: number, shift: number) {
    const expected = Math.cos(wrap(sampleDance(counts, t).yaw - heading));
    const near = samples.filter(p => Math.abs(p.t - shift - t) <= 0.4);
    return near.length ? near.filter(p => Math.cos(p.turn) * expected > 0).length / near.length : 0;
  }

  let best = -Infinity, offset = 0, reversed = false, visible = false;
  for (let k = -4; k <= 15; k++) {
    const shift = k / 10, path = times.map(t => at(t + shift));
    if (path.some(p => !p)) continue;
    visible = true;
    const score = similarity(targetWide, path.map(p => p!.wide));
    if (score <= best || facingAgrees(0, shift) < 0.35 || facingAgrees(4, shift) < 0.35) continue;
    // In profile the turn direction shows: left and right give opposite signs.
    const profile = times.flatMap((_, i) => Math.abs(Math.sin(target[i])) > 0.9 ? [path[i]!.side * Math.sign(Math.sin(target[i]))] : []);
    best = score; offset = shift; reversed = profile.length > 0 && mean(profile) < -0.2;
  }
  if (!visible) return answer("인식 불확실");
  // Slightly uneven turns may earn Good. Both facing checks still apply.
  if (best < (relaxed ? 0.50 : 0.6)) return answer("동작 다시 확인");
  if (reversed) return answer("반대 방향", offset);
  return answer(Math.abs(offset) <= 0.35 ? "정박" : Math.abs(offset - 1) <= 0.35 ? "한 박 늦음" : "박자 다시 확인", offset);
}

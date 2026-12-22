import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(/^\.\/[\w-]+$/.test(specifier) ? specifier + ".ts" : specifier, context);
  },
});
const { dancePhrases, judgePhrase } = await import("../src/dance-practice.ts");
const { compileDance, sampleDance } = await import("../src/dance-motion.ts");
const { gradeOf, routine } = await import("../src/game.ts");
hooks.deregister();

const counts = compileDance(routine(1));
const phrases = dancePhrases(routine(1));
const base = { width: 0.4, left: -0.105, right: 0.105 };
const period = 750;

// Feed both halves of each step, including the surrounding routine.
function check(step, expected, { size = 1, lift = 1, depth = 1, travel, fps = 30, gap = 0, turnRate = 1, spread = [], still = false } = {}) {
  for (const phrase of phrases.filter(p => p.drill === step)) {
    const frames = [];
    for (let i = -Math.floor(fps / 2); i <= Math.ceil(4.15 * fps); i++) {
      const t = i * 1000 / fps, beat = t / period;
      const p = sampleDance(counts, phrase.start + (still ? 0 : beat));
      let left = -p.left.x * size, right = -p.right.x * size;
      for (const [index, limit] of spread.entries()) {
        if (Math.abs(beat - (1 + 2 * index)) < 0.7 && right - left < limit) {
          const middle = (left + right) / 2;
          left = middle - limit / 2;
          right = middle + limit / 2;
        }
      }
      const yaw = turnRate === 1 ? p.yaw :
        sampleDance(phrase.counts, beat * turnRate).yaw;
      const motion = {
        left, right, yaw, depth: depth * (p.right.z - p.left.z) / base.width,
        lift: lift * (p.right.y - p.left.y) / base.width,
        floorY: 0.8 + (travel ?? 1) * 0.05 * (p.left.z + p.right.z),
        span: travel === undefined ? undefined : 0.4 + travel * 0.05 * p.center.z,
        bothFeet: true, anklesVisible: true, pivotFoot: true,
      };
      frames.push({ t, body: null, motion: Math.abs(t - 2 * period) < gap / 2 ? null : motion });
    }
    const result = judgePhrase(phrase, base, frames, 0, period);
    assert.equal(gradeOf(result.verdict), expected, step + " " + phrase.start + " " + result.verdict);
  }
}

test("smaller or uneven steps can earn Good without changing perfects", () => {
  check("hully", "good", { size: 0.35 });
  check("hully", "miss", { size: 0.15 });
  check("conga", "good", { lift: 0.2 });
  check("conga", "miss", { lift: 0 });
  check("pivot", "good", { turnRate: 1.6 });
  check("pivot", "miss", { turnRate: 0 });
});

test("short conga walks earn Good for travel with alternating landings or lifts", () => {
  for (const fps of [4, 10, 30]) {
    check("conga", "good", { depth: .12, lift: .03, travel: .6, fps });
    check("conga", "good", { depth: .02, lift: .15, travel: .6, fps });
  }
  // When the second landing itself is missing, the remaining samples must
  // still show a clear change of lead foot.
  check("conga", "good", { depth: .25, lift: .03, travel: .6, gap: 610 });
  check("conga", "unseen", { depth: .12, lift: .03, travel: .6, gap: 610 });
});

test("the low-lift fallback needs the right direction and alternating feet", () => {
  check("conga", "miss", { depth: .12, lift: .03, travel: 0 });
  check("conga", "miss", { depth: .12, lift: .03, travel: -.6 });
  check("conga", "miss", { depth: 0, lift: 0, travel: .6 });
  check("conga", "unseen", { depth: .12, lift: .03, travel: .6, gap: 1000 });
});

test("one crossing or two close approaches count if the rest of the step matches", () => {
  check("crossPoint", "good", { spread: [0.08] });
  check("crossPoint", "good", { spread: [0.08, 0.08] });
  check("crossPoint", "miss", { spread: [0.24, 0.24] });
});

test("clean steps, standing still and long camera outages stay distinct", () => {
  for (const step of ["crossPoint", "hully", "conga", "pivot"]) {
    check(step, "perfect");
    check(step, "miss", { still: true });
    check(step, "unseen", { gap: 1000 });
    if (step !== "pivot") check(step, "good", { gap: 500 });
  }
});

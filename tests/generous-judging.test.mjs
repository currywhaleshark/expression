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

// Feed both halves of each step at 30 fps, including the surrounding routine.
function check(step, expected, { size = 1, lift = 1, gap = 0, turnRate = 1, spread = [], still = false } = {}) {
  for (const phrase of phrases.filter(p => p.drill === step)) {
    const frames = [];
    for (let i = -15; i <= 124; i++) {
      const t = i * 1000 / 30, beat = t / period;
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
        left, right, yaw, depth: (p.right.z - p.left.z) / base.width,
        lift: lift * (p.right.y - p.left.y) / base.width,
        floorY: 0.8 + 0.05 * (p.left.z + p.right.z),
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

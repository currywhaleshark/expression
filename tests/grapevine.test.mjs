import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

// Resolve the same extensionless imports as Vite for these TypeScript modules.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(/^\.\/[\w-]+$/.test(specifier) ? specifier + ".ts" : specifier, context);
  },
});
const { dancePhrases, judgePhrase } = await import("../src/dance-practice.ts");
const { compileDance, sampleDance } = await import("../src/dance-motion.ts");
const { createGame, gradeOf } = await import("../src/game.ts");
hooks.deregister();

const period = 750;
const baseline = { left: -0.105, right: 0.105, width: 0.4 };
const sequence = moveId => [{ uid: "test", moveId, counts: 8, facing: "front" }];
const phrases = dancePhrases(sequence("grapevine"));

// Project the demonstration's feet onto the camera's horizontal axis at 30 fps.
function frames({ move = "grapevine", stop = 8, shift = 0, gap = 0, minSpread, size = 1 } = {}) {
  const counts = compileDance(sequence(move));
  return Array.from({ length: 231 }, (_, i) => {
    const t = (i - 15) * 1000 / 30;
    const pose = sampleDance(counts, Math.min(stop, t / period - shift));
    let left = -pose.left.x * size, right = -pose.right.x * size;
    if (minSpread !== undefined && right - left < minSpread) {
      const mid = (left + right) / 2;
      left = mid - minSpread / 2;
      right = mid + minSpread / 2;
    }
    const hidden = Math.abs(t % (period * 4) - period * 2) < gap / 2;
    const body = { left, right, width: 0.4, hip: (left + right) / 2, ankleY: 0.9 };
    return { t, body: hidden ? null : body };
  });
}

function both(options, base = baseline) {
  const samples = frames(options);
  return phrases.map(p => judgePhrase(p, base, samples, p.start * period, period).verdict);
}

test("clear crossings keep perfect on both sides, independent of starting stance", () => {
  for (const width of [0.10, 0.21, 0.44]) {
    assert.deepEqual(both({}, { ...baseline, left: -width / 2, right: width / 2 }), ["정박", "정박"]);
  }
  assert.deepEqual(both({ shift: 1 }), ["한 박 늦음", "한 박 늦음"]);
});

test("overlap, close feet and brief occlusion earn good without inventing a crossing", () => {
  for (const options of [{ minSpread: 0 }, { minSpread: 0.08 }, { gap: 360 }]) {
    assert.deepEqual(both(options), ["리듬 성공", "리듬 성공"]);
  }
  assert.deepEqual(both({ gap: 500 }), ["인식 불확실", "인식 불확실"]);
  assert.equal(gradeOf(both({ minSpread: 0, shift: 1 })[0]), "good");
  assert.notEqual(both({ minSpread: 0, shift: 1 })[0], "리듬 성공");
});

test("short strides receive Good without a perfect or rhythm bonus", () => {
  assert.deepEqual(both({ size: 0.4 }), ["동작 성공", "동작 성공"]);
  assert.equal(gradeOf("동작 성공"), "good");
});

test("three correct beats pass, two, standing still and returning to the start do not", () => {
  assert.equal(gradeOf(both({ stop: 3 })[0]), "good");
  assert.equal(gradeOf(both({ stop: 2 })[0]), "miss");
  assert.equal(both({ stop: 0 })[0], "정지");
  assert.equal(gradeOf(both({ move: "stepTouch" })[0]), "miss");
  assert.deepEqual(both({ move: "hully" }), ["교차 연습", "교차 연습"]);
});

test("game awards rhythm points before combo and counts them once in accuracy", () => {
  for (const [options, value] of [[{}, 1000], [{ minSpread: 0 }, 800], [{ move: "hully" }, 600]]) {
    const game = createGame(80, 1, { beat0: 0 }, baseline);
    const start = game.phrases.find(p => p.drill === "grapevine").start * period;
    for (const frame of frames(options)) game.addFrame({ ...frame, t: start + frame.t });
    const hits = game.judgeDue(start + 10 * period).slice(-2);
    assert.deepEqual(hits.map(h => h.earned), [value, Math.round(value * 1.1)]);
    const summary = game.summary();
    assert.equal(summary.score, Math.round(value * 2.1));
    assert.equal(summary.bestCombo, 2);
    assert.equal(summary.accuracy, value / 1000);
    assert.equal(summary.steps.find(s => s.id === "grapevine").accuracy, value / 1000);
  }
});

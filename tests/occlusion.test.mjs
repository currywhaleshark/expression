import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(/^\.\/[\w-]+$/.test(specifier) ? specifier + ".ts" : specifier, context);
  },
});
const { compileDance, sampleDance } = await import("../src/dance-motion.ts");
const { emptyJoints } = await import("../src/rig.ts");
const { lessons, demoJoints } = await import("../src/demo.ts");
const { dancePhrases, judgePhrase } = await import("../src/dance-practice.ts");
const { observe, motionObservation } = await import("../src/dance-recognition.ts");
const { PoseBridge, legView } = await import("../src/occlusion.ts");
hooks.deregister();

const period = 750, base = { left: -.536, right: -.464, width: .14 };

// Project the demonstration onto a front camera, then remove the ankles
// near the change of direction. Do not supply a hidden foot to the judge.
function replay(lesson, { fps = 12, duration = 1000, freeze = false, missing = false, side = false,
  multiple = false, low = false, startCrop = 4 * period } = {}) {
  const counts = compileDance(lesson.sequence);
  const frames = [];
  for (let i = -Math.floor(fps / 2); i <= 7.2 * fps; i++) {
    const t = i * 1000 / fps;
    const pose = sampleDance(counts, freeze ? 0 : t / period);
    const j = demoJoints(pose);
    const scale = .34 / (1 - j.pelvis.z / 4);
    const p = Array.from({length: 33}, () => ({ x: .5, y: .3, visibility: 1 }));
    const w = Array.from({length: 33}, () => ({ x: 0, y: 0, z: 0 }));
    function set(k, point) {
      p[k] = { x: .5 + scale * point.x, y: .5 - scale * (point.y - .9), visibility: 1 };
      w[k] = { x: point.x, y: -point.y, z: -point.z };
    }
    for (const [index, foot] of ["left", "right"].entries()) {
      const sign = index ? -1 : 1;
      const hip = j.pelvis.clone().addScaledVector(j.left, sign * .112);
      set(11 + index, j.pelvis.clone().addScaledVector(j.left, sign * .205).addScaledVector(j.up, .44));
      set(23 + index, hip);
      set(25 + index, j.knee[foot]);
      set(27 + index, j.ankle[foot]);
    }
    if (low) p[25].y = p[26].y;
    if (Math.abs(t - startCrop) < duration / 2) {
      if (missing) { frames.push({ t, body: null, motion: null }); continue; }
      if (side) p[28].x = -.02;
      else p[27].y = p[28].y = 1.05;
      w[27].z = 900; w[28].z = -900;
    }
    const view = legView(p, w);
    if (view?.cropped) view.croppedSince = startCrop - duration / 2;
    frames.push({ t, view, body: observe([p]), motion: motionObservation([p], [w]),
      multiple: multiple && t === 4 * period });
  }
  return dancePhrases(lesson.sequence).map(phrase => {
    const window = frames.filter(f => f.t >= (phrase.start - .7) * period && f.t <= (phrase.start + 5.6) * period);
    return judgePhrase(phrase, base, window, phrase.start * period, period).verdict;
  });
}

for (const lesson of lessons) {
  test(lesson.id + " uses visible motion for Good across a short boundary crop", () => {
    for (const fps of [4, 12, 30]) {
      assert.deepEqual(replay(lesson, { fps }), ["동작 성공", "동작 성공"]);
    }
    for (const options of [{ freeze: true }, { duration: 3300 }, { missing: true }, { multiple: true }]) {
      assert.deepEqual(replay(lesson, options), ["인식 불확실", "인식 불확실"]);
    }
  });
}

test("visible conga landings can confirm a low walk, but not an unobserved return", () => {
  const conga = lessons.find(l => l.id === "conga");
  assert.deepEqual(replay(conga, { low: true }), ["동작 성공", "동작 성공"]);
  assert.equal(replay(conga, { startCrop: 8 * period, duration: 2400 })[1], "인식 불확실");
});

test("a new phrase cannot restart the timeout for feet already out of frame", () => {
  for (const lesson of lessons) {
    assert.equal(replay(lesson, { startCrop: 4 * period - 550, duration: 2300 })[1], "인식 불확실");
  }
});

test("a single foot can leave the side of the frame during a lateral step", () => {
  for (const lesson of lessons.filter(l => ["grapevine", "hully"].includes(l.id))) {
    assert.deepEqual(replay(lesson, { side: true }), ["동작 성공", "동작 성공"]);
  }
});

test("knee-based lift expires without using another prediction as a measurement", () => {
  const bridge = new PoseBridge();
  const crop = { cropped: true, knee: .18 };
  assert.equal(bridge.footLift(0, crop, undefined, 0), undefined);
  bridge.footLift(100, { cropped: false }, .02, 0);
  assert.ok(bridge.footLift(400, crop, undefined, 0) < -.1);
  assert.ok(bridge.footLift(1200, { ...crop, knee: -.18 }, undefined, 0) > .1);
  assert.equal(bridge.footLift(1650, crop, undefined, 0), undefined);
  bridge.footLift(1700, { cropped: false }, .02, 0);
  bridge.reset();
  assert.equal(bridge.footLift(1800, crop, undefined, 0), undefined);
});

test("a whole-body dropout coasts briefly, preserving limb lengths, then stops", () => {
  const bridge = new PoseBridge(), j = emptyJoints();
  assert.equal(bridge.coast(0, j), null);
  bridge.remember(100, j);
  j.pelvis.z = .1;
  bridge.remember(200, j);
  const length = j.ankle.left.distanceTo(j.pelvis);
  assert.equal(bridge.coast(300, j), j);
  const gain = j.pelvis.z - .1;
  assert.ok(gain > 0);
  bridge.coast(400, j);
  assert.ok(j.pelvis.z - .1 < 2 * gain);
  assert.ok(Math.abs(j.ankle.left.distanceTo(j.pelvis) - length) < 1e-8);
  assert.equal(bridge.coast(570, j), null);
});

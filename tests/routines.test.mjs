import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(/^\.\/[\w-]+$/.test(specifier) ? specifier + ".ts" : specifier, context);
  },
});
const { defaultRoutine, presets, routineFromKey } = await import("../src/routines.ts");
const { createGame, routine } = await import("../src/game.ts");
const { recordKey } = await import("../src/high-scores.ts");
const { sampleDance } = await import("../src/dance-motion.ts");
hooks.deregister();

const custom = routineFromKey("pivot-crossPoint-crossPoint-hully-pivot");
test("each routine preserves the song length, step order and reversed cross points", () => {
  for (const dance of [...presets, custom]) {
    const blocks = routine(6, dance);
    assert.equal(new Set(blocks.map(b => b.uid)).size, blocks.length);
    const game = createGame(80, 6, { beat0: 0 }, null, dance);
    assert.equal(game.counts.length, 6 * 40);
    assert.equal(game.phrases.length, 6 * 10);
    for (const [i, phrase] of game.phrases.entries()) {
      const step = dance.steps[Math.floor(i / 2) % 5];
      assert.equal(phrase.drill, step.id);
      if (step.id === "crossPoint") assert.equal(phrase.counts[0].action, i % 2 ? "crossBackTravel" : "crossFront");
    }
  }
});

test("saved orders restore the same dance and malformed settings fall back to the original", () => {
  for (const dance of presets) assert.equal(routineFromKey(dance.key), dance);
  assert.deepEqual(routineFromKey(custom.key), custom);
  assert.equal(new Set(presets.map(d => d.key)).size, presets.length);
  for (const key of [null, "", "pivot", "hully-conga-conga-invalid-pivot", custom.key + "-pivot"]) {
    assert.equal(routineFromKey(key), defaultRoutine);
  }
});

function followDemo(dance) {
  const base = { width: .4, left: -.105, right: .105 };
  const game = createGame(80, 2, { beat0: 0 }, base, dance);
  for (let i = -15; i < 1850; i++) {
    const t = i * 1000 / 30;
    const p = sampleDance(game.counts, t / 750);
    const body = { left: -p.left.x, right: -p.right.x, hip: -p.center.x, width: base.width, ankleY: .9 };
    game.addFrame({ t, body, motion: {
      left: -p.left.x, right: -p.right.x, yaw: p.yaw, depth: (p.right.z - p.left.z) / base.width,
      lift: (p.right.y - p.left.y) / base.width, floorY: .8 + .05 * (p.left.z + p.right.z),
      bothFeet: true, anklesVisible: true, pivotFoot: true,
    } });
    if (i % 6 === 0) game.judgeDue(t);
  }
  assert.ok(game.finished);
  return game.summary();
}

test("every preset and the custom sequence reward an on-beat demonstration", () => {
  for (const dance of [...presets, custom]) {
    const summary = followDemo(dance);
    assert.equal(summary.tally.perfect, 20, dance.name);
    assert.equal(summary.bestCombo, 20);
  }
});

test("repeated steps use their own phrases and share a single result row", () => {
  const summary = followDemo(presets[1]);
  assert.deepEqual(summary.steps.map(s => [s.id, s.seen]), [["hully", 12], ["conga", 8]]);
});

test("song records remain separate across routine orders", () => {
  for (const song of [{ id: "classic" }, { key: "yt:video" }, { key: "song.mp3:123" }]) {
    const original = recordKey("1", song);
    const orders = [...presets.slice(1), custom];
    const keys = new Set(orders.map(dance => recordKey("1", song, dance.key)));
    assert.equal(keys.size, orders.length);
    assert.ok(!keys.has(original));
    assert.ok(keys.has(recordKey("1", song, routineFromKey(custom.key).key)));
  }
});

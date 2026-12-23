import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(/^\.\/[\w-]+$/.test(specifier) ? specifier + ".ts" : specifier, context);
  },
});
const { TopPlacer, roomAbove, sameDancer } = await import("../src/top-fill.ts");
const { createBodyTracker } = await import("../src/body-tracker.ts");
const { motionObservation } = await import("../src/dance-recognition.ts");
const { dancePhrases, judgePhrase } = await import("../src/dance-practice.ts");
const { compileDance, sampleDance } = await import("../src/dance-motion.ts");
const { lessons } = await import("../src/demo.ts");
hooks.deregister();

const W = 640, H = 480;
// A dancer seen whole at scale 1. Coming closer enlarges them about a point near the feet,
// so the head leaves the top of the picture first.
const joints = { 0: [0, .15], 11: [.06, .28], 12: [-.06, .28], 23: [.035, .52], 24: [-.035, .52],
  25: [.035, .7], 26: [-.035, .7], 27: [.035, .87], 28: [-.035, .87], 29: [.035, .89], 30: [-.035, .89] };
function dancer(scale = 1, { swap = false, turned = false } = {}) {
  const image = Array.from({ length: 33 }, () => ({ x: .5, y: .5, z: 0, visibility: 1 }));
  const world = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 1 }));
  for (const [i, [x, y]] of Object.entries(joints)) {
    const side = swap ? -x : x;
    image[i] = { x: .5 + side * scale, y: .92 + (y - .92) * scale, z: 0, visibility: 1 };
    world[i] = turned ? { x: 0, y: (y - .52) * 2, z: side * 3, visibility: 1 } : { x: side * 3, y: (y - .52) * 2, z: 0, visibility: 1 };
  }
  return { image, world };
}

test("the missing upper body is placed on the hips at the size of the legs", () => {
  const placer = new TopPlacer(), rest = dancer();
  assert.equal(placer.learn(rest.image, W, H), true);
  let t = 0;
  for (; t < 500; t += 60) placer.follow(rest.image, rest.world, W, H, t);
  assert.equal(placer.place(t), null, "the head is still in the picture");
  const near = dancer(1.5);
  for (; t < 1500; t += 60) placer.follow(near.image, near.world, W, H, t);
  const at = placer.place(t);
  assert.ok(Math.abs(at.scale - 1.5) < .02);
  assert.ok(Math.abs(at.y - (near.image[23].y * H)) < 1 && Math.abs(at.x - W / 2) < 1);

  const turned = dancer(1.5, { turned: true });
  placer.follow(turned.image, turned.world, W, H, t);
  assert.ok(placer.place(t), "one odd reading does not end it");
  for (const end = t + 600; t < end; t += 60) placer.follow(turned.image, turned.world, W, H, t);
  assert.equal(placer.place(t), null, "a real turn does");
  placer.follow(near.image, near.world, W, H, t);
  assert.ok(placer.place(t + 900));
  assert.equal(placer.place(t + 1100), null, "nor does it outlive a lost dancer");
});

test("only a dancer standing whole in the picture is photographed", () => {
  const placer = new TopPlacer(), near = dancer(1.5);
  assert.equal(placer.learn(near.image, W, H), false);
  const guessed = dancer(1.3).image;
  guessed[0].y = guessed[11].y - .05;
  assert.equal(placer.learn(guessed, W, H), false, "a guessed nose sits too close to the shoulders");
  placer.follow(near.image, near.world, W, H, 0);
  assert.equal(placer.place(10), null);
  assert.equal(new TopPlacer().learn(dancer(1.08).image, W, H), true, "hair over the edge is fine");
  assert.equal(roomAbove(640, 480), 160);
  assert.equal(roomAbove(480, 640), 160);
});

test("one dancer reported twice is told apart from two dancers", () => {
  const { image } = dancer(1.4), beside = image.map(p => ({ ...p, x: p.x + .3 }));
  assert.equal(sameDancer([image, image.map(p => ({ ...p, x: p.x + .01 }))]), true);
  assert.equal(sameDancer([image, beside]), false);
  assert.equal(sameDancer([image]), false);
});

test("a dancer without a head stays drawn, upright and facing front", () => {
  const body = createBodyTracker();
  const read = (pose, t, filled) => body.read([pose.image], [pose.world], t, t / 1000, W, H, filled);
  let t = 0;
  for (; t < 1500; t += 60) read(dancer(), t, false);
  const rest = read(dancer(), t += 60, false).joints.pelvis.z;
  // Swapped sides for longer than an ordinary glitch is tolerated.
  for (let i = 0; i < 20; i++) {
    const frame = read(dancer(1.5, { swap: i > 5 }), t += 60, true);
    assert.equal(frame.image[11].y < 0, true);
    assert.ok(frame.joints.left.x > .9 && frame.joints.up.y > .95);
    if (i > 10) assert.ok(frame.joints.pelvis.z > rest + .3, "coming closer still reads as forward");
  }
  assert.equal(read(dancer(1.5), t += 60, false).status, "partial");
});

test("filled-in shoulders let the legs count, but say nothing about a pivot", () => {
  const { image, world } = dancer(1.5);
  assert.equal(motionObservation([image], [world]), null);
  assert.equal(motionObservation([image], [world], true).anklesVisible, true);
  const pivot = lessons.find(l => l.id === "pivot").sequence, counts = compileDance(pivot);
  const frames = Array.from({ length: 80 }, (_, i) => {
    const t = i * 60 - 500, p = sampleDance(counts, t / 750);
    return { t, body: null, filled: false, motion: { left: -p.left.x, right: -p.right.x, yaw: p.yaw, depth: 0,
      lift: (p.right.y - p.left.y) / .4, floorY: .8, bothFeet: true, anklesVisible: true, pivotFoot: true } };
  });
  const judge = list => judgePhrase(dancePhrases(pivot)[0], { width: .4, left: -.1, right: .1 }, list, 0, 750).verdict;
  assert.equal(judge(frames), "정박");
  assert.equal(judge(frames.map(f => ({ ...f, filled: true }))), "인식 불확실");
});

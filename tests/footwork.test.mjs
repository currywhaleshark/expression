import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(/^\.\/[\w-]+$/.test(specifier) ? specifier + ".ts" : specifier, context);
  },
});
const { freshMemory, measureStep, retarget, rootTravel } = await import("../src/retarget.ts");
const { ANKLE_HEIGHT, THIGH, SHIN, hipPoint } = await import("../src/rig.ts");
hooks.deregister();

function pose(leftLift = 0, rightLift = 0, scale = 1) {
  const points = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 1 }));
  for (const i of [0, 1]) {
    const sign = i === 0 ? 1 : -1;
    const height = THIGH + SHIN - (i === 0 ? leftLift : rightLift);
    points[11 + i] = { x: sign * 0.2 * scale, y: -0.44 * scale, z: 0 };
    for (const [index, y] of [[23, 0], [25, height / 2], [27, height]]) {
      points[index + i] = { x: sign * 0.112 * scale, y: y * scale, z: 0 };
    }
  }
  return points;
}

const standing = measureStep(pose());
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + " vs " + b);
test("the planted ankle reveals a short walk even if the torso size stays constant", () => {
  const image = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
  image[11].y = image[12].y = .35;
  image[27].y = image[28].y = .75;
  const cal = { hipX: 320, focal: 500, invTorso: 1 / 72, invSpan: 1 / 192 };
  const z = () => rootTravel(image, 640, 480, cal).z;
  close(z(), 0);
  image[27].y = .62;
  close(z(), 0);
  image[28].y = .78;
  assert.ok(z() > .15);
  image[28].y = .72;
  assert.ok(z() < -.15);
  image[28].visibility = 0;
  close(z(), 0);
});

function draw(world, lift, rest = standing) {
  const j = retarget(world, { x: 0, z: 0 }, freshMemory(), undefined, undefined, 0.5, { lift, standing: rest });
  close(Math.min(j.ankle.left.y, j.ankle.right.y), ANKLE_HEIGHT);
  for (const side of ["left", "right"]) {
    close(j.knee[side].distanceTo(hipPoint(j, side)), THIGH);
    close(j.knee[side].distanceTo(j.ankle[side]), SHIN);
  }
  return j;
}

test("a shortened camera leg bends the knee and raises only the stepping foot", () => {
  for (const scale of [0.85, 1, 1.1]) {
    for (const side of ["left", "right"]) {
      const world = side === "left" ? pose(0.12, 0, scale) : pose(0, 0.12, scale);
      const j = draw(world, measureStep(world).lift);
      const other = side === "left" ? "right" : "left";
      close(j.ankle[other].y, ANKLE_HEIGHT);
      assert.ok(j.ankle[side].y - ANKLE_HEIGHT > 0.10);
      assert.ok(j.ankle[side].y - ANKLE_HEIGHT < 0.15);
      assert.ok(j.knee[side].z > j.knee[other].z);
    }
  }
});

test("standing calibration removes a constant offset and small fluctuations", () => {
  const rest = { ...standing, lift: 0.02 };
  for (const noise of [-0.01, 0, 0.01]) {
    const j = draw(pose(), rest.lift + noise, rest);
    close(j.ankle.left.y, j.ankle.right.y);
  }
});

test("depth correction survives obscured ankles and fades in a turn", () => {
  const rest = { ...standing, leftDepth: -0.12 };
  for (const lift of [0, undefined]) close(draw(pose(), lift, rest).ankle.left.z, 0.12);
  const turned = pose();
  for (const point of turned) [point.x, point.z] = [point.z, point.x];
  const a = draw(turned, 0, rest), b = draw(turned, 0);
  close(a.ankle.left.z, b.ankle.left.z);
});

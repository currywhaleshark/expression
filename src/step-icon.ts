import { compileDance, sampleDance } from "./dance-motion";
import { demoJoints, lessons, type LessonId } from "./demo";
import type { Vector3 } from "three";

// The beat that tells each step apart, and how far to walk around the dancer to see it.
const telling: Record<LessonId, { at: number; view: number }> = {
  conga: { at: 4, view: 0.95 },      // left toe tapped in front
  crossPoint: { at: 2, view: 0 },    // left toe pointed out to the side
  hully: { at: 0.6, view: 0 },       // striding sideways, arms swinging
  grapevine: { at: 2, view: 0 },     // left foot crossed behind
  pivot: { at: 1.55, view: 0.5 },    // front knee up, about to turn
};
const drawn = new Map<LessonId, string>();

// Seen as on stage: mirrored, and from a little above so front and back steps read differently.

function draw(id: LessonId) {
  const counts = compileDance(lessons.find(lesson => lesson.id === id)!.sequence);
  const { at, view } = telling[id];
  const j = demoJoints(sampleDance(counts, at));
  const point = (p: Vector3) => {
    // Legs are spread a little wider than life, so the step still reads at 40 pixels.
    const reach = p.y < j.pelvis.y - 0.05 ? 1.45 : 1;
    const x = -(p.x - j.pelvis.x) * reach, z = (p.z - j.pelvis.z) * reach;
    return [(x * Math.cos(view) + z * Math.sin(view)) * 40, -p.y * 40 + (z * Math.cos(view) - x * Math.sin(view)) * 14] as const;
  };
  const path = (...points: Vector3[]) => "M" + points.map(p => point(p).map(n => n.toFixed(1)).join(" ")).join("L");
  const chest = j.pelvis.clone().addScaledVector(j.up, 0.42), head = j.pelvis.clone().addScaledVector(j.up, 0.72);
  const [cx, cy] = point(head);
  const leg = (side: "left" | "right") => {
    const hip = j.pelvis.clone().addScaledVector(j.left, side === "left" ? 0.09 : -0.09);
    const { yaw, pitch } = j.foot[side];
    const toe = j.ankle[side].clone();
    toe.x += Math.sin(yaw) * 0.2; toe.z += Math.cos(yaw) * 0.2; toe.y -= 0.03 + Math.sin(pitch) * 0.13;
    return `<path class="${side}" d="${path(hip, j.knee[side], j.ankle[side], toe)}"/>`;
  };
  const arm = (side: "left" | "right") => {
    const shoulder = chest.clone().addScaledVector(j.left, side === "left" ? 0.17 : -0.17);
    return `<path d="${path(chest, shoulder, j.elbow[side], j.hand[side])}"/>`;
  };
  // The leg further from the viewer goes underneath.
  const legs = j.ankle.left.z < j.ankle.right.z ? leg("left") + leg("right") : leg("right") + leg("left");
  const turn = id === "pivot" ? `<path class="turn" d="M-17 -4a17 6 0 0 0 34 0m-5 3 5-4 3 5"/>` : "";
  return `<svg class="stepIcon" viewBox="-25 -74 50 86" aria-hidden="true">${turn}` +
    `<path class="trunk" d="${path(j.pelvis, chest)}"/>${arm("left")}${arm("right")}${legs}` +
    `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="6"/></svg>`;
}

/** A small figure doing the step, posed by the same motion as the demo. Left leg blue, right leg red. */
export function stepIcon(id: LessonId) {
  if (!drawn.has(id)) drawn.set(id, draw(id));
  const holder = document.createElement("template");
  holder.innerHTML = drawn.get(id)!;
  return holder.content.firstElementChild as SVGElement;
}

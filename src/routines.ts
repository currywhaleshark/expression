import type { LessonId } from "./demo";

type Step = { id: LessonId; name: string; halves: [string, string] };
export const moves: Step[] = [
  { id: "conga", name: "콩가 워크", halves: ["앞으로", "뒤로"] },
  { id: "hully", name: "헐리걸리", halves: ["오른쪽", "왼쪽"] },
  { id: "grapevine", name: "바인 스텝", halves: ["오른쪽", "왼쪽"] },
  { id: "crossPoint", name: "크로스 포인트", halves: ["앞으로", "뒤로"] },
  { id: "pivot", name: "피벗", halves: ["반 바퀴", "반 바퀴"] },
];

// Five eight-count slots fit every track. Key by order so rebuilding the
// same dance restores its record, including the original song-only keys.
export type Routine = { name: string; key: string; steps: Step[] };
const order = (steps: Step[]) => steps.map(step => step.id).join("-");
function preset(name: string, ...ids: [LessonId, LessonId, LessonId, LessonId, LessonId]): Routine {
  const steps = ids.map(id => moves.find(move => move.id === id)!);
  return { name, steps, key: order(steps) };
}

export const presets = [
  preset("기본 믹스", "conga", "hully", "grapevine", "crossPoint", "pivot"),
  preset("첫걸음", "hully", "conga", "hully", "conga", "hully"),
  preset("좌우 리듬", "grapevine", "hully", "grapevine", "hully", "grapevine"),
  preset("정면 댄스", "conga", "crossPoint", "hully", "grapevine", "crossPoint"),
  preset("더블 턴", "crossPoint", "pivot", "grapevine", "conga", "pivot"),
];
export const defaultRoutine = presets[0];

export function routineFromKey(key: string | null): Routine {
  const known = presets.find(item => item.key === key);
  if (known) return known;
  const steps = key?.split("-").map(id => moves.find(move => move.id === id));
  if (!key || steps?.length !== 5 || !steps.every(step => step !== undefined)) return defaultRoutine;
  return { key, name: "나만의 안무", steps };
}

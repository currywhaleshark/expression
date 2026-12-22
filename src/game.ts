import type { SequenceBlock } from "./choreography";
import { compileDance } from "./dance-motion";
import { dancePhrases, judgePhrase, type PhraseResult } from "./dance-practice";
import type { Baseline, Observation } from "./dance-recognition";
import { defaultRoutine } from "./routines";

// One round is 40 beats: each step fills two 4-beat phrases, out and back.
export const PHRASES_PER_ROUND = defaultRoutine.steps.length * 2;

export function routine(rounds: number, dance = defaultRoutine): SequenceBlock[] {
  return Array.from({ length: rounds }, (_, round) => dance.steps.flatMap(({ id }, slot): SequenceBlock[] => {
    const uid = `${round}-${slot}-${id}`;
    return id === "crossPoint" ? [
      { uid: uid + "-1", moveId: id, counts: 4, facing: "front" },
      { uid: uid + "-2", moveId: id, counts: 4, facing: "front", opposite: true },
    ] : [{ uid, moveId: id, counts: 8, facing: "front" }];
  })).flat();
}

export type Grade = "perfect" | "good" | "miss" | "unseen";
export type Judged = { index: number; grade: Grade; verdict: PhraseResult["verdict"]; combo: number; earned: number; timingShift?: number };

// The right step off the beat or mirrored still counts: the goal is learning the step.
export function gradeOf(verdict: PhraseResult["verdict"]): Grade {
  switch (verdict) {
    case "정박": return "perfect";
    case "동작 성공": case "리듬 성공": case "교차 연습": case "한 박 늦음": case "박자 다시 확인": case "반대 방향": return "good";
    case "인식 불확실": case "관찰 구간": return "unseen";
    default: return "miss";
  }
}
const points: Record<Grade, number> = { perfect: 1000, good: 600, miss: 0, unseen: 0 };
function basePoints(verdict: Judged["verdict"]) {
  return points[gradeOf(verdict)] + (verdict === "리듬 성공" ? 200 : 0);
}

// `clock.beat0` is the performance.now() time of dance beat 0; it is read afresh each time
// because a streamed song can stall. Without a baseline (no camera) the routine still plays
// and every phrase is left unjudged.
export function createGame(bpm: number, rounds: number, clock: { readonly beat0: number }, baseline: Baseline | null, dance = defaultRoutine) {
  const sequence = routine(rounds, dance);
  const counts = compileDance(sequence);
  const phrases = dancePhrases(sequence);
  const period = 60000 / bpm;
  const results: Judged[] = [];
  let frames: Observation[] = [];
  let score = 0, combo = 0, bestCombo = 0;

  return {
    counts, phrases, results,
    get score() { return score; },
    get finished() { return results.length === phrases.length; },
    position: (now: number) => (now - clock.beat0) / period,
    addFrame(frame: Observation) { if (baseline) frames.push(frame); },
    // A phrase is judged 1.5 beats after it ends, so a late dancer is still seen whole.
    judgeDue(now: number): Judged[] {
      const beat0 = clock.beat0, t = (now - beat0) / period, fresh: Judged[] = [];
      while (results.length < phrases.length && t >= phrases[results.length].start + 5.55) {
        const index = results.length, phrase = phrases[index];
        const from = beat0 + phrase.start * period;
        let judgement: PhraseResult = { verdict: "관찰 구간", offsets: [] };
        if (baseline) {
          const window = frames.filter(f => f.t >= from - 0.7 * period && f.t <= from + 5.6 * period);
          judgement = judgePhrase(phrase, baseline, window, from, period);
          frames = frames.filter(f => f.t >= from + 3.3 * period);
        }
        const { verdict, timingShift } = judgement, grade = gradeOf(verdict);
        if (grade === "miss") combo = 0;
        else if (grade !== "unseen") combo++;
        bestCombo = Math.max(bestCombo, combo);
        // Each phrase in a streak is worth a little more, up to half again.
        const earned = Math.round(basePoints(verdict) * (1 + 0.1 * Math.min(5, Math.max(0, combo - 1))));
        score += earned;
        const judged = { index, grade, verdict, combo, earned, timingShift };
        results.push(judged);
        fresh.push(judged);
      }
      return fresh;
    },
    summary() {
      const tally: Record<Grade, number> = { perfect: 0, good: 0, miss: 0, unseen: 0 };
      for (const r of results) tally[r.grade]++;
      const seen = tally.perfect + tally.good + tally.miss;
      const accuracyOf = (items: Judged[]) => items.length
        ? items.reduce((sum, r) => sum + basePoints(r.verdict), 0) / (1000 * items.length) : 0;
      const accuracy = accuracyOf(results.filter(r => r.grade !== "unseen"));
      const steps = [...new Set(dance.steps)].map(step => {
        const mine = results.filter(r => phrases[r.index].drill === step.id && r.grade !== "unseen");
        return { ...step, seen: mine.length, accuracy: accuracyOf(mine) };
      });
      return { score, bestCombo, tally, seen, accuracy,
        stars: !seen ? 0 : accuracy >= 0.85 ? 3 : accuracy >= 0.55 ? 2 : 1, steps };
    },
  };
}
export type Game = ReturnType<typeof createGame>;

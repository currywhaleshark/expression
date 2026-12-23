import type { SequenceBlock } from "./choreography";
import { compileDance, type DanceCount } from "./dance-motion";
import { drills, recognize, type Baseline, type Drill, type Observation, type Verdict } from "./dance-recognition";
import { isTextbookStep, recognizeTextbook, type TextbookStep } from "./textbook-recognition";
import { recognizePivot } from "./pivot-recognition";
import { matchesAtEdge } from "./edge-recognition";

export type PracticePhrase = {
  start: number;
  counts: DanceCount[];
  drill: Drill | TextbookStep | null;
};

export function dancePhrases(sequence: SequenceBlock[]): PracticePhrase[] {
  const counts = compileDance(sequence);
  const phrases: PracticePhrase[] = [];
  let start = 0;
  for (const block of sequence) {
    const id = block.moveId;
    const drill = (block.facing ?? "front") === "front" && (id === "stepTouch" || id === "grapevine" || isTextbookStep(id)) ? id : null;
    for (let i = 0; i < block.counts; i += 4) {
      phrases.push({ start, counts: counts.slice(start, start + 4), drill });
      start += 4;
    }
  }
  return phrases;
}

export type PhraseResult = { verdict: Verdict | "순서 다시 확인" | "관찰 구간"; offsets: number[]; detected?: string; timingShift?: number };

export function judgePhrase(phrase: PracticePhrase, baseline: Baseline, frames: Observation[],
  start: number, period: number): PhraseResult {
  if (!phrase.drill) return { verdict: "관찰 구간", offsets: [] };
  const drill = phrase.drill;
  const lead = phrase.counts[0].foot;
  // A turn is read from the shoulders, so a filled-in upper body says nothing about it.
  if (drill === "pivot") frames = frames.map(f => f.filled ? { ...f, motion: null, view: undefined } : f);
  const match = (relaxed: boolean) => {
    if (drill === "pivot") return recognizePivot(phrase.counts, frames, start, period, relaxed);
    if (isTextbookStep(drill)) return recognizeTextbook(drill, phrase.counts, baseline, frames, start, period, relaxed);
    return recognize(drill, baseline, frames, start, period, lead, relaxed);
  };
  const expected = match(false);
  // Keep strict timing, perfects and bonuses unchanged. A smaller or partly
  // obscured step can earn Good, never a perfect or an extra rhythm bonus.
  if (drill !== "stepTouch" && (expected.verdict === "동작 다시 확인" || expected.verdict === "인식 불확실" ||
      (drill === "conga" && expected.verdict === "정지"))) {
    const retry = match(true);
    if (retry.verdict === "반대 방향" || retry.verdict === "동작 성공") return retry;
    if (["정박", "한 박 늦음", "박자 다시 확인", "리듬 성공", "교차 연습"].includes(retry.verdict)) {
      return { ...retry, verdict: "동작 성공" };
    }
    if (expected.verdict === "인식 불확실" && matchesAtEdge(phrase, baseline, frames, start, period)) {
      return { verdict: "동작 성공", offsets: [] };
    }
  }
  if (isTextbookStep(drill) || expected.verdict !== "동작 다시 확인") return expected;

  const alternate = phrase.drill === "stepTouch" ? "grapevine" : "stepTouch";
  const observed = recognize(alternate, baseline, frames, start, period);
  if (["정박", "리듬 성공", "교차 연습", "한 박 늦음", "반대 방향", "박자 다시 확인"].includes(observed.verdict)) {
    return { verdict: "순서 다시 확인", detected: drills.find(m => m.id === alternate)!.name, offsets: observed.offsets };
  }
  return expected;
}

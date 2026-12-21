import type { SequenceBlock } from "./choreography";
import { compileDance, type DanceCount } from "./dance-motion";
import { drills, recognize, type Baseline, type Drill, type Observation, type Verdict } from "./dance-recognition";
import { isTextbookStep, recognizeTextbook, type TextbookStep } from "./textbook-recognition";
import { recognizePivot } from "./pivot-recognition";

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
  // The pivot here follows the textbook video (two quarter turns per phrase), unlike the editor's.
  if (phrase.drill === "pivot") return recognizePivot(phrase.counts, frames, start, period);
  if (isTextbookStep(phrase.drill)) return recognizeTextbook(phrase.drill,phrase.counts,baseline,frames,start,period);
  const lead = phrase.counts[0].foot;
  const expected = recognize(phrase.drill, baseline, frames, start, period, lead);
  if (expected.verdict !== "동작 다시 확인") return expected;

  const alternate = phrase.drill === "stepTouch" ? "grapevine" : "stepTouch";
  const observed = recognize(alternate, baseline, frames, start, period);
  if (["정박", "리듬 성공", "교차 연습", "한 박 늦음", "반대 방향", "박자 다시 확인"].includes(observed.verdict)) {
    return { verdict: "순서 다시 확인", detected: drills.find(m => m.id === alternate)!.name, offsets: observed.offsets };
  }
  return expected;
}

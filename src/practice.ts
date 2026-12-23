import { dancePhrases, judgePhrase, type PhraseResult, type PracticePhrase } from "./dance-practice";
import { StartingPose, readObservation, type Baseline, type Observation } from "./dance-recognition";
import { lessons, type LessonId } from "./demo";
import { gradeOf } from "./game";
import type { TrackFrame } from "./tracker";
import { rewards } from "./rewards";
import { popVerdict } from "./verdict";

export const COUNT_IN = 4;
const STREAK = 3, PHRASE_BEATS = 4, KEY = "line-dance-stamps";

type Deps = {
  /** Restarts the lesson with a count-in; the new clock comes back through setClock. */
  restart(): void;
  click(accent: boolean): void;
};

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const verdictText: Partial<Record<PhraseResult["verdict"], string>> = {
  "동작 성공": "좋아요! 잘 따라왔어요",
  "정박": "퍼펙트!", "한 박 늦음": "좋아요! 조금 늦었어요", "박자 다시 확인": "좋아요! 박자를 맞춰요",
  "리듬 성공": "좋아요! 리듬이 딱 맞아요", "교차 연습": "좋아요! 두 번째 박에 발을 더 모아요",
  "반대 방향": "아쉬워요! 방향이 반대예요", "동작 다시 확인": "아쉬워요! 시범을 다시 봐요", "순서 다시 확인": "아쉬워요! 시범을 다시 봐요",
};
// Passing a phrase means the right step in the right direction; the beat may be a little off.
const passes = (verdict: PhraseResult["verdict"]) =>
  verdict !== "반대 방향" && (gradeOf(verdict) === "perfect" || gradeOf(verdict) === "good");
const unseen = (verdict: PhraseResult["verdict"]) => verdict === "인식 불확실" || verdict === "관찰 구간";

function loadStamps(): Set<LessonId> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return new Set(lessons.map(l => l.id).filter(id => Array.isArray(saved) && saved.includes(id)));
  } catch { return new Set(); }
}

// Practice judging: once the dancer stands ready, the lesson loops and every 4-beat phrase
// is judged. Three whole loops in a row at normal speed earn that step's stamp.
export function createPractice(deps: Deps) {
  const nav = $("lessons"), streakBox = $("streak"), streakLabel = $("streakLabel");
  const verdict = $("verdict"), countdown = $("countdown"), stampPop = $("stampPop");
  const dots = [...streakBox.querySelectorAll("i")];
  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "quiet";
  nav.append(clear);

  const stamps = loadStamps();
  let lessonId: LessonId = lessons[0].id, phrases: PracticePhrase[] = [];
  let cameraOn = false, baseline: Baseline | null = null, starting = new StartingPose();
  let origin = 0, period = 750, fullSpeed = true;
  let frames: Observation[] = [], next = 0, loop: PhraseResult["verdict"][] = [], streak = 0;
  let flash: { text: string; until: number } | null = null;
  let shownCount = 0, armed = 0, active = true, paused = false;
  const log: { lesson: LessonId; phrase: number; verdict: PhraseResult["verdict"]; streak: number }[] = [];

  function saveStamps() {
    try { localStorage.setItem(KEY, JSON.stringify([...stamps])); } catch { /* Kept for this visit. */ }
  }
  function render() {
    for (const button of nav.querySelectorAll<HTMLButtonElement>("button[data-id]")) {
      button.classList.toggle("stamped", stamps.has(button.dataset.id as LessonId));
    }
    clear.hidden = stamps.size === 0;
    clear.textContent = armed ? "정말 지울까요?" : "도장 지우기";
    streakBox.hidden = !active || !baseline || paused;
    const done = fullSpeed && stamps.has(lessonId);
    streakLabel.textContent = done ? "도장 받았어요" : fullSpeed ? "도장까지" : "천천히 연습";
    streakBox.classList.toggle("done", done);
    dots.forEach((dot, i) => dot.classList.toggle("on", i < streak));
  }
  clear.onclick = () => {
    clearTimeout(armed);
    if (armed) { armed = 0; stamps.clear(); saveStamps(); streak = 0; }
    else armed = window.setTimeout(() => { armed = 0; render(); }, 3000);
    render();
  };

  function award(now: number) {
    const lesson = lessons.find(l => l.id === lessonId)!;
    rewards.play("finish");
    stamps.add(lessonId);
    saveStamps();
    $("stampName").textContent = lesson.name;
    stampPop.hidden = false;
    stampPop.classList.remove("show");
    void stampPop.offsetWidth;
    stampPop.classList.add("show");
    if (stamps.size === lessons.length) flash = { text: "도장 다섯 개를 모두 모았어요! 이제 플레이에 도전해 봐요.", until: now + 8000 };
  }

  function judge(now: number) {
    const index = next++, slot = index % phrases.length;
    const from = origin + index * PHRASE_BEATS * period;
    const window = frames.filter(f => f.t >= from - 0.7 * period && f.t <= from + 5.6 * period);
    const result = judgePhrase(phrases[slot], baseline!, window, from, period).verdict;
    if (slot === 0) loop = [];
    loop.push(result);

    let earned = false;
    if (slot === phrases.length - 1 && loop.length === phrases.length) {
      if (loop.every(passes)) streak = Math.min(STREAK, streak + 1);
      else if (!loop.every(v => passes(v) || unseen(v))) streak = 0;
      if (streak === STREAK && loop.every(passes)) {
        if (!fullSpeed) { streak = 0; flash = { text: "잘했어요! 이제 0.5배속을 끄고 원래 빠르기로 해 봐요.", until: now + 6000 }; }
        else if (!stamps.has(lessonId)) { earned = true; award(now); }
      }
    }
    log.push({ lesson: lessonId, phrase: index, verdict: result, streak });
    if (log.length > 60) log.shift();
    // Standing and watching is fine: only a danced phrase gets a verdict on screen.
    if (!earned && verdictText[result]) popVerdict(verdict, verdictText[result]!, result === "반대 방향" ? "miss" : gradeOf(result));
    render();
  }

  function dropBaseline() {
    baseline = null;
    starting = new StartingPose();
    countdown.hidden = true;
    render();
  }

  return {
    stamps: () => [...stamps],
    /** Every phrase judged lately, for automated checks. */
    log: () => log,
    setLesson(id: LessonId) {
      lessonId = id;
      phrases = dancePhrases(lessons.find(l => l.id === id)!.sequence);
    },
    /** `origin` is the performance.now() time of lesson beat 0, `period` one beat in ms. */
    setClock(nextOrigin: number, nextPeriod: number, normalSpeed: boolean) {
      origin = nextOrigin; period = nextPeriod; fullSpeed = normalSpeed;
      if (active) { verdict.replaceChildren(); stampPop.hidden = true; }
      frames = []; loop = []; streak = 0;
      // Skip any phrase already under way: it would be judged on half its frames.
      next = Math.max(0, Math.ceil(((performance.now() - origin) / period + 0.7) / PHRASE_BEATS));
      render();
    },
    camera(on: boolean) {
      cameraOn = on;
      if (!on) dropBaseline();
    },
    /** Judging is on: lessons start with a count-in. */
    judging: () => !!baseline && !paused,
    /** Camera on but the dancer has not stood ready yet: the demo waits in the starting pose. */
    waiting: () => cameraOn && !baseline && !paused,
    /** Text for the message box, or undefined to leave it to the camera status. */
    readyProgress: () => cameraOn && !baseline && !paused ? starting.progress : null,
    message(now: number): string | undefined {
      if (paused || (cameraOn && !baseline)) return undefined;
      if (flash && now < flash.until) return flash.text;
      return undefined;
    },
    /** While the demo is being watched nothing is judged. The ready pose already taken is kept. */
    pause(on: boolean) {
      paused = on;
      starting = new StartingPose();
      countdown.hidden = stampPop.hidden = true;
      verdict.replaceChildren();
      render();
    },
    enter() { active = true; render(); },
    leave() {
      active = false;
      countdown.hidden = true;
      streakBox.hidden = true;
      stampPop.hidden = true;
      verdict.textContent = "";
      flash = null;
    },
    onFrame(frame: TrackFrame) {
      if (!cameraOn) return;
      // "가운데 다시 맞추기" usually means someone new stepped in: take the ready pose again.
      if (!frame.calibrated && baseline) dropBaseline();
      if (paused) return;
      const seen = readObservation(frame);
      // While dancing every frame counts, also one where a turn hides the feet for a moment.
      if (baseline) { frames.push(seen); return; }
      if (frame.status !== "ok") { starting = new StartingPose(); return; }
      baseline = starting.add(seen);
      if (baseline) deps.restart();
    },
    tick(now: number) {
      if (!baseline || paused) return;
      const beat = (now - origin) / period;
      countdown.hidden = beat >= 0;
      if (beat < 0) {
        const count = Math.ceil(-beat);
        if (count !== shownCount) { countdown.textContent = String(count); countdown.classList.remove("word"); deps.click(count === COUNT_IN); }
        shownCount = count;
      } else shownCount = 0;
      while (beat >= next * PHRASE_BEATS + 5.55) judge(now);
      if (frames.length > 400) frames = frames.filter(f => f.t >= now - 10 * period);
    },
  };
}
export type Practice = ReturnType<typeof createPractice>;

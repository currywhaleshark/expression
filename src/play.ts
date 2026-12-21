import type { DanceCount } from "./dance-motion";
import { StartingPose, motionObservation, observe, type Baseline } from "./dance-recognition";
import type { LessonId } from "./demo";
import { PHRASES_PER_ROUND, createGame, routineSteps, type Game, type Judged } from "./game";
import { builtInTrack, loadSong, play, saveSong, songTrack, type Playback, type Song, type Track } from "./music";
import type { TrackFrame } from "./tracker";

type Deps = {
  /** Turns the camera on if needed. Resolves false when there is no camera to use. */
  ensureCamera(): Promise<boolean>;
  toPractice(id: LessonId): void;
};
type State = "idle" | "preparing" | "baseline" | "running" | "result";

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const verdictText: Record<Judged["verdict"], string> = {
  "정박": "퍼펙트!", "한 박 늦음": "좋아요! 조금 늦었어요", "박자 다시 확인": "좋아요! 박자를 맞춰요",
  "반대 방향": "좋아요! 방향은 반대로", "정지": "아쉬워요! 움직여 봐요", "동작 다시 확인": "아쉬워요! 시범을 따라 해요",
  "순서 다시 확인": "아쉬워요! 시범을 따라 해요", "인식 불확실": "잘 안 보였어요", "관찰 구간": "",
};

// "피벗을", "콩가 워크를": the object particle depends on the final consonant.
const object = (word: string) => word + ((word.charCodeAt(word.length - 1) - 0xac00) % 28 ? "을" : "를");

export function createPlayMode(deps: Deps) {
  const startButton = $<HTMLButtonElement>("start"), musicButton = $<HTMLButtonElement>("music");
  const lane = $("lane"), laneSteps = $("laneSteps"), verdict = $("verdict"), countdown = $("countdown");
  const round = $("round"), score = $("score"), combo = $("combo");
  const panel = $("musicPanel"), result = $("result");

  let state: State = "idle", attempt = 0, note: string | null = null;
  let ctx: AudioContext | null = null;
  let builtIn: Promise<Track> | null = null, song: Song | null = null, useSong = false;
  let track: Track | null = null, playback: Playback | null = null, game: Game | null = null;
  let starting = new StartingPose(), shownRound = -1, shownPhrase = -1;
  let cells: HTMLElement[] = [], lastResults: Judged[] = [];

  function audio() {
    ctx ??= new AudioContext();
    void ctx.resume();
    return ctx;
  }
  function setState(next: State) {
    state = next;
    startButton.textContent = next === "idle" || next === "result" ? "시작" : "그만";
    musicButton.disabled = next !== "idle" && next !== "result";
    lane.hidden = next !== "running";
    if (next !== "running") { countdown.hidden = true; verdict.textContent = ""; }
    result.hidden = next !== "result";
  }

  // ---- flow -----------------------------------------------------------------
  async function start() {
    stopPreview();
    panel.hidden = true;
    musicButton.setAttribute("aria-expanded", "false");
    const mine = ++attempt;
    setState("preparing");
    note = "음악과 카메라를 준비하고 있어요.";
    audio();
    try {
      const [chosen, camera] = await Promise.all([
        useSong && song ? songTrack(song) : (builtIn ??= builtInTrack()), deps.ensureCamera()]);
      if (mine !== attempt) return;
      track = chosen;
      if (!camera) return begin(null);
      starting = new StartingPose();
      setState("baseline");
      note = "정면을 보고 발을 조금 벌린 채 잠깐 멈춰 주세요.";
    } catch (error) {
      console.error(error);
      if (mine === attempt) stop();
    }
  }

  function begin(baseline: Baseline | null) {
    playback = play(audio(), () => track!);
    game = createGame(track!.bpm, track!.rounds, playback.beat0, baseline);
    note = baseline ? null : "카메라 없이 따라 하기만 해요. 판정은 하지 않아요.";
    shownRound = shownPhrase = -1;
    score.textContent = "0";
    combo.textContent = "";
    setState("running");
  }

  function stop() {
    attempt++;
    playback?.stop();
    playback = null;
    game = null;
    note = null;
    setState("idle");
  }

  function finish() {
    playback?.stop(1.5);
    playback = null;
    lastResults = game!.results;
    showResult(game!.summary());
    game = null;
    note = null;
    setState("result");
  }

  // ---- lane, verdicts and score ---------------------------------------------
  function drawLane(roundIndex: number) {
    cells = [];
    laneSteps.replaceChildren(...routineSteps.map(step => {
      const group = document.createElement("div"), name = document.createElement("b");
      name.textContent = step.name;
      group.append(name, ...step.halves.map(half => {
        const cell = document.createElement("span");
        cell.textContent = half;
        cells.push(cell);
        return cell;
      }));
      return group;
    }));
    round.textContent = track!.rounds > 1 ? `${roundIndex + 1}/${track!.rounds}번째` : "";
  }

  function showJudged(judged: Judged) {
    if (Math.floor(judged.index / PHRASES_PER_ROUND) === shownRound) {
      cells[judged.index % PHRASES_PER_ROUND].classList.add(judged.grade);
    }
    score.textContent = game!.score.toLocaleString("ko-KR");
    combo.textContent = judged.combo >= 2 ? `${judged.combo}콤보` : "";
    if (!verdictText[judged.verdict]) return;
    verdict.textContent = verdictText[judged.verdict];
    verdict.className = `verdict ${judged.grade}`;
    // Restart the pop animation even when the same grade repeats.
    void verdict.offsetWidth;
    verdict.classList.add("pop");
  }

  function showResult(summary: ReturnType<Game["summary"]>) {
    const { tally } = summary;
    $("stars").textContent = summary.seen ? "★".repeat(summary.stars) + "☆".repeat(3 - summary.stars) : "";
    $("resultScore").textContent = summary.seen ? `${summary.score.toLocaleString("ko-KR")}점` : "판정 없이 마쳤어요";
    $("resultTally").textContent = summary.seen
      ? `퍼펙트 ${tally.perfect} · 좋아요 ${tally.good} · 아쉬워요 ${tally.miss}` +
        (tally.unseen ? ` · 안 보임 ${tally.unseen}` : "") + ` · 최고 ${summary.bestCombo}콤보`
      : "";
    $("resultSteps").replaceChildren(...summary.steps.filter(step => step.seen).map(step => {
      const item = document.createElement("li"), mark = document.createElement("span");
      mark.textContent = step.accuracy >= 0.85 ? "잘했어요" : step.accuracy >= 0.5 ? "조금만 더" : "연습이 필요해요";
      mark.className = step.accuracy >= 0.85 ? "perfect" : step.accuracy >= 0.5 ? "good" : "miss";
      item.append(step.name, mark);
      return item;
    }));
    const weakest = summary.steps.filter(step => step.seen && step.accuracy < 0.85)
      .sort((a, b) => a.accuracy - b.accuracy)[0];
    $("resultTip").textContent = !summary.seen
      ? "카메라가 동작을 보지 못했어요. 머리부터 발끝까지 보이게 서서 다시 해 봐요."
      : weakest ? `${object(weakest.name)} 연습 모드에서 천천히 해 보면 좋아요.` : "다섯 동작을 모두 잘했어요!";
    const target = weakest?.id ?? routineSteps[0].id;
    const toPractice = $<HTMLButtonElement>("toPractice");
    toPractice.textContent = weakest ? `${weakest.name} 연습하러 가기` : "연습하러 가기";
    toPractice.onclick = () => { stop(); deps.toPractice(target); };
  }

  // ---- music panel ----------------------------------------------------------
  const settings = $("songSettings"), status = $("songStatus"), previewButton = $<HTMLButtonElement>("songPreview");
  let preview: Playback | null = null;

  function stopPreview() {
    preview?.stop();
    preview = null;
    previewButton.setAttribute("aria-pressed", "false");
  }
  function refreshMusic() {
    const mine = useSong && song;
    $("useBuiltIn").setAttribute("aria-pressed", String(!mine));
    settings.hidden = !mine;
    musicButton.textContent = `음악: ${mine ? song!.name.slice(0, 14) : "기본 음악"}`;
    if (!mine) { status.textContent = "기본 음악은 80 BPM으로 안무를 두 번 반복해요."; return; }
    const chosen = songTrack(song!), seconds = Math.round(chosen.danceStart);
    status.textContent = `${song!.name} · 안무 ${chosen.rounds}번`;
    $("bpmValue").textContent = `${song!.bpm.toFixed(1)} BPM`;
    $("beatValue").textContent = `${song!.firstBeat.toFixed(2)}초`;
    $("startValue").textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}부터`;
  }
  function adjust(change: (song: Song) => void) {
    if (!song) return;
    change(song);
    song.bpm = Math.min(200, Math.max(40, Math.round(song.bpm * 10) / 10));
    song.firstBeat = Math.max(0, song.firstBeat);
    song.skipBeats = Math.max(0, song.skipBeats);
    saveSong(song);
    refreshMusic();
  }
  musicButton.onclick = () => {
    panel.hidden = !panel.hidden;
    musicButton.setAttribute("aria-expanded", String(!panel.hidden));
    if (panel.hidden) stopPreview();
  };
  $("useBuiltIn").onclick = () => { useSong = false; stopPreview(); refreshMusic(); };
  $<HTMLInputElement>("songFile").onchange = async event => {
    const input = event.target as HTMLInputElement, file = input.files?.[0];
    input.value = "";
    if (!file) return;
    stopPreview();
    status.textContent = "음악을 읽고 박자를 찾고 있어요.";
    try {
      song = await loadSong(file, audio());
      useSong = true;
      refreshMusic();
    } catch (error) {
      console.error(error);
      status.textContent = "이 파일은 읽을 수 없어요. mp3나 m4a 파일로 다시 골라 주세요.";
    }
  };
  $("bpmDown").onclick = () => adjust(s => { s.bpm -= 0.1; });
  $("bpmUp").onclick = () => adjust(s => { s.bpm += 0.1; });
  $("bpmHalf").onclick = () => adjust(s => { s.bpm /= 2; });
  $("bpmDouble").onclick = () => adjust(s => { s.bpm *= 2; });
  $("beatEarlier").onclick = () => adjust(s => { s.firstBeat -= 0.02; });
  $("beatLater").onclick = () => adjust(s => { s.firstBeat += 0.02; });
  $("startEarlier").onclick = () => adjust(s => { s.skipBeats -= 8; });
  $("startLater").onclick = () => adjust(s => { s.skipBeats += 8; });
  previewButton.onclick = () => {
    if (preview) return stopPreview();
    if (!song) return;
    preview = play(audio(), () => songTrack(song!), true);
    previewButton.setAttribute("aria-pressed", "true");
  };

  startButton.onclick = () => (state === "idle" || state === "result" ? void start() : stop());
  $("again").onclick = () => void start();
  refreshMusic();
  setState("idle");

  return {
    stop,
    /** Every judgement of the last finished game, for automated checks. */
    lastResults: () => lastResults,
    /** Leaving play mode: also closes the music panel and its preview. */
    leave() {
      stop();
      stopPreview();
      panel.hidden = true;
      musicButton.setAttribute("aria-expanded", "false");
    },
    /** Text for the message box, or undefined to leave it to the camera status. */
    message: (): string | null | undefined =>
      state === "preparing" || state === "baseline" || (state === "running" && note) ? note : undefined,
    /** Getting ready: the demo stands still in the starting pose. */
    waiting: () => state === "preparing" || state === "baseline",
    /** The routine and beat position while a game is on. */
    running(now: number): { counts: DanceCount[]; position: number } | null {
      return state === "running" && game ? { counts: game.counts, position: game.position(now) } : null;
    },
    onFrame(frame: TrackFrame) {
      if (state !== "baseline" && state !== "running") return;
      const seen = { t: frame.time, body: observe(frame.people), motion: motionObservation(frame.people, frame.world) };
      if (state === "running") return game!.addFrame(seen);
      const baseline = starting.add(seen);
      if (baseline) begin(baseline);
      else if (starting.progress > 0) note = `좋아요, 그대로 멈춰 있어요. ${Math.round(starting.progress * 100)}%`;
      else note = "정면을 보고 발을 조금 벌린 채 잠깐 멈춰 주세요.";
    },
    tick(now: number) {
      if (state !== "running" || !game) return;
      const position = game.position(now), total = game.counts.length;
      countdown.hidden = position >= 0;
      if (position < 0) {
        countdown.textContent = position >= -4 ? String(Math.ceil(-position)) : "준비";
        countdown.classList.toggle("word", position < -4);
      }
      const phrase = Math.min(game.phrases.length - 1, Math.max(0, Math.floor(position / 4)));
      const roundIndex = Math.floor(phrase / PHRASES_PER_ROUND);
      if (roundIndex !== shownRound) { shownRound = roundIndex; shownPhrase = -1; drawLane(roundIndex); }
      if (phrase !== shownPhrase) {
        shownPhrase = phrase;
        cells.forEach((cell, i) => cell.classList.toggle("now", i === phrase % PHRASES_PER_ROUND));
      }
      cells[phrase % PHRASES_PER_ROUND].style.setProperty("--progress", String(Math.min(1, Math.max(0, position / 4 - phrase))));
      for (const judged of game.judgeDue(now)) showJudged(judged);
      if (game.finished && position >= total + 1.6) finish();
    },
  };
}
export type PlayMode = ReturnType<typeof createPlayMode>;

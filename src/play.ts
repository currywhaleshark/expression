import type { DanceCount } from "./dance-motion";
import { StartingPose, motionObservation, observe, type Baseline } from "./dance-recognition";
import type { LessonId } from "./demo";
import { PHRASES_PER_ROUND, createGame, routineSteps, type Game, type Judged } from "./game";
import { builtInTrack, loadSong, play, saveSong, songTrack, tapTempo, videoSong, type Playback, type Song, type Track } from "./music";
import { popVerdict } from "./verdict";
import { VideoError, openVideo, videoId } from "./youtube";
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

  // Labels and messages at the top of the stage sit under the lane while it shows.
  const measureLane = () => document.body.style.setProperty("--lane", `${lane.offsetHeight}px`);
  new ResizeObserver(measureLane).observe(lane);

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
    measureLane();
    if (next !== "running") { countdown.hidden = true; verdict.textContent = ""; }
    result.hidden = next !== "result";
  }

  // ---- flow -----------------------------------------------------------------
  async function start() {
    stopPreview();
    panel.hidden = true;
    musicButton.setAttribute("aria-expanded", "false");
    // A video's beat has to be tapped in first: without it the steps would not fit the music.
    if (useSong && song && !song.tuned) {
      panel.hidden = false;
      musicButton.setAttribute("aria-expanded", "true");
      status.textContent = "먼저 아래에서 박자를 맞춰 주세요.";
      return;
    }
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
    game = createGame(track!.bpm, track!.rounds, playback, baseline);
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
    popVerdict(verdict, verdictText[judged.verdict], judged.grade);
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
  const videoBox = $("videoBox"), link = $<HTMLInputElement>("videoLink"), tapButton = $<HTMLButtonElement>("tapBeat");
  let preview: Playback | null = null, taps: number[] = [], loading = 0;
  try { link.value = localStorage.getItem("line-dance-youtube") ?? ""; } catch { /* No saved link. */ }

  function stopPreview() {
    preview?.stop();
    preview = null;
    taps = [];
    previewButton.setAttribute("aria-pressed", "false");
  }
  function refreshMusic() {
    const mine = useSong && song;
    $("useBuiltIn").setAttribute("aria-pressed", String(!mine));
    settings.hidden = !mine;
    // YouTube asks that its player stays on screen while it plays.
    videoBox.hidden = !(mine && song!.video);
    musicButton.textContent = `음악: ${mine ? song!.name.slice(0, 14) : "기본 음악"}`;
    if (!mine) { status.textContent = "기본 음악은 80 BPM으로 안무를 두 번 반복해요."; return; }
    $("tapHint").textContent = taps.length ? `${taps.length}번 두드렸어요` : "";
    if (!song!.tuned) {
      status.textContent = `${song!.name} · 들어 보기를 누르고, 음악의 박에 맞춰 두드리기 버튼을 8번 넘게 눌러 주세요.`;
      $("bpmValue").textContent = "?";
      $("beatValue").textContent = $("startValue").textContent = "";
      return;
    }
    const chosen = songTrack(song!), seconds = Math.round(chosen.danceStart);
    status.textContent = `${song!.name} · 안무 ${chosen.rounds}번`;
    $("bpmValue").textContent = `${song!.bpm.toFixed(1)} BPM`;
    $("beatValue").textContent = `${song!.firstBeat.toFixed(2)}초`;
    $("startValue").textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}부터`;
  }
  function adjust(change: (song: Song) => void) {
    if (!song) return;
    change(song);
    song.tuned = true;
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
  function setSong(next: Song) {
    if (song?.video && song.video !== next.video) song.video.destroy();
    song = next;
    useSong = true;
    refreshMusic();
  }
  $<HTMLFormElement>("videoForm").onsubmit = async event => {
    event.preventDefault();
    const id = videoId(link.value), mine = ++loading;
    stopPreview();
    if (!id) { status.textContent = "유튜브 영상 주소가 아니에요. 주소를 다시 확인해 주세요."; return; }
    status.textContent = "유튜브 영상을 불러오고 있어요.";
    if (song?.video) { song.video.destroy(); song = null; useSong = false; refreshMusic(); status.textContent = "유튜브 영상을 불러오고 있어요."; }
    videoBox.hidden = false;
    const failed = (error: unknown) => {
      console.error(error);
      if (song?.video) { song.video.destroy(); song = null; }
      useSong = false;
      if (state !== "idle" && state !== "result") stop();
      stopPreview();
      refreshMusic();
      status.textContent = error instanceof VideoError && error.embeddingOff
        ? "이 영상은 올린 사람이 다른 사이트에서 재생하지 못하게 막아 두었어요. 다른 영상을 골라 주세요."
        : "영상을 불러오지 못했어요. 주소와 인터넷 연결을 확인해 주세요.";
    };
    try {
      const video = await openVideo(videoBox, id, failed);
      if (mine !== loading) return video.destroy();
      setSong(videoSong(video));
      try { localStorage.setItem("line-dance-youtube", link.value.trim()); } catch { /* Not remembered. */ }
    } catch (error) {
      if (mine === loading) failed(error);
    }
  };
  // Tap along while listening: the taps set the tempo and where the beat falls.
  tapButton.onpointerdown = event => {
    if (!song) return;
    if (!preview) { $("tapHint").textContent = "먼저 들어 보기를 눌러 주세요"; return; }
    const at = preview.mediaTime(event.timeStamp);
    if (taps.length && (at - taps[taps.length - 1] > 2.5 || at < taps[taps.length - 1])) taps = [];
    taps.push(at);
    if (taps.length > 32) taps.shift();
    const found = tapTempo(taps);
    if (found) adjust(s => { s.bpm = found.bpm; s.firstBeat = found.firstBeat; });
    else refreshMusic();
  };
  $<HTMLInputElement>("songFile").onchange = async event => {
    const input = event.target as HTMLInputElement, file = input.files?.[0];
    input.value = "";
    if (!file) return;
    stopPreview();
    status.textContent = "음악을 읽고 박자를 찾고 있어요.";
    try {
      setSong(await loadSong(file, audio()));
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
    preview = play(audio(), () => songTrack(song!), () => !!song?.tuned);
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
      videoBox.hidden = true;
      musicButton.setAttribute("aria-expanded", "false");
    },
    /** Entering play mode: the chosen video's player comes back on screen. */
    enter: refreshMusic,
    /** Text for the message box, or undefined to leave it to the camera status. */
    message: (): string | null | undefined =>
      state === "running" && playback?.blocked() ? "왼쪽 유튜브 화면의 재생 버튼을 눌러 주세요."
        : state === "preparing" || state === "baseline" || (state === "running" && note) ? note : undefined,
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

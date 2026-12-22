import type { DanceCount } from "./dance-motion";
import { StartingPose, motionObservation, observe, type Baseline } from "./dance-recognition";
import type { LessonId } from "./demo";
import { PHRASES_PER_ROUND, createGame, type Game, type Judged } from "./game";
import { defaultRoutine, type Routine } from "./routines";
import { createRoutinePicker } from "./routine-picker";
import {
  BUILT_IN_ROUNDS, builtInSeconds, loadBuiltIn, loadSong, play, playlist, saveSong, songTrack, tapTempo, videoSong,
  type Playback, type Selection, type Song, type Track,
} from "./music";
import { createHighScores, recordKey } from "./high-scores";
import { popVerdict } from "./verdict";
import { rewards } from "./rewards";
import { VideoError, openVideo, videoId } from "./youtube";
import type { TrackFrame } from "./tracker";

type Deps = {
  /** Turns the camera on if needed. Resolves false when there is no camera to use. */
  ensureCamera(): Promise<boolean>;
  previewRoutine(dance: Routine): void;
  toPractice(id: LessonId): void;
};
type State = "idle" | "preparing" | "baseline" | "running" | "result";

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const verdictText: Record<Judged["verdict"], string> = {
  "동작 성공": "좋아요! 잘 따라왔어요",
  "정박": "퍼펙트!", "한 박 늦음": "좋아요! 조금 늦었어요", "박자 다시 확인": "좋아요! 박자를 맞춰요",
  "리듬 성공": "좋아요! 리듬 보너스 +200", "교차 연습": "좋아요! 두 번째 박에 발을 더 모아요",
  "반대 방향": "좋아요! 방향은 반대로", "정지": "아쉬워요! 움직여 봐요", "동작 다시 확인": "아쉬워요! 시범을 따라 해요",
  "순서 다시 확인": "아쉬워요! 시범을 따라 해요", "인식 불확실": "잘 안 보였어요", "관찰 구간": "",
};

// "피벗을", "콩가 워크를": the object particle depends on the final consonant.
const object = (word: string) => word + ((word.charCodeAt(word.length - 1) - 0xac00) % 28 ? "을" : "를");

const points = (n: number) => n.toLocaleString("ko-KR") + "점";
const bestLabel = (n: number) => n ? `최고 ${points(n)}` : "최고 —";

export function createPlayMode(deps: Deps) {
  const startButton = $<HTMLButtonElement>("start"), musicButton = $<HTMLButtonElement>("music");
  const lane = $("lane"), laneSteps = $("laneSteps"), verdict = $("verdict"), countdown = $("countdown");
  const round = $("round"), score = $("score"), combo = $("combo");
  const panel = $("musicPanel"), result = $("result");

  let state: State = "idle", attempt = 0, note: string | null = null;
  let ctx: AudioContext | null = null;
  let song: Song | null = null, useSong = false;
  const player = $<HTMLInputElement>("playerNo"), bestScore = $("bestScore");
  const playerKey = "line-dance-player";
  let storage: Storage | null = null;
  try {
    storage = window.localStorage;
    const saved = storage.getItem(playerKey);
    if (saved && /^\d{1,4}$/.test(saved)) player.value = saved;
  } catch { /* Scores still work until the page closes. */ }
  const scores = createHighScores(storage);
  const dances = createRoutinePicker(storage, () => {
    demoStart = performance.now();
    deps.previewRoutine(dances.current);
    setState("idle");
  });
  const scoreKey = (song: Selection | Song) =>
    recordKey(player.value, song, dances.current === defaultRoutine ? "" : dances.current.key);
  const currentSong = () => useSong && song ? song : selected;
  const playerName = () => player.value ? player.value + "번" : "공용";
  let challenge = { key: "", player: "", best: 0 };
  const savedKey = "line-dance-builtin";
  let selected: Selection = playlist[0], demoStart = performance.now();
  try { selected = playlist.find(t => t.id === localStorage.getItem(savedKey)) ?? selected; } catch { /* session only */ }
  // Keep just the most recent decoded track in memory on tablets.
  let builtIn: { choice: Selection; ready: Promise<Track> } | null = null;
  function selectedTrack() {
    if (builtIn?.choice === selected) return builtIn.ready;
    const ready = loadBuiltIn(audio(), selected);
    builtIn = { choice: selected, ready };
    ready.catch(() => { if (builtIn?.ready === ready) builtIn = null; });
    return ready;
  }
  let track: Track | null = null, playback: Playback | null = null, game: Game | null = null;
  let starting = new StartingPose(), shownRound = -1, shownPhrase = -1;
  let resultAt = 0;
  let cells: HTMLElement[] = [], lastResults: Judged[] = [];

  function audio() {
    ctx ??= new AudioContext();
    void ctx.resume();
    return ctx;
  }
  function setState(next: State) {
    state = next;
    document.body.dataset.state = next;
    startButton.textContent = next === "idle" ? "게임 시작" : "중단";
    musicButton.disabled = next !== "idle" && next !== "result";
    if (next === "idle") {
      refreshBests();
      score.textContent = "000000";
      combo.textContent = "0";
      $("bonus").textContent = "";
      lane.classList.remove("unscored");
      drawLane(-1);
    }
    if (next !== "running") { countdown.hidden = true; verdict.textContent = ""; }
    result.hidden = next !== "result";
    if (next === "result") result.scrollTop = 0;
  }

  // ---- flow -----------------------------------------------------------------
  async function start() {
    dances.close();
    stopPreview();
    rewards.unlock();
    rewards.stop();
    panel.hidden = true;
    musicButton.setAttribute("aria-expanded", "false");
    // A video's beat has to be tapped in first: without it the steps would not fit the music.
    if (useSong && song && !song.tuned) {
      panel.hidden = false;
      musicButton.setAttribute("aria-expanded", "true");
      status.textContent = "먼저 아래에서 박자를 맞춰 주세요.";
      return;
    }
    loading++;
    refreshMusic();
    const key = scoreKey(currentSong());
    challenge = { key, player: playerName(), best: scores.best(key) };
    const mine = ++attempt;
    setState("preparing");
    audio();
    try {
      const [chosen, camera] = await Promise.all([
        useSong && song ? songTrack(song) : selectedTrack(), deps.ensureCamera()]);
      if (mine !== attempt) return;
      track = chosen;
      if (!camera) return begin(null);
      starting = new StartingPose();
      setState("baseline");
    } catch (error) {
      console.error(error);
      if (mine === attempt) {
        stop();
        panel.hidden = false;
        musicButton.setAttribute("aria-expanded", "true");
        status.textContent = "음악을 준비하지 못했어요. 다시 시도하거나 다른 곡을 골라 주세요.";
      }
    }
  }

  function begin(baseline: Baseline | null) {
    playback = play(audio(), () => track!);
    game = createGame(track!.bpm, track!.rounds, playback, baseline, dances.current);
    note = baseline ? null : "카메라 없이 따라 하기만 해요. 판정은 하지 않아요.";
    shownRound = shownPhrase = -1;
    score.textContent = "000000";
    combo.textContent = "0";
    $("bonus").textContent = "";
    lane.classList.toggle("unscored", !baseline);
    resultAt = 0;
    setState("running");
  }

  function stop() {
    rewards.stop();
    attempt++;
    playback?.stop();
    playback = null;
    game = null;
    track = null;
    note = null;
    setState("idle");
  }

  function finish() {
    playback?.stop(1.5);
    playback = null;
    lastResults = game!.results;
    const summary = game!.summary();
    if (summary.score > 0) rewards.play("finish");
    showResult(summary);
    refreshBests();
    game = null;
    track = null;
    note = null;
    setState("result");
  }

  // ---- lane, verdicts and score ---------------------------------------------
  function drawLane(roundIndex: number) {
    cells = [];
    laneSteps.replaceChildren(...dances.current.steps.map(step => {
      const group = document.createElement("div"), name = document.createElement("b");
      name.textContent = step.name;
      group.append(name, ...step.halves.map(half => {
        const cell = document.createElement("span");
        cell.title = half;
        cells.push(cell);
        return cell;
      }));
      return group;
    }));
    round.textContent = roundIndex < 0 ? "안무 미리보기" : `${dances.current.name} · ROUND ${roundIndex + 1} / ${track!.rounds}`;
  }

  function showJudged(judged: Judged) {
    if (Math.floor(judged.index / PHRASES_PER_ROUND) === shownRound) {
      cells[judged.index % PHRASES_PER_ROUND].classList.add(judged.grade);
    }
    if (!verdictText[judged.verdict]) return;
    score.textContent = String(game!.score).padStart(6, "0");
    if (challenge.best && game!.score > challenge.best && !bestScore.classList.contains("passed")) {
      bestScore.textContent = "최고 기록 돌파!";
      bestScore.classList.add("passed");
    }
    combo.textContent = String(judged.combo);
    $("bonus").textContent = judged.combo ? `다음 점수 +${Math.min(5, judged.combo) * 10}%` : "";
    const slot = judged.index % PHRASES_PER_ROUND, step = dances.current.steps[Math.floor(slot / 2)];
    popVerdict(verdict, verdictText[judged.verdict], judged.grade, {
      label: step.name + " · " + step.halves[slot % 2],
      earned: judged.earned, combo: judged.combo,
    });
    if (judged.earned && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      for (const el of [score, combo]) el.animate([
        { scale: "1" }, { scale: "1.24", color: "#fff", offset: .24 }, { scale: "1" },
      ], 340);
    }
  }

  function showResult(summary: ReturnType<Game["summary"]>) {
    const { tally } = summary;
    const record = scores.finish(challenge.key, summary);
    const improved = record && summary.score > record.previous;
    const title = $("resultTitle"), detail = $("resultBest");
    $("resultSong").textContent = `${challenge.player} · ${dances.current.name} · ${track!.name}`;
    title.textContent = improved ? (record.previous ? "신기록!" : "첫 기록 달성!") : "STAGE CLEAR";
    result.classList.toggle("personalBest", !!improved);
    detail.hidden = !record?.best;
    if (record?.best) {
      const gap = summary.score - record.previous;
      const text = !record.previous ? "다음엔 이 점수를 넘어 봐요!" :
        gap > 0 ? `이전 최고 ${points(record.previous)} · +${points(gap)}` :
        gap === 0 ? "최고 기록과 동점이에요!" :
        `최고 ${points(record.best)} · ${points(-gap)} 차이`;
      detail.textContent = text + (record.temporary ? " (이 창에서만 유지)" : "");
    }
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
      : weakest ? `${object(weakest.name)} 연습 모드에서 천천히 해 보면 좋아요.` : "이번 안무를 잘 따라왔어요!";
    const target = weakest?.id ?? dances.current.steps[0].id;
    const toPractice = $<HTMLButtonElement>("toPractice");
    toPractice.textContent = weakest ? `${weakest.name} 연습하러 가기` : "연습하러 가기";
    toPractice.onclick = () => { stop(); deps.toPractice(target); };
  }

  // ---- music panel ----------------------------------------------------------
  const settings = $("songSettings"), status = $("songStatus"), previewButton = $<HTMLButtonElement>("songPreview");
  const videoBox = $("videoBox"), link = $<HTMLInputElement>("videoLink"), tapButton = $<HTMLButtonElement>("tapBeat");
  function showVideo(visible: boolean) {
    videoBox.hidden = !visible;
    videoBox.parentElement!.classList.toggle("withVideo", visible);
  }
  let preview: Playback | null = null, taps: number[] = [], loading = 0;
  try { link.value = localStorage.getItem("line-dance-youtube") ?? ""; } catch { /* No saved link. */ }

  const listen = $("listen");
  let sample: AudioBufferSourceNode | null = null, sampleRequest = 0;
  const choices = playlist.map((item, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.track = item.id;
    const number = document.createElement("span"), title = document.createElement("b"), meta = document.createElement("small");
    number.textContent = "0" + (i + 1);
    title.textContent = item.name;
    meta.textContent = `${item.genre} · ${item.bpm} BPM`;
    const high = document.createElement("em");
    button.append(number, title, meta, high);
    button.onclick = () => {
      loading++;
      stopPreview();
      selected = item;
      useSong = false;
      demoStart = performance.now();
      try { localStorage.setItem(savedKey, item.id); } catch { /* session only */ }
      refreshMusic();
    };
    $("playlist").append(button);
    return { button, high, item };
  });

  function refreshBests() {
    const current = currentSong();
    const target = scores.best(scoreKey(current));
    $("playerLabel").textContent = playerName();
    bestScore.classList.remove("passed");
    bestScore.textContent = bestLabel(target);
    $("songBest").textContent = `${playerName()} · ${bestLabel(target)}`;
    for (const { high, item } of choices) {
      high.textContent = bestLabel(scores.best(scoreKey(item)));
    }
  }

  player.oninput = () => {
    player.value = player.value.replace(/\D/g, "");
    try { storage?.setItem(playerKey, player.value); } catch { /* session only */ }
    refreshBests();
  };
  player.onfocus = () => player.select();

  function stopPreview() {
    sampleRequest++;
    if (sample) {
      sample.onended = null;
      sample.stop();
      sample = null;
    }
    listen.textContent = "▶ 미리 듣기";
    listen.setAttribute("aria-pressed", "false");
    preview?.stop();
    preview = null;
    taps = [];
    previewButton.setAttribute("aria-pressed", "false");
  }
  // Audition the first two moves without a count-in or camera prompt.
  listen.onclick = async () => {
    if (listen.getAttribute("aria-pressed") === "true") return stopPreview();
    const request = ++sampleRequest, context = audio();
    listen.setAttribute("aria-pressed", "true");
    listen.textContent = "■ 준비 중";
    try {
      const music = await selectedTrack();
      if (request !== sampleRequest) return;
      const source = context.createBufferSource(), gain = context.createGain();
      sample = source;
      source.buffer = music.buffer!;
      source.connect(gain).connect(context.destination);
      const when = context.currentTime + .05, duration = 16 * 60 / music.bpm;
      gain.gain.setValueAtTime(1, when + duration - .28);
      gain.gain.linearRampToValueAtTime(0, when + duration);
      source.onended = () => { if (sample === source) stopPreview(); };
      source.start(when, music.danceStart, duration);
      demoStart = performance.now() + 50;
      listen.textContent = "■ 듣기 중지";
    } catch (error) {
      if (request !== sampleRequest) return;
      console.error(error);
      stopPreview();
      status.textContent = "이 곡을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.";
    }
  };

  function refreshMusic() {
    const mine = useSong && song;
    listen.hidden = !!mine;
    refreshBests();
    choices.forEach(({ button, item }) => button.setAttribute("aria-pressed", String(!mine && selected === item)));
    settings.hidden = !mine;
    // YouTube asks that its player stays on screen while it plays.
    showVideo(!!(mine && song!.video));
    $("videoTitle").textContent = mine && song!.video ? song!.name : "";
    if (videoBox.hidden) song?.video?.pause();
    $("trackName").textContent = mine ? song!.name : selected.name;
    $("tempo").textContent = mine ? song!.tuned ? song!.bpm + " BPM" : "박자 설정" : selected.bpm + " BPM";
    if (!mine) {
      const seconds = Math.round(builtInSeconds(selected.bpm));
      status.textContent = `안무 ${BUILT_IN_ROUNDS}회 · 약 ${seconds}초`;
      return;
    }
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
    else refreshBests();
  };
  function setSong(next: Song) {
    stopPreview();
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
    $("videoTitle").textContent = "영상을 불러오는 중…";
    showVideo(true);
    const failed = (error: unknown) => {
      if (mine !== loading && song?.video?.id !== id) return;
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
      if (document.body.dataset.mode !== "play") showVideo(false);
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
    const mine = ++loading;
    status.textContent = "음악을 읽고 박자를 찾고 있어요.";
    try {
      const chosen = await loadSong(file, audio());
      if (mine === loading) setSong(chosen);
    } catch (error) {
      if (mine !== loading) return;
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
  $("changeRoutine").onclick = () => { stop(); dances.open(); };
  refreshMusic();
  setState("idle");

  return {
    stop,
    closeRoutines: dances.close,
    get dance() { return dances.current; },
    /** Every judgement of the last finished game, for automated checks. */
    lastResults: () => lastResults,
    /** Leaving play mode: also closes the music panel and its preview. */
    leave() {
      dances.close();
      stop();
      stopPreview();
      panel.hidden = true;
      song?.video?.pause();
      showVideo(false);
      musicButton.setAttribute("aria-expanded", "false");
    },
    /** Entering play mode: the chosen video's player comes back on screen. */
    enter() {
      demoStart = performance.now();
      deps.previewRoutine(dances.current);
      refreshMusic();
    },
    demoBeats(now: number) {
      const bpm = useSong && song ? (song.tuned ? song.bpm : 80) : selected.bpm;
      return (now - demoStart) * bpm / 60000;
    },
    preview(beat: number) {
      if (state !== "idle") return;
      cells.forEach((cell, i) => cell.classList.toggle("now", i === Math.floor(beat / 4)));
    },
    /** Text for the message box, or undefined to leave it to the camera status. */
    message: () =>
      state === "running" && playback?.blocked() ? "유튜브 영상의 재생 버튼을 눌러 주세요."
        : state === "running" && note ? note : undefined,
    readyProgress: () => state === "baseline" ? starting.progress : null,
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
      const fresh = game.judgeDue(now);
      for (const judged of fresh) showJudged(judged);
      if (game.finished && !resultAt) resultAt = now + (note ? 0 : 1550);
      if (resultAt && now >= resultAt && position >= total + 1.6) finish();
    },
  };
}
export type PlayMode = ReturnType<typeof createPlayMode>;

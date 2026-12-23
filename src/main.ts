import "./style.css";
import "./neon.css";
import { rewards } from "./rewards";
import { createCharacterPicker } from "./characters";
import { footNames, stepActions } from "./choreography";
import { compileDance, sampleDance, type DanceCount } from "./dance-motion";
import { demoJoints, lessons, type LessonId } from "./demo";
import { routine } from "./game";
import { createPlayMode } from "./play";
import { COUNT_IN, createPractice } from "./practice";
import { L, type Point } from "./retarget";
import { emptyJoints, type Joints } from "./rig";
import { createStage } from "./stage";
import { createSyntheticCamera } from "./synthetic";
import { startTracker, type TrackFrame, type Tracker } from "./tracker";
import { createCameraGuide } from "./camera-guide";
import { stepIcon } from "./step-icon";
import { createThemePicker, savedTheme } from "./theme";

const BPM = 80;
const params = new URLSearchParams(location.search);
const synthetic = params.get("source") === "synthetic";
// Test knob for the synthetic dancer: how many beats behind the music it dances.
const fakeShift = Number(params.get("fakeShift")) || 0;
// Test knob: run on timers instead of animation frames, for a window that is not being drawn.
const onTimers = params.has("timer");
const nextFrame = (run: FrameRequestCallback) =>
  onTimers ? window.setTimeout(() => run(performance.now()), 16) : requestAnimationFrame(run);
const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;

const liteKey = "line-dance-lite";
function initialLite() {
  if (params.has("lite")) return params.get("lite") === "1";
  try {
    const saved = localStorage.getItem(liteKey);
    if (saved !== null) return saved === "1";
  } catch { /* Private browsing may block preferences. */ }
  return /\bSM-P610\b/i.test(navigator.userAgent);
}
let lite = initialLite();
const preferCpu = () => params.has("cpu") ? params.get("cpu") === "1" : lite;
const theme = savedTheme();
const stage = createStage($("stage"), lite, theme);
createThemePicker(theme, stage.setTheme);
const video = $<HTMLVideoElement>("video");
const preview = $<HTMLCanvasElement>("preview");
const message = $("message"), stats = $("stats"), dots = $("dots");
const cameraGuide = createCameraGuide();
const cueFoot = $("cueFoot"), cueAction = $("cueAction");
const buttons = {
  speed: $<HTMLButtonElement>("speed"), sound: $<HTMLButtonElement>("sound"),
  mirror: $<HTMLButtonElement>("mirror"), recenter: $<HTMLButtonElement>("recenter"),
  camera: $<HTMLButtonElement>("camera"), watch: $<HTMLButtonElement>("watch"),
  practice: $<HTMLButtonElement>("modePractice"), play: $<HTMLButtonElement>("modePlay"),
};

let mode: "practice" | "play" = "play";
let lessonId: LessonId = "conga";
let counts: DanceCount[] = [];
let clockStart = performance.now(), clockOffset = 0, speed = 1;
let watching = false;
let mirrored = true, sound = false, audio: AudioContext | null = null;
let tracker: Tracker | null = null, starting = false;
let latest: TrackFrame | null = null, lastFrameAt = 0;
let shownBeat = -1, shownChunk = -1, shownList: DanceCount[] | null = null, overridden = false;
const demoPose = emptyJoints(), syntheticPose = emptyJoints(), myPose = emptyJoints();
const fake = synthetic ? createSyntheticCamera() : null;

// ---- lesson and clock -------------------------------------------------------
const nav = $("lessons");
for (const lesson of lessons) {
  const button = document.createElement("button");
  button.type = "button";
  button.append(stepIcon(lesson.id), lesson.name);
  button.dataset.id = lesson.id;
  button.onclick = () => selectLesson(lesson.id);
  nav.append(button);
}

function beatsNow(now = performance.now()) {
  if (mode === "play") return playMode.demoBeats(now);
  return clockOffset + (now - clockStart) / 1000 * BPM / 60 * speed;
}

// The practice judge follows the same clock as the demo.
function syncPractice() {
  const period = 60000 / (BPM * speed);
  practice.setClock(clockStart - clockOffset * period, period, speed === 1);
}
function restartClock(lead = 0) {
  clockStart = performance.now();
  clockOffset = -lead;
  syncPractice();
}

function setCounts(list: DanceCount[]) {
  counts = list;
  restartClock(mode === "practice" && practice.judging() ? COUNT_IN : 0);
  if (!tracker) idlePose();
}

function selectLesson(id: LessonId) {
  lessonId = id;
  practice.setLesson(id);
  for (const button of nav.querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.id === id));
  setCounts(compileDance(lessons.find(l => l.id === id)!.sequence));
}

// The cue shows eight counts at a time: one lesson, or one step of the routine.
function showDots(list: DanceCount[], chunk: number) {
  dots.replaceChildren(...list.slice(chunk * 8, chunk * 8 + 8).map((count, i) => {
    const dot = document.createElement("span");
    dot.textContent = String(i + 1);
    dot.dataset.foot = count.foot;
    if (i > 0 && i % 4 === 0) dot.className = "gap";
    dot.title = `${footNames[count.foot]} · ${stepActions[count.action]}`;
    return dot;
  }));
}

// Practice: the demo dancer alone and large. Judging waits until the class dances again.
function setWatching(on: boolean) {
  if (watching === on) return;
  watching = on;
  document.body.classList.toggle("watching", on);
  buttons.watch.textContent = on ? "시범 닫기" : "시범 보기";
  stage.setSolo(on);
  practice.pause(on);
  if (!on && practice.judging()) restartClock(COUNT_IN);
  if (!tracker) showMessage(idleMessage());
}

function setMode(next: typeof mode) {
  setWatching(false);
  rewards.stop();
  if (mode === "play") playMode.leave();
  else practice.leave();
  mode = next;
  document.body.dataset.mode = next;
  buttons.practice.setAttribute("aria-pressed", String(next === "practice"));
  buttons.play.setAttribute("aria-pressed", String(next === "play"));
  nav.hidden = buttons.speed.hidden = buttons.sound.hidden = buttons.watch.hidden = next === "play";
  $("music").hidden = next === "practice";
  buttons.camera.classList.toggle("primary", next === "practice");
  if (next === "practice") { practice.enter(); selectLesson(lessonId); }
  else {
    // Until a game starts the demo loops one round, so the routine can be previewed.
    speed = 1;
    buttons.speed.setAttribute("aria-pressed", "false");
    playMode.enter();
  }
  if (!tracker) showMessage(idleMessage());
}
const idleMessage = () => mode === "play" || watching
  ? null
  : "카메라를 켜고 세 번 연속 성공하면 도장을 받아요!";

function idlePose() {
  demoJoints(sampleDance(counts, 0), myPose);
  stage.me.character.setGhost(false);
}

// ---- controls ---------------------------------------------------------------
buttons.speed.onclick = () => {
  const position = beatsNow();
  speed = speed === 1 ? 0.5 : 1;
  clockOffset = position;
  clockStart = performance.now();
  buttons.speed.setAttribute("aria-pressed", String(speed === 0.5));
  syncPractice();
};
buttons.sound.onclick = () => {
  sound = !sound;
  if (sound) {
    audio ??= new AudioContext();
    void audio.resume();
  }
  buttons.sound.setAttribute("aria-pressed", String(sound));
};
buttons.mirror.onclick = () => {
  mirrored = !mirrored;
  stage.setMirror(mirrored);
  document.body.classList.toggle("unmirrored", !mirrored);
  buttons.mirror.setAttribute("aria-pressed", String(mirrored));
};
buttons.recenter.onclick = () => tracker?.recalibrate();
buttons.camera.onclick = () => (tracker ? stopCamera() : void startCamera());
buttons.watch.onclick = () => setWatching(!watching);
buttons.practice.onclick = () => { if (mode !== "practice") setMode("practice"); };
buttons.play.onclick = () => { if (mode !== "play") setMode("play"); };
const settings = $("settings"), settingsPanel = $("settingsPanel");
const liteButton = $<HTMLButtonElement>("lite");
function showLite() {
  document.body.classList.toggle("lite", lite);
  liteButton.setAttribute("aria-pressed", String(lite));
  const restart = tracker && preferCpu() && tracker.stats.delegate !== "CPU";
  $("liteHint").textContent = (restart ? "카메라를 다시 켜면 CPU로 바뀝니다. " : "") +
    (lite ? "한 명만 인식해요. 카메라에는 혼자 서 주세요." : "화면이 끊기면 켜 보세요. 한 명만 인식해요.");
}
showLite();
liteButton.onclick = () => {
  lite = !lite;
  stage.setLite(lite);
  tracker?.setLite(lite);
  showLite();
  try { localStorage.setItem(liteKey, lite ? "1" : "0"); } catch { /* Use for this visit. */ }
  if (params.has("lite")) {
    params.delete("lite");
    const url = new URL(location.href);
    url.searchParams.delete("lite");
    history.replaceState(history.state, "", url);
  }
};
function toggleSettings(open: boolean) {
  settingsPanel.hidden = !open;
  settings.setAttribute("aria-expanded", String(open));
}
settings.onclick = () => toggleSettings(settingsPanel.hidden);
$("settingsClose").onclick = () => toggleSettings(false);
$("musicClose").onclick = () => $("music").click();
$("fullscreen").hidden = !document.fullscreenEnabled;
$("fullscreen").onclick = () => void (document.fullscreenElement
  ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
document.addEventListener("click", event => {
  const target = event.target as Element;
  if (!target.closest("#settings, #settingsPanel")) toggleSettings(false);
  if (!target.closest("#character, #characterPanel")) picker.close();
  if (!target.closest("#routineBar, #routinePanel, #changeRoutine")) playMode.closeRoutines();
  if (!target.closest("#music, #musicPanel, #videoBox, #start") && !$("musicPanel").hidden) $("music").click();
});
document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  setWatching(false);
  toggleSettings(false);
  picker.close();
  playMode.closeRoutines();
  if (!$("musicPanel").hidden) $("music").click();
});

const playMode = createPlayMode({
  previewRoutine(dance) { setCounts(compileDance(routine(1, dance))); },
  async ensureCamera() {
    if (!tracker) await startCamera();
    return !!tracker;
  },
  toPractice(id) {
    lessonId = id;
    setMode("practice");
  },
});

const practice = createPractice({
  restart: () => restartClock(COUNT_IN),
  click: accent => click(accent),
});

async function startCamera() {
  if (starting) return;
  starting = true;
  setWatching(false);
  liteButton.disabled = true;
  rewards.unlock();
  buttons.camera.disabled = true;
  showMessage(null);
  let source: MediaStream | undefined;
  try {
    if (fake) source = fake.stream.clone();
    else {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("이 주소에서는 카메라를 쓸 수 없어요. HTTPS 주소로 열어 주세요.");
      source = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: lite ? 480 : 640 }, height: { ideal: lite ? 360 : 480 },
          frameRate: { ideal: lite ? 20 : 30 } }, audio: false,
      });
    }
    let lastPreview = -Infinity;
    tracker = await startTracker(video, source, frame => {
      latest = frame;
      lastFrameAt = performance.now();
      if (lastFrameAt - lastPreview >= (lite ? 150 : 60)) {
        drawPreview(frame.image);
        lastPreview = lastFrameAt;
      }
      if (mode === "play") playMode.onFrame(frame);
      else practice.onFrame(frame);
    }, preferCpu(), onTimers, lite);
    stage.setTracking(true);
    practice.camera(true);
    preview.hidden = false;
    buttons.camera.classList.add("live");
    buttons.recenter.disabled = false;
    buttons.camera.title = $("cameraText").textContent = "카메라 끄기";
  } catch (error) {
    if (!tracker) {
      source?.getTracks().forEach(track => track.stop());
      video.srcObject = null;
    }
    const name = (error as Error).name;
    showMessage(name === "NotAllowedError" ? "카메라 권한을 허용해 주세요." :
      name === "NotFoundError" ? "카메라를 찾지 못했어요." : (error as Error).message || "카메라를 켜지 못했어요.");
  } finally {
    starting = false;
    liteButton.disabled = false;
    showLite();
    buttons.camera.disabled = false;
  }
}

function stopCamera() {
  if (mode === "play" && document.body.dataset.state !== "result") playMode.stop();
  tracker?.stop();
  tracker = null;
  showLite();
  stage.setTracking(false);
  latest = null;
  practice.camera(false);
  preview.hidden = true;
  buttons.camera.classList.remove("live");
  rewards.stop();
  buttons.recenter.disabled = true;
  buttons.camera.title = $("cameraText").textContent = "카메라 켜기";
  stats.textContent = "";
  idlePose();
  showMessage(idleMessage());
}

function showMessage(text: string | null) {
  if (message.hidden === Boolean(text)) message.hidden = !text;
  if (text && message.textContent !== text) message.textContent = text;
}

// ---- camera preview ---------------------------------------------------------
const bones: [number, number][] = [
  [11, 12], [11, 23], [12, 24], [23, 24], [11, 13], [13, 15], [12, 14], [14, 16],
  [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32],
];
function drawPreview(image: Point[] | null) {
  const ctx = preview.getContext("2d");
  if (!ctx || !video.videoWidth) return;
  const w = preview.width, h = Math.round(w * video.videoHeight / video.videoWidth);
  if (preview.height !== h) preview.height = h;
  ctx.save();
  if (mirrored) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(video, 0, 0, w, h);
  if (image) {
    ctx.lineWidth = 2.5;
    for (const [a, b] of bones) {
      const seen = Math.min(image[a].visibility ?? 0, image[b].visibility ?? 0) >= 0.5;
      ctx.strokeStyle = !seen ? "rgba(255,255,255,0.35)" : a % 2 && b % 2 ? "#4a90e8" : a % 2 === 0 && b % 2 === 0 ? "#f0603c" : "#fff";
      ctx.beginPath();
      ctx.moveTo(image[a].x * w, image[a].y * h);
      ctx.lineTo(image[b].x * w, image[b].y * h);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ---- frame loop -------------------------------------------------------------
function click(accent: boolean) {
  if (!sound || !audio) return;
  const osc = audio.createOscillator(), gain = audio.createGain();
  osc.frequency.value = accent ? 1320 : 880;
  gain.gain.setValueAtTime(0.25, audio.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.08);
  osc.connect(gain).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + 0.09);
}

// Ease only the visible avatar between sparse camera updates. The judge always
// receives the original samples and their capture times.
function followPose(from: Joints, to: Joints, amount: number) {
  if (from.left.dot(to.left) < 0) amount = 1;
  to.pelvis.lerp(from.pelvis, amount);
  to.up.lerp(from.up, amount).normalize();
  to.left.lerp(from.left, amount).normalize();
  for (const side of ["left", "right"] as const) {
    to.knee[side].lerp(from.knee[side], amount); to.ankle[side].lerp(from.ankle[side], amount);
    to.elbow[side].lerp(from.elbow[side], amount); to.hand[side].lerp(from.hand[side], amount);
    const foot = to.foot[side], target = from.foot[side];
    const turn = target.yaw - foot.yaw;
    foot.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * amount;
    foot.pitch += (target.pitch - foot.pitch) * amount;
  }
}

let lastStats = 0, renderFrames = 0, renderFps = 0, lastPoseDraw = 0, nextRender = 0;
function loop(now: number) {
  // Reserve GPU time for the pose model. Beat and judgement times still come
  // from the music clock and camera timestamps, independently of screen fps.
  if (lite) {
    if (now + 1 < nextRender) { nextFrame(loop); return; }
    nextRender = Math.max(now - 12, nextRender) + 1000 / 30;
  } else nextRender = 0;
  // A game runs on the music's clock; otherwise the lesson or routine preview loops.
  const game = mode === "play" ? playMode.running(now) : null;
  const list = game?.counts ?? counts, total = list.length;
  const waiting = mode === "play" ? playMode.waiting() : practice.waiting();
  // Before beat 0 (a count-in) the demo holds the starting pose.
  const looped = (beats: number) => (beats < 0 ? 0 : beats % total);
  const position = game ? Math.min(total, Math.max(0, game.position)) : waiting ? 0 : looped(beatsNow(now));
  demoJoints(sampleDance(list, position), demoPose);
  stage.drawDemo(demoPose);
  if (fake) {
    const behind = game ? Math.min(total, Math.max(0, game.position - fakeShift))
      : waiting ? 0 : looped(beatsNow(now) - fakeShift);
    fake.draw(demoJoints(sampleDance(list, behind), syntheticPose));
  }

  // The landing beat in progress: count i lands at position i + 1.
  const beat = Math.min(total - 1, Math.floor(position)), chunk = Math.floor(beat / 8);
  if (beat !== shownBeat || list !== shownList) {
    if (shownBeat !== -1 && list === shownList && mode === "practice") click(beat % 4 === 0);
    if (chunk !== shownChunk || list !== shownList) showDots(list, chunk);
    shownBeat = beat; shownChunk = chunk; shownList = list;
    dots.querySelectorAll("span").forEach((dot, i) => {
      dot.classList.toggle("now", i === beat % 8);
      dot.classList.toggle("past", i < beat % 8);
    });
    document.body.dataset.pulse = String(beat % 2);
    const steps = playMode.dance.steps;
    const nextStep = mode === "practice" ? lessons.find(l => l.id === lessonId)! : steps[(chunk + 1) % steps.length];
    const ending = game && (chunk + 1) * 8 >= total;
    $("nextMove").textContent = ending ? "마무리" : nextStep.name;
    const nextId = ending ? "" : nextStep.id, nextIcon = $("nextIcon");
    if (nextIcon.dataset.step !== nextId) {
      nextIcon.dataset.step = nextId;
      nextIcon.replaceChildren(...(ending ? [] : [stepIcon(nextStep.id)]));
    }
    if (mode === "play" && !game) playMode.preview(beat);
    const count = list[beat];
    cueFoot.textContent = footNames[count.foot];
    cueFoot.className = count.foot;
    cueAction.textContent = stepActions[count.action];
  }

  dots.style.setProperty("--beat", String(position / 8 - chunk));
  const fresh = !!tracker && !!latest && now - lastFrameAt < 600;
  if (tracker) {
    if (fresh && latest!.joints) {
      const fps = tracker.stats.poseFps;
      const smoothing = fps > 0 && fps < 24 ? Math.min(28, 260 / fps) : 0;
      const amount = smoothing ? 1 - Math.exp(-(now - lastPoseDraw) / smoothing) : 1;
      followPose(latest!.joints, myPose, amount);
      lastPoseDraw = now;
      stage.me.character.setGhost(false);
    } else stage.me.character.setGhost(true);
  }
  const fromGame = mode === "play" ? playMode.message() : fresh ? practice.message(now) : undefined;
  const progress = mode === "play" ? playMode.readyProgress() : practice.readyProgress();
  const loading = starting || (waiting && progress === null);
  const status = loading ? "loading" : !tracker ? null : fresh ? latest!.status : "loading";
  cameraGuide(now, fromGame || watching ? null : status, progress, loading || waiting);
  if (fromGame || tracker || loading) showMessage(fromGame ?? null);
  else if (overridden) showMessage(idleMessage());
  overridden = fromGame !== undefined;
  stage.drawMe(myPose);
  stage.render();
  if (mode === "play") playMode.tick(now);
  else practice.tick(now);

  renderFrames++;
  if (now - lastStats > 500) {
    renderFps = renderFrames * 1000 / (now - lastStats);
    renderFrames = 0;
    lastStats = now;
    if (tracker) {
      const s = tracker.stats;
      stats.textContent = `화면 ${renderFps.toFixed(0)}fps\n인식 ${s.poseFps.toFixed(0)}fps · ${s.inferenceMs.toFixed(0)}ms · ${s.delegate}${s.threaded ? " · 병렬" : ""}`;
    }
  }
  nextFrame(loop);
}

stage.setMirror(true);
setMode("play");
nextFrame(loop);

const picker = createCharacterPicker({
  apply: make => stage.setMyBody(make),
  pose: () => demoJoints(sampleDance(counts, 0), emptyJoints()),
  requested: params.get("character"),
});

// Exposed for automated checks.
Object.assign(window, { __dance: { get frame() { return latest; }, landmarks: L, demoPose, myPose,
  get results() { return playMode.lastResults(); },
  get practice() { return { log: practice.log(), stamps: practice.stamps() }; } } });

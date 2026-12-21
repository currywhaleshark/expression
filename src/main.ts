import "./style.css";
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
import { startTracker, type TrackFrame, type TrackStatus, type Tracker } from "./tracker";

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

const stage = createStage($("stage"));
const video = $<HTMLVideoElement>("video");
const preview = $<HTMLCanvasElement>("preview");
const message = $("message"), stats = $("stats"), dots = $("dots"), videoBox = $("videoBox");
const cueFoot = $("cueFoot"), cueAction = $("cueAction");
const buttons = {
  speed: $<HTMLButtonElement>("speed"), sound: $<HTMLButtonElement>("sound"),
  mirror: $<HTMLButtonElement>("mirror"), recenter: $<HTMLButtonElement>("recenter"),
  camera: $<HTMLButtonElement>("camera"),
  practice: $<HTMLButtonElement>("modePractice"), play: $<HTMLButtonElement>("modePlay"),
};

let mode: "practice" | "play" = "practice";
let lessonId: LessonId = "conga";
let counts: DanceCount[] = [];
let clockStart = performance.now(), clockOffset = 0, speed = 1;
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
  button.textContent = lesson.name;
  button.dataset.id = lesson.id;
  button.onclick = () => selectLesson(lesson.id);
  nav.append(button);
}

function beatsNow(now = performance.now()) {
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
    if (i > 0 && i % 4 === 0) dot.className = "gap";
    dot.title = `${footNames[count.foot]} · ${stepActions[count.action]}`;
    return dot;
  }));
}

function setMode(next: typeof mode) {
  if (mode === "play") playMode.leave();
  else practice.leave();
  mode = next;
  document.body.dataset.mode = next;
  buttons.practice.setAttribute("aria-pressed", String(next === "practice"));
  buttons.play.setAttribute("aria-pressed", String(next === "play"));
  nav.hidden = buttons.speed.hidden = buttons.sound.hidden = next === "play";
  $("music").hidden = $("start").hidden = next === "practice";
  buttons.camera.classList.toggle("primary", next === "practice");
  if (next === "practice") { practice.enter(); selectLesson(lessonId); }
  else {
    // Until a game starts the demo loops one round, so the routine can be previewed.
    speed = 1;
    buttons.speed.setAttribute("aria-pressed", "false");
    setCounts(compileDance(routine(1)));
    playMode.enter();
  }
  if (!tracker) showMessage(idleMessage());
}
const idleMessage = () => mode === "play"
  ? "시작을 누르면 카메라를 켜고, 음악에 맞춰 다섯 동작을 이어서 춰요."
  : "카메라 켜기를 누르면 내 캐릭터가 나를 따라 움직여요.";

function idlePose() {
  demoJoints(sampleDance(counts, 0), myPose);
  stage.me.character.setGhost(true);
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
  buttons.mirror.setAttribute("aria-pressed", String(mirrored));
};
buttons.recenter.onclick = () => tracker?.recalibrate();
buttons.camera.onclick = () => (tracker ? stopCamera() : void startCamera());
buttons.practice.onclick = () => setMode("practice");
buttons.play.onclick = () => setMode("play");

const playMode = createPlayMode({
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
  buttons.camera.disabled = true;
  showMessage("카메라와 자세 인식 모델을 준비하고 있어요.");
  try {
    let source: MediaStream;
    if (fake) source = fake.stream;
    else {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("이 주소에서는 카메라를 쓸 수 없어요. HTTPS 주소로 열어 주세요.");
      source = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false,
      });
    }
    tracker = await startTracker(video, source, frame => {
      latest = frame;
      lastFrameAt = performance.now();
      drawPreview(frame.image);
      if (mode === "play") playMode.onFrame(frame);
      else practice.onFrame(frame);
    }, params.get("cpu") === "1", onTimers);
    practice.camera(true);
    preview.hidden = false;
    buttons.recenter.disabled = false;
    buttons.camera.textContent = "카메라 끄기";
    showMessage("카메라 앞에 서 주세요.");
  } catch (error) {
    const name = (error as Error).name;
    showMessage(name === "NotAllowedError" ? "카메라 권한을 허용해 주세요." :
      name === "NotFoundError" ? "카메라를 찾지 못했어요." : (error as Error).message || "카메라를 켜지 못했어요.");
  } finally {
    starting = false;
    buttons.camera.disabled = false;
  }
}

function stopCamera() {
  if (mode === "play") playMode.stop();
  tracker?.stop();
  tracker = null;
  latest = null;
  practice.camera(false);
  preview.hidden = true;
  buttons.recenter.disabled = true;
  buttons.camera.textContent = "카메라 켜기";
  stats.textContent = "";
  idlePose();
  showMessage(idleMessage());
}

function showMessage(text: string | null) {
  message.hidden = !text;
  if (text) message.textContent = text;
}

const statusText: Record<TrackStatus, string | null> = {
  none: "카메라 앞에 서 주세요.",
  many: "한 사람만 화면에 남아 주세요.",
  partial: "어깨와 엉덩이가 보이도록 조금 물러서 주세요.",
  feet: "발끝까지 화면에 들어오게 물러서 주세요.",
  calibrating: "정면을 보고 잠깐 서 있어 주세요. 가운데 위치를 맞추고 있어요.",
  ok: null,
};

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
      ctx.strokeStyle = !seen ? "rgba(255,255,255,0.35)" : a % 2 && b % 2 ? "#4f8ff0" : a % 2 === 0 && b % 2 === 0 ? "#ff7a52" : "#fff";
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

function copyJoints(from: Joints, to: Joints) {
  to.pelvis.copy(from.pelvis); to.up.copy(from.up); to.left.copy(from.left);
  for (const side of ["left", "right"] as const) {
    to.knee[side].copy(from.knee[side]); to.ankle[side].copy(from.ankle[side]);
    to.elbow[side].copy(from.elbow[side]); to.hand[side].copy(from.hand[side]);
    to.foot[side].yaw = from.foot[side].yaw; to.foot[side].pitch = from.foot[side].pitch;
  }
}

let lastStats = 0, renderFrames = 0, renderFps = 0;
function loop(now: number) {
  // A game runs on the music's clock; otherwise the lesson or routine preview loops.
  const game = mode === "play" ? playMode.running(now) : null;
  const list = game?.counts ?? counts, total = list.length;
  const waiting = mode === "play" ? playMode.waiting() : practice.waiting();
  // Before beat 0 (a count-in) the demo holds the starting pose.
  const looped = (beats: number) => (beats < 0 ? 0 : beats % total);
  const position = game ? Math.min(total, Math.max(0, game.position)) : waiting ? 0 : looped(beatsNow(now));
  demoJoints(sampleDance(list, position), demoPose);
  // The YouTube player has to stay on screen, so the demo steps aside instead of hiding behind it.
  stage.setDemoInset(videoBox.hidden ? 0 : videoBox.offsetLeft + videoBox.offsetWidth);
  stage.drawDemo(demoPose);
  if (fake) {
    const behind = game ? Math.min(total, Math.max(0, game.position - fakeShift))
      : waiting ? 0 : looped(beatsNow(now) - fakeShift);
    fake.draw(demoJoints(sampleDance(list, behind), syntheticPose));
  }

  // The landing beat in progress: count i lands at position i + 1.
  const beat = Math.min(total - 1, Math.floor(position)), chunk = Math.floor(beat / 8);
  if (beat !== shownBeat || list !== shownList) {
    if (shownBeat !== -1 && list === shownList && !game) click(beat % 4 === 0);
    if (chunk !== shownChunk || list !== shownList) showDots(list, chunk);
    shownBeat = beat; shownChunk = chunk; shownList = list;
    dots.querySelectorAll("span").forEach((dot, i) => dot.classList.toggle("now", i === beat - chunk * 8));
    const count = list[beat];
    cueFoot.textContent = footNames[count.foot];
    cueFoot.className = count.foot;
    cueAction.textContent = stepActions[count.action];
  }

  const fresh = !!tracker && !!latest && now - lastFrameAt < 600;
  if (tracker) {
    if (fresh && latest!.joints) {
      copyJoints(latest!.joints, myPose);
      stage.me.character.setGhost(false);
    } else stage.me.character.setGhost(true);
  }
  const fromGame = mode === "play" ? playMode.message()
    : fresh ? practice.message(now, latest!.status === "ok") : undefined;
  if (fromGame !== undefined) showMessage(fromGame);
  else if (tracker) showMessage(fresh ? statusText[latest!.status] : "카메라 영상을 기다리고 있어요.");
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
      stats.textContent = `화면 ${renderFps.toFixed(0)}fps\n인식 ${s.poseFps.toFixed(0)}fps · ${s.inferenceMs.toFixed(0)}ms · ${s.delegate}`;
    }
  }
  nextFrame(loop);
}

stage.setMirror(true);
setMode("practice");
nextFrame(loop);

createCharacterPicker({
  apply: make => stage.setMyBody(make),
  pose: () => demoJoints(sampleDance(counts, 0), emptyJoints()),
  requested: params.get("character"),
});

// Exposed for automated checks.
Object.assign(window, { __dance: { get frame() { return latest; }, landmarks: L, demoPose, myPose,
  get results() { return playMode.lastResults(); },
  get practice() { return { log: practice.log(), stamps: practice.stamps() }; } } });

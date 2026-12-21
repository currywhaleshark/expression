import plink from "./plink.wav";

// Pitch one short marimba sample (528 Hz) into four related G-major flourishes.
const patterns = {
  good: [67, 71],
  perfect: [67, 71, 74],
  combo: [67, 71, 74, 79],
  finish: [67, 71, 74, 76, 79, 83],
};
const key = "line-dance-sfx";
const button = document.getElementById("sfx")!;
let enabled = true;
try { enabled = localStorage.getItem(key) !== "off"; } catch { /* session only */ }
let ctx: AudioContext | null = null, sample: AudioBuffer | null = null;
let loading = false;
const voices = new Set<AudioBufferSourceNode>();

function unlock() {
  if (!enabled || !window.AudioContext) return;
  const audio = ctx ??= new AudioContext();
  void audio.resume().catch(() => {});
  if (sample || loading) return;
  loading = true;
  void fetch(plink).then(r => r.arrayBuffer()).then(data => audio.decodeAudioData(data))
    .then(buffer => { sample = buffer; })
    .catch(error => console.warn("효과음을 불러올 수 없어요.", error))
    .finally(() => { loading = false; });
}

function stop() {
  for (const voice of voices) voice.stop();
  voices.clear();
}

function play(kind: keyof typeof patterns) {
  const audio = ctx, buffer = sample;
  if (!enabled || !audio || !buffer || audio.state !== "running") return;
  stop();
  const gain = audio.createGain();
  gain.gain.value = kind === "good" ? .23 : .3;
  gain.connect(audio.destination);
  const start = audio.currentTime;
  patterns[kind].forEach((note, i) => {
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 440 * 2 ** ((note - 69) / 12) / 528;
    source.connect(gain);
    voices.add(source);
    source.onended = () => voices.delete(source);
    source.start(start + i * (kind === "finish" ? .112 : .078));
  });
}

button.setAttribute("aria-pressed", String(enabled));
button.onclick = () => {
  enabled = !enabled;
  button.setAttribute("aria-pressed", String(enabled));
  try { localStorage.setItem(key, enabled ? "on" : "off"); } catch { /* session only */ }
  if (enabled) unlock();
  else stop();
};

export const rewards = { unlock, play, stop };

import { detectBeats } from "./beat-detect";

export const ROUND_BEATS = 40;
export const LEAD_BEATS = 8;

// A song with a beat grid. danceStart is where dance beat 0 falls, in seconds of the buffer.
export type Track = { name: string; buffer: AudioBuffer; bpm: number; danceStart: number; rounds: number };

// ---- built-in music ---------------------------------------------------------
const BUILT_IN_BPM = 80;
const midi = (note: number) => 440 * 2 ** ((note - 69) / 12);
// One chord per bar, ten bars per round: two bars for each of the five steps.
const chords = {
  G: { root: 43, chord: [55, 59, 62] }, C: { root: 48, chord: [55, 60, 64] },
  D: { root: 50, chord: [57, 62, 66] }, Em: { root: 40, chord: [55, 59, 64] },
};
const bars = (["G", "C", "G", "D", "Em", "C", "G", "D", "C", "D"] as const).map(name => chords[name]);
// Melody per bar as [eighth, midi note, length in eighths].
const melody: [number, number, number][][] = [
  [[0, 67, 2], [2, 71, 1], [3, 74, 1], [4, 76, 2], [6, 74, 1], [7, 71, 1]],
  [[0, 72, 2], [2, 76, 1], [3, 79, 1], [4, 76, 2], [6, 72, 2]],
  [[0, 74, 2], [2, 71, 1], [3, 67, 1], [4, 69, 1], [5, 71, 1], [6, 74, 2]],
  [[0, 69, 2], [2, 74, 2], [4, 78, 1], [5, 76, 1], [6, 74, 2]],
  [[0, 76, 2], [2, 79, 1], [3, 76, 1], [4, 71, 2], [6, 76, 2]],
  [[0, 72, 1], [1, 76, 1], [2, 79, 1], [3, 76, 1], [4, 72, 2], [6, 67, 2]],
  [[0, 67, 1], [1, 71, 1], [2, 74, 1], [3, 71, 1], [4, 79, 2], [6, 74, 2]],
  [[0, 78, 2], [2, 74, 1], [3, 69, 1], [4, 74, 4]],
  [[0, 76, 2], [2, 72, 1], [3, 76, 1], [4, 79, 2], [6, 76, 2]],
  [[0, 74, 1], [1, 74, 1], [3, 74, 1], [4, 78, 2], [6, 81, 2]],
];

// Rendered once into a buffer, so it plays through the same path as a song file.
export async function builtInTrack(rounds = 2): Promise<Track> {
  const beat = 60 / BUILT_IN_BPM, rate = 44100;
  const bodyBeats = rounds * ROUND_BEATS;
  const ctx = new OfflineAudioContext(1, Math.ceil((LEAD_BEATS + bodyBeats + 4) * beat * rate), rate);
  const master = ctx.createGain();
  master.gain.value = 0.8;
  master.connect(ctx.destination);
  const noise = ctx.createBuffer(1, rate, rate);
  const grain = noise.getChannelData(0);
  for (let i = 0; i < grain.length; i++) grain[i] = Math.random() * 2 - 1;

  function tone(type: OscillatorType, freq: number, at: number, length: number, level: number, slideTo?: number) {
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, at + length);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(master);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }
  function hiss(at: number, length: number, level: number, cutoff: number) {
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    source.buffer = noise;
    source.loop = true;
    filter.type = "highpass";
    filter.frequency.value = cutoff;
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(filter).connect(gain).connect(master);
    source.start(at, Math.random() * 0.5);
    source.stop(at + length + 0.02);
  }
  const kick = (at: number) => tone("sine", 130, at, 0.2, 0.9, 42);
  const snare = (at: number, level = 0.4) => { hiss(at, 0.13, level, 1600); tone("triangle", 190, at, 0.08, 0.25); };
  const stick = (at: number) => { hiss(at, 0.03, 0.5, 3000); tone("square", 1250, at, 0.05, 0.22); };

  // Count-in: four beats of drums, then four sticks the dancers can count.
  for (let b = 0; b < LEAD_BEATS; b++) {
    const at = b * beat;
    if (b < 4) { if (b % 2 === 0) kick(at); else snare(at, 0.25); tone("triangle", midi(43), at, beat * 0.8, 0.3); }
    else stick(at);
    hiss(at + beat / 2, 0.04, 0.1, 7000);
  }
  for (let b = 0; b < bodyBeats; b++) {
    const at = (LEAD_BEATS + b) * beat, inBar = b % 4, bar = bars[Math.floor(b / 4) % bars.length];
    if (inBar % 2 === 0) kick(at); else snare(at);
    if (b % 8 === 0) hiss(at, 0.9, 0.22, 5000); // crash where the step changes
    if (b % 8 === 7) snare(at + beat / 2, 0.3); // pickup into the next step
    hiss(at, 0.04, 0.08, 7000);
    hiss(at + beat / 2, 0.04, 0.14, 7000);
    if (inBar % 2 === 0) tone("triangle", midi(bar.root + (inBar === 2 ? 7 : 0)), at, beat * 0.9, 0.5);
    for (const note of bar.chord) tone("triangle", midi(note), at + beat / 2, beat * 0.3, 0.07);
    if (inBar === 0) for (const [eighth, note, length] of melody[Math.floor(b / 4) % melody.length]) {
      tone("square", midi(note), at + eighth * beat / 2, length * beat / 2 * 0.92, 0.1);
    }
  }
  const end = (LEAD_BEATS + bodyBeats) * beat;
  kick(end);
  hiss(end, 1.6, 0.25, 5000);
  for (const note of [43, 55, 59, 62, 67]) tone("triangle", midi(note), end, beat * 3, 0.14);

  return { name: "기본 음악", buffer: await ctx.startRendering(), bpm: BUILT_IN_BPM, danceStart: LEAD_BEATS * beat, rounds };
}

// ---- a song file chosen by the teacher --------------------------------------
export type Song = { name: string; key: string; buffer: AudioBuffer; bpm: number; firstBeat: number; skipBeats: number };

export function songTrack(song: Song): Track {
  const beat = 60 / song.bpm;
  const danceStart = song.firstBeat + song.skipBeats * beat;
  const rounds = Math.max(1, Math.min(6, Math.floor((song.buffer.duration - danceStart) / (ROUND_BEATS * beat))));
  return { name: song.name, buffer: song.buffer, bpm: song.bpm, danceStart, rounds };
}

// Only the beat settings are remembered, per file. The audio itself is never stored.
export function saveSong(song: Song) {
  try {
    localStorage.setItem(song.key, JSON.stringify({ bpm: song.bpm, firstBeat: song.firstBeat, skipBeats: song.skipBeats }));
  } catch { /* Settings still apply for this visit. */ }
}

export async function loadSong(file: File, ctx: AudioContext): Promise<Song> {
  const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
  const key = `line-dance-song:${file.name}:${file.size}`;
  const name = file.name.replace(/\.[^.]+$/, "");
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (saved && saved.bpm >= 40 && saved.bpm <= 200) {
      return { name, key, buffer, bpm: saved.bpm, firstBeat: saved.firstBeat || 0, skipBeats: saved.skipBeats ?? LEAD_BEATS };
    }
  } catch { /* Detect again. */ }
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const channel = buffer.getChannelData(c);
    for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / buffer.numberOfChannels;
  }
  return { name, key, buffer, ...detectBeats(mono, buffer.sampleRate), skipBeats: LEAD_BEATS };
}

// ---- playback ---------------------------------------------------------------
export type Playback = {
  /** performance.now() time at which dance beat 0 is heard. */
  beat0: number;
  /** Stops at once, or fades out over `fade` seconds. */
  stop(fade?: number): void;
};

// Starts LEAD_BEATS before the dance so the count-in is always the same length.
// With clicks, every dance beat ticks: used to check a song's beat settings by ear.
export function play(ctx: AudioContext, track: () => Track, clicks = false): Playback {
  const first = track(), lead = LEAD_BEATS * 60 / first.bpm;
  const when = ctx.currentTime + 0.15;
  const from = Math.max(0, first.danceStart - lead);
  const delay = Math.max(0, lead - first.danceStart);
  const source = ctx.createBufferSource();
  const volume = ctx.createGain();
  source.buffer = first.buffer;
  source.connect(volume).connect(ctx.destination);
  source.start(when + delay, from);

  const stamp = ctx.getOutputTimestamp?.();
  const heardAt = stamp?.performanceTime && stamp.contextTime
    ? stamp.performanceTime + (when - stamp.contextTime) * 1000
    : performance.now() + (when - ctx.currentTime + (ctx.outputLatency || ctx.baseLatency || 0)) * 1000;

  let timer = 0, nextClick = -LEAD_BEATS;
  if (clicks) timer = window.setInterval(() => {
    const now = track(), beat = 60 / now.bpm;
    // Buffer time of dance beat k is danceStart + k * beat; the buffer's `from` plays at when + delay.
    const beatAt = (k: number) => when + delay + now.danceStart + k * beat - from;
    while (beatAt(nextClick) < ctx.currentTime + 0.3) {
      const at = beatAt(nextClick), accent = ((nextClick % 8) + 8) % 8 === 0;
      nextClick++;
      if (at < ctx.currentTime) continue;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.frequency.value = accent ? 1560 : 1040;
      gain.gain.setValueAtTime(0.35, at);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.06);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.07);
    }
  }, 60);

  return {
    beat0: heardAt + (delay + first.danceStart - from) * 1000,
    stop(fade = 0) {
      clearInterval(timer);
      if (fade > 0) volume.gain.setTargetAtTime(0, ctx.currentTime, fade / 4);
      try { source.stop(ctx.currentTime + fade); } catch { /* Already ended. */ }
    },
  };
}

import { detectBeats } from "./beat-detect";
import type { Video } from "./youtube";

export const ROUND_BEATS = 40;
export const LEAD_BEATS = 8;

// A song with a beat grid: a decoded audio buffer or a YouTube video. danceStart is where
// dance beat 0 falls, in seconds of the song.
export type Track = { name: string; bpm: number; danceStart: number; rounds: number; buffer?: AudioBuffer; video?: Video };

// ---- built-in music ---------------------------------------------------------
export const playlist = [
  { id: "classic", name: "기본 음악", genre: "아케이드", bpm: 80 },
  { id: "wave", name: "파도 산책", genre: "트로피컬", bpm: 72 },
  { id: "roller", name: "롤러 디스코", genre: "디스코 펑크", bpm: 92 },
  { id: "neon", name: "네온 대시", genre: "신스팝", bpm: 104 },
] as const;
export type Selection = typeof playlist[number];
const BUILT_IN_BPM = playlist[0].bpm;
export const BUILT_IN_ROUNDS = 2;
const OUTRO_BEATS = 4;
export const builtInSeconds = (bpm: number, rounds = BUILT_IN_ROUNDS) =>
  (LEAD_BEATS + rounds * ROUND_BEATS + OUTRO_BEATS) * 60 / bpm;

// These recordings were arranged on the game's grid. Skip tempo detection.
export async function loadBuiltIn(ctx: AudioContext, selected: Selection): Promise<Track> {
  if (selected.id === "classic") return builtInTrack();
  const response = await fetch(new URL(`music/${selected.id}.mp3`, document.baseURI));
  if (!response.ok) throw new Error(`Music download: ${response.status}`);
  const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
  return { name: selected.name, bpm: selected.bpm, danceStart: LEAD_BEATS * 60 / selected.bpm, rounds: BUILT_IN_ROUNDS, buffer };
}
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
export async function builtInTrack(rounds = BUILT_IN_ROUNDS): Promise<Track> {
  const beat = 60 / BUILT_IN_BPM, rate = 44100;
  const bodyBeats = rounds * ROUND_BEATS;
  const ctx = new OfflineAudioContext(1, Math.ceil(builtInSeconds(BUILT_IN_BPM, rounds) * rate), rate);
  const master = ctx.createGain();
  // Leave headroom for the live reward notes over the kick and snare.
  master.gain.value = 0.43;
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

  return { name: playlist[0].name, buffer: await ctx.startRendering(), bpm: BUILT_IN_BPM, danceStart: LEAD_BEATS * beat, rounds };
}

// ---- a song chosen by the teacher: a file or a YouTube video ------------------
export type Song = {
  name: string; key: string; bpm: number; firstBeat: number; skipBeats: number;
  /** Length in seconds, 0 when unknown. */
  duration: number;
  /** False until the beat has been found or tapped in. */
  tuned: boolean;
  buffer?: AudioBuffer; video?: Video;
};

export function songTrack(song: Song): Track {
  const beat = 60 / song.bpm;
  const danceStart = song.firstBeat + song.skipBeats * beat;
  const fits = song.duration ? Math.floor((song.duration - danceStart) / (ROUND_BEATS * beat)) : 2;
  return { name: song.name, buffer: song.buffer, video: song.video, bpm: song.bpm, danceStart,
    rounds: Math.max(1, Math.min(6, fits)) };
}

type Saved = { bpm: number; firstBeat: number; skipBeats: number };
function savedSettings(key: string): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (saved && saved.bpm >= 40 && saved.bpm <= 200) {
      return { bpm: saved.bpm, firstBeat: saved.firstBeat || 0, skipBeats: saved.skipBeats ?? LEAD_BEATS };
    }
  } catch { /* Start over. */ }
  return null;
}

// A video's beat cannot be read from the page, so it starts untuned unless it was set before.
export function videoSong(video: Video): Song {
  const key = `line-dance-song:yt:${video.id}`, saved = savedSettings(key);
  return { name: video.title, key, video, duration: video.duration, tuned: !!saved,
    ...(saved ?? { bpm: 100, firstBeat: 0, skipBeats: LEAD_BEATS }) };
}

// Beat settings from taps on the beat, given as song times in seconds. Needs four taps or more.
export function tapTempo(taps: number[]): { bpm: number; firstBeat: number } | null {
  if (taps.length < 4) return null;
  const gaps = taps.slice(1).map((t, i) => t - taps[i]).sort((a, b) => a - b);
  const typical = gaps[Math.floor(gaps.length / 2)];
  // A missed beat counts as two: number every tap on the grid, then fit a line through them.
  const index = taps.map(t => Math.round((t - taps[0]) / typical));
  const n = taps.length, meanI = index.reduce((a, b) => a + b, 0) / n, meanT = taps.reduce((a, b) => a + b, 0) / n;
  const slope = index.reduce((sum, i, k) => sum + (i - meanI) * (taps[k] - meanT), 0) /
    index.reduce((sum, i) => sum + (i - meanI) ** 2, 0);
  if (!(slope > 0.3 && slope < 1.5)) return null;
  // Recorded music is almost always a whole number of beats per minute.
  const bpm = Math.round(60 / slope), beat = 60 / bpm;
  const firstBeat = (((meanT - meanI * beat) % beat) + beat) % beat;
  return { bpm, firstBeat };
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
  const base = { name, key, buffer, duration: buffer.duration, tuned: true };
  const saved = savedSettings(key);
  if (saved) return { ...base, ...saved };
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const channel = buffer.getChannelData(c);
    for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / buffer.numberOfChannels;
  }
  return { ...base, ...detectBeats(mono, buffer.sampleRate), skipBeats: LEAD_BEATS };
}

// ---- playback ---------------------------------------------------------------
export type Playback = {
  /** performance.now() time at which dance beat 0 is heard. A video's can move: it may buffer. */
  readonly beat0: number;
  /** Where the song is at performance.now() time `now`, in seconds. */
  mediaTime(now: number): number;
  /** A video that the browser will not start without a tap on its player. */
  blocked(): boolean;
  /** Stops at once, or fades out over `fade` seconds. */
  stop(fade?: number): void;
};

// The context time at which a sound must be scheduled to be heard at performance time `at`.
function contextTime(ctx: AudioContext, at: number) {
  const stamp = ctx.getOutputTimestamp?.();
  return stamp?.performanceTime && stamp.contextTime
    ? stamp.contextTime + (at - stamp.performanceTime) / 1000
    : ctx.currentTime + (at - performance.now()) / 1000 - (ctx.outputLatency || ctx.baseLatency || 0);
}

// Ticks on every dance beat while `on()` holds; `beatAt(k)` is the context time of beat k.
function clicker(ctx: AudioContext, on: () => boolean, beatAt: (k: number) => number) {
  let next = -LEAD_BEATS;
  const timer = window.setInterval(() => {
    if (!on()) return;
    const beat = beatAt(1) - beatAt(0);
    // Follow the grid when it moves: a seek, or the settings being changed while listening.
    const current = Math.ceil((ctx.currentTime - beatAt(0)) / beat);
    if (next < current || next > current + 2) next = current;
    while (beatAt(next) < ctx.currentTime + 0.3) {
      const at = beatAt(next), accent = ((next % 8) + 8) % 8 === 0;
      next++;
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
  return () => clearInterval(timer);
}

// Starts LEAD_BEATS before the dance so the count-in is always the same length.
// With clicks, every dance beat ticks: used to check a song's beat settings by ear.
export function play(ctx: AudioContext, track: () => Track, clicks: () => boolean = () => false): Playback {
  const first = track(), lead = LEAD_BEATS * 60 / first.bpm;
  const from = Math.max(0, first.danceStart - lead);
  const video = first.video;
  if (video) {
    video.playFrom(from);
    const beat0 = (now: number) => now - (video.mediaTime(now) - track().danceStart) * 1000;
    const stopClicks = clicker(ctx, () => clicks() && video.playing(), k => contextTime(ctx, beat0(performance.now()) + k * 60000 / track().bpm));
    return {
      get beat0() { return beat0(performance.now()); },
      mediaTime: now => video.mediaTime(now),
      blocked: () => video.blocked(),
      stop(fade = 0) { stopClicks(); video.pause(fade); },
    };
  }

  const when = ctx.currentTime + 0.15;
  const delay = Math.max(0, lead - first.danceStart);
  const source = ctx.createBufferSource();
  const volume = ctx.createGain();
  source.buffer = first.buffer!;
  source.connect(volume).connect(ctx.destination);
  source.start(when + delay, from);

  const stamp = ctx.getOutputTimestamp?.();
  const heardAt = stamp?.performanceTime && stamp.contextTime
    ? stamp.performanceTime + (when - stamp.contextTime) * 1000
    : performance.now() + (when - ctx.currentTime + (ctx.outputLatency || ctx.baseLatency || 0)) * 1000;
  // Song time of dance beat k is danceStart + k * beat; the song's `from` plays at when + delay.
  const stopClicks = clicker(ctx, clicks, k => when + delay + track().danceStart + k * 60 / track().bpm - from);

  return {
    beat0: heardAt + (delay + first.danceStart - from) * 1000,
    mediaTime: now => from - delay + (now - heardAt) / 1000,
    blocked: () => false,
    stop(fade = 0) {
      stopClicks();
      if (fade > 0) volume.gain.setTargetAtTime(0, ctx.currentTime, fade / 4);
      try { source.stop(ctx.currentTime + fade); } catch { /* Already ended. */ }
    },
  };
}

// Tempo and first-beat estimate for a decoded song. Good enough to start from:
// the music panel lets the teacher correct both by ear.
export type BeatGrid = { bpm: number; firstBeat: number };

const HOP_SECONDS = 0.01;

// Rise in loudness per 10 ms hop: peaks where drums and note attacks are.
function onsetEnvelope(samples: Float32Array, sampleRate: number) {
  const hop = Math.round(sampleRate * HOP_SECONDS);
  const frames = Math.floor(samples.length / hop);
  const flux = new Float32Array(frames);
  let previous = 0;
  for (let i = 0; i < frames; i++) {
    let energy = 0;
    for (let j = i * hop, end = j + hop; j < end; j++) energy += samples[j] * samples[j];
    const level = Math.log(1e-6 + energy / hop);
    flux[i] = i ? Math.max(0, level - previous) : 0;
    previous = level;
  }
  return flux;
}

// Sum of the envelope on a beat grid, for every starting phase of that grid.
function combScore(flux: Float32Array, period: number) {
  const phases = Math.max(1, Math.round(period));
  let best = -1, phase = 0;
  for (let p = 0; p < phases; p++) {
    let sum = 0, beats = 0;
    for (let t = p; t < flux.length - 1; t += period, beats++) {
      const i = Math.floor(t), f = t - i;
      sum += flux[i] * (1 - f) + flux[i + 1] * f;
    }
    const score = beats ? sum / beats : 0;
    if (score > best) { best = score; phase = p; }
  }
  return { score: best, phase };
}

export function detectBeats(samples: Float32Array, sampleRate: number): BeatGrid {
  // Two minutes is plenty and keeps a pad responsive.
  const flux = onsetEnvelope(samples.subarray(0, Math.min(samples.length, sampleRate * 120)), sampleRate);
  if (flux.length < 400) return { bpm: 80, firstBeat: 0 };
  const hopsPerMinute = 60 / HOP_SECONDS;
  let best = { bpm: 80, score: -1 };
  // Dancing tempo for this routine: a faster song is counted in half time.
  for (let bpm = 60; bpm <= 120; bpm += 0.5) {
    const { score } = combScore(flux, hopsPerMinute / bpm);
    if (score > best.score) best = { bpm, score };
  }
  let fine = { bpm: best.bpm, score: -1, phase: 0 };
  for (let bpm = best.bpm - 0.6; bpm <= best.bpm + 0.6; bpm += 0.02) {
    const { score, phase } = combScore(flux, hopsPerMinute / bpm);
    if (score > fine.score) fine = { bpm, score, phase };
  }
  return { bpm: Math.round(fine.bpm * 100) / 100, firstBeat: fine.phase * HOP_SECONDS };
}

// One Euro filter (Casiez et al. 2012): heavy smoothing when still, little lag when moving fast.
export class OneEuro {
  private value?: number;
  private slope = 0;
  private time?: number;
  constructor(private minCutoff = 1, private beta = 0, private slopeCutoff = 1) {}

  filter(input: number, seconds: number) {
    if (this.value === undefined || this.time === undefined || seconds <= this.time) {
      this.value = input;
      this.time = seconds;
      return input;
    }
    const dt = Math.min(0.5, seconds - this.time);
    this.time = seconds;
    const rawSlope = (input - this.value) / dt;
    this.slope += alpha(this.slopeCutoff, dt) * (rawSlope - this.slope);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.slope);
    this.value += alpha(cutoff, dt) * (input - this.value);
    return this.value;
  }

  reset() { this.value = this.time = undefined; this.slope = 0; }
}

function alpha(cutoff: number, dt: number) {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

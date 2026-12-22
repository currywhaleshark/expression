// Normalized image height from the shoulders to the supporting ankle. Lifting
// the other foot should not make the whole dancer appear farther away.
export function bodySpan(p: { y: number }[]) {
  return Math.max(p[27].y, p[28].y) - (p[11].y + p[12].y) / 2;
}

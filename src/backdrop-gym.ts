// A school gym: the stage with its curtain, wall bars, a vaulting box and court lines.
export function paintGym(ctx: CanvasRenderingContext2D, w: number, h: number) {
  // Where the back wall meets the floor.
  const horizon = h * 0.605, unit = Math.min(w / 100, h / 62);
  let seed = 431;
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const rect = (color: string, x: number, y: number, rw: number, rh: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, rw, rh);
  };
  const shape = (color: string, ...points: [number, number][]) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.fill();
  };

  // Painted wall above, boarded wall below.
  const board = horizon - 9 * unit;
  rect("#dfe7e1", 0, 0, w, board);
  rect("#c69a66", 0, board, w, horizon - board);
  for (let x = w / 2 % (4 * unit); x < w; x += 4 * unit) rect("#b58a58", x, board, 1.5, horizon - board);
  rect("#a87c4c", 0, board, w, unit * .6);
  rect("#7d5a37", 0, horizon - unit * .8, w, unit * .8);

  // The raised stage at the end of the hall.
  const half = Math.min(w * .235, 27 * unit), left = w / 2 - half, right = w / 2 + half;
  const top = h * .1, deck = horizon - 6 * unit;
  rect("#a87c4c", left - 1.6 * unit, top - 1.6 * unit, half * 2 + 3.2 * unit, horizon - top + 1.6 * unit);
  rect("#1d3d34", left, top, half * 2, deck - top);
  const folds = 9, drape = half * .56, fold = drape / folds;
  for (const side of [0, 1]) {
    for (let i = 0; i < folds; i++) {
      const x = side ? right - drape + i * fold : left + i * fold;
      rect("#2f6b57", x, top, fold + 1, deck - top);
      rect("#285d4b", x + fold * .55, top, fold * .45 + 1, deck - top);
    }
  }
  // Valance.
  const loops = 8, loop = half * 2 / loops;
  for (let i = 0; i < loops; i++) {
    const x = left + (i + .5) * loop;
    for (const [color, ry] of [["#d9a93c", 4.6], ["#377a63", 4]] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(x, top, loop / 2, ry * unit, 0, 0, Math.PI);
      ctx.fill();
    }
  }
  // Stage front, with steps in the middle.
  rect("#e3bd86", left - 1.6 * unit, deck, half * 2 + 3.2 * unit, unit);
  rect("#b78650", left - 1.6 * unit, deck + unit, half * 2 + 3.2 * unit, horizon - deck - unit);
  for (let i = 1; i < 8; i++) rect("#a37444", left + i * half / 4, deck + unit, 1.5, horizon - deck - unit);
  for (let i = 0; i < 4; i++) {
    const sw = (7 + i) * unit, y = deck + (i + .5) * 1.5 * unit;
    rect("#e3bd86", w / 2 - sw, y, sw * 2, .5 * unit);
    rect("#c4935a", w / 2 - sw, y + .5 * unit, sw * 2, unit);
  }

  // High windows on both sides of the stage.
  const bay = left - 1.6 * unit, pane = Math.min(bay * .36, 11 * unit);
  const sill = board - 5 * unit, head = Math.max(h * .13, sill - 17 * unit);
  for (const side of [0, 1]) {
    for (const at of [.27, .73]) {
      const middle = side ? w - bay * at : bay * at, x = middle - pane / 2;
      rect("#ffffff", x - .5 * unit, head - .5 * unit, pane + unit, sill - head + unit);
      rect("#bcd9e2", x, head, pane, sill - head);
      shape("#d3e8ed", [x + pane * .55, head], [x + pane, head], [x + pane * .45, sill], [x, sill]);
      rect("#ffffff", middle - .2 * unit, head, .4 * unit, sill - head);
      rect("#ffffff", x, (head + sill) / 2 - .2 * unit, pane, .4 * unit);
      rect("#b9c6bd", x - unit, sill + .5 * unit, pane + 2 * unit, .5 * unit);
    }
  }

  // Floorboards run towards the stage.
  rect("#dcae76", 0, horizon, w, h - horizon);
  const vanish = h * .36, spread = (h - vanish) / (horizon - vanish);
  const plank = 2.6 * unit, count = Math.ceil(w / 2 / plank) + 1;
  for (let i = -count; i < count; i++) {
    const a = i * plank, b = a + plank;
    shape(["#d8a96f", "#dfb27b", "#dcae76", "#e2b780"][Math.floor(rand() * 4)],
      [w / 2 + a, horizon], [w / 2 + b, horizon], [w / 2 + b * spread, h], [w / 2 + a * spread, h]);
  }
  const shade = ctx.createLinearGradient(0, horizon, 0, horizon + 5 * unit);
  shade.addColorStop(0, "#7d5a3766");
  shade.addColorStop(1, "#7d5a3700");
  ctx.fillStyle = shade;
  ctx.fillRect(0, horizon, w, 5 * unit);

  // Court lines, drawn in the same perspective.
  const line = (color: string, x: number, width: number) => {
    const near = spread * (x + width), far = x + width;
    shape(color, [w / 2 + x, horizon + 2.2 * unit], [w / 2 + far, horizon + 2.2 * unit], [w / 2 + near, h], [w / 2 + x * spread, h]);
  };
  line("#fffdf4d0", -.25 * unit, .5 * unit);
  for (const side of [-1, 1]) line("#2f6b57b0", side * w * .43, .5 * unit);
  rect("#fffdf4d0", 0, horizon + 2.2 * unit, w, .5 * unit);

  // Wall bars on the left, a vaulting box on the right.
  const bars = Math.min(bay * .3, 9 * unit), barsTop = board - 3.6 * unit;
  for (let i = 0; i < 3; i++) rect("#8a6238", unit + i * bars / 2, barsTop, .6 * unit, horizon - barsTop);
  for (let y = barsTop + unit; y < horizon - unit; y += 1.7 * unit) rect("#e6c595", unit, y, bars + .6 * unit, .55 * unit);
  const box = Math.min(bay * .42, 12 * unit), boxX = w - box - 1.5 * unit, boxY = horizon + 1.4 * unit;
  for (let i = 0; i < 4; i++) {
    const inset = (3 - i) * .45 * unit, y = boxY - (4 - i) * 2 * unit;
    rect(i % 2 ? "#cf9d62" : "#d9ab72", boxX + inset, y, box - inset * 2, 2 * unit - 1.5);
  }
  ctx.fillStyle = "#f3f1e8";
  ctx.beginPath();
  ctx.roundRect(boxX + unit, boxY - 9.8 * unit, box - 2 * unit, 1.9 * unit, .7 * unit);
  ctx.fill();
}

import { paintGym } from "./backdrop-gym";
import { paintNeon } from "./backdrop-neon";
import type { Theme } from "./theme";

const painters: Record<Theme, typeof paintGym> = { gym: paintGym, neon: paintNeon };

// A single static layer shared by both WebGL viewports. Redraw only on resize or a new theme.
export function createBackdrop(canvas: HTMLCanvasElement, theme: Theme) {
  const ctx = canvas.getContext("2d")!;
  let zoom = 1;
  function draw() {
    const scale = Math.min(devicePixelRatio, 1.5);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    canvas.width = w * scale;
    canvas.height = h * scale;
    ctx.scale(scale, scale);
    // Closer in, about the same centre as the dancer's camera.
    ctx.translate(w / 2 * (1 - zoom), h / 2 * (1 - zoom));
    ctx.scale(zoom, zoom);
    painters[theme](ctx, w, h);
  }
  new ResizeObserver(draw).observe(canvas);
  return {
    setTheme(next: Theme) { theme = next; draw(); },
    setZoom(next: number) { if (next !== zoom) { zoom = next; draw(); } },
  };
}

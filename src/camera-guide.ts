import type { TrackStatus } from "./tracker";

type CameraStatus = TrackStatus | "loading";
const labels = {
  loading: "준비 중",
  none: "화면 가운데로",
  many: "한 명만!",
  partial: "조금 뒤로",
  feet: "한 걸음 뒤로",
  calibrating: "정면 보기",
  stance: "발 살짝 벌리기",
  hold: "그대로!",
};
type Cue = keyof typeof labels;

function cueFor(status: CameraStatus | null, progress: number | null): Cue | null {
  // In play mode the stillness check can start while the avatar is calibrating.
  if (status === "calibrating" && progress) return "hold";
  if (status !== "ok") return status;
  return progress === null ? null : progress > 0 ? "hold" : "stance";
}

export function createCameraGuide() {
  const guide = document.getElementById("cameraGuide")!;
  const icon = document.getElementById("guideIcon")!;
  const label = document.getElementById("guideLabel")!;
  const ring = document.getElementById("guideProgress")!;
  let shown: Cue | null = null, lostAt: number | null = null, percent = 0;
  return (now: number, status: CameraStatus | null, progress: number | null, preparing: boolean) => {
    let cue = cueFor(status, progress);
    // A turn can hide the feet for a few frames. Don't flash a warning mid-step.
    if (!preparing && cue) {
      lostAt ??= now;
      if (now - lostAt < 350) cue = null;
    } else lostAt = null;
    if (cue !== shown) {
      shown = cue;
      guide.hidden = !cue;
      if (cue) {
        guide.dataset.cue = cue;
        icon.setAttribute("href", "#guide-" + cue);
        label.textContent = labels[cue];
      }
    }
    if (!cue) return;
    guide.classList.toggle("compact", !preparing);
    const next = cue === "hold" ? Math.round((progress ?? 0) * 100) : 0;
    if (next !== percent) {
      percent = next;
      ring.setAttribute("stroke-dashoffset", String(100 - percent));
    }
  };
}

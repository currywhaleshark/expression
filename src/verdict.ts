import type { Grade } from "./game";
import { rewards } from "./rewards";

type Hit = { label: string; earned: number; combo: number };

export function popVerdict(box: HTMLElement, text: string, grade: Grade, hit?: Hit) {
  const [title, hint] = text.split("! ");
  const head = document.createElement("b");
  head.textContent = grade === "unseen" ? "안 보였어요" : title.endsWith("!") ? title : title + "!";
  box.replaceChildren();
  if (hit) {
    const label = document.createElement("small");
    label.textContent = hit.label;
    box.append(label);
  }
  box.append(head);
  if (hit?.earned) {
    const gain = document.createElement("strong");
    gain.textContent = "+" + hit.earned.toLocaleString("ko-KR");
    box.append(gain);
  }
  if (hint) {
    const rest = document.createElement("span");
    rest.textContent = hint;
    box.append(rest);
  }
  if (grade === "perfect" || grade === "good") {
    const milestone = hit && hit.combo > 0 && hit.combo % 5 === 0;
    rewards.play(milestone ? "combo" : grade);
    if (milestone) {
      const combo = document.createElement("em");
      combo.textContent = hit.combo + " COMBO!";
      box.append(combo);
    }
  }
  box.className = `verdict ${grade}`;
  void box.offsetWidth;
  box.classList.add("pop");
}

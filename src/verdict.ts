// A verdict flashes over the dancer's side. "좋아요! 조금 늦었어요" shows the first word
// large enough to read from across the room, and the rest on a second line.
export function popVerdict(box: HTMLElement, text: string, grade: string) {
  const split = text.indexOf("! ");
  const head = document.createElement("b");
  head.textContent = split < 0 ? text : text.slice(0, split + 1);
  box.replaceChildren(head);
  if (split >= 0) {
    const rest = document.createElement("span");
    rest.textContent = text.slice(split + 2);
    box.append(rest);
  }
  box.className = `verdict ${grade}`;
  // Restart the pop animation even when the same grade repeats.
  void box.offsetWidth;
  box.classList.add("pop");
}

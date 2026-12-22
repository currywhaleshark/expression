import { defaultRoutine, moves, presets, routineFromKey, type Routine } from "./routines";

export function createRoutinePicker(storage: Storage | null, onChange: () => void) {
  const panel = document.getElementById("routinePanel")!;
  const menu = document.getElementById("routineMenu")!;
  const name = document.getElementById("routineName")!;
  const selectedKey = "line-dance-routine", customKey = "line-dance-custom";
  let current = defaultRoutine, custom = defaultRoutine;
  try {
    current = routineFromKey(storage?.getItem(selectedKey) ?? null);
    custom = presets.includes(current) ? routineFromKey(storage?.getItem(customKey) ?? null) : current;
  } catch { /* Use the original dance when storage is blocked. */ }
  name.textContent = current.name;
  const available = () => presets.includes(custom) ? presets : [...presets, custom];

  function close() {
    panel.hidden = true;
    menu.setAttribute("aria-expanded", "false");
  }
  function choose(dance: Routine) {
    const fromPanel = !panel.hidden;
    current = dance;
    if (!presets.includes(dance)) custom = dance;
    try {
      storage?.setItem(selectedKey, dance.key);
      if (custom === dance) storage?.setItem(customKey, custom.key);
    } catch { /* Keep the selection in this window. */ }
    name.textContent = dance.name;
    close();
    onChange();
    if (fromPanel) menu.focus({ preventScroll: true });
  }
  function cycle(delta: number) {
    const list = available();
    choose(list[(list.indexOf(current) + delta + list.length) % list.length]);
  }
  document.getElementById("routinePrev")!.onclick = () => cycle(-1);
  document.getElementById("routineNext")!.onclick = () => cycle(1);

  const slots = current.steps.map((_, i) => {
    const label = document.createElement("label");
    label.textContent = String(i + 1);
    const select = document.createElement("select");
    select.setAttribute("aria-label", `${i + 1}번째 동작`);
    for (const move of moves) select.add(new Option(move.name, move.id));
    label.append(select);
    document.getElementById("routineSlots")!.append(label);
    return select;
  });
  document.getElementById("routineApply")!.onclick = () => choose(routineFromKey(slots.map(slot => slot.value).join("-")));

  function open() {
    const draft = presets.includes(custom) ? current : custom;
    slots.forEach((slot, i) => slot.value = draft.steps[i].id);
    const buttons = available().map((dance, i) => {
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("aria-pressed", String(dance === current));
      const number = document.createElement("i"), title = document.createElement("b"), order = document.createElement("span");
      number.textContent = dance === current ? "✓" : String(i + 1).padStart(2, "0");
      title.textContent = dance.name;
      for (const step of dance.steps) {
        const item = document.createElement("small");
        item.textContent = step.name;
        item.dataset.step = step.id;
        order.append(item);
      }
      button.append(number, title, order);
      button.onclick = () => choose(dance);
      return button;
    });
    document.getElementById("routineList")!.replaceChildren(...buttons);
    menu.setAttribute("aria-expanded", "true");
    panel.hidden = false;
    panel.scrollTop = 0;
    buttons.find(button => button.getAttribute("aria-pressed") === "true")?.focus();
  }
  menu.onclick = () => panel.hidden ? open() : close();
  document.getElementById("routineClose")!.onclick = () => { close(); menu.focus(); };
  return { open, close, get current() { return current; } };
}

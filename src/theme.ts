export type Theme = "gym" | "neon";
const key = "line-dance-theme";
const isTheme = (value: unknown): value is Theme => value === "gym" || value === "neon";

/** The look saved on this device. index.html applies it too, before the first paint. */
export function savedTheme(): Theme {
  try {
    const saved = localStorage.getItem(key);
    if (isTheme(saved)) return saved;
  } catch { /* Private browsing may block preferences. */ }
  return "gym";
}

/** Marks the page with the theme and wires the buttons in the settings panel. */
export function createThemePicker(theme: Theme, onChange: (theme: Theme) => void) {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>("#themes [data-theme-id]")];
  function show(next: Theme) {
    document.documentElement.dataset.theme = next;
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.themeId === next));
  }
  for (const button of buttons) button.onclick = () => {
    const next = button.dataset.themeId;
    if (!isTheme(next)) return;
    show(next);
    onChange(next);
    try { localStorage.setItem(key, next); } catch { /* Use for this visit. */ }
  };
  show(theme);
}

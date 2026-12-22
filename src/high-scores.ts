import type { Selection, Song } from "./music";

export function recordKey(player: string, song: Selection | Song, routineKey = "") {
  const id = "id" in song ? `builtin:${song.id}` : song.key;
  return `line-dance-best:v1:${player || "shared"}:${id}` + (routineKey ? `:routine:${routineKey}` : "");
}

type StorageAccess = Pick<Storage, "getItem" | "setItem">;

// Read again at the finish in case another tab has raised the record.
export function createHighScores(storage: StorageAccess | null) {
  const temporary = new Map<string, number>();
  function best(key: string) {
    let saved = 0;
    try {
      const value = Number(storage?.getItem(key));
      if (Number.isSafeInteger(value) && value > 0) saved = value;
    } catch { /* This browser blocks storage. */ }
    return Math.max(saved, temporary.get(key) ?? 0);
  }

  function finish(key: string, { score, seen }: { score: number; seen: number }) {
    if (!seen) return null;
    const previous = best(key);
    if (score > previous) {
      if (storage) {
        try {
          storage.setItem(key, String(score));
          temporary.delete(key);
        } catch { temporary.set(key, score); }
      } else temporary.set(key, score);
    }
    return { previous, best: Math.max(previous, score), temporary: temporary.has(key) };
  }
  return { best, finish };
}

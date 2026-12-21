import assert from "node:assert/strict";
import { test } from "node:test";
import { createHighScores, recordKey } from "../src/high-scores.ts";

function memory() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
}

test("only a completed scored result can raise a best, even after reload", () => {
  const storage = memory();
  const key = recordKey("12", { id: "neon" });
  const scores = createHighScores(storage);
  assert.equal(scores.finish(key, { seen: 0, score: 0 }), null);
  assert.equal(storage.getItem(key), null);
  assert.deepEqual(scores.finish(key, { seen: 3, score: 2600 }), {
    previous: 0, best: 2600, temporary: false,
  });
  for (const score of [2600, 1000, 0]) {
    assert.equal(scores.finish(key, { seen: 3, score }).best, 2600);
  }
  const next = createHighScores(storage);
  assert.equal(next.best(key), 2600);
  assert.deepEqual(next.finish(key, { seen: 5, score: 5100 }), {
    previous: 2600, best: 5100, temporary: false,
  });
  assert.equal(scores.finish(key, { seen: 4, score: 3600 }).best, 5100);
});

test("different players, shared play, songs and media sources are independent", () => {
  const storage = memory();
  const scores = createHighScores(storage);
  const songs = [{ id: "wave" }, { id: "classic" }, { id: "neon" }, { id: "roller" },
    { key: "line-dance-song:wave.mp3:2048" }, { key: "line-dance-song:yt:abcdefghijk" }];
  const keys = ["", "1", "2"].flatMap(player => songs.map(song => recordKey(player, song)));
  keys.forEach((key, i) => {
    assert.equal(scores.best(key), 0);
    scores.finish(key, { seen: 1, score: (i + 1) * 100 });
  });
  keys.forEach((key, i) => assert.equal(scores.best(key), (i + 1) * 100));
});

test("bad data and blocked writes do not interrupt results or lose a higher score", () => {
  const storage = memory();
  const key = "test";
  storage.setItem(key, "bad");
  assert.equal(createHighScores(storage).best(key), 0);
  storage.setItem(key, "600");
  storage.setItem = () => { throw new Error("storage full"); };
  for (const store of [null, storage]) {
    const scores = createHighScores(store);
    assert.equal(scores.finish(key, { seen: 1, score: 1000 }).temporary, true);
    assert.equal(scores.finish(key, { seen: 1, score: 600 }).best, 1000);
  }
});

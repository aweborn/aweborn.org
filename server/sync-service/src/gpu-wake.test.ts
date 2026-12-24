// "A player is here" for Aweborn's own GPU box: one small call to the genai
// service when a player enters a world, at most once a minute, off by default.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setGenaiFetchForTests, wakeGpuForArrival } from "./creations.ts";

test("entering a world wakes the GPU box at most once a minute, and only when switched on", async () => {
  const calls: { url: string; method?: string }[] = [];
  setGenaiFetchForTests(async (url, init) => { calls.push({ url: String(url), method: init?.method }); return new Response("{}"); });
  try {
    const t0 = 10_000_000;
    assert.equal(wakeGpuForArrival(t0, false), false, "off: nothing is sent");
    assert.equal(calls.length, 0);
    assert.equal(wakeGpuForArrival(t0, true), true);
    assert.equal(wakeGpuForArrival(t0 + 5_000, true), false, "a second player a few seconds later sends nothing");
    assert.equal(wakeGpuForArrival(t0 + 59_000, true), false);
    assert.equal(wakeGpuForArrival(t0 + 61_000, true), true, "a minute on: once more");
    assert.equal(calls.length, 2);
    assert.ok(calls.every((c) => c.url.endsWith("/gpu/wake") && c.method === "POST"));
  } finally { setGenaiFetchForTests(null); }
});

test("a genai service that is down never breaks a player's arrival", async () => {
  setGenaiFetchForTests(async () => { throw new Error("down"); });
  try {
    assert.equal(wakeGpuForArrival(99_000_000, true), true);
    await new Promise((r) => setTimeout(r, 10)); // the rejection is swallowed, not thrown
  } finally { setGenaiFetchForTests(null); }
});

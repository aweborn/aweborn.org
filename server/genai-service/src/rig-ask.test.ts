import assert from "node:assert/strict";
import { test } from "node:test";
import { askRig, RIG_SYSTEM, type RigAskDeps } from "./rig-ask.js";
import type { LlmRequest, LlmResult } from "./llm.js";

const says = (content: string, seen: LlmRequest[] = []): RigAskDeps => ({
  configured: () => true,
  chat: async (req) => { seen.push(req); return { content, model: req.model, costUsd: 0, usage: null, latencyMs: 1 } as LlmResult; },
});

test("the text model's one word becomes rig on or off", async () => {
  const seen: LlmRequest[] = [];
  assert.equal(await askRig("an elderly fisherman in a yellow raincoat", says("RIG", seen)), "on");
  assert.equal(await askRig("a stone statue of a fox", says(" still.\n")), "off");
  // It is asked on the verified hosts with zero retention, with the instructions and the prompt and nothing else.
  assert.equal(seen[0].adult, true);
  assert.deepEqual(seen[0].messages, [{ role: "system", content: RIG_SYSTEM }, { role: "user", content: "an elderly fisherman in a yellow raincoat" }]);
});

test("no key, no answer, an error or an unclear answer leaves it to the box's word list", async () => {
  assert.equal(await askRig("a boy", { configured: () => false, chat: async () => { throw new Error("must not be called"); } }), "auto");
  assert.equal(await askRig("a boy", { configured: () => true, chat: async () => { throw new Error("down"); } }), "auto");
  assert.equal(await askRig("a boy", says("")), "auto");
  assert.equal(await askRig("a boy", says("It depends on the pose")), "auto");
  // The time limit's own timer does not keep Node alive, so the pretend call holds a timer of its own until it is cut off.
  const slow: RigAskDeps = { configured: () => true, chat: (_req, signal) => new Promise((_res, rej) => {
    const hold = setInterval(() => {}, 5);
    signal?.addEventListener("abort", () => { clearInterval(hold); rej(new Error("late")); });
  }) };
  assert.equal(await askRig("a boy", slow, 30), "auto");
});

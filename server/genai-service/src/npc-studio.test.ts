import assert from "node:assert/strict";
import { test } from "node:test";
import { VOICES, VOICE_SIZES, VOICE_RATE } from "../../../shared/life.js";
import type { LlmRequest, LlmResult } from "./llm.js";
import {
  BENCH_RATE, BENCH_SIZES, BENCH_VOICES, BenchRefused, cleanBenchPersona, cleanHistory, lineAllowed, personaSystem, replyAs, replySystem, writePersona,
} from "./npc-studio.js";

const answer = (content: string): LlmResult => ({ content, model: "m", costUsd: 0, usage: null, latencyMs: 1 });
const deps = (reply: (req: LlmRequest) => string, sent: LlmRequest[] = []) => ({
  configured: () => true,
  chat: async (req: LlmRequest) => { sent.push(req); return answer(reply(req)); },
});
const PERSONA = { name: "Mossa", epithet: "the Bog Keeper", description: "A stooped keeper of the bog.", personality: ["dry", "patient"], speech: "Slowly.", greeting: "Mind *coughs* the mud.", voiceDesign: "An old woman, low and dry.", voice: "bill", size: "large", look: "A stooped figure in reed cloak." };

test("the bench's voices and sizes are the game's (shared/life.ts)", () => {
  assert.deepEqual(BENCH_VOICES, { ...VOICES });
  assert.deepEqual([...BENCH_SIZES], [...VOICE_SIZES]);
  assert.deepEqual(BENCH_RATE, VOICE_RATE);
});

test("cleanBenchPersona keeps what is valid and falls back on the rest", () => {
  const p = cleanBenchPersona({ ...PERSONA, voice: "nobody", size: "vast", personality: ["a", 3, "b"] })!;
  assert.equal(p.voice, "george");
  assert.equal(p.size, "human");
  assert.deepEqual(p.personality, ["a", "b"]);
  assert.equal(p.greeting, "Mind the mud."); // a voice would read a stage direction out
  assert.equal(p.voiceDesign, "An old woman, low and dry.");
  assert.equal(cleanBenchPersona({ name: "x" }), null);
  assert.equal(cleanBenchPersona("x"), null);
});

test("writePersona: everyone goes to the persona model, 18+ to the verified hosts", async () => {
  const sent: LlmRequest[] = [];
  const d = deps(() => "Here: " + JSON.stringify(PERSONA), sent);
  const p = await writePersona("a bog keeper", false, null, d);
  assert.equal(p.name, "Mossa");
  assert.equal(sent[0].adult, undefined);
  assert.match(sent[0].messages[0].content, /world for everyone/);
  await writePersona("a bog keeper", true, null, d);
  assert.equal(sent[1].adult, true);
  assert.match(sent[1].messages[0].content, /18\+ world/);
  assert.notEqual(sent[0].model, sent[1].model);
});

test("writePersona: a revision carries the persona so far; a refusal is a refusal", async () => {
  const sent: LlmRequest[] = [];
  await writePersona("make her kinder", false, cleanBenchPersona(PERSONA), deps(() => JSON.stringify(PERSONA), sent));
  assert.match(sent[0].messages[1].content, /already exists/);
  assert.match(sent[0].messages[1].content, /Mossa/);
  await assert.rejects(writePersona("x", true, null, deps(() => "REFUSED")), BenchRefused);
  await assert.rejects(writePersona("x", false, null, deps(() => "not json")), /shape/);
  await assert.rejects(writePersona("x", false, null, { ...deps(() => ""), configured: () => false }), /no key/);
});

test("both tiers carry the hard lines", () => {
  for (const adult of [true, false]) {
    assert.match(personaSystem(adult), /under 18/);
    assert.match(personaSystem(adult), /incest, bestiality, necrophilia or without consent/);
    assert.match(replySystem(cleanBenchPersona(PERSONA)!, adult), /under 18/);
  }
  assert.doesNotMatch(personaSystem(false), /erotic/);
});

test("lineAllowed fails closed", async () => {
  assert.equal(await lineAllowed("hello", deps(() => "OK")), true);
  assert.equal(await lineAllowed("hello", deps(() => " ok.\n")), true);
  assert.equal(await lineAllowed("x", deps(() => "BLOCKED")), false);
  assert.equal(await lineAllowed("x", deps(() => "I think it is OK")), false);
  assert.equal(await lineAllowed("x", { configured: () => true, chat: async () => { throw new Error("down"); } }), false);
  assert.equal(await lineAllowed("x", { ...deps(() => "OK"), configured: () => false }), false);
});

test("replyAs sends the talk so far and strips stage directions", async () => {
  const sent: LlmRequest[] = [];
  const say = await replyAs(cleanBenchPersona(PERSONA)!, cleanHistory([{ who: "you", text: "hi" }, { who: "npc", text: "Hm." }, { who: "ghost", text: "boo" }]), "who are you?", false, deps(() => '[slowly] *leans in* The keeper.', sent));
  assert.equal(say, "[slowly] The keeper.");
  assert.deepEqual(sent[0].messages.map((m) => m.role), ["system", "user", "assistant", "user"]);
  await assert.rejects(replyAs(cleanBenchPersona(PERSONA)!, [], "hi", false, deps(() => "  ")), /nothing to say/);
});

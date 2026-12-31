import assert from "node:assert/strict";
import { test } from "node:test";
import type { LlmRequest, LlmResult } from "./llm.js";
import { BENCH_VOICE_PREFIX, designVoice, dropVoice, keepVoice, speakDesigned, voiceAllowed, type VoiceDeps } from "./designed-voice.js";

process.env.ELEVENLABS_API_KEY = "test-key";
interface Call { method: string; path: string; body: Record<string, unknown> | null; key: string | null }
function deps(answer: (c: Call) => Response, calls: Call[] = [], check = "OK"): VoiceDeps {
  return {
    configured: () => true,
    chat: async (_req: LlmRequest): Promise<LlmResult> => ({ content: check, model: "m", costUsd: 0, usage: null, latencyMs: 1 }),
    fetch: (async (url: string, init: RequestInit) => {
      const c: Call = { method: init.method ?? "GET", path: String(url).replace("https://api.elevenlabs.io/v1", ""), body: init.body ? JSON.parse(String(init.body)) : null, key: new Headers(init.headers).get("xi-api-key") };
      calls.push(c);
      return answer(c);
    }) as typeof fetch,
  };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const OURS = "voiceOurs1234", THEIRS = "voiceTheirs123";
const account = (c: Call): Response => {
  if (c.method === "GET" && c.path === `/voices/${OURS}`) return json({ name: BENCH_VOICE_PREFIX + "Mossa" });
  if (c.method === "GET" && c.path === `/voices/${THEIRS}`) return json({ name: "Brand voice" });
  if (c.method === "DELETE") return json({ status: "ok" });
  if (c.path.startsWith("/text-to-speech/")) return c.body?.model_id === "eleven_v4_turbo" ? json({ detail: { message: "model eleven_v4_turbo is not available" } }, 400) : new Response(Buffer.from("mp3"), { headers: { "content-type": "audio/mpeg" } });
  return json({}, 404);
};

test("voiceAllowed fails closed", async () => {
  assert.equal(await voiceAllowed("an old woman", deps(account, [], "OK")), true);
  assert.equal(await voiceAllowed("a little girl", deps(account, [], "BLOCKED")), false);
  assert.equal(await voiceAllowed("x", { ...deps(account), chat: async () => { throw new Error("down"); } }), false);
  assert.equal(await voiceAllowed("x", { ...deps(account), configured: () => false }), false);
});

test("designVoice: a short line lets ElevenLabs write the text; a long one is spoken", async () => {
  const calls: Call[] = [];
  const d = deps(() => json({ previews: [{ audio_base_64: Buffer.from("a").toString("base64"), generated_voice_id: "gen12345678" }, { audio_base_64: 1, generated_voice_id: "bad" }] }), calls);
  const previews = await designVoice("An old woman, low and dry.", "Mind the mud.", d);
  assert.equal(previews.length, 1);
  assert.equal(previews[0].generatedVoiceId, "gen12345678");
  assert.equal(previews[0].mp3.toString(), "a");
  assert.equal(calls[0].key, "test-key");
  assert.equal(calls[0].body?.auto_generate_text, true);
  assert.equal(calls[0].body?.text, undefined);
  const long = "Mind the mud. ".repeat(10);
  await designVoice("An old woman, low and dry.", long, d);
  assert.equal(calls[1].body?.text, long);
  await assert.rejects(designVoice("x", "", deps(() => json({ previews: [] }))), /no preview/);
  await assert.rejects(designVoice("x", "", deps(() => json({ detail: { message: "quota" } }, 401))), /elevenlabs 401 quota/);
});

test("keepVoice names the voice as the bench's", async () => {
  const calls: Call[] = [];
  assert.equal(await keepVoice("gen12345678", "Mossa", "old", deps(() => json({ voice_id: OURS }), calls)), OURS);
  assert.equal(calls[0].body?.voice_name, BENCH_VOICE_PREFIX + "Mossa");
});

test("only a voice the bench made is spoken or deleted", async () => {
  const calls: Call[] = [];
  await assert.rejects(speakDesigned(THEIRS, "hi", deps(account, calls)), /not a voice this page made/);
  await assert.rejects(dropVoice(THEIRS, deps(account, calls)), /not a voice this page made/);
  assert.ok(!calls.some((c) => c.method === "DELETE" || c.path.startsWith("/text-to-speech/")));
});

test("speakDesigned moves to the next model when one is refused, and drop deletes ours", async () => {
  const calls: Call[] = [];
  const buf = await speakDesigned(OURS, "[slowly] hi", deps(account, calls));
  assert.equal(buf.toString(), "mp3");
  assert.deepEqual(calls.filter((c) => c.path.startsWith("/text-to-speech/")).map((c) => c.body?.model_id), ["eleven_v4_turbo", "eleven_v4"]);
  await dropVoice(OURS, deps(account, calls));
  assert.equal(calls.at(-1)?.method, "DELETE");
  // any other failure is not retried on another model
  await assert.rejects(speakDesigned(OURS, "hi", deps((c) => (c.method === "GET" ? account(c) : json({ detail: "quota exceeded" }, 401)))), /401/);
});

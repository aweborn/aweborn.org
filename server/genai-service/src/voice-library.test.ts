import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { voiceSentence, voiceSpecKey, cleanVoiceSpec, VOICE_SPEC } from "../../../shared/voice-spec.js";
import { forgetLines, forgetLinesLater, forgetLinesReport, type VoiceDeps } from "./designed-voice.js";
import { LIBRARY_VOICE_PREFIX, initVoiceLibrary, isMadeVoiceAsk, speakMade, sweepVoiceLibrary, voiceFor } from "./voice-library.js";

process.env.ELEVENLABS_API_KEY = "test-key";
interface Call { method: string; path: string; body: Record<string, unknown> | null }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A stand-in ElevenLabs account: voices, and a history of spoken lines. */
function account() {
  const calls: Call[] = [];
  const voices = new Map<string, string>();
  const history: { history_item_id: string; voice_id: string }[] = [{ history_item_id: "someoneElse1", voice_id: "notOurVoice1" }];
  let n = 0;
  const deps: VoiceDeps = {
    configured: () => true,
    chat: async () => ({ content: "OK", model: "m", costUsd: 0, usage: null, latencyMs: 1 }),
    fetch: (async (url: string, init: RequestInit) => {
      const c: Call = { method: init.method ?? "GET", path: String(url).replace("https://api.elevenlabs.io/v1", ""), body: init.body ? JSON.parse(String(init.body)) : null };
      calls.push(c);
      if (c.path.startsWith("/text-to-voice/design")) return json({ previews: [{ audio_base_64: "YQ==", generated_voice_id: `gen${++n}0000000` }] });
      if (c.method === "POST" && c.path === "/text-to-voice") { const id = `voice${n}000000`; voices.set(id, String(c.body?.voice_name)); return json({ voice_id: id }); }
      if (c.method === "DELETE" && c.path.startsWith("/voices/")) { voices.delete(c.path.slice(8)); return json({ status: "ok" }); }
      if (c.path.startsWith("/text-to-speech/")) {
        const id = c.path.slice(16).split("?")[0];
        if (!voices.has(id)) return json({ detail: { status: "voice_not_found", message: "voice not found" } }, 404);
        history.push({ history_item_id: `hist${history.length}00000`, voice_id: id });
        return new Response(Buffer.from(`mp3:${id}`), { headers: { "content-type": "audio/mpeg" } });
      }
      if (c.method === "GET" && c.path.startsWith("/history?")) return json({ history }); // a filter that does not filter: ours must
      if (c.method === "DELETE" && c.path.startsWith("/history/")) { const i = history.findIndex((h) => h.history_item_id === c.path.slice(9)); if (i >= 0) history.splice(i, 1); return json({ status: "ok" }); }
      return json({}, 404);
    }) as typeof fetch,
  };
  return { deps, calls, voices, history };
}
const db = () => { const d = new DatabaseSync(":memory:"); initVoiceLibrary(d); return d; };
const ask = (over: Record<string, unknown> = {}) => {
  const spec = cleanVoiceSpec({ kind: "human", age: "elderly", gender: "man", pitch: "low", pace: "slow", texture: ["gravelly"], accent: "rural English", manner: ["weary"], ...over })!;
  return { key: voiceSpecKey(spec), sentence: voiceSentence(spec) };
};

test("every form the game can write is an ask the library takes; free text is not", () => {
  for (const kind of VOICE_SPEC.kind) for (const age of VOICE_SPEC.age) for (const accent of VOICE_SPEC.accent) {
    assert.ok(isMadeVoiceAsk(ask({ kind, age, accent, gender: "neither", texture: ["metallic", "thin"], manner: ["grand", "menacing"] })), `${kind} ${age} ${accent}`);
  }
  assert.ok(!isMadeVoiceAsk({ key: ask().key, sentence: "Call me on 555-0100, I am 9 years old and live at 4 Elm St. ".repeat(2) }));
  assert.ok(!isMadeVoiceAsk({ key: "x", sentence: ask().sentence }));
  assert.ok(!isMadeVoiceAsk(null));
});

test("the same form is one shared voice, made once, under a name of ours", async () => {
  const a = account(), d = db();
  const [one, two] = await Promise.all([voiceFor(d, ask(), a.deps), voiceFor(d, ask(), a.deps)]);
  assert.equal(one, two);
  assert.equal(await voiceFor(d, ask(), a.deps), one);
  assert.equal(a.calls.filter((c) => c.path.startsWith("/text-to-voice/design")).length, 1);
  assert.ok([...a.voices.values()][0].startsWith(LIBRARY_VOICE_PREFIX));
  const design = a.calls.find((c) => c.path.startsWith("/text-to-voice/design"))!;
  assert.equal(design.body?.voice_description, ask().sentence);
  assert.equal(design.body?.auto_generate_text, true); // no text of anyone's is sent to be spoken as a sample
  assert.notEqual(await voiceFor(d, ask({ pitch: "high" }), a.deps), one);
});

test("past the cap the voice unused longest leaves the account and is made again when asked for", async () => {
  const a = account(), d = db();
  const first = await voiceFor(d, ask(), a.deps, 2);
  await voiceFor(d, ask({ pitch: "high" }), a.deps, 2);
  d.prepare("UPDATE made_voices SET last_used = 1 WHERE voice_id = ?").run(first);
  await voiceFor(d, ask({ pitch: "middle" }), a.deps, 2);
  assert.equal(a.voices.size, 2);
  assert.ok(!a.voices.has(first));
  assert.notEqual(await voiceFor(d, ask(), a.deps, 2), first);
  assert.equal(a.voices.size, 2);
});

test("a line is spoken in the created voice and then deleted from the history, and only ours", async () => {
  const a = account(), d = db();
  const out = await speakMade(d, ask(), "Mind the mud.", a.deps);
  assert.match(out.buf.toString(), /^mp3:voice/);
  assert.equal(await out.forgotten, 1);
  assert.deepEqual(a.history, [{ history_item_id: "someoneElse1", voice_id: "notOurVoice1" }]);
  assert.equal((d.prepare("SELECT uses FROM made_voices").get() as { uses: number }).uses, 1);
  assert.equal(await forgetLines("voice1000000", { ...a.deps, fetch: (async () => { throw new Error("down"); }) as typeof fetch }), 0);
});

test("a voice deleted at ElevenLabs is forgotten here, so the next line remakes it", async () => {
  const a = account(), d = db();
  const id = await voiceFor(d, ask(), a.deps);
  a.voices.delete(id);
  await assert.rejects(speakMade(d, ask(), "hi", a.deps), /404/);
  const out = await speakMade(d, ask(), "hi", a.deps);
  assert.match(out.buf.toString(), /^mp3:voice/);
});

test("a line that reaches the history late is deleted by a later pass, and a skipped entry is counted", async () => {
  const a = account(), d = db();
  const out = await speakMade(d, ask(), "Mind the mud.", a.deps);
  await out.forgotten;
  const voiceId = (d.prepare("SELECT voice_id FROM made_voices").get() as { voice_id: string }).voice_id;
  a.history.push({ history_item_id: "lateLine0001", voice_id: voiceId });
  forgetLinesLater(voiceId, a.deps, [1]);
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(a.history, [{ history_item_id: "someoneElse1", voice_id: "notOurVoice1" }]);
  const r = await forgetLinesReport("notOurVoice0", a.deps);
  assert.equal(r.gone, 0);
  assert.equal(r.otherVoice, 1);
  // Filed as a dialogue: no voice_id of its own, our voice inside. A dialogue in someone else's voice stays.
  const h = a.history as unknown[];
  h.push({ history_item_id: "dialogueOurs", voice_id: null, text: "x", dialogue: [{ voice_id: voiceId, text: "x" }] });
  h.push({ history_item_id: "dialogueElse", voice_id: null, text: voiceId, dialogue: [{ voice_id: "notOurVoice1" }] });
  assert.equal((await forgetLinesReport(voiceId, a.deps)).gone, 1);
  assert.equal(a.history.length, 2);
});

test("the sweep deletes a kept voice's lines that are still in the history, and nobody else's", async () => {
  const a = account(), d = db();
  await (await speakMade(d, ask(), "Mind the mud.", a.deps)).forgotten;
  const voiceId = (d.prepare("SELECT voice_id FROM made_voices").get() as { voice_id: string }).voice_id;
  a.history.push({ history_item_id: "lateLine0002", voice_id: voiceId });
  assert.equal(await sweepVoiceLibrary(d, a.deps), 1);
  assert.deepEqual(a.history, [{ history_item_id: "someoneElse1", voice_id: "notOurVoice1" }]);
});

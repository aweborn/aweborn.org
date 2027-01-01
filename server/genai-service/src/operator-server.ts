/**
 * The operator's page for Aweborn's own GPU box (2026-12-29, Alex: "just
 * something that I can use from here without you").
 *
 * One small page: type a prompt, pick a model, get the picture; or pick "3D model"
 * and get an animated GLB in a viewer that plays its idle clip, with a link to
 * save it (2026-12-30; the box's model3d recipe, which the box refuses unless it
 * was given MODEL3D_DIR). The NPC tab (2026-12-30, the first draft of the NPC
 * creator studio; npc-studio.ts) writes a persona from a description, speaks
 * lines in a voice created from a written description (designed-voice.ts; a
 * ready-made voice stands in until one is created), talks back in character, and sends the character's
 * look to the picture or 3D recipe. It wakes the
 * box if it is asleep (gpu.ts), so the first picture after a quiet spell
 * takes a few minutes. It is for trying models, not for players:
 *
 *  - PRIVATE. It listens on a hostPort the Lightsail firewall does not open,
 *    so only the Tailnet reaches it, and only the devices the Tailnet policy
 *    lets through to tag:server on this port. It has no route in Caddy and
 *    must never get one (as for the insights service).
 *  - Nothing is kept. A picture, model or spoken line lives in memory for ten
 *    minutes and is never written to disk, to the library or to a bucket. No
 *    prompt, persona or line is logged. (The page keeps the persona being
 *    worked on in the browser's own storage, on Alex's device, until Start over.)
 *  - The month's cap and the box's own limits apply as for any other job.
 *
 *   PORT               default 1241
 *   OPENROUTER_API_KEY   for "Tighten" (below) and the NPC tab's persona, voice and replies. Unset: they say so.
 *   ELEVENLABS_API_KEY   for voices created from words (designed-voice.ts). Unset: only the ready-made voices.
 *   PERSONA_MODEL, MIND_MODEL, VOICE_MODEL   as in the game (npc-studio.ts, media.ts)
 *   REWRITE_MODEL        default deepseek/deepseek-v4.1-flash (the 18+ text model)
 *   OPERATOR_RECIPES   what the page offers (default "z-image-turbo,chroma1-hd,model3d")
 *   GPU_*              as for the genai service (gpu.ts)
 */
import { randomUUID } from "node:crypto";
import express from "express";
import { gpuConfigured, runOnBox, wake } from "./gpu.js";
import { chat, llmConfigured } from "./llm.js";
import { askRig } from "./rig-ask.js";
import { openrouterSpeech } from "./media.js";
import {
  BENCH_DELIVERY, BENCH_RATE, BENCH_SIZES, BENCH_VOICES, BenchRefused, LINE_MAX, WORDS_MAX,
  cleanBenchPersona, cleanHistory, lineAllowed, replyAs, writePersona, type BenchSize,
} from "./npc-studio.js";
import { VOICE_WORDS_MAX, designConfigured, designVoice, dropVoice, forgetLinesLater, forgetLinesReport, isVoiceRef, keepVoice, speakDesigned, voiceAllowed } from "./designed-voice.js";
import { MEDIA_USD } from "./media.js";

/**
 * "Tighten" (Alex, 2026-12-29: "a prompt rewriter", "make sure [it] can handle 18 plus").
 * Z-Image-Turbo drops objects and mood from a scene told as a story. This turns the
 * scene into the kind of prompt it follows, and puts the result back in the box so
 * Alex sees and can edit what will be sent. It goes to the 18+ text model on the
 * verified hosts (llm.ts: zero retention, no fallback), so adult scenes are handled
 * and nothing is kept. The hard lines are in the instructions; nothing is logged.
 */
const REWRITE_MODEL = process.env.REWRITE_MODEL ?? "deepseek/deepseek-v4.1-flash";
export const REWRITE_SYSTEM = `You rewrite a scene description into one prompt for a text-to-image model that loses detail in long or story-like text.
Rules:
- Keep every object, figure, action and place the writer named. Add none. Do not soften or remove adult content between adults.
- First sentence: the subject and the most important objects, with their positions.
- Then the setting, then the mood said visually: lighting, colour, weather, time of day, camera distance and angle, art style if one was given.
- Concrete nouns and adjectives. No story, no dialogue, no "we see". 120 words at most. One paragraph.
- Hard lines: if the scene has anyone under 18, or anyone described as young-looking, childlike or a student, in a nude, sexual or suggestive way, or a real named person in such a way, answer exactly REFUSED.
Answer with the prompt only.`;

const PORT = parseInt(process.env.PORT ?? "1241", 10);
const HOST = process.env.HOST ?? "0.0.0.0";
const RECIPES = (process.env.OPERATOR_RECIPES ?? "z-image-turbo,chroma1-hd,model3d").split(",").map((s) => s.trim()).filter((s) => /^[a-z0-9][a-z0-9-]{0,63}$/.test(s));
/** The recipe whose result is a 3D model, not a picture. */
const MODEL3D = "model3d";
const MODEL3D_MAX_PROMPT = 600; // the recipe's own limit (gpu-worker recipes/model3d.json)
const KEEP_MS = 10 * 60_000;
const MAX_HELD = 24; // pictures, models and spoken lines together (a line is some tens of kB)

interface Made { status: "working" | "done" | "failed"; step: string; error?: string; png?: Buffer; glb?: Buffer; mp3?: Buffer; detail?: Record<string, unknown>; costUsd?: number; seconds?: number; at: number }
const made = new Map<string, Made>();
function sweep(): void {
  for (const [id, m] of made) if (m.status !== "working" && Date.now() - m.at > KEEP_MS) made.delete(id);
  const finished = [...made].filter(([, m]) => m.status !== "working").sort((a, b) => a[1].at - b[1].at);
  while (finished.length > MAX_HELD) made.delete(finished.shift()![0]);
}
setInterval(sweep, 60_000).unref();

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "16kb" }));
// Belt and braces: anything that came through a proxy came from the internet. Refuse it.
app.use((req, res, next) => {
  if (req.headers["x-forwarded-for"] || req.headers["x-forwarded-host"]) return void res.status(404).end();
  res.setHeader("Cache-Control", "no-store");
  next();
});

app.get("/health", (_req, res) => void res.json({ status: "ok", service: "gpu-operator", configured: gpuConfigured(), recipes: RECIPES }));

app.post("/make", (req, res) => {
  if (!gpuConfigured()) return void res.status(503).json({ error: "no GPU box is configured" });
  const { prompt, recipe } = (req.body ?? {}) as { prompt?: unknown; recipe?: unknown };
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 2000) return void res.status(400).json({ error: "a prompt of 1 to 2000 characters is required" });
  if (typeof recipe !== "string" || !RECIPES.includes(recipe)) return void res.status(400).json({ error: "unknown model" });
  const is3d = recipe === MODEL3D;
  if (is3d && prompt.length > MODEL3D_MAX_PROMPT) return void res.status(400).json({ error: `a 3D prompt is ${MODEL3D_MAX_PROMPT} characters at most` });
  if ([...made.values()].some((m) => m.status === "working")) return void res.status(429).json({ error: "one at a time: the last picture is still being made" });
  const id = `op-${randomUUID()}`;
  const m: Made = { status: "working", step: "waking the box", at: Date.now() };
  made.set(id, m);
  void (async () => {
    try {
      // A 3D model: ask whether it has a body to rig (rig-ask.ts); "auto" leaves it to the box's word list.
      const inputs = is3d ? { prompt, rig: await askRig(prompt) } : { prompt };
      const out = await runOnBox(id, recipe, inputs, (p) => { m.step = p < 15 ? "waking the box" : p < 50 ? "waiting for the card" : is3d ? "drawing, shaping, rigging and animating (a few minutes)" : "drawing"; }, 15 * 60_000);
      if (is3d) { m.glb = out.bytes; m.detail = out.detail; m.costUsd = out.costUsd; } else m.png = out.bytes;
      m.seconds = out.seconds; m.status = "done"; m.step = "done";
    } catch (err) {
      m.error = err instanceof Error ? err.message : "failed"; m.status = "failed"; m.step = "failed";
    }
    m.at = Date.now();
    sweep();
    console.log(`[operator] ${id}: ${m.status} recipe=${recipe}${m.seconds !== undefined ? ` seconds=${m.seconds}` : ""}`); // never the prompt
  })();
  res.status(202).json({ id });
});

app.get("/made/:id", (req, res) => {
  const m = made.get(req.params.id);
  if (!m) return void res.status(404).json({ error: "gone (pictures are kept for ten minutes)" });
  res.json({ status: m.status, step: m.step, error: m.error, seconds: m.seconds, waitedSeconds: Math.round((Date.now() - m.at) / 1000), kind: m.glb ? "model" : "picture", detail: m.detail, costUsd: m.costUsd });
});

app.get("/made/:id/picture.png", (req, res) => {
  const m = made.get(req.params.id);
  if (!m?.png) return void res.status(404).end();
  res.setHeader("Content-Type", "image/png");
  res.end(m.png);
});

app.get("/made/:id/model.glb", (req, res) => {
  const m = made.get(req.params.id);
  if (!m?.glb) return void res.status(404).end();
  res.setHeader("Content-Type", "model/gltf-binary");
  if (req.query.save !== undefined) res.setHeader("Content-Disposition", 'attachment; filename="aweborn-model.glb"');
  res.end(m.glb);
});

// ── The NPC bench (npc-studio.ts) ────────────────────────────────────

const fail = (res: express.Response, err: unknown): void =>
  void res.status(err instanceof BenchRefused ? 422 : 502).json({ error: err instanceof Error ? err.message.slice(0, 160) : "failed" });

/** Check the line, speak it, hold the sound for ten minutes. Never logs the line. */
function hold(mp3: Buffer, costUsd?: number): string {
  const id = `op-${randomUUID()}`;
  made.set(id, { status: "done", step: "done", mp3, costUsd, at: Date.now() });
  sweep();
  return id;
}
/** `voiceId` is a voice created on this page; without one the ready-made `voice` speaks. */
async function speak(text: string, voice: string, size: BenchSize, voiceId?: string): Promise<{ id: string; costUsd: number; forgot?: Awaited<ReturnType<typeof forgetLinesReport>> }> {
  if (!(await lineAllowed(text))) throw new BenchRefused("that line will not be spoken (it crosses a hard line, or the check did not answer)");
  const said = BENCH_DELIVERY[size] + text;
  // A created voice is billed in ElevenLabs credits; the figure is the same list price per character, as an estimate
  const out = voiceId
    ? { buf: await speakDesigned(voiceId, said), costUsd: Math.round(MEDIA_USD.voicePerChar * said.length * 1e6) / 1e6 }
    : await openrouterSpeech(said, voice, () => {});
  const id = hold(out.buf, out.costUsd);
  // As in the game: the line leaves our ElevenLabs history once it is spoken
  const forgot = voiceId ? await forgetLinesReport(voiceId) : undefined;
  if (voiceId) forgetLinesLater(voiceId);
  console.log(`[operator] ${id}: spoken voice=${voiceId ? "created" : voice} chars=${text.length}${forgot !== undefined ? ` history entries deleted=${forgot.gone} of ${forgot.ours}${forgot.error ? ` (${forgot.error})` : ""}` : ""}`); // never the line
  return { id, costUsd: out.costUsd, ...(forgot !== undefined ? { forgot } : {}) };
}
const voiceOf = (v: unknown): string => (typeof v === "string" && Object.hasOwn(BENCH_VOICES, v) ? v : "george");
const sizeOf = (v: unknown): BenchSize => ((BENCH_SIZES as readonly string[]).includes(v as string) ? (v as BenchSize) : "human");

app.post("/npc/persona", (req, res) => {
  const { words, adult, existing } = (req.body ?? {}) as { words?: unknown; adult?: unknown; existing?: unknown };
  if (typeof words !== "string" || !words.trim() || words.length > WORDS_MAX) return void res.status(400).json({ error: `a description of 1 to ${WORDS_MAX} characters is required` });
  void writePersona(words.trim(), adult === true, cleanBenchPersona(existing)).then((persona) => res.json({ persona })).catch((err) => fail(res, err));
});

app.post("/npc/speak", (req, res) => {
  const { text, voice, size, voiceId } = (req.body ?? {}) as { text?: unknown; voice?: unknown; size?: unknown; voiceId?: unknown };
  if (typeof text !== "string" || !text.trim() || text.length > LINE_MAX) return void res.status(400).json({ error: `a line of 1 to ${LINE_MAX} characters is required` });
  void speak(text.trim(), voiceOf(voice), sizeOf(size), isVoiceRef(voiceId) ? voiceId : undefined).then((out) => res.json(out)).catch((err) => fail(res, err));
});

app.post("/npc/say", (req, res) => {
  const { persona, history, text, adult, spoken, voiceId } = (req.body ?? {}) as { persona?: unknown; history?: unknown; text?: unknown; adult?: unknown; spoken?: unknown; voiceId?: unknown };
  const p = cleanBenchPersona(persona);
  if (!p) return void res.status(400).json({ error: "write a persona first" });
  if (typeof text !== "string" || !text.trim() || text.length > LINE_MAX) return void res.status(400).json({ error: `say something of 1 to ${LINE_MAX} characters` });
  void (async () => {
    const say = await replyAs(p, cleanHistory(history), text.trim(), adult === true);
    if (spoken === false) return void res.json({ say });
    // The words still come back when the voice does not
    const voiced = await speak(say, p.voice, p.size, isVoiceRef(voiceId) ? voiceId : undefined).catch((err: unknown) => ({ voiceError: err instanceof Error ? err.message.slice(0, 160) : "no voice" }));
    res.json({ say, ...voiced });
  })().catch((err) => fail(res, err));
});

// A voice from words: previews to listen to, then one is kept (designed-voice.ts)
app.post("/npc/voice/design", (req, res) => {
  const { description, line } = (req.body ?? {}) as { description?: unknown; line?: unknown };
  if (typeof description !== "string" || description.trim().length < 20 || description.length > VOICE_WORDS_MAX) return void res.status(400).json({ error: `describe the voice in 20 to ${VOICE_WORDS_MAX} characters` });
  if (!designConfigured()) return void res.status(503).json({ error: "this server has no ElevenLabs key, so only the ready-made voices work" });
  void (async () => {
    if (!(await voiceAllowed(description))) throw new BenchRefused("that voice will not be made (a created voice is an adult's and nobody real's, or the check did not answer)");
    const previews = await designVoice(description.trim(), typeof line === "string" ? line.trim() : "");
    console.log(`[operator] voice designed: ${previews.length} previews`); // never the description
    res.json({ previews: previews.map((p) => ({ id: hold(p.mp3), generatedVoiceId: p.generatedVoiceId })) });
  })().catch((err) => fail(res, err));
});

app.post("/npc/voice/keep", (req, res) => {
  const { generatedVoiceId, name, description, replaces } = (req.body ?? {}) as { generatedVoiceId?: unknown; name?: unknown; description?: unknown; replaces?: unknown };
  if (!isVoiceRef(generatedVoiceId) || typeof description !== "string" || !description.trim()) return void res.status(400).json({ error: "create a voice first" });
  if (!designConfigured()) return void res.status(503).json({ error: "this server has no ElevenLabs key" });
  void (async () => {
    const voiceId = await keepVoice(generatedVoiceId, typeof name === "string" && name.trim() ? name.trim().slice(0, 40) : "unnamed", description.trim().slice(0, VOICE_WORDS_MAX));
    // The voice it replaces leaves the account, so slots are not used up; a failure here only leaves a stray "aweborn-bench" voice
    if (isVoiceRef(replaces) && replaces !== voiceId) await dropVoice(replaces).catch(() => {});
    console.log("[operator] voice kept");
    res.json({ voiceId });
  })().catch((err) => fail(res, err));
});

app.post("/npc/voice/drop", (req, res) => {
  const { voiceId } = (req.body ?? {}) as { voiceId?: unknown };
  if (!isVoiceRef(voiceId)) return void res.status(400).json({ error: "no voice to drop" });
  void dropVoice(voiceId).then((forgot) => res.json({ dropped: true, forgot })).catch((err) => fail(res, err));
});

app.get("/made/:id/voice.mp3", (req, res) => {
  const m = made.get(req.params.id);
  if (!m?.mp3) return void res.status(404).end();
  res.setHeader("Content-Type", "audio/mpeg");
  if (req.query.save !== undefined) res.setHeader("Content-Disposition", 'attachment; filename="aweborn-line.mp3"');
  res.end(m.mp3);
});

app.post("/rewrite", (req, res) => {
  const { prompt } = (req.body ?? {}) as { prompt?: unknown };
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 2000) return void res.status(400).json({ error: "a prompt of 1 to 2000 characters is required" });
  if (!llmConfigured()) return void res.status(503).json({ error: "the rewriter has no key on this server" });
  void chat({ model: REWRITE_MODEL, adult: true, noReasoning: true, maxTokens: 400, temperature: 0.4, messages: [{ role: "system", content: REWRITE_SYSTEM }, { role: "user", content: prompt }] }, AbortSignal.timeout(45_000))
    .then((out) => {
      const text = out.content.trim().replace(/^"|"$/g, "");
      if (!text || /^REFUSED\b/.test(text)) return void res.status(422).json({ error: "the rewriter will not write that one" });
      res.json({ prompt: text.slice(0, 2000) });
    })
    .catch((err) => void res.status(502).json({ error: err instanceof Error ? err.message.slice(0, 120) : "the rewriter did not answer" }));
});

app.post("/wake", (_req, res) => { void wake().then((state) => res.json({ state })); });

app.get("/", (_req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(PAGE
    .replace("__RECIPES__", RECIPES.map((r) => `<option value="${r}">${r === MODEL3D ? "3D model (animated)" : r}</option>`).join(""))
    .replace("__VOICES__", Object.entries(BENCH_VOICES).map(([id, d]) => `<option value="${id}">${id}: ${d}</option>`).join(""))
    .replace("__SIZES__", BENCH_SIZES.map((s) => `<option value="${s}">${s}</option>`).join(""))
    .replace("__RATES__", JSON.stringify(BENCH_RATE))
    .replace("__MODEL3D__", RECIPES.includes(MODEL3D) ? MODEL3D : ""));
});

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex"><title>Aweborn GPU box</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 16px/1.45 system-ui, sans-serif; background: #0d0f14; color: #e8eaf0;
    padding: max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom));
    min-height: 100svh; display: flex; flex-direction: column; } /* the padding is inside the screen's height, so the last button is not cut off */
  main { width: min(640px, 100%); margin: 0 auto; display: flex; flex-direction: column; gap: 12px; flex: 1; }
  section { display: flex; flex-direction: column; gap: 12px; flex: 1; } section[hidden] { display: none; }
  h1 { font-size: 18px; margin: 0; } p { margin: 0; color: #9aa3b5; font-size: 14px; }
  .out { flex: 1; display: flex; flex-direction: column; gap: 8px; }
  .out img { width: 100%; height: auto; border-radius: 12px; background: #161a22; }
  .out model-viewer { width: 100%; height: min(70svh, 100vw - 32px); border-radius: 12px; background: #161a22; }
  .made { display: flex; flex-direction: column; gap: 6px; }
  .made a, .take a { display: inline-flex; align-items: center; min-height: 44px; }
  .made small, .take small { color: #9aa3b5; font-size: 14px; overflow-wrap: anywhere; }
  .status { min-height: 22px; font-size: 14px; color: #c9d1e0; }
  textarea, select, input[type=text], button { font: inherit; font-size: 16px; border-radius: 12px; border: 1px solid #2a3040; background: #161a22; color: inherit; padding: 12px; width: 100%; }
  textarea { min-height: 96px; resize: vertical; } textarea.short { min-height: 60px; }
  .row { display: flex; gap: 8px; align-items: stretch; } .row select, .row input[type=text] { flex: 1; min-width: 0; }
  button.quiet { background: #161a22; border-color: #2a3040; color: #c9d1e0; font-weight: 500; }
  button { min-height: 48px; background: #6d5df6; border-color: #6d5df6; color: #fff; font-weight: 600; }
  .row button { flex: 1; } /* only inside a row: as a child of the page's column, flex made Tighten grow to fill the screen */
  button:disabled { opacity: .5; }
  a { color: #a99bff; }
  .tabs { display: flex; gap: 8px; } .tabs button { flex: 1; }
  .tabs button[aria-selected=false] { background: #161a22; border-color: #2a3040; color: #c9d1e0; font-weight: 500; }
  details { border: 1px solid #2a3040; border-radius: 12px; padding: 0 12px; }
  details[open] { padding-bottom: 12px; }
  summary { min-height: 48px; display: flex; align-items: center; font-weight: 600; cursor: pointer; }
  details > div { display: flex; flex-direction: column; gap: 8px; }
  label { font-size: 14px; color: #9aa3b5; display: flex; flex-direction: column; gap: 4px; }
  label.check { flex-direction: row; align-items: center; gap: 8px; min-height: 48px; padding: 0 12px; border: 1px solid #2a3040; border-radius: 12px; color: #e8eaf0; font-size: 16px; flex: 0 0 auto; }
  label.check input { width: 22px; height: 22px; }
  .take { display: flex; flex-direction: column; gap: 4px; padding-top: 8px; border-top: 1px solid #2a3040; }
  audio { width: 100%; min-height: 44px; }
  #talk-log { display: flex; flex-direction: column; gap: 8px; }
  #talk-log div { font-size: 16px; overflow-wrap: anywhere; } #talk-log .you { color: #9aa3b5; }
</style></head><body><main>
  <h1>Aweborn GPU box</h1>
  <div class="tabs" role="tablist">
    <button id="tab-make" role="tab" aria-selected="true">Make</button>
    <button id="tab-npc" role="tab" aria-selected="false">NPC</button>
  </div>
  <section id="pane-make">
    <p>Private, Tailnet only. Nothing is saved: a picture or model is gone after ten minutes, so keep the ones you want. The first after a quiet spell takes a few minutes while the box wakes. A 3D model takes a few minutes and always comes with an idle animation.</p>
    <div id="out" class="out"><div id="status" class="status"></div></div>
    <textarea id="prompt" placeholder="What should it draw?" maxlength="2000"></textarea>
    <div class="row"><select id="recipe" aria-label="Model">__RECIPES__</select><button id="go">Make</button></div>
    <button id="tighten" class="quiet">Tighten my scene into a prompt</button>
  </section>
  <section id="pane-npc" hidden>
    <p>A first draft of the NPC studio: describe a character, get a persona, create its voice from words, talk with it, give it a body. Nothing is saved on the server; sounds are gone after ten minutes. The persona you are working on stays in this browser, and its created voice in the ElevenLabs account, until you start over.</p>
    <details id="d-persona" hidden open><summary>Persona</summary><div>
      <div class="row"><input type="text" id="p-name" aria-label="Name" maxlength="40" placeholder="Name"><input type="text" id="p-epithet" aria-label="Epithet" maxlength="60" placeholder="the …"></div>
      <label>What it is, how it looks, its story<textarea id="p-description" maxlength="500"></textarea></label>
      <label>Traits, separated by commas<input type="text" id="p-personality" maxlength="200"></label>
      <label>How it talks<input type="text" id="p-speech" maxlength="200"></label>
      <label>Greeting<textarea id="p-greeting" class="short" maxlength="200"></textarea></label>
      <button id="copy" class="quiet">Copy the persona as JSON</button>
    </div></details>
    <details id="d-voice" hidden open><summary>Voice</summary><div>
      <label>The voice, in words<textarea id="p-voiceDesign" class="short" maxlength="500" placeholder="An old woman with a low, dry, unhurried voice and a faint northern accent"></textarea></label>
      <button id="design">Create the voice</button>
      <div id="previews"></div>
      <small id="using" class="status"></small>
      <textarea id="line" class="short" maxlength="600" placeholder="A line to hear. An acting cue in [brackets] works: [whispers] Follow me."></textarea>
      <div class="row"><select id="p-size" aria-label="Size" style="flex:0 0 110px">__SIZES__</select><button id="speak">Speak the line</button></div>
      <div id="takes"></div>
      <details><summary>Ready-made voice (until one is created)</summary><div>
        <select id="p-voice" aria-label="Ready-made voice">__VOICES__</select>
        <button id="drop" class="quiet" hidden>Go back to the ready-made voice</button>
      </div></details>
    </div></details>
    <details id="d-talk" hidden><summary>Talk with it</summary><div>
      <div id="talk-log"></div>
      <div class="row"><input type="text" id="said" maxlength="600" placeholder="Say something" enterkeyhint="send"><button id="say" style="flex:0 0 96px">Say</button></div>
    </div></details>
    <details id="d-body" hidden><summary>Body</summary><div>
      <label>What the picture or model is made from<textarea id="p-look" class="short" maxlength="500"></textarea></label>
      <div class="row"><button id="npc-picture" class="quiet">Picture</button><button id="npc-model" class="quiet">3D body (minutes)</button></div>
      <div id="npc-out" class="out"></div>
    </div></details>
    <div id="npc-status" class="status"></div>
    <textarea id="words" maxlength="2000" placeholder="Who is this character?"></textarea>
    <div class="row"><label class="check"><input type="checkbox" id="adult">18+</label><button id="write">Write the persona</button></div>
    <button id="reset" class="quiet" hidden>Start over</button>
  </section>
</main><script>
  const $ = (id) => document.getElementById(id);
  const status = (t) => { $("status").textContent = t; };
  const post = async (path, body) => {
    const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || "refused");
    return out;
  };
  $("recipe").value = localStorage.getItem("recipe") || $("recipe").value;
  function tab(name) {
    for (const t of ["make", "npc"]) { $("pane-" + t).hidden = t !== name; $("tab-" + t).setAttribute("aria-selected", String(t === name)); }
    localStorage.setItem("tab", name);
  }
  $("tab-make").addEventListener("click", () => tab("make"));
  $("tab-npc").addEventListener("click", () => tab("npc"));
  // The 3D viewer is Google's <model-viewer> (Apache-2.0), from Google's own CDN, loaded only when a model is shown.
  let viewer;
  const loadViewer = () => viewer ||= import("https://ajax.googleapis.com/ajax/libs/model-viewer/4.1.0/model-viewer.min.js");
  function showModel(id, prompt, s, out) {
    const box = document.createElement("div");
    box.className = "made";
    const mv = document.createElement("model-viewer");
    mv.setAttribute("src", "made/" + id + "/model.glb");
    mv.setAttribute("alt", prompt);
    for (const a of ["autoplay", "camera-controls", "touch-action"]) mv.setAttribute(a, a === "touch-action" ? "pan-y" : "");
    mv.setAttribute("animation-name", "idle");
    mv.setAttribute("shadow-intensity", "0.6");
    mv.setAttribute("exposure", "1.1");
    const link = document.createElement("a");
    link.href = "made/" + id + "/model.glb?save";
    link.textContent = "Download the GLB";
    const d = s.detail || {}, idle = d.idle || {};
    const note = document.createElement("small");
    note.textContent = "Idle: " + (idle.tier === "rigged" ? "skeletal, " + idle.joints + " bones" : (idle.clips || []).join(" + ") + " (ambient)")
      + (d.rig && d.rig !== "ok" && d.rig !== "not tried" ? ". Rig " + d.rig : "")
      + ". Seconds: " + Object.entries(d.stages || {}).map(([k, v]) => k + " " + v).join(", ")
      + (s.costUsd !== undefined ? ". Card time about $" + s.costUsd.toFixed(3) : "") + ".";
    box.append(mv);
    // Models made since the talk clip carry a second clip, "talk": the body speaking, no lip sync.
    if (d.talk) {
      const t = document.createElement("button");
      t.type = "button"; t.className = "quiet talk"; t.textContent = "Talk"; t.setAttribute("aria-pressed", "false");
      t.addEventListener("click", () => { const on = t.getAttribute("aria-pressed") !== "true"; t.setAttribute("aria-pressed", String(on)); t.textContent = on ? "Stop talking" : "Talk"; bodyTalk(mv, on); });
      box.append(t);
    }
    box.append(link, note);
    out.prepend(box);
    loadViewer().catch(() => { note.textContent += " The viewer could not be loaded; the download still works."; });
  }
  // How loud a made-up voice is at time t (seconds), 0 to 1: syllables about four a second, a breath between phrases.
  // The game will put the real voice's loudness here.
  function loudness(t) {
    const phrase = t % 2.6;
    if (phrase > 1.9) return 0;
    const syllable = 0.5 + 0.5 * Math.sin(Math.PI * 2 * 4.2 * t), stress = 0.75 + 0.25 * Math.sin(Math.PI * 2 * 0.9 * t + 1);
    return Math.min(1, (0.35 + 0.65 * syllable) * stress);
  }
  // Plays "talk" on top of "idle", its strength following the loudness. The clip is a swing about the rest pose,
  // so it is added to the idle (three.js additive blending) rather than swapped for it. <model-viewer> has no
  // public way to add, so this reaches the three.js mixer inside it; if that ever moves, it falls back to the
  // public appendAnimation, which can only mix the two half and half.
  function bodyTalk(mv, on) {
    cancelAnimationFrame(mv.talkFrame);
    const key = Object.getOwnPropertySymbols(mv).find((s) => s.description === "scene");
    const scene = key && mv[key], clip = scene && scene.animationsByName && scene.animationsByName.get("talk");
    if (!clip || !scene.mixer) {
      if (on) mv.appendAnimation("talk", { weight: 1, fade: 0.3 }); else mv.detachAnimation("talk", { fade: 0.3 });
      return;
    }
    if (!clip.madeAdditive) {
      // What three's AnimationUtils.makeClipAdditive does, for a clip whose first frame is the rest pose.
      for (const tr of clip.tracks) {
        const v = tr.values, n = tr.getValueSize(), ref = Array.from(v.slice(0, n));
        for (let i = 0; i < v.length; i += n) {
          if (n === 4) {
            const [ax, ay, az, aw] = [-ref[0], -ref[1], -ref[2], ref[3]], [bx, by, bz, bw] = [v[i], v[i + 1], v[i + 2], v[i + 3]];
            v[i] = aw * bx + ax * bw + ay * bz - az * by; v[i + 1] = aw * by - ax * bz + ay * bw + az * bx;
            v[i + 2] = aw * bz + ax * by - ay * bx + az * bw; v[i + 3] = aw * bw - ax * bx - ay * by - az * bz;
          } else for (let c = 0; c < n; c++) v[i + c] -= ref[c];
        }
      }
      clip.blendMode = 2501; // THREE.AdditiveAnimationBlendMode
      clip.madeAdditive = true;
    }
    const action = scene.mixer.clipAction(clip, scene);
    action.blendMode = 2501;
    if (!action.isRunning()) { action.setEffectiveWeight(0); action.play(); }
    const began = performance.now();
    let w = action.getEffectiveWeight();
    const step = (now) => {
      const want = on ? loudness((now - began) / 1000) : 0;
      w += (want - w) * (want > w ? 0.25 : 0.08); // quick to rise with a syllable, slow to settle
      action.setEffectiveWeight(w);
      if (!on && w < 0.005) { action.stop(); return; }
      mv.talkFrame = requestAnimationFrame(step);
    };
    mv.talkFrame = requestAnimationFrame(step);
  }
  // One picture or model: asked, waited for, and put at the top of \`out\`. Used by both tabs.
  async function make(prompt, recipe, out, say, buttons) {
    for (const b of buttons) b.disabled = true;
    const started = Date.now();
    try {
      const body = await post("make", { prompt, recipe });
      for (;;) {
        await new Promise((r) => setTimeout(r, 2000));
        const s = await (await fetch("made/" + body.id)).json();
        const secs = Math.round((Date.now() - started) / 1000);
        if (s.status === "failed" || s.error) throw new Error(s.error || "failed");
        if (s.status === "done" && s.kind === "model") {
          showModel(body.id, prompt, s, out);
          say("Done in " + secs + " s (" + s.seconds + " s on the box). Drag to turn it.");
          break;
        }
        if (s.status === "done") {
          const img = new Image();
          img.alt = prompt;
          img.src = "made/" + body.id + "/picture.png";
          out.prepend(img);
          say("Done in " + secs + " s (" + s.seconds + " s on the card). Press and hold the picture to save it.");
          break;
        }
        say(s.step + "… " + secs + " s");
      }
    } catch (err) { say("Could not make it: " + err.message); }
    for (const b of buttons) b.disabled = false;
  }
  const makeButtons = [$("go"), $("npc-picture"), $("npc-model")]; // the box makes one thing at a time
  $("go").addEventListener("click", () => {
    const prompt = $("prompt").value.trim();
    if (!prompt) return status("Type a prompt first.");
    localStorage.setItem("recipe", $("recipe").value);
    // Results go under the status line, newest first
    const out = $("made-list") || $("out").appendChild(Object.assign(document.createElement("div"), { id: "made-list", className: "out" }));
    make(prompt, $("recipe").value, out, status, makeButtons);
  });
  let before = "";
  $("tighten").addEventListener("click", async () => {
    const prompt = $("prompt").value.trim();
    if (!prompt) return status("Type a scene first.");
    $("tighten").disabled = true;
    status("Tightening…");
    try {
      const body = await post("rewrite", { prompt });
      before = prompt;
      $("prompt").value = body.prompt;
      status("Rewritten: edit it if you like, then Make. Tap this line to get your own words back.");
    } catch (err) { status("Could not tighten it: " + err.message); }
    $("tighten").disabled = false;
  });
  $("status").addEventListener("click", () => { if (before) { $("prompt").value = before; before = ""; status("Your own words are back."); } });

  // ── The NPC tab ────────────────────────────────────────────────────
  const RATES = __RATES__, MODEL3D = "__MODEL3D__";
  const FIELDS = ["name", "epithet", "description", "personality", "speech", "greeting", "voiceDesign", "voice", "size", "look"];
  // The created voice belongs to the page, not to the persona the model writes: a revision keeps it
  let voiceId = localStorage.getItem("npc-voice") || "";
  function setVoice(id) {
    voiceId = id || "";
    if (voiceId) localStorage.setItem("npc-voice", voiceId); else localStorage.removeItem("npc-voice");
    $("using").textContent = voiceId ? "Speaking in the voice you created." : "Speaking in the ready-made voice " + $("p-voice").value + " until you create one.";
    $("drop").hidden = !voiceId;
  }
  const npcSay = (t) => { $("npc-status").textContent = t; };
  let P = null, history = [];
  try { P = JSON.parse(localStorage.getItem("npc") || "null"); } catch {}
  $("adult").checked = localStorage.getItem("npc-adult") === "1";
  $("adult").addEventListener("change", () => localStorage.setItem("npc-adult", $("adult").checked ? "1" : ""));
  function fromFields() {
    if (!P) return;
    for (const f of FIELDS) P[f] = f === "personality" ? $("p-" + f).value.split(",").map((s) => s.trim()).filter(Boolean) : $("p-" + f).value;
    localStorage.setItem("npc", JSON.stringify(P));
  }
  function show() {
    for (const d of ["persona", "voice", "talk", "body"]) $("d-" + d).hidden = !P;
    $("reset").hidden = !P;
    $("write").textContent = P ? "Revise the persona" : "Write the persona";
    $("words").placeholder = P ? "What should change about " + P.name + "?" : "Who is this character?";
    $("npc-model").hidden = !MODEL3D;
    if (!P) return;
    for (const f of FIELDS) $("p-" + f).value = f === "personality" ? (P[f] || []).join(", ") : P[f] || "";
    if (!$("line").value) $("line").value = P.greeting || "";
    setVoice(voiceId);
  }
  $("p-voice").addEventListener("change", () => setVoice(voiceId));
  $("design").addEventListener("click", async () => {
    fromFields();
    const description = $("p-voiceDesign").value.trim();
    if (description.length < 20) return npcSay("Describe the voice first: age, accent, timbre, pace.");
    $("design").disabled = true;
    npcSay("Creating the voice…");
    try {
      const out = await post("npc/voice/design", { description, line: $("line").value.trim() });
      $("previews").replaceChildren(...out.previews.map((p, i) => {
        const take = document.createElement("div");
        take.className = "take";
        const note = document.createElement("small");
        note.textContent = "Version " + (i + 1);
        const use = document.createElement("button");
        use.className = "quiet";
        use.textContent = "Use version " + (i + 1);
        use.addEventListener("click", async () => {
          use.disabled = true;
          npcSay("Keeping that voice…");
          try {
            const kept = await post("npc/voice/keep", { generatedVoiceId: p.generatedVoiceId, name: P.name, description, replaces: voiceId });
            setVoice(kept.voiceId);
            $("previews").replaceChildren();
            npcSay("That is " + P.name + "'s voice now. Speak a line, or talk with it.");
          } catch (err) { npcSay("Could not keep it: " + err.message); use.disabled = false; }
        });
        take.append(note, player(p.id, "human", false), use);
        return take;
      }));
      npcSay("Listen, then pick one. Change the words and create again for others.");
    } catch (err) { npcSay("Could not create it: " + err.message); }
    $("design").disabled = false;
  });
  const drop = async () => {
    const id = voiceId;
    setVoice("");
    if (id) await post("npc/voice/drop", { voiceId: id }).catch(() => {});
  };
  $("drop").addEventListener("click", () => { drop(); npcSay("Back to the ready-made voice."); });
  for (const f of FIELDS) $("p-" + f).addEventListener("input", fromFields);
  $("write").addEventListener("click", async () => {
    const words = $("words").value.trim();
    if (!words) return npcSay(P ? "Say what should change first." : "Describe the character first.");
    $("write").disabled = true;
    npcSay(P ? "Revising…" : "Writing the persona…");
    try {
      fromFields();
      const greeted = P && P.greeting;
      const out = await post("npc/persona", { words, adult: $("adult").checked, existing: P });
      const fresh = !P;
      P = out.persona;
      localStorage.setItem("npc", JSON.stringify(P));
      if (fresh) { history = []; $("talk-log").replaceChildren(); }
      if (fresh || $("line").value === greeted) $("line").value = P.greeting || "";
      $("words").value = "";
      show();
      npcSay(P.name + (P.epithet ? ", " + P.epithet : "") + ". Edit anything above, hear the voice, or say what should change.");
    } catch (err) { npcSay("Could not write it: " + err.message); }
    $("write").disabled = false;
  });
  $("reset").addEventListener("click", () => {
    P = null; history = [];
    localStorage.removeItem("npc");
    drop(); // the created voice leaves the ElevenLabs account too
    for (const id of ["talk-log", "takes", "npc-out", "previews"]) $(id).replaceChildren();
    $("line").value = "";
    show();
    npcSay("Started over.");
  });
  $("copy").addEventListener("click", async () => {
    fromFields();
    try { await navigator.clipboard.writeText(JSON.stringify(P, null, 2)); npcSay("Copied."); }
    catch { npcSay("This browser would not copy it (the page is not on https)."); }
  });
  // A size is a slower, lower playback as in the game (shared/life.ts VOICE_RATE)
  function player(id, size, autoplay) {
    const a = document.createElement("audio");
    a.controls = true; a.preload = "auto";
    a.src = "made/" + id + "/voice.mp3";
    const rate = () => { a.preservesPitch = false; a.playbackRate = RATES[size] || 1; };
    a.addEventListener("loadedmetadata", rate); a.addEventListener("play", rate);
    if (autoplay) a.play().catch(() => {}); // a phone may want a tap: the controls are there
    return a;
  }
  $("speak").addEventListener("click", async () => {
    const text = $("line").value.trim();
    if (!text) return npcSay("Type a line first.");
    fromFields();
    $("speak").disabled = true;
    npcSay("Speaking…");
    try {
      const voice = $("p-voice").value, size = $("p-size").value;
      const out = await post("npc/speak", { text, voice, size, voiceId });
      const take = document.createElement("div");
      take.className = "take";
      const note = document.createElement("small");
      note.textContent = (voiceId ? "created voice" : voice) + ", " + size + ": " + text;
      const save = document.createElement("a");
      save.href = "made/" + out.id + "/voice.mp3?save";
      save.textContent = "Download the MP3";
      take.append(note, player(out.id, size, true), save);
      $("takes").prepend(take);
      npcSay("Spoken for about $" + out.costUsd.toFixed(4) + ". Change the voice or the line and compare.");
    } catch (err) { npcSay("Could not speak it: " + err.message); }
    $("speak").disabled = false;
  });
  async function talk() {
    const text = $("said").value.trim();
    if (!text || $("say").disabled) return;
    fromFields();
    $("say").disabled = true;
    const line = (cls, who, t) => { const d = document.createElement("div"); d.className = cls; d.textContent = who + ": " + t; $("talk-log").append(d); return d; };
    line("you", "You", text);
    $("said").value = "";
    npcSay(P.name + " is thinking…");
    try {
      const out = await post("npc/say", { persona: P, history, text, adult: $("adult").checked, voiceId });
      history.push({ who: "you", text }, { who: "npc", text: out.say });
      history = history.slice(-12);
      const d = line("npc", P.name, out.say);
      if (out.id) d.append(player(out.id, P.size, true));
      npcSay(out.voiceError ? "No voice for that line: " + out.voiceError : "");
    } catch (err) { npcSay("No answer: " + err.message); }
    $("say").disabled = false;
  }
  $("say").addEventListener("click", talk);
  $("said").addEventListener("keydown", (e) => { if (e.key === "Enter") talk(); });
  const body = (recipe) => {
    fromFields();
    const look = $("p-look").value.trim();
    if (!look) return npcSay("Describe the look first.");
    make(look, recipe, $("npc-out"), npcSay, makeButtons);
  };
  // The picture model is the one chosen on the Make tab, or the first that is not 3D
  $("npc-picture").addEventListener("click", () => {
    const options = [...$("recipe").options].map((o) => o.value).filter((r) => r !== MODEL3D);
    const chosen = $("recipe").value;
    if (!options.length) return npcSay("No picture model is offered on this page.");
    body(options.includes(chosen) ? chosen : options[0]);
  });
  $("npc-model").addEventListener("click", () => body(MODEL3D));
  show();
  if (localStorage.getItem("tab") === "npc") tab("npc");
</script></body></html>`;

app.listen(PORT, HOST, () => console.log(`[operator] listening on ${HOST}:${PORT}; box ${gpuConfigured() ? "configured" : "NOT configured"}; models: ${RECIPES.join(", ")}`));

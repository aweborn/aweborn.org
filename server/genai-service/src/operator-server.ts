/**
 * The operator's page for Aweborn's own GPU box (2026-12-29, Alex: "just
 * something that I can use from here without you").
 *
 * One small page: type a prompt, pick a model, get the picture; or pick "3D model"
 * and get an animated GLB in a viewer that plays its idle clip, with a link to
 * save it (2026-12-30; the box's model3d recipe, which the box refuses unless it
 * was given MODEL3D_DIR). It wakes the
 * box if it is asleep (gpu.ts), so the first picture after a quiet spell
 * takes a few minutes. It is for trying models, not for players:
 *
 *  - PRIVATE. It listens on a hostPort the Lightsail firewall does not open,
 *    so only the Tailnet reaches it, and only the devices the Tailnet policy
 *    lets through to tag:server on this port. It has no route in Caddy and
 *    must never get one (as for the insights service).
 *  - Nothing is kept. A picture lives in memory for ten minutes and is never
 *    written to disk, to the library or to a bucket. No prompt is logged.
 *  - The month's cap and the box's own limits apply as for any other job.
 *
 *   PORT               default 1241
 *   OPENROUTER_API_KEY   for "Tighten" (below). Unset: the button says so.
 *   REWRITE_MODEL        default deepseek/deepseek-v4.1-flash (the 18+ text model)
 *   OPERATOR_RECIPES   what the page offers (default "z-image-turbo,chroma1-hd,model3d")
 *   GPU_*              as for the genai service (gpu.ts)
 */
import { randomUUID } from "node:crypto";
import express from "express";
import { gpuConfigured, runOnBox, wake } from "./gpu.js";
import { chat, llmConfigured } from "./llm.js";
import { askRig } from "./rig-ask.js";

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
const MAX_HELD = 6;

interface Made { status: "working" | "done" | "failed"; step: string; error?: string; png?: Buffer; glb?: Buffer; detail?: Record<string, unknown>; costUsd?: number; seconds?: number; at: number }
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
  res.end(PAGE.replace("__RECIPES__", RECIPES.map((r) => `<option value="${r}">${r === MODEL3D ? "3D model (animated)" : r}</option>`).join("")));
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
  h1 { font-size: 18px; margin: 0; } p { margin: 0; color: #9aa3b5; font-size: 14px; }
  #out { flex: 1; display: flex; flex-direction: column; gap: 8px; }
  #out img { width: 100%; height: auto; border-radius: 12px; background: #161a22; }
  #out model-viewer { width: 100%; height: min(70svh, 100vw - 32px); border-radius: 12px; background: #161a22; }
  #out .made { display: flex; flex-direction: column; gap: 6px; }
  #out .made a { display: inline-flex; align-items: center; min-height: 44px; }
  #out .made small { color: #9aa3b5; font-size: 14px; overflow-wrap: anywhere; }
  #status { min-height: 22px; font-size: 14px; color: #c9d1e0; }
  textarea, select, button { font: inherit; font-size: 16px; border-radius: 12px; border: 1px solid #2a3040; background: #161a22; color: inherit; padding: 12px; width: 100%; }
  textarea { min-height: 96px; resize: vertical; }
  .row { display: flex; gap: 8px; } .row select { flex: 1; }
  button.quiet { background: #161a22; border-color: #2a3040; color: #c9d1e0; font-weight: 500; }
  button { min-height: 48px; background: #6d5df6; border-color: #6d5df6; color: #fff; font-weight: 600; }
  .row button { flex: 1; } /* only beside the model list: as a child of the page's column, flex made Tighten grow to fill the screen */
  button:disabled { opacity: .5; }
  a { color: #a99bff; }
</style></head><body><main>
  <h1>Aweborn GPU box</h1>
  <p>Private, Tailnet only. Nothing is saved: a picture or model is gone after ten minutes, so keep the ones you want. The first after a quiet spell takes a few minutes while the box wakes. A 3D model takes a few minutes and always comes with an idle animation.</p>
  <div id="out"><div id="status"></div></div>
  <textarea id="prompt" placeholder="What should it draw?" maxlength="2000"></textarea>
  <div class="row"><select id="recipe" aria-label="Model">__RECIPES__</select><button id="go">Make</button></div>
  <button id="tighten" class="quiet">Tighten my scene into a prompt</button>
</main><script>
  const $ = (id) => document.getElementById(id);
  const status = (t) => { $("status").textContent = t; };
  $("recipe").value = localStorage.getItem("recipe") || $("recipe").value;
  // The 3D viewer is Google's <model-viewer> (Apache-2.0), from Google's own CDN, loaded only when a model is shown.
  let viewer;
  const loadViewer = () => viewer ||= import("https://ajax.googleapis.com/ajax/libs/model-viewer/4.1.0/model-viewer.min.js");
  function showModel(id, prompt, s) {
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
    box.append(mv, link, note);
    $("out").insertBefore(box, $("status").nextSibling);
    loadViewer().catch(() => { note.textContent += " The viewer could not be loaded; the download still works."; });
  }
  async function make() {
    const prompt = $("prompt").value.trim();
    if (!prompt) return status("Type a prompt first.");
    localStorage.setItem("recipe", $("recipe").value);
    $("go").disabled = true;
    const started = Date.now();
    try {
      const res = await fetch("make", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt, recipe: $("recipe").value }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "refused");
      for (;;) {
        await new Promise((r) => setTimeout(r, 2000));
        const s = await (await fetch("made/" + body.id)).json();
        const secs = Math.round((Date.now() - started) / 1000);
        if (s.status === "failed" || s.error) throw new Error(s.error || "failed");
        if (s.status === "done" && s.kind === "model") {
          showModel(body.id, prompt, s);
          status("Done in " + secs + " s (" + s.seconds + " s on the box). Drag to turn it.");
          break;
        }
        if (s.status === "done") {
          const img = new Image();
          img.alt = prompt;
          img.src = "made/" + body.id + "/picture.png";
          $("out").insertBefore(img, $("status").nextSibling);
          status("Done in " + secs + " s (" + s.seconds + " s on the card). Press and hold the picture to save it.");
          break;
        }
        status(s.step + "… " + secs + " s");
      }
    } catch (err) { status("Could not make it: " + err.message); }
    $("go").disabled = false;
  }
  $("go").addEventListener("click", make);
  let before = "";
  $("tighten").addEventListener("click", async () => {
    const prompt = $("prompt").value.trim();
    if (!prompt) return status("Type a scene first.");
    $("tighten").disabled = true;
    status("Tightening…");
    try {
      const res = await fetch("rewrite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "refused");
      before = prompt;
      $("prompt").value = body.prompt;
      status("Rewritten: edit it if you like, then Make. Tap this line to get your own words back.");
    } catch (err) { status("Could not tighten it: " + err.message); }
    $("tighten").disabled = false;
  });
  $("status").addEventListener("click", () => { if (before) { $("prompt").value = before; before = ""; status("Your own words are back."); } });
</script></body></html>`;

app.listen(PORT, HOST, () => console.log(`[operator] listening on ${HOST}:${PORT}; box ${gpuConfigured() ? "configured" : "NOT configured"}; models: ${RECIPES.join(", ")}`));

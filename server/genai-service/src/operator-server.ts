/**
 * The operator's page for Aweborn's own GPU box (2026-12-29, Alex: "just
 * something that I can use from here without you").
 *
 * One small page: type a prompt, pick a model, get the picture. It wakes the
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
 *   OPERATOR_RECIPES   what the page offers (default "z-image-turbo,chroma1-hd")
 *   GPU_*              as for the genai service (gpu.ts)
 */
import { randomUUID } from "node:crypto";
import express from "express";
import { gpuConfigured, runOnBox, wake } from "./gpu.js";

const PORT = parseInt(process.env.PORT ?? "1241", 10);
const HOST = process.env.HOST ?? "0.0.0.0";
const RECIPES = (process.env.OPERATOR_RECIPES ?? "z-image-turbo,chroma1-hd").split(",").map((s) => s.trim()).filter((s) => /^[a-z0-9][a-z0-9-]{0,63}$/.test(s));
const KEEP_MS = 10 * 60_000;
const MAX_HELD = 6;

interface Made { status: "working" | "done" | "failed"; step: string; error?: string; png?: Buffer; seconds?: number; at: number }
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
  if ([...made.values()].some((m) => m.status === "working")) return void res.status(429).json({ error: "one at a time: the last picture is still being made" });
  const id = `op-${randomUUID()}`;
  const m: Made = { status: "working", step: "waking the box", at: Date.now() };
  made.set(id, m);
  void (async () => {
    try {
      const out = await runOnBox(id, recipe, { prompt }, (p) => { m.step = p < 15 ? "waking the box" : p < 50 ? "waiting for the card" : "drawing"; }, 15 * 60_000);
      m.png = out.bytes; m.seconds = out.seconds; m.status = "done"; m.step = "done";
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
  res.json({ status: m.status, step: m.step, error: m.error, seconds: m.seconds, waitedSeconds: Math.round((Date.now() - m.at) / 1000) });
});

app.get("/made/:id/picture.png", (req, res) => {
  const m = made.get(req.params.id);
  if (!m?.png) return void res.status(404).end();
  res.setHeader("Content-Type", "image/png");
  res.end(m.png);
});

app.post("/wake", (_req, res) => { void wake().then((state) => res.json({ state })); });

app.get("/", (_req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(PAGE.replace("__RECIPES__", RECIPES.map((r) => `<option value="${r}">${r}</option>`).join("")));
});

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex"><title>Aweborn GPU box</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 16px/1.45 system-ui, sans-serif; background: #0d0f14; color: #e8eaf0;
    padding: max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom)); }
  main { width: min(640px, 100%); margin: 0 auto; display: flex; flex-direction: column; gap: 12px; min-height: 100svh; }
  h1 { font-size: 18px; margin: 0; } p { margin: 0; color: #9aa3b5; font-size: 14px; }
  #out { flex: 1; display: flex; flex-direction: column; gap: 8px; }
  #out img { width: 100%; height: auto; border-radius: 12px; background: #161a22; }
  #status { min-height: 22px; font-size: 14px; color: #c9d1e0; }
  textarea, select, button { font: inherit; font-size: 16px; border-radius: 12px; border: 1px solid #2a3040; background: #161a22; color: inherit; padding: 12px; width: 100%; }
  textarea { min-height: 96px; resize: vertical; }
  .row { display: flex; gap: 8px; } .row select { flex: 1; }
  button { min-height: 48px; background: #6d5df6; border-color: #6d5df6; color: #fff; font-weight: 600; flex: 1; }
  button:disabled { opacity: .5; }
  a { color: #a99bff; }
</style></head><body><main>
  <h1>Aweborn GPU box</h1>
  <p>Private, Tailnet only. Nothing is saved: a picture is gone after ten minutes, so keep the ones you want. The first picture after a quiet spell takes a few minutes while the box wakes.</p>
  <div id="out"><div id="status"></div></div>
  <textarea id="prompt" placeholder="What should it draw?" maxlength="2000"></textarea>
  <div class="row"><select id="recipe" aria-label="Model">__RECIPES__</select><button id="go">Make</button></div>
</main><script>
  const $ = (id) => document.getElementById(id);
  const status = (t) => { $("status").textContent = t; };
  $("recipe").value = localStorage.getItem("recipe") || $("recipe").value;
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
</script></body></html>`;

app.listen(PORT, HOST, () => console.log(`[operator] listening on ${HOST}:${PORT}; box ${gpuConfigured() ? "configured" : "NOT configured"}; models: ${RECIPES.join(", ")}`));

/**
 * genai-service: internal worker for generations (Phase 07).
 *
 * Not public. sync-service owns the player-facing API (session, mana
 * reserve → settle) and calls this service on the private network:
 *
 *   POST /jobs            { ref, kind, prompt, params?, researchId?, adult? }  → { jobId }
 *                         kind: model | image | sound | music | voice (media.ts) | animate (rig.ts)
 *                         adult: make it as an 18+ file (pictures and sounds; 503 adult_not_ready while no 18+ maker is set)
 *   GET  /jobs/:id        → { status, progress, asset, costUsd, error, adult }
 *   GET  /assets/:file    → the generated file (GLB, WebP, MP3, WAV); 302 to the CDN once it is in S3. Never an 18+ file
 *   GET  /assets/adult/:file → an 18+ file from the private home, "don't store" (sync-service decides who gets it)
 *   GET  /library?q=&kind= → the asset library (every file ever made), newest first; kind = model (default) or e.g. sound,music,voice
 *   POST /llm             { ref, model, messages, json?, researchId?, adult? } → { content, model, costUsd }
 *                         (OpenRouter; synchronous; caller validates the output)
 *   POST /tts             { ref, text, voice, researchId? } → { asset, costUsd } (a mind's spoken line)
 *
 * `researchId` (sync-service research.ts) labels archive entries instead of the player id.
 *
 * Jobs live in a SQLite table in workflow shape (Alex, 2026-10-16), so a
 * restart can pick up where it left off. Every provider call and response is
 * appended to the creation archive (JSONL for now; S3 later, Phase 07).
 */
import express from "express";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, createReadStream, existsSync, appendFileSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { adultProviderFor, providerFor, type ProviderJob } from "./providers.js";
import { isMediaKind, MEDIA_EXT, MEDIA_USD, speakLine, store } from "./media.js";
import { initVoiceLibrary, startVoiceLibrarySweep, isMadeVoiceAsk, speakMade, voiceLibraryConfigured } from "./voice-library.js";
import { gpuConfigured, wake as wakeGpu } from "./gpu.js";
import { cleanAnimateParams } from "./rig.js";
import { chat, llmConfigured, type ChatMessage } from "./llm.js";
import { MAX_ATTEMPTS, retryDelay, resumeTaskAfter } from "./retry.js";
import { rateAsset, ratingOf, listUnrated, RATINGS, type Rating, backupJobsDb, quarantineBlocked, quarantinePending, blockedFileFacts, isPrivate, makePrivate, makePrivatePending, openPrivate, privateDir } from "./library.js";
import { WebDigests } from "./web-digest.js";
import { initLibrary, addToLibrary, addMedia, uploadThumb, archiveToS3, backfill, listLibrary, removeAsset, restoreAsset, listTrash, purgeAsset, CDN_URL, s3Enabled } from "./library.js";
import { forgetMakers } from "./forget.js";

const PORT = parseInt(process.env.PORT ?? "3001", 10);
const HOST = process.env.HOST ?? "0.0.0.0";
const DATA_DIR = process.env.DATA_DIR ?? join(process.cwd(), "data");
const ASSET_DIR = join(DATA_DIR, "assets");
mkdirSync(ASSET_DIR, { recursive: true });

// ── Job table ────────────────────────────────────────────────────────
const db = new DatabaseSync(join(DATA_DIR, "jobs.db"));
db.exec(`CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  ref TEXT UNIQUE NOT NULL,
  kind TEXT NOT NULL,
  prompt TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_task TEXT,
  status TEXT NOT NULL,          -- queued | processing | complete | failed
  progress INTEGER NOT NULL DEFAULT 0,
  asset TEXT,
  cost_usd REAL,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
)`);
try { db.exec("ALTER TABLE jobs ADD COLUMN creator TEXT"); } catch { /* already there */ }
try { db.exec("ALTER TABLE jobs ADD COLUMN params TEXT"); } catch { /* already there */ }
// Pseudonymous research id (Phase 07 Creation Archive): archive entries carry this, never the player id
try { db.exec("ALTER TABLE jobs ADD COLUMN research_id TEXT"); } catch { /* already there */ }
// Automatic retries (retry.ts): tries so far, and when the next one may start
try { db.exec("ALTER TABLE jobs ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0"); } catch { /* already there */ }
try { db.exec("ALTER TABLE jobs ADD COLUMN retry_at INTEGER"); } catch { /* already there */ }
// Times a run began. A job that kills the whole service (out of memory) never records a failure,
// so `attempts` alone let it crash-loop the box on every restart (2026-11-01); `starts` stops it.
try { db.exec("ALTER TABLE jobs ADD COLUMN starts INTEGER NOT NULL DEFAULT 0"); } catch { /* already there */ }
// Made as an 18+ file (2026-12-23): its maker is the 18+ one, it is written to the private home and catalogued private
try { db.exec("ALTER TABLE jobs ADD COLUMN adult INTEGER NOT NULL DEFAULT 0"); } catch { /* already there */ }
/** Runs a job may begin before it's given up as one that keeps taking the service down. */
const MAX_STARTS = MAX_ATTEMPTS + 2;

/** sync-service's research id shape (`r` + 20 hex); anything else is dropped. */
const researchIdOf = (v: unknown): string | null => (typeof v === "string" && /^r[0-9a-f]{20}$/.test(v) ? v : null);

interface JobRow {
  id: string; ref: string; kind: string; prompt: string; provider: string;
  provider_task: string | null; status: string; progress: number;
  asset: string | null; cost_usd: number | null; error: string | null; creator: string | null;
  params: string | null; research_id: string | null;
  attempts: number; retry_at: number | null;
  adult: number;
}

function update(id: string, fields: Partial<JobRow>): void {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const sets = keys.map((k) => `${k} = ?`).join(", ");
  db.prepare(`UPDATE jobs SET ${sets}, updated_at = ? WHERE id = ?`).run(
    ...keys.map((k) => (fields as Record<string, string | number | null>)[k]), Date.now(), id,
  );
}

/** Creation archive: every provider call + response (research; Privacy page must say so before prod). */
export function archive(entry: Record<string, unknown>): void {
  const e = { at: Date.now(), ...entry };
  appendFileSync(join(DATA_DIR, "archive.jsonl"), JSON.stringify(e) + "\n");
  archiveToS3(e);
}

initLibrary(db);
initVoiceLibrary(db);
startVoiceLibrarySweep(db);
void backfill(db, ASSET_DIR, DATA_DIR).catch((err) => console.error("[library] backfill failed:", (err as Error).message));

// ── Runner (bounded concurrency for event-day crowds) ────────────────
const MAX_CONCURRENT_JOBS = 4;
const activeJobs = new Set<string>();

async function run(id: string): Promise<void> {
  const row = db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as unknown as JobRow | undefined;
  if (!row || row.status === "complete" || row.status === "failed") return;
  const starts = (db.prepare("SELECT starts FROM jobs WHERE id = ?").get(id) as { starts: number | null }).starts ?? 0;
  if (starts >= MAX_STARTS) {
    console.error(`[genai] job ${id} started ${starts} times without finishing; giving up`);
    update(id, { status: "failed", error: "kept stopping the service; given up" });
    return;
  }
  db.prepare("UPDATE jobs SET starts = ? WHERE id = ?").run(starts + 1, id);
  // An 18+ job only ever runs on the 18+ maker: if that was switched off since it was queued, it fails; it never falls back
  const provider = row.adult ? adultProviderFor(row.kind) : providerFor(row.kind);
  if (!provider) {
    update(id, { status: "failed", error: "adult_not_ready" });
    return;
  }
  const job: ProviderJob = {
    id: row.id,
    prompt: row.prompt,
    providerTask: row.provider_task,
    params: row.params ? (JSON.parse(row.params) as Record<string, unknown>) : undefined,
    // Born private: an 18+ file is written straight into the private home, never beside the public files
    assetDir: row.adult ? privateDir(ASSET_DIR) : ASSET_DIR,
    onTask: (task) => update(id, { provider_task: task, status: "processing" }),
    onProgress: (p) => update(id, { progress: Math.max(0, Math.min(99, Math.round(p))) }),
    archive: (e) => archive({ jobId: id, provider: provider.name, researchId: row.research_id ?? undefined, ...e }),
  };
  try {
    update(id, { status: "processing" });
    const out = await provider.generate(job);
    // Shrink + upload first: the game loads the web copy the moment the job completes.
    // An animated model is a model (with a skeleton + clips) in the library.
    const libKind = row.kind === "animate" ? "model" : row.kind;
    const entry = { file: out.asset, kind: libKind, prompt: row.prompt, provider: provider.name, jobId: id, ref: row.ref, creator: row.creator };
    await (isMediaKind(row.kind) ? addMedia(db, ASSET_DIR, entry, { adult: !!row.adult }) : addToLibrary(db, ASSET_DIR, entry));
    // An 18+ picture from our own box was checked there before it was handed over (apparent age,
    // real person, photo-real: server/gpu-worker/src/adult.ts), or there would be no file. That
    // check is its rating: it is rated 18+ here, so sync-service's output check never sends the
    // picture to an outside model (2026-12-29).
    if (row.adult && provider.name.startsWith("ours-18-")) rateAsset(db, out.asset.replace(/\.\w+$/, ""), "adult");
    update(id, { status: "complete", progress: 100, asset: out.asset, cost_usd: out.costUsd });
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    const attempt = (row.attempts ?? 0) + 1;
    const delay = retryDelay(msg, attempt);
    if (delay !== null) {
      // Back in the queue under the same id: callers keep seeing it queued (retry.ts)
      const task = resumeTaskAfter(err, (db.prepare("SELECT provider_task FROM jobs WHERE id = ?").get(id) as { provider_task: string | null }).provider_task);
      console.warn(`[genai] job ${id} try ${attempt}/${MAX_ATTEMPTS} failed, retrying in ${delay / 1000}s:`, msg);
      archive({ jobId: id, provider: provider.name, researchId: row.research_id ?? undefined, call: "retry", attempt, error: msg.slice(0, 500), delayMs: delay });
      update(id, { status: "queued", attempts: attempt, retry_at: Date.now() + delay, provider_task: task, error: msg.slice(0, 500) });
      return;
    }
    console.error(`[genai] job ${id} failed (try ${attempt}):`, msg);
    update(id, { status: "failed", attempts: attempt, error: msg.slice(0, 500) });
  }
}

function pumpJobs(): void {
  while (activeJobs.size < MAX_CONCURRENT_JOBS) {
    const rows = db
      .prepare("SELECT id FROM jobs WHERE status IN ('queued','processing') AND (retry_at IS NULL OR retry_at <= ?) ORDER BY created_at ASC LIMIT 20")
      .all(Date.now()) as { id: string }[];
    const next = rows.find((r) => !activeJobs.has(r.id));
    if (!next) break;
    activeJobs.add(next.id);
    void run(next.id).finally(() => {
      activeJobs.delete(next.id);
      pumpJobs();
    });
  }
}

// Resume unfinished jobs after a restart, and pick up retries as they come due
pumpJobs();
setInterval(pumpJobs, 5_000).unref();

// jobs.db off the box: hourly, plus once 2 min after start (library.ts backupJobsDb)
const backupNow = () => backupJobsDb(db, DATA_DIR)
  .then((n) => { if (n) console.log(`[backup] jobs.db → s3 (${(n / 1048576).toFixed(1)} MB gz)`); })
  .catch((err) => console.error("[backup] jobs.db failed:", (err as Error).message));
setTimeout(backupNow, 2 * 60_000).unref();
setTimeout(() => void quarantinePending(db), 90_000).unref();
setTimeout(() => void makePrivatePending(db, ASSET_DIR), 100_000).unref();
setInterval(backupNow, 60 * 60_000).unref();

// ── HTTP ─────────────────────────────────────────────────────────────
const app = express();
app.use(express.json({ limit: "1mb" })); // /llm may carry a thumbnail for the body check

// genai-service is cluster-internal: sync-service is the only caller and does the authorization.
// api.aweborn.org still proxies it (health checks), and Caddy always sets X-Forwarded-For, so
// anything carrying that header came from the internet and may only read /health. (Caddy also
// 404s everything else at the edge; this is the second lock.)
app.use((req, res, next) => {
  if (req.path !== "/health" && (req.headers["x-forwarded-for"] || req.headers["x-forwarded-host"])) return res.status(404).end();
  next();
});

// "A player is here": the sync service calls this when someone enters a world, so
// Aweborn's own GPU box is awake before they ask for anything (gpu.ts). Answers at
// once; with no box configured it does nothing.
app.post("/gpu/wake", (_req, res) => {
  if (!gpuConfigured()) return void res.json({ configured: false });
  void wakeGpu().then((state) => { if (state === "starting") console.log("[gpu] waking for a player"); });
  res.json({ configured: true });
});

app.get("/health", (_req, res) => {
  const providers = Object.fromEntries(["model", "image", "sound", "music", "voice", "animate"].map((k) => [k, providerFor(k).name]));
  // Which kinds can be made as 18+ files, and by what (none unless ADULT_FILE_PROVIDER is set)
  const adult = Object.fromEntries(["image", "sound", "music", "voice"].flatMap((k) => { const p = adultProviderFor(k); return p ? [[k, p.name]] : []; }));
  res.json({ status: "ok", service: "genai-service", providers: { ...providers, llm: llmConfigured() ? "openrouter" : "none" }, adult, library: s3Enabled() ? "s3" : "local" });
});

app.post("/llm", async (req, res) => {
  const { ref, model, messages, json, maxTokens, noReasoning } = req.body ?? {};
  // Up to 2 small images (data URLs) for vision checks; never archived (only their count)
  const images = Array.isArray(req.body?.images)
    ? (req.body.images as unknown[]).filter((u): u is string => typeof u === "string" && /^data:image\/(png|jpeg|webp);base64,/.test(u) && u.length < 600_000).slice(0, 2)
    : [];
  // An image we can't pass on must not be dropped silently: a safety check would then judge only the words
  if (Array.isArray(req.body?.images) && images.length !== Math.min(2, req.body.images.length)) return res.status(400).json({ error: "bad_image" });
  const researchId = researchIdOf(req.body?.researchId) ?? undefined;
  const okMsgs = Array.isArray(messages) && messages.length > 0 && messages.length <= 80 &&
    messages.every((m: ChatMessage) => ["system", "user", "assistant"].includes(m?.role) && typeof m.content === "string");
  if (typeof ref !== "string" || typeof model !== "string" || !/^[\w.-]+\/[\w.:-]+$/.test(model) || !okMsgs) {
    return res.status(400).json({ error: "bad_request" });
  }
  if (!llmConfigured()) return res.status(503).json({ error: "llm_not_configured" });
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 90_000);
  try {
    const adult = req.body?.adult === true; // 18+ worlds: verified hosts only, zero retention (llm.ts)
    const out = await chat({ model, messages, json: !!json, noReasoning: noReasoning === true, images, adult, maxTokens: typeof maxTokens === "number" ? Math.min(maxTokens, 8000) : undefined }, ac.signal);
    archive({ kind: "llm", ref, researchId, provider: "openrouter", model: out.model, requested: model, messages, images: images.length || undefined, response: out.content, usage: out.usage, costUsd: out.costUsd, latencyMs: out.latencyMs });
    res.json({ content: out.content, model: out.model, costUsd: out.costUsd });
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    archive({ kind: "llm", ref, researchId, provider: "openrouter", requested: model, messages, error: msg });
    console.error(`[genai] llm ${ref} failed:`, msg);
    res.status(502).json({ error: "llm_failed", message: msg.slice(0, 300) });
  } finally {
    clearTimeout(timer);
  }
});

/**
 * POST /tts { ref, text, voice, made?, researchId? } → { asset, costUsd, made? }
 * A mind's spoken line (NPC replies): synchronous, short, content-addressed (the same line in
 * the same voice is one file). Catalogued as `npc-voice` so it never fills the Library shelves.
 * `made` ({ key, sentence } from shared/voice-spec.ts) asks for the mind's created voice
 * (voice-library.ts). If that fails for any reason the line is spoken in `voice`, the ready-made
 * one, so a mind never falls silent over it; the answer's `made` says which spoke.
 */
app.post("/tts", async (req, res) => {
  const { ref, text, voice } = req.body ?? {};
  const researchId = researchIdOf(req.body?.researchId) ?? undefined;
  if (typeof ref !== "string" || !ref || typeof text !== "string" || !text.trim() || text.length > 600 || typeof voice !== "string") {
    return res.status(400).json({ error: "bad_request" });
  }
  try {
    const log = (e: Record<string, unknown>) => archive({ kind: "tts", ref, researchId, ...e });
    const line = text.trim();
    let out: { asset: string; costUsd: number } | null = null;
    let provider = "openrouter-voice";
    const made = req.body?.made;
    if (isMadeVoiceAsk(made) && voiceLibraryConfigured()) {
      try {
        log({ call: "made-voice.speak", request: { text: line, voice: made.key } });
        const spoken = await speakMade(db, made, line);
        // Billed in ElevenLabs credits; the figure is the list price per character, as an estimate
        out = { asset: store(spoken.buf, "mp3", ASSET_DIR), costUsd: Math.round(MEDIA_USD.voicePerChar * line.length * 1e6) / 1e6 };
        provider = "elevenlabs-made-voice";
        // The line reaches their history a little later; speakMade has set later passes to delete it
        void spoken.forgotten;
      } catch (err) {
        console.warn(`[genai] tts ${ref}: the created voice failed, using the ready-made one:`, ((err as Error).message ?? "").slice(0, 200));
      }
    }
    out ??= await speakLine(line, voice, ASSET_DIR, log);
    await addMedia(db, ASSET_DIR, { file: out.asset, kind: "npc-voice", prompt: line.slice(0, 300), provider, jobId: ref, ref, creator: null });
    res.json({ asset: out.asset, costUsd: out.costUsd, made: provider === "elevenlabs-made-voice" });
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    console.error(`[genai] tts ${ref} failed:`, msg);
    res.status(502).json({ error: "tts_failed", message: msg.slice(0, 300) });
  }
});

app.post("/jobs", (req, res) => {
  const { ref, kind, prompt, creator, params } = req.body ?? {};
  if (typeof ref !== "string" || !ref || (kind !== "model" && kind !== "animate" && !isMediaKind(kind)) || typeof prompt !== "string") {
    return res.status(400).json({ error: "bad_request" });
  }
  const clean = prompt.trim().slice(0, kind === "voice" ? 1200 : 600);
  if (!clean) return res.status(400).json({ error: "empty_prompt" });
  const existing = db.prepare("SELECT id FROM jobs WHERE ref = ?").get(ref) as { id: string } | undefined;
  if (existing) return res.json({ jobId: existing.id });
  // 18+ files (sync-service's rater called the ask adult, in an 18+ world, for a player its adult gate allows)
  const adult = req.body?.adult === true;
  const adultProvider = adult ? adultProviderFor(kind) : null;
  if (adult && !adultProvider) return res.status(503).json({ error: "adult_not_ready" });
  // Only the known options, as plain numbers/booleans/short names
  let p: Record<string, unknown> = {};
  if (kind === "animate") {
    const a = cleanAnimateParams(params);
    if (!a) return res.status(400).json({ error: "bad_params" });
    p = { ...a };
  } else if (params && typeof params === "object") {
    if (typeof params.seconds === "number" && Number.isFinite(params.seconds)) p.seconds = params.seconds;
    if (typeof params.loop === "boolean") p.loop = params.loop;
    if (params.instrumental === true) p.instrumental = true;
    if (typeof params.voice === "string" && /^[a-z]{2,16}$/.test(params.voice)) p.voice = params.voice;
    if (params.pose === "a-pose") p.pose = "a-pose";
  }
  const id = randomUUID();
  const now = Date.now();
  db.prepare(
    "INSERT INTO jobs (id, ref, kind, prompt, provider, creator, params, research_id, adult, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)",
  ).run(id, ref, kind, clean, (adultProvider ?? providerFor(kind)).name, typeof creator === "string" ? creator.slice(0, 80) : null,
    Object.keys(p).length ? JSON.stringify(p) : null, researchIdOf(req.body?.researchId), adult ? 1 : 0, now, now);
  pumpJobs();
  res.json({ jobId: id });
});

app.get("/jobs/:id", (req, res) => {
  const row = db.prepare("SELECT * FROM jobs WHERE id = ?").get(req.params.id) as unknown as JobRow | undefined;
  if (!row) return res.status(404).json({ error: "not_found" });
  res.json({
    jobId: row.id, ref: row.ref, status: row.status, progress: row.progress,
    asset: row.asset, costUsd: row.cost_usd, error: row.error, attempts: row.attempts,
    rating: row.asset ? ratingOf(db, row.asset) : null, prompt: row.prompt, adult: !!row.adult,
  });
});

app.get("/library", (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.slice(0, 80) : "";
  const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit ?? "50"), 10) || 50));
  // One kind or a few, comma-separated (?kind=sound,music,voice); anything unknown is dropped, nothing left = models
  const raw = typeof req.query.kind === "string" ? req.query.kind.split(",").slice(0, 5) : [];
  const kinds = [...new Set(raw.filter((k) => k === "model" || isMediaKind(k)))];
  res.json({ assets: listLibrary(db, q, limit, kinds.length ? kinds : "model"), cdn: CDN_URL || null });
});

// Trash + shared thumbnails (sync-service checks who may call these). Removal never deletes; only purge does.
const SHA = /^[a-f0-9]{64}$/;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// Ratings (2026-11-10): sync-service's output check sets them; only ever raised unless admin
app.get("/library/unrated", (req, res) => {
  const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit ?? "10"), 10) || 10));
  res.json({ assets: listUnrated(db, limit) });
});
app.post("/library/:sha/rating", (req, res) => {
  const { rating, admin } = req.body ?? {};
  if (!SHA.test(req.params.sha) || !RATINGS.includes(rating) || rating === "unrated") return res.status(400).json({ error: "bad_request" });
  const now = rateAsset(db, req.params.sha, rating as Rating, { admin: admin === true });
  if (!now) return res.status(404).json({ error: "not_found" });
  if (now === "blocked") void quarantineBlocked(db, req.params.sha).catch((err) => console.error(`[library] quarantine ${req.params.sha.slice(0, 8)} failed:`, (err as Error).message));
  // Rated adult, by the output check of an 18+ job or by a person later: it has no public address from here on
  if (now === "adult") void makePrivate(db, ASSET_DIR, req.params.sha).catch((err) => console.error(`[library] private move ${req.params.sha.slice(0, 8)} failed:`, (err as Error).message));
  res.json({ rating: now });
});
// The facts of a blocked file for the report sheet (sync-service's report-facts.ts): the row, never the file or its words
app.get("/library/:sha/facts", (req, res) => {
  if (!SHA.test(req.params.sha)) return res.status(400).json({ error: "bad_request" });
  const facts = blockedFileFacts(db, req.params.sha);
  if (!facts) return res.status(404).json({ error: "not_found" });
  res.set("Cache-Control", "no-store").json({ facts });
});
app.post("/library/:sha/thumb", async (req, res) => {
  const sha = req.params.sha;
  const pngBase64 = req.body?.pngBase64;
  if (!SHA.test(sha) || typeof pngBase64 !== "string" || pngBase64.length === 0 || pngBase64.length > 220_000) {
    return res.status(400).json({ error: "bad_request" });
  }
  const row = db.prepare("SELECT file, thumb FROM library WHERE sha = ? AND removed_at IS NULL").get(sha) as { file: string; thumb: number } | undefined;
  if (!row) return res.status(404).json({ error: "not_found" });
  if (row.thumb) return res.json({ ok: true, already: true });
  let buf: Buffer;
  try {
    buf = Buffer.from(pngBase64, "base64");
  } catch {
    return res.status(400).json({ error: "bad_png" });
  }
  if (buf.length < 64 || buf.length > 160_000 || !buf.subarray(0, 8).equals(PNG_MAGIC)) {
    return res.status(400).json({ error: "bad_png" });
  }
  try {
    writeFileSync(join(ASSET_DIR, `${sha}.png`), buf);
    await uploadThumb(db, ASSET_DIR, row.file);
    res.json({ ok: true });
  } catch (err) {
    console.error("[library] thumb save failed:", (err as Error).message);
    res.status(500).json({ error: "save_failed" });
  }
});
app.post("/library/:sha/remove", (req, res) => {
  const { by, onlyCreator } = req.body ?? {};
  if (!SHA.test(req.params.sha) || typeof by !== "string" || (onlyCreator !== undefined && typeof onlyCreator !== "string")) {
    return res.status(400).json({ error: "bad_request" });
  }
  const ok = removeAsset(db, req.params.sha, by, onlyCreator);
  res.status(ok ? 200 : 404).json({ ok });
});
/**
 * POST /forget { playerIds } → { genai_jobs, genai_library, genai_trash }
 * A player was deleted (sync-service erase-player.ts): see forget.ts for what goes and what stays.
 */
app.post("/forget", async (req, res) => {
  const ids = req.body?.playerIds;
  if (!Array.isArray(ids) || ids.length > 200 || ids.some((id) => typeof id !== "string")) return res.status(400).json({ error: "bad_request" });
  try {
    res.json(await forgetMakers(db, ids as string[], (sha) => purgeAsset(db, ASSET_DIR, sha)));
  } catch (err) {
    console.error("[forget] failed:", (err as Error).message);
    res.status(500).json({ error: "forget_failed" });
  }
});
app.get("/trash", (_req, res) => res.json({ assets: listTrash(db), cdn: CDN_URL || null }));
app.post("/trash/:sha/restore", (req, res) => {
  const ok = SHA.test(req.params.sha) && restoreAsset(db, req.params.sha);
  res.status(ok ? 200 : 404).json({ ok });
});
app.delete("/trash/:sha", async (req, res) => {
  try {
    const ok = SHA.test(req.params.sha) && (await purgeAsset(db, ASSET_DIR, req.params.sha));
    res.status(ok ? 200 : 404).json({ ok });
  } catch (err) {
    console.error("[library] purge failed:", (err as Error).message);
    res.status(500).json({ error: "purge_failed", message: (err as Error).message.slice(0, 200) });
  }
});

/**
 * GET /assets/adult/<sha>.(webp|mp3|wav): an 18+ file, from the private home (2026-12-23).
 * Only sync-service can reach this service, and it asks here only for a player its adult gate
 * allows (creations.ts → handleAdultAssets) or for the output check. Never a redirect to the
 * CDN (the private home has no public address), and whoever is handed the bytes is told not to
 * keep them. A blocked file is gone; a file that isn't private isn't here.
 */
app.get("/assets/adult/:file", async (req, res) => {
  const file = req.params.file;
  if (!/^[a-f0-9]{64}\.(webp|mp3|wav)$/.test(file) || !isPrivate(db, file)) return res.status(404).end();
  if (ratingOf(db, file) === "blocked") return res.status(410).end();
  const got = await openPrivate(ASSET_DIR, file);
  if (!got) return res.status(404).end();
  res.setHeader("Content-Type", MEDIA_EXT[file.split(".").pop()!] ?? "application/octet-stream");
  res.setHeader("Cache-Control", "private, no-store");
  if (got.bytes !== null) res.setHeader("Content-Length", String(got.bytes));
  got.stream.on("error", () => res.destroy()).pipe(res);
});

app.get("/assets/:file", (req, res) => {
  const file = req.params.file;
  // Blocked by the output check: never served again (unrated stays reachable so it can be checked)
  if (/^[a-f0-9]{64}\.\w+$/.test(file) && ratingOf(db, file.replace(/\.png$/, ".glb")) === "blocked") return res.status(410).end();
  // An 18+ file has no public address: it is only ever served from the private home (above)
  if (/^[a-f0-9]{64}\.\w+$/.test(file) && isPrivate(db, file)) return res.status(404).end();
  if (/^[a-f0-9]{64}\.(webp|mp3|wav)$/.test(file)) {
    // Pictures + sounds: one copy, under media/. CloudFront may read media/ only after the
    // assets stack update (cloudformation-assets.yml); until MEDIA_CDN=1 the box serves its copy.
    const m = db.prepare("SELECT s3 FROM library WHERE file = ?").get(file) as { s3: number } | undefined;
    if (CDN_URL && m?.s3 && process.env.MEDIA_CDN === "1") {
      res.setHeader("Cache-Control", "public, max-age=300");
      return res.redirect(302, `${CDN_URL}/media/${file}`);
    }
    const mp = join(ASSET_DIR, file);
    if (!existsSync(mp)) return res.status(404).end();
    res.setHeader("Content-Type", MEDIA_EXT[file.split(".").pop()!] ?? "application/octet-stream");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    return createReadStream(mp).pipe(res);
  }
  if (!/^[a-f0-9]{64}\.(glb|png)$/.test(file)) return res.status(404).end();
  if (file.endsWith(".png")) {
    // A model's thumbnail. In the library bucket: send the client to the CDN
    const t = db.prepare("SELECT thumb FROM library WHERE file = ?").get(file.replace(/\.png$/, ".glb")) as { thumb: number } | undefined;
    if (CDN_URL && t?.thumb) {
      res.setHeader("Cache-Control", "public, max-age=300");
      return res.redirect(302, `${CDN_URL}/models/${file}?c=2`);
    }
    const png = join(ASSET_DIR, file);
    if (!existsSync(png)) return res.status(404).end();
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    return createReadStream(png).pipe(res);
  }
  const served = servedModel(file);
  if (!served) return res.status(404).end();
  if ("url" in served) {
    // Short-lived redirect: which copy to serve (web-optimized vs original) can change
    res.setHeader("Cache-Control", "public, max-age=300");
    return res.redirect(302, served.url);
  }
  res.setHeader("Content-Type", "model/gltf-binary");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  createReadStream(served.path).pipe(res);
});

/**
 * The copy of a model a phone is given right now: the CDN's when it is in the library bucket
 * (cached at the edge, survives the box), else this box's; the web copy when there is one.
 * `web` = it is a web copy, so its bytes are not what the file's name hashes to.
 */
function servedModel(file: string): ({ url: string } | { path: string }) & { web: boolean; bytes: number } | null {
  const row = db.prepare("SELECT s3, opt, bytes FROM library WHERE file = ?").get(file) as { s3: number; opt: number; bytes: number } | undefined;
  if (CDN_URL && row?.s3) return { url: `${CDN_URL}/models/${row.opt ? "opt/" : ""}${file}?c=2`, web: !!row.opt, bytes: row.bytes };
  const optFile = join(ASSET_DIR, "opt", file);
  if (existsSync(optFile)) return { path: optFile, web: true, bytes: 0 };
  const path = join(ASSET_DIR, file);
  return existsSync(path) ? { path, web: false, bytes: row?.bytes ?? statSync(path).size } : null;
}

/**
 * GET /assets/<sha>.glb|mp3|wav/digest → { sha256, bytes }: what the copy served above hashes to.
 * For phones that take a model or a sound from the phone beside them and must check it
 * (web-digest.ts, shared/peer-files.ts). They ask here before they ask the other phone.
 * It answers for exactly the files, and to exactly the callers, that the route above serves:
 * **when 18+ assets get gated delivery (Phase 07), gate this the same way**, since the hash
 * is what lets a phone accept the file from a peer.
 */
const webDigests = new WebDigests();
app.get("/assets/:file/digest", async (req, res) => {
  const file = req.params.file;
  if (!/^[a-f0-9]{64}\.(glb|mp3|wav)$/.test(file)) return res.status(404).end();
  // Blocked by the output check: no hash, so no phone takes it from another that still has it
  if (ratingOf(db, file) === "blocked") return res.status(410).end();
  // An 18+ file: no hash either, so it is never passed from phone to phone (it is gated like the file itself)
  if (isPrivate(db, file)) return res.status(404).end();
  if (!file.endsWith(".glb")) {
    // A sound is stored once, under its own hash. The answer is its name; what the asker learns is that it is still served
    const m = db.prepare("SELECT bytes FROM library WHERE file = ?").get(file) as { bytes: number } | undefined;
    const local = join(ASSET_DIR, file);
    if (!m && !existsSync(local)) return res.status(404).end();
    res.setHeader("Cache-Control", "public, max-age=300");
    return res.json({ sha256: file.slice(0, 64), bytes: m?.bytes ?? statSync(local).size });
  }
  const served = servedModel(file);
  if (!served) return res.status(404).end();
  // The original is stored under its own hash, so its name is the answer
  const answer = served.web ? await webDigests.get("url" in served ? { url: served.url } : { path: served.path }) : { sha256: file.slice(0, 64), bytes: served.bytes };
  if (!answer) return res.status(503).end();
  res.setHeader("Cache-Control", "public, max-age=300");
  res.json(answer);
});

const server = app.listen(PORT, HOST, () => {
  console.log(`[genai-service] listening on ${HOST}:${PORT} (model provider: ${providerFor("model").name})`);
});

function shutdown() {
  console.log("[genai-service] shutting down…");
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5_000);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

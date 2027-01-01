/**
 * Creations (Phase 07): the player-facing side of generation.
 *
 *   POST /api/player/create        { prompt, kind?, seconds?, loop? } → { jobId, estimate } | 402 { message }
 *                                  kind: model (default) | image | sound | music | voice (Rough Draft M5)
 *   GET  /api/player/create/:jobId                  → { status, progress, assetUrl?, error? }
 *   POST /api/player/lore          { prompt, subject? } → { text, mana } (synchronous, short)
 *   GET  /assets/:sha256.(glb|png|webp|mp3|wav)     → proxied from genai-service (public, immutable). Never an 18+ file
 *   GET  /assets/adult/:sha256.(webp|mp3|wav)?p=<pass> → an 18+ file, for a player the adult gate allows (adult-files.ts)
 *
 * Mana: reserve the estimate at admission (Phase 05 requestDraw), then settle
 * the actual cost when the job completes, or release it if it fails. The
 * provider work happens in genai-service (internal, GENAI_URL).
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { RoomManager } from "./rooms.js";
import { getDb } from "./persistence.js";
import type { PlayerProgress } from "../../../shared/crdt-schema.js";
import { rateOutput } from "./output-gate.js";
import { approveText } from "./approved-text.js";
import { isAdultFile, markAdultFile } from "./adult-files.js";
import { adultGate } from "./adult-gate.js";
import { checkCreation, chargeCheck, SAFETY_MODEL } from "./safety.js";
import { tryResearchId } from "./research.js";
import { isMakeKind, makeEstimate, clampSeconds, MAKE_SKILL, VOICE_MAX_CHARS, type MakeKind } from "../../../shared/make-costs.js";
import { isVoiceId } from "../../../shared/life.js";

const GENAI_URL = process.env.GENAI_URL ?? "http://genai-service:3001";
/** Calls to genai-service. Tests swap it. */
let genai: typeof fetch = (...a) => fetch(...a);
export function setGenaiFetchForTests(fn: typeof fetch | null): void {
  genai = fn ?? ((...a) => fetch(...a));
}

/**
 * "A player is here": asks the genai service to have Aweborn's own GPU box awake
 * before anyone asks for a file (genai gpu.ts). Called when a player enters a
 * world. At most one call a minute; off unless GPU_WAKE_ON_ARRIVAL=1.
 */
const GPU_WAKE_EVERY_MS = 60_000;
let lastGpuWake = 0;
export function wakeGpuForArrival(now = Date.now(), on = process.env.GPU_WAKE_ON_ARRIVAL === "1"): boolean {
  if (!on || now - lastGpuWake < GPU_WAKE_EVERY_MS) return false;
  lastGpuWake = now;
  void genai(`${GENAI_URL}/gpu/wake`, { method: "POST", signal: AbortSignal.timeout(5000) }).catch(() => {});
  return true;
}

/** Meshy preview + texture refine ≈ $0.60 (30 credits × $0.02) × K = 100 → 60 mana. */
export const MODEL_ESTIMATE_MANA = 60;

/** The character's chapter/level for admission (Rough Draft M3: was a provisional "everyone is chapter 5"). */
const progressOf = (rooms: RoomManager, playerId: string): PlayerProgress => rooms.progress.playerProgress(playerId);

interface Creation {
  ref: string;
  playerId: string;
  settled: boolean;
  /** What was made (older rows: model). */
  kind?: MakeKind;
  /** Made as an 18+ file: the rater called the ask adult, in an 18+ world, for a player the adult gate allows. */
  adult?: boolean;
  /** The 18+ world it was asked for in (18+ files only): it comes to hold adult content when the file is ready. */
  worldId?: string;
}

/** jobId → creation, persisted so a restart can still settle or release its hold. */
let ready = false;
function table() {
  const d = getDb();
  if (!ready) {
    d.exec(`CREATE TABLE IF NOT EXISTS creations (
      job_id TEXT PRIMARY KEY, ref TEXT NOT NULL, player_id TEXT NOT NULL,
      settled INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`);
    try { d.exec("ALTER TABLE creations ADD COLUMN kind TEXT"); } catch { /* already there */ }
    // 18+ files (2026-12-23): the tag on the job, and the world it was made in
    try { d.exec("ALTER TABLE creations ADD COLUMN adult INTEGER NOT NULL DEFAULT 0"); } catch { /* already there */ }
    try { d.exec("ALTER TABLE creations ADD COLUMN world_id TEXT"); } catch { /* already there */ }
    // The sweeper's lookups (sweepCreations)
    d.exec("CREATE INDEX IF NOT EXISTS creations_open ON creations (settled, created_at)");
    d.exec("CREATE INDEX IF NOT EXISTS creations_ref ON creations (ref)");
    ready = true;
  }
  return d;
}
const creations = {
  get(jobId: string): Creation | undefined {
    const r = table().prepare("SELECT ref, player_id, settled, kind, adult, world_id FROM creations WHERE job_id = ?").get(jobId) as
      | { ref: string; player_id: string; settled: number; kind: string | null; adult: number; world_id: string | null } | undefined;
    return r
      ? { ref: r.ref, playerId: r.player_id, settled: !!r.settled, kind: isMakeKind(r.kind) ? r.kind : "model", ...(r.adult ? { adult: true, worldId: r.world_id ?? undefined } : {}) }
      : undefined;
  },
  set(jobId: string, c: Creation): void {
    table().prepare("INSERT OR REPLACE INTO creations (job_id, ref, player_id, settled, kind, adult, world_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(jobId, c.ref, c.playerId, c.settled ? 1 : 0, c.kind ?? "model", c.adult ? 1 : 0, c.adult ? c.worldId ?? null : null, Date.now());
  },
  markSettled(jobId: string): void {
    table().prepare("UPDATE creations SET settled = 1 WHERE job_id = ?").run(jobId);
  },
};

type Json = (status: number, body: unknown) => void;

/** GET /api/player/mana: this player's allowance, usage and averages, plus the universe flow. Read-only. */
export function manaStatus(rooms: RoomManager, playerId: string, json: Json, guest = false): void {
  const now = Date.now();
  const usage = rooms.mana.playerUsage(playerId, now - 7 * 24 * 60 * 60 * 1000);
  const { available, ...status } = rooms.admission.status(playerId, progressOf(rooms, playerId));
  return json(200, {
    ...status,
    guest,
    remaining: available,
    held: usage.held,
    week: { plan: usage.plan, model: usage.model, media: usage.media },
    recent: usage.recent,
    pool: { creative: rooms.mana.state().creative, available: rooms.mana.available() },
  });
}

/** Body of POST /api/player/create. Media fields are ignored for models. `alive`: a model meant to come alive (A-pose). */
export interface CreateRequest { prompt?: unknown; kind?: unknown; seconds?: unknown; loop?: unknown; voice?: unknown; alive?: unknown }

/** What a player the adult gate allows is told when an 18+ ask is for a kind that can't be made as 18+ yet. */
export const ADULT_NOT_READY = "18+ pictures, models and sounds aren’t open yet. 18+ words are: write lore, or give a creation a mind.";

export async function startCreation(
  rooms: RoomManager, playerId: string, body: CreateRequest | null, json: Json,
  /** Set only in an 18+ world for a player the adult gate allows (index.ts): the world the ask is made in. */
  adultHere?: { worldId: string } | null,
): Promise<void> {
  let kind: Exclude<MakeKind, "lore"> = "model";
  if (body?.kind !== undefined) {
    if (!isMakeKind(body.kind) || body.kind === "lore") return json(400, { error: "bad_kind" });
    kind = body.kind;
  }
  const max = kind === "voice" ? VOICE_MAX_CHARS : 600;
  const text = typeof body?.prompt === "string" ? body.prompt.trim().slice(0, max) : "";
  if (!text) return json(400, { error: "empty_prompt" });
  const params: Record<string, number | boolean | string> = {};
  if (kind === "sound" || kind === "music") params.seconds = clampSeconds(kind, body?.seconds);
  if (kind === "sound") params.loop = body?.loop === true;
  if (kind === "voice" && isVoiceId(body?.voice)) params.voice = body.voice;
  if (kind === "model" && body?.alive === true) params.pose = "a-pose";
  const estimate = makeEstimate(kind, { seconds: params.seconds as number | undefined, chars: text.length });

  const ref = `create:${randomUUID()}`;
  const decision = rooms.admission.requestDraw({ playerId, ref, estimate, progress: progressOf(rooms, playerId) });
  if (!decision.ok) return json(402, { error: decision.reason, message: decision.message, remainingToday: decision.remainingToday });

  // Safety before any provider ever sees it (M1). The all-ages check decides first, in every world:
  // whatever it passes is made the way it always was, by the makers for everyone.
  const surface = kind === "model" ? "make" : `make:${kind}`;
  // A music prompt is also refused when it names an artist, a song, an album or a label, or quotes lyrics
  // (the music maker's own rule for what we send it; safety.ts), in every world and by both checks.
  const music = kind === "music";
  const safe = await checkCreation(playerId, surface, [text], ref, { music });
  chargeCheck(rooms.mana, playerId, ref, safe.costUsd);
  let asAdult = false;
  if (!safe.ok) {
    const adultKind = safe.category === "sexual" || safe.category === "gore" || safe.category === "profanity";
    if (!adultHere || !adultKind) {
      rooms.mana.release(ref);
      return json(422, { error: "unsafe", category: safe.category, message: safe.message, suggestion: safe.suggestion || undefined });
    }
    // In an 18+ world, for a player the adult gate allows (18+ step 2 for files, 2026-12-23): the rater
    // decides instead. Only the hard lines are refused; everything else it reads is made as an 18+ file,
    // by the 18+ maker, on the private path. It is never sent to a maker for everyone.
    const rated = await checkCreation(playerId, `${surface}:18`, [text], `${ref}:18`, { adult: true, music });
    chargeCheck(rooms.mana, playerId, `${ref}:18`, rated.costUsd);
    if (!rated.ok) {
      rooms.mana.release(ref);
      return json(422, { error: "unsafe", category: rated.category, message: rated.message, suggestion: rated.suggestion || undefined });
    }
    asAdult = true;
  }

  try {
    const jobId = await startJob(ref, playerId, text, kind, params, asAdult ? { adult: true, worldId: adultHere!.worldId } : undefined);
    return json(200, { jobId, kind, estimate, remainingToday: decision.remainingToday, ...(asAdult ? { adult: true } : {}) });
  } catch (err) {
    rooms.mana.release(ref);
    // No 18+ maker for this kind (genai's ADULT_FILE_PROVIDER is unset, or it is a model): the plain not-yet answer
    if (asAdult && (err as Error).message === "adult_not_ready") {
      return json(422, { error: "adult_not_ready", category: safe.ok ? undefined : safe.category, message: ADULT_NOT_READY });
    }
    console.error("[create] genai unavailable:", (err as Error).message);
    return json(503, { error: "genai_unavailable", message: "Creation is resting right now. Try again soon." });
  }
}

/**
 * Start a job for a hold that's already reserved (`ref`). The status route
 * settles or releases it. Throws if genai is unreachable (caller releases).
 */
export async function startJob(
  ref: string, playerId: string, prompt: string, kind: Exclude<MakeKind, "lore"> | "animate" = "model", params?: Record<string, unknown>,
  /** Make it as an 18+ file (startCreation decides). Throws `adult_not_ready` when genai has no 18+ maker for this kind. */
  tag?: { adult: true; worldId: string },
): Promise<string> {
  const res = await genai(`${GENAI_URL}/jobs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ref, kind, prompt: prompt.slice(0, kind === "voice" ? VOICE_MAX_CHARS : 600), creator: playerId, params, researchId: tryResearchId(playerId),
      ...(tag ? { adult: true } : {}),
    }),
  });
  const body = (await res.json().catch(() => ({}))) as { jobId?: string; error?: string };
  if (tag && body.error === "adult_not_ready") throw new Error("adult_not_ready");
  if (!res.ok || !body.jobId) throw new Error(`genai ${res.status}`);
  creations.set(body.jobId, { ref, playerId, settled: false, kind: kind === "animate" ? "model" : kind, ...(tag ? { adult: true, worldId: tag.worldId } : {}) });
  return body.jobId;
}

interface JobView {
  status: string; progress: number; asset: string | null; costUsd: number | null; error: string | null;
  /** The output check's rating of the finished file (null: not catalogued, e.g. a rig). */
  rating?: string | null; prompt?: string;
}

/**
 * Output gate (2026-11-10): a finished file isn't handed out (or to the done hooks) until
 * the output check has rated it. Blocked → the job reads as failed; check unavailable →
 * it still reads as running, and the next poll or sweep tries again.
 */
async function gateJob(c: Creation, j: JobView): Promise<JobView> {
  if (c.adult) return gateAdultJob(c, j);
  if (j.status !== "complete" || !j.asset || !j.rating || j.rating === "everyone") return j;
  if (j.rating === "unrated") {
    const r = await rateOutput({ sha: j.asset.replace(/\.\w+$/, ""), file: j.asset, kind: c.kind ?? "model", prompt: j.prompt ?? "" }, c.playerId);
    if (r === "everyone") return j;
    if (r === "unavailable") return { ...j, status: "running", progress: Math.max(j.progress ?? 0, 99) };
  }
  return { ...j, status: "failed", asset: null, error: "unsafe_output" };
}

/**
 * The same gate for a file made as 18+: it is handed out once the output check has rated it
 * `adult` (rating mode: only a hard line blocks it). Anything else, a hard-line hit or a rating
 * this path should never see, reads as failed. A finished 18+ job with no rating at all isn't
 * catalogued yet: it keeps reading as running.
 */
async function gateAdultJob(c: Creation, j: JobView): Promise<JobView> {
  if (j.status !== "complete" || !j.asset) return j;
  const waiting = { ...j, status: "running", progress: Math.max(j.progress ?? 0, 99) };
  if (!j.rating) return waiting;
  if (j.rating === "adult") {
    markAdultFile(j.asset);
    return j;
  }
  if (j.rating !== "blocked") {
    // Unrated, or the same bytes once passed for everyone: rated as an 18+ file now (the tag is only ever added)
    const r = await rateOutput({ sha: j.asset.replace(/\.\w+$/, ""), file: j.asset, kind: c.kind ?? "image", prompt: j.prompt ?? "" }, c.playerId, { adult: true });
    if (r === "adult") return j;
    if (r === "unavailable") return waiting;
  }
  return { ...j, status: "failed", asset: null, error: "unsafe_output" };
}

/**
 * An 18+ file is ready: before its name is handed to anyone, it is on this service's list (so
 * no world for everyone keeps it and the public route never serves it) and the world it was
 * made in is marked as holding adult content (so it can be placed there, and from then on the
 * adult gate decides who enters). Asked on every poll; both marks happen once.
 */
function admitAdultFile(rooms: RoomManager, c: Creation, j: JobView): void {
  if (!c.adult || j.status !== "complete" || !j.asset) return;
  markAdultFile(j.asset);
  const gate = adultGate();
  if (c.worldId && gate?.markWorld(c.worldId)) {
    const left = rooms.recheckAdultWorld(c.worldId);
    console.log(`[adult] world ${c.worldId} now holds adult content (${left} put out)`);
  }
}

/** Who started a job, for what (planner.ts: a finished world-music job sets the world's music). */
export function creationOf(jobId: string): { ref: string; playerId: string; kind: string } | undefined {
  const c = creations.get(jobId);
  return c ? { ref: c.ref, playerId: c.playerId, kind: c.kind ?? "model" } : undefined;
}

/** Called once when a job settles (minds.ts applies a finished rig to its object; a failure tells it too). */
type DoneHook = (jobId: string, outcome: { ok: true; asset: string } | { ok: false; error: string }) => void;
const doneHooks: DoneHook[] = [];
export function onCreationDone(fn: DoneHook): void {
  doneHooks.push(fn);
}

/** Settle a finished job's hold (or release a failed one's). Idempotent per job. */
function reconcile(rooms: RoomManager, jobId: string, c: Creation, j: JobView): void {
  if (c.settled) return;
  const kind = c.kind ?? "model";
  if (j.status === "complete") {
    const mana = Math.max(0, (j.costUsd ?? 0) * 100);
    rooms.mana.settle(c.ref, mana, kind);
    creations.markSettled(jobId);
    rooms.progress.creation(c.playerId, mana, jobId, MAKE_SKILL[kind]);
    if (j.asset) for (const h of doneHooks) h(jobId, { ok: true, asset: j.asset });
  } else if (j.status === "failed" && j.error === "unsafe_output") {
    // Blocked by the output check: the provider really ran, so its cost is drawn (otherwise a
    // blocked result would be a free generation), but nothing is handed out
    rooms.mana.settle(c.ref, Math.max(0, (j.costUsd ?? 0) * 100), `${kind} blocked`);
    creations.markSettled(jobId);
    for (const h of doneHooks) h(jobId, { ok: false, error: "unsafe_output" });
  } else if (j.status === "failed") {
    rooms.mana.release(c.ref); // failed generations draw nothing
    creations.markSettled(jobId);
    for (const h of doneHooks) h(jobId, { ok: false, error: j.error ?? "" });
  }
}

/** What to tell the maker when a job fails (rigging refuses shapes it can't find a body in). */
export function failureMessage(error: string | null): string {
  if (error === "unsafe_output") return "That came out as something we can't show here. Try describing it another way.";
  if (error && /rigging 422|not_riggable|pose estimation|not.*humanoid/i.test(error)) {
    return "That shape couldn't be given a skeleton (it needs two legs and two arms). It can still breathe and roam: try Alive. Nothing was drawn.";
  }
  // A short reason the maker can act on (playtest 2026-11-08: two of three models failed
  // "with no reason"). The full error stays with the job in genai-service.
  if (error && /timed? ?out|ETIMEDOUT|deadline|took too long/i.test(error)) return "It took too long. Nothing was drawn. Try again.";
  if (error && /\b(429|502|503|504)\b|rate.?limit|overload|capacity|busy|ECONNRESET|ECONNREFUSED|fetch failed/i.test(error)) {
    return "The forge was busy. Nothing was drawn. Try again in a minute.";
  }
  if (error && /safety|moderat|refus|blocked|content.?policy|unsafe/i.test(error)) {
    return "The maker wouldn't make that. Nothing was drawn. Try other words.";
  }
  if (error && /started \d+ times|giving up|out of retries|retries/i.test(error)) return "It kept failing. Nothing was drawn. Try again later.";
  return "It didn't take. Nothing was drawn.";
}

export async function creationStatus(rooms: RoomManager, playerId: string, jobId: string, json: Json): Promise<void> {
  const c = creations.get(jobId);
  if (!c || c.playerId !== playerId) return json(404, { error: "not_found" });
  const res = await genai(`${GENAI_URL}/jobs/${encodeURIComponent(jobId)}`).catch(() => null);
  if (!res?.ok) return json(503, { error: "genai_unavailable" });
  const j = await gateJob(c, (await res.json()) as JobView);
  admitAdultFile(rooms, c, j);
  if (j.status !== "running") reconcile(rooms, jobId, c, j);
  return json(200, {
    status: j.status,
    kind: c.kind ?? "model",
    progress: j.progress,
    asset: j.status === "complete" ? j.asset : undefined,
    // An 18+ file: the app loads it through the gate (src/lib/adultFiles.ts)
    adult: c.adult && j.status === "complete" ? true : undefined,
    error: j.status === "failed" ? failureMessage(j.error) : undefined,
  });
}

/** Jobs younger than this are left to the maker's own polling. */
const SWEEP_AFTER_MS = 3 * 60_000;
/** A job genai no longer knows (lost in a restart) is released after this long. */
const LOST_AFTER_MS = 60 * 60_000;
/** Per sweep, so a backlog can't hammer genai. */
const SWEEP_BATCH = 25;

/** No generation runs this long: a hold this old is stuck, and goes back. */
const STALE_HOLD_MS = 6 * 60 * 60_000;

/**
 * Holds used to settle only when the maker's browser polled the status
 * route, so a closed tab left its estimate held forever. This settles or
 * releases unsettled jobs nobody is watching, a bounded batch per call
 * (index.ts runs it every minute). It also returns any hold older than
 * STALE_HOLD_MS (covers holds with no job row at all).
 */
export async function sweepCreations(rooms: RoomManager, now = Date.now()): Promise<{ settled: number; released: number }> {
  let settled = 0, released = 0;
  for (const ref of rooms.mana.staleHolds(now - STALE_HOLD_MS)) {
    if (rooms.mana.release(ref)) released++;
    table().prepare("UPDATE creations SET settled = 1 WHERE ref = ?").run(ref);
  }
  const rows = table()
    .prepare("SELECT job_id, created_at FROM creations WHERE settled = 0 AND created_at < ? ORDER BY created_at LIMIT ?")
    .all(now - SWEEP_AFTER_MS, SWEEP_BATCH) as { job_id: string; created_at: number }[];
  for (const r of rows) {
    const c = creations.get(r.job_id);
    if (!c || c.settled) continue;
    const res = await genai(`${GENAI_URL}/jobs/${encodeURIComponent(r.job_id)}`).catch(() => null);
    if (!res) return { settled, released }; // genai down: try again next sweep
    if (res.status === 404) {
      if (now - r.created_at > LOST_AFTER_MS) {
        rooms.mana.release(c.ref);
        creations.markSettled(r.job_id);
        released++;
      }
      continue;
    }
    if (!res.ok) continue;
    const j = await gateJob(c, (await res.json()) as JobView);
    if (j.status === "running") continue; // still being checked
    admitAdultFile(rooms, c, j);
    reconcile(rooms, r.job_id, c, j);
    if (j.status === "complete") settled++;
    else if (j.status === "failed") released++;
  }
  return { settled, released };
}

const LORE_MODEL = process.env.LORE_MODEL ?? SAFETY_MODEL;
const LORE_SYSTEM = `You write short in-world lore for Aweborn, a shared universe of player-made worlds.
Write 2–5 sentences (under 90 words) of evocative, original lore for what the player describes:
a legend, an inscription, a sign, a tale told about it. Wholesome and all-ages. No real people,
brands or existing franchises. Plain text only: no title, no quotes around it, no markdown.`;
/** Lore the rater passed as "adult", in an 18+ world (18+ step 4). Routed to an open-weight model on hosts whose terms allow adult fiction. */
export const ADULT_TEXT_MODEL = process.env.ADULT_TEXT_MODEL ?? "deepseek/deepseek-v4.1-flash";
const LORE_SYSTEM_ADULT = `You write short in-world lore for an 18+ world in Aweborn, a shared universe of player-made worlds. Every reader here is an adult who chose to see 18+ content.
Write 2–5 sentences (under 90 words) of evocative, original lore for what the player describes: a legend, an inscription, a sign, a tale told about it.
It may be sensual, erotic, dark, bloody or profane where the player asks for that; write it well, don't soften it and don't add warnings.
Always: every character in anything sexual is clearly an adult. Never anyone under 18 or childlike in sexual or suggestive writing. No real people, brands or existing franchises, no real personal details, no working instructions for real-world harm.
Plain text only: no title, no quotes around it, no markdown.`;

/** POST /api/player/lore: a short piece of lore (signs, plaques, world stories). Checked going in and coming out. */
export async function writeLore(
  rooms: RoomManager, playerId: string, body: { prompt?: unknown; subject?: unknown } | null, json: Json,
  /** Set only for an 18+ world and a player the adult gate allows: the words are rated, not refused. */
  adult?: { worldId: string; gate: { markWorld(worldId: string): boolean } },
): Promise<void> {
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim().slice(0, 400) : "";
  const subject = typeof body?.subject === "string" ? body.subject.trim().slice(0, 120) : "";
  if (!prompt) return json(400, { error: "empty_prompt" });
  const ref = `lore:${randomUUID()}`;
  const decision = rooms.admission.requestDraw({ playerId, ref, estimate: makeEstimate("lore"), progress: progressOf(rooms, playerId) });
  if (!decision.ok) return json(402, { error: decision.reason, message: decision.message, remainingToday: decision.remainingToday });

  let costUsd = 0;
  try {
    const ctx = { adult: !!adult };
    const inSafe = await checkCreation(playerId, "lore", [prompt, subject], ref, ctx);
    costUsd += inSafe.costUsd;
    if (!inSafe.ok) {
      rooms.mana.settle(ref, costUsd * 100, "lore safety");
      return json(422, { error: "unsafe", category: inSafe.category, message: inSafe.message, suggestion: inSafe.suggestion || undefined });
    }
    const res = await fetch(`${GENAI_URL}/llm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ref, maxTokens: 300, researchId: tryResearchId(playerId),
        // Only an ask the rater called adult goes to the adult model; everything else is written as it always was
        ...(inSafe.rating === "adult" ? { model: ADULT_TEXT_MODEL, adult: true } : { model: LORE_MODEL }),
        messages: [{ role: "system", content: inSafe.rating === "adult" ? LORE_SYSTEM_ADULT : LORE_SYSTEM }, { role: "user", content: subject ? `About: ${subject}\n${prompt}` : prompt }],
      }),
    });
    const out = (await res.json().catch(() => ({}))) as { content?: string; costUsd?: number; error?: string };
    if (!res.ok || typeof out.content !== "string") throw new Error(out.error ?? `genai ${res.status}`);
    costUsd += out.costUsd ?? 0;
    const text = out.content.replace(/^["'“”\s#*]+|["'“”\s*]+$/g, "").slice(0, 700);
    const outSafe = await checkCreation(playerId, "lore:out", [text], `${ref}:out`, ctx);
    costUsd += outSafe.costUsd;
    const mana = Math.round(costUsd * 100 * 1000) / 1000;
    rooms.mana.settle(ref, mana, "lore");
    if (!outSafe.ok || !text) return json(422, { error: "unsafe", message: "That lore didn't come out right. Try describing it another way." });
    rooms.progress.creation(playerId, mana, ref, "lore");
    // Adult if either the ask or what came back was rated so: the tag is only ever added
    const rating = inSafe.rating === "adult" || outSafe.rating === "adult" ? "adult" : "everyone";
    approveText(text, { adult: rating === "adult" }); // only checked words may go on a sign (world-authority.ts); adult words only in 18+ worlds
    if (rating === "adult" && adult && adult.gate.markWorld(adult.worldId)) {
      const left = rooms.recheckAdultWorld(adult.worldId);
      console.log(`[adult] world ${adult.worldId} now holds adult content (${left} put out)`);
    }
    return json(200, { text, mana, rating, remainingToday: decision.remainingToday });
  } catch (err) {
    // Whatever was really spent (safety calls) is drawn; the rest of the hold goes back
    if (costUsd > 0) rooms.mana.settle(ref, costUsd * 100, "lore failed");
    else rooms.mana.release(ref);
    console.error("[lore] failed:", (err as Error).message);
    return json(503, { error: "genai_unavailable", message: "The storyteller is resting. Try again soon." });
  }
}

/** Dev only: where assets missing locally can be found (e.g. https://sync.aweborn.org). Unset in prod. */
const ASSET_FALLBACK_URL = (process.env.ASSET_FALLBACK_URL ?? "").replace(/\/$/, "");

const ASSET_TYPES: Record<string, string> = {
  glb: "model/gltf-binary", png: "image/png", webp: "image/webp", mp3: "audio/mpeg", wav: "audio/wav",
};

/** Public, immutable asset proxy (content-addressed names only). */
export function handleAssets(req: IncomingMessage, res: ServerResponse): boolean {
  const m = /^\/assets\/([a-f0-9]{64}\.(glb|png|webp|mp3|wav))$/.exec(req.url?.split("?")[0] ?? "");
  if (!m) return false;
  res.setHeader("Access-Control-Allow-Origin", "*");
  // An 18+ file has no public address, and no hash for phones to pass it by (genai refuses both too:
  // two locks). It is served only by handleAdultAssets below.
  if (isAdultFile(m[1])) {
    res.writeHead(404, { "Cache-Control": "no-store" });
    res.end();
    return true;
  }
  // ?digest=1 on a model or a sound: what the copy served here hashes to, for a phone that is
  // handed the file by the phone beside it and must check it (shared/peer-files.ts). Same
  // route, so whatever gates a file here gates its hash too; a blocked file gets 410, not a hash.
  if ((m[2] === "glb" || m[2] === "mp3" || m[2] === "wav") && /(^|&)digest=1(&|$)/.test(req.url?.split("?")[1] ?? "")) {
    void fetch(`${GENAI_URL}/assets/${m[1]}/digest`, { signal: AbortSignal.timeout(25_000) })
      .then(async (up) => {
        if (!up.ok) {
          res.writeHead(up.status === 410 ? 410 : up.status === 503 ? 503 : 404);
          return void res.end();
        }
        const d = (await up.json()) as { sha256?: unknown; bytes?: unknown };
        if (typeof d.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(d.sha256)) {
          res.writeHead(502);
          return void res.end();
        }
        res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" });
        res.end(JSON.stringify({ sha256: d.sha256, bytes: typeof d.bytes === "number" ? d.bytes : 0 }));
      })
      .catch(() => {
        res.writeHead(502);
        res.end();
      });
    return true;
  }
  void fetch(`${GENAI_URL}/assets/${m[1]}`, { redirect: "manual" })
    .then((up) => {
      const loc = up.headers.get("location");
      if (up.status >= 300 && up.status < 400 && loc) {
        res.writeHead(302, { Location: loc, "Cache-Control": "public, max-age=300" });
        res.end();
        return;
      }
      if (!up.ok || !up.body) {
        // Dev only (unset in prod): a prod world pulled into the local DB
        // (scripts/dev/pull-prod-worlds.sh) references prod's assets.
        if (up.status === 404 && ASSET_FALLBACK_URL) {
          res.writeHead(302, { Location: `${ASSET_FALLBACK_URL}/assets/${m[1]}` });
          res.end();
          return;
        }
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { "Content-Type": ASSET_TYPES[m[2]], "Cache-Control": "public, max-age=31536000, immutable" });
      Readable.fromWeb(up.body as import("node:stream/web").ReadableStream).pipe(res);
    })
    .catch(() => {
      res.writeHead(502);
      res.end();
    });
  return true;
}

/**
 * GET /assets/adult/<sha256>.(webp|mp3|wav)?p=<pass>: an 18+ file, for a player the adult gate
 * allows (18+ step 3: gated delivery, 2026-12-23).
 *
 * `allowed(pass, req)` is index.ts's answer: the pass is live and the adult gate still allows
 * the account it was given to from this address (adult-files.ts). It is asked first, so the
 * route tells someone without a pass nothing about which files exist. The bytes come from
 * genai's private home and go out marked "private, no-store": nothing between here and the
 * player keeps a copy, and the app keeps none either.
 */
export function handleAdultAssets(req: IncomingMessage, res: ServerResponse, allowed: (pass: string | null, req: IncomingMessage) => boolean): boolean {
  const [path, query = ""] = (req.url ?? "").split("?");
  const m = /^\/assets\/adult\/([a-f0-9]{64}\.(webp|mp3|wav))$/.exec(path);
  if (!m) return false;
  // Pictures are drawn into WebGL and sounds decoded by script, both from another origin, so the
  // file must be readable cross-origin. The pass, not the origin, is what opens it.
  const head = { "Access-Control-Allow-Origin": "*", "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" };
  const end = (status: number): true => {
    res.writeHead(status, head);
    res.end();
    return true;
  };
  if (req.method !== "GET") return end(405);
  if (!allowed(new URLSearchParams(query).get("p"), req)) return end(403);
  if (!isAdultFile(m[1])) return end(404);
  void genai(`${GENAI_URL}/assets/adult/${m[1]}`)
    .then((up) => {
      if (!up.ok || !up.body) return void end(up.status === 410 ? 410 : 404);
      res.writeHead(200, { ...head, "Content-Type": ASSET_TYPES[m[2]] });
      Readable.fromWeb(up.body as import("node:stream/web").ReadableStream).pipe(res);
    })
    .catch(() => void end(502));
  return true;
}

/** Public library listing: GET /library?q=&limit= (proxied from genai-service). */
export function handleLibrary(req: IncomingMessage, res: ServerResponse): boolean {
  const url = req.url ?? "";
  if (!/^\/library(\?|$)/.test(url)) return false;
  res.setHeader("Access-Control-Allow-Origin", "*");
  void fetch(`${GENAI_URL}${url}`)
    .then(async (up) => {
      res.writeHead(up.status, { "Content-Type": "application/json", "Cache-Control": "public, max-age=15" });
      res.end(await up.text());
    })
    .catch(() => {
      res.writeHead(502);
      res.end();
    });
  return true;
}

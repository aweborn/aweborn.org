/**
 * Generation providers (Phase 07). Swappable: the mana cost comes from the
 * cost table (MANA_COSTS.md), not from which provider ran.
 *
 * - meshy: Meshy text-to-3D on API v2 (meshy.ts): one task makes the shape and its textures
 * - stub:  no key configured; returns a sample GLB after a short fake wait,
 *          so the whole loop (mana, jobs, client) can be built and tested
 */
import { writeFileSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { adultMediaProvider, isMediaKind, mediaProvider } from "./media.js";
import { animateProvider } from "./rig.js";
import { streamToFile } from "./download.js";
import { MESHY_KEY, POLL_MS, USD_PER_CREDIT, meshyCreate, meshyTask, reasonOf, sleep, type MeshyTask } from "./meshy.js";

export interface ProviderJob {
  id: string;
  prompt: string;
  /** Provider task id if one was already started (resume after restart). */
  providerTask: string | null;
  /** Per-kind options (media: seconds, loop). */
  params?: Record<string, unknown>;
  assetDir: string;
  onTask(task: string): void;
  onProgress(percent: number): void;
  archive(entry: Record<string, unknown>): void;
}

export interface ProviderResult {
  /** Content-addressed file name in assetDir (sha256.glb). */
  asset: string;
  costUsd: number;
}

export interface Provider {
  name: string;
  generate(job: ProviderJob): Promise<ProviderResult>;
}

/**
 * Which Meshy model makes the shape. Default meshy-6-lite (Alex, 2026-11-11: the full model
 * burned the monthly credits in ~27 models). Set MESHY_AI_MODEL=latest for Meshy's best.
 */
const MESHY_AI_MODEL = process.env.MESHY_AI_MODEL || "meshy-6-lite";
/**
 * Which model paints it. v2 asks for this by name (`texture_model`) where v1's refine step
 * took its preview's model: Lite textures Lite, `meshy-7` everything else (Meshy's own mapping).
 */
const MESHY_TEXTURE_MODEL = MESHY_AI_MODEL === "meshy-6-lite" ? "meshy-6-lite" : "meshy-7";
/** Shape + 2K texture when Meshy doesn't report credits: Lite 15, full 30 (MANA_COSTS.md). */
const MESHY_MODEL_CREDITS = MESHY_AI_MODEL === "meshy-6-lite" ? 15 : 30;

const TEXT_TO_3D = "text-to-3d";
/**
 * Per task. Meshy's texture pass alone took ~12 min on prod (haze tree, 2026-11-01)
 * and an overall 10 min budget failed a model Meshy then finished and billed.
 */
const TIMEOUT_MS = 20 * 60 * 1000;

/** Download a GLB and store it under its sha256 (dedupes identical files), streamed to disk (download.ts). */
async function storeGlb(url: string, assetDir: string): Promise<{ file: string; bytes: number }> {
  return streamToFile(url, assetDir, "glb", undefined, { toS3: true });
}

/**
 * Originals above this get their web copy from Meshy instead of from our box: the
 * optimizer decodes a model many times over in memory (library.ts skips files above
 * 30 MB), so a 313 MB tree would otherwise reach players at full size.
 */
const WEB_SOURCE_OVER_BYTES = 30 * 1024 * 1024;
/** Triangles in the web copy (matches optimize.ts MAX_TRIANGLES). */
const WEB_POLYCOUNT = 120_000;

/**
 * "Optimize while streaming" (Alex, 2026-11-01): mesh simplification needs the whole
 * mesh, so it can't run on a byte stream; instead Meshy does it on their side.
 * Remesh the finished model to ~120k triangles, stream that small file down, and keep
 * it as the source of the web copy (`websrc/<original>.glb`). The original is kept too.
 * Best effort: on any failure the original stays the only copy (as before).
 */
async function webSourceFromMeshy(job: ProviderJob, modelTask: string, original: string): Promise<number> {
  try {
    const body = { input_task_id: modelTask, target_formats: ["glb"], topology: "triangle", target_polycount: WEB_POLYCOUNT };
    const id = await meshyCreate(job, "meshy.remesh-web", "remesh", body, (status, why) => `meshy remesh-web ${status}: ${why}`);
    const started = Date.now();
    let waitMs = POLL_MS;
    for (;;) {
      if (Date.now() - started > TIMEOUT_MS) return 0;
      await sleep(waitMs);
      const { task: t, waitMs: next } = await meshyTask(id);
      waitMs = next;
      if (!t) continue;
      if (t.status === "FAILED" || t.status === "CANCELED") return 0;
      const url = t.output?.model_urls?.glb;
      if (t.status !== "SUCCEEDED") continue;
      if (!url) return 0;
      mkdirSync(join(job.assetDir, "websrc"), { recursive: true });
      const got = await streamToFile(url, join(job.assetDir, "websrc"), "glb", 200 * 1024 * 1024);
      // Named after the original so the optimizer finds it (optimize.ts webSourcePath)
      renameSync(join(job.assetDir, "websrc", got.file), join(job.assetDir, "websrc", original));
      job.archive({ call: "meshy.remesh-web.stored", original, bytes: got.bytes, credits: t.consumed_credits ?? null });
      return (t.consumed_credits ?? 5) * USD_PER_CREDIT;
    }
  } catch (err) {
    job.archive({ call: "meshy.remesh-web", error: (err as Error).message });
    return 0;
  }
}

/** Best-effort preview image, stored beside the model as <sha>.png (library thumbnail). */
async function storeThumb(url: string | null | undefined, glbName: string, assetDir: string): Promise<void> {
  if (!url) return;
  try {
    const res = await fetch(url);
    if (!res.ok) return;
    const path = join(assetDir, glbName.replace(/\.glb$/, ".png"));
    if (!existsSync(path)) writeFileSync(path, Buffer.from(await res.arrayBuffer()));
  } catch {
    /* thumbnails are optional */
  }
}

/** The request for one textured model. v2 refuses fields it doesn't know, so only documented ones. */
export function modelRequest(prompt: string, params?: Record<string, unknown>): Record<string, unknown> {
  // A creature meant to come alive is made in an A-pose: arms clear of the body rig cleanly
  // (arms-down models rig, but raised-arm clips stretch the skin; Lost colossus, 2026-11-01)
  const pose = params?.pose === "a-pose" ? { pose_mode: "a-pose" } : {};
  return {
    prompt,
    ai_model: MESHY_AI_MODEL,
    texture_model: MESHY_TEXTURE_MODEL,
    enable_pbr: true, // colour + metallic / roughness / normal maps
    target_formats: ["glb"], // the only file we keep (the default is five formats)
    ...pose,
  };
}

/** A model started before v2 as two tasks (preview, then refine). Read its type; null = made the v2 way. */
function legacyStage(t: MeshyTask): "preview" | "refine" | null {
  if (t.type === "text-to-3d-preview") return "preview";
  if (t.type === "text-to-3d-refine") return "refine";
  return null;
}

const meshy: Provider = {
  name: "meshy",
  async generate(job) {
    let task = job.providerTask;
    /**
     * Jobs that were mid-flight when v2 shipped (2026-12-22) carry v1's two-step ids: a bare
     * preview id, or `refine:<refine>:<preview>`. They finish the old way, which Meshy accepts
     * until 2027-03-15. Nothing new takes this path; delete it (and `legacyStage`) after that date.
     */
    let preview: string | null = null;
    if (task?.startsWith("refine:")) {
      const [refine, from] = task.slice(7).split(":");
      task = refine;
      preview = from || null;
    }
    if (!task) {
      task = await meshyCreate(job, "meshy.create", TEXT_TO_3D, modelRequest(job.prompt, job.params),
        (status, why) => `meshy create failed: ${status} ${why}`);
      job.onTask(task);
    }
    let started = Date.now();
    let waitMs = POLL_MS;
    for (;;) {
      if (Date.now() - started > TIMEOUT_MS) throw new Error(`meshy ${preview ? "refine" : "model"} timed out`);
      await sleep(waitMs);
      const got = await meshyTask(task);
      waitMs = got.waitMs;
      const t = got.task;
      if (!t) continue; // transient; keep polling until timeout
      const stage = legacyStage(t);
      const pct = t.progress ?? 0;
      job.onProgress(stage === "preview" ? pct / 2 : stage === "refine" ? 50 + pct / 2 : pct);
      if (t.status === "SUCCEEDED" && stage === "preview") {
        job.archive({ call: "meshy.result", task, response: t });
        const refine = await meshyCreate(job, "meshy.refine", TEXT_TO_3D, { mode: "refine", preview_task_id: task, enable_pbr: true },
          (status, why) => `meshy refine failed: ${status} ${why}`);
        preview = task;
        task = refine;
        started = Date.now(); // the texture pass gets its own clock
        job.onTask(`refine:${task}:${preview}`);
        continue;
      }
      if (t.status === "SUCCEEDED") {
        job.archive({ call: "meshy.result", task, response: t });
        const url = t.output?.model_urls?.glb;
        if (!url) throw new Error("meshy returned no glb");
        const { file: asset, bytes } = await storeGlb(url, job.assetDir);
        job.archive({ call: "meshy.stored", asset, bytes });
        await storeThumb(t.output?.thumbnail_url, asset, job.assetDir);
        // A huge original gets its (small) web copy remeshed by Meshy, not by our box
        const extra = bytes > WEB_SOURCE_OVER_BYTES && MESHY_KEY ? await webSourceFromMeshy(job, task, asset) : 0;
        // One v2 task reports the whole model; a pre-v2 refine reports only its texture pass
        const credits = stage === "refine" ? MESHY_MODEL_CREDITS : t.consumed_credits ?? MESHY_MODEL_CREDITS;
        return { asset, costUsd: Math.round((credits * USD_PER_CREDIT + (extra || 0)) * 100) / 100 };
      }
      if (t.status === "FAILED" || t.status === "CANCELED") {
        job.archive({ call: "meshy.result", task, response: t });
        // Start over on the next try (retry.ts); a pre-v2 texture pass retries from its finished shape
        throw Object.assign(new Error(`meshy ${t.status.toLowerCase()}: ${reasonOf(t.task_error)}`.trim()), {
          resumeTask: stage === "refine" ? preview : null,
        });
      }
    }
  },
};

const SAMPLE_GLB = "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/Duck/glTF-Binary/Duck.glb";

const stub: Provider = {
  name: "stub",
  async generate(job) {
    job.archive({ call: "stub.create", request: { prompt: job.prompt } });
    for (let p = 0; p <= 100; p += 25) {
      job.onProgress(p);
      await sleep(800);
    }
    return { asset: (await storeGlb(SAMPLE_GLB, job.assetDir)).file, costUsd: 0 };
  },
};

/**
 * The maker of a file asked for as 18+, or null when that kind isn't open as 18+ (media.ts
 * adultMediaProvider). Pictures and sounds only: a model has derived files (web copy, thumbnail,
 * rig) the private home doesn't carry yet, and an animation is made from a model.
 */
export function adultProviderFor(kind: string): Provider | null {
  return isMediaKind(kind) ? adultMediaProvider(kind) : null;
}

export function providerFor(kind: string): Provider {
  if (isMediaKind(kind)) return mediaProvider(kind);
  if (kind === "animate") return animateProvider();
  if (kind !== "model") throw new Error(`unsupported kind: ${kind}`);
  return MESHY_KEY ? meshy : stub;
}

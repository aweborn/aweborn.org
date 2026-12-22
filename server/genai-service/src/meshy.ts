/**
 * Meshy API v2 (2026-12-22; v1 stops working 2027-03-15).
 *
 * v2 makes every task type work the same way, so this file is the whole client:
 *
 *   create  POST /openapi/v2/<type>      → 202 + the task object (`id`; v1 gave `{ result }`)
 *   read    GET  /openapi/v2/tasks/<id>  → any task, whichever endpoint made it (v1 tasks too)
 *
 * A task's results sit under `output` (v1: top level, or `result` for rigs and clips);
 * `status`, `progress`, `consumed_credits` and `task_error` stay at the top. Unset values
 * are `null`, so check a URL before downloading it. Errors are one shape for requests and
 * failed tasks, `{ type, code, message, doc_url }`: act on `code`, not on `message`.
 * A request with a parameter v2 doesn't know is refused (400 `parameter_unknown`), where
 * v1 ignored it, so send only documented fields.
 *
 * Docs: https://docs.meshy.ai/en/api/migrate-to-v2 and …/migrate-to-v2/reference
 */
import type { ProviderJob } from "./providers.js";

export const MESHY_KEY = process.env.MESHY_API_KEY ?? "";
export const MESHY_API = "https://api.meshy.ai/openapi/v2";
/** What we price a Meshy credit at (MANA_COSTS.md). */
export const USD_PER_CREDIT = 0.02;

/** Between polls when Meshy sends no `Retry-After`. */
export const POLL_MS = 4000;
const POLL_MIN_MS = 2000;
const POLL_MAX_MS = 15_000;

export interface MeshyTaskError { type?: string | null; code?: string | null; message?: string | null }

export interface MeshyOutput {
  model_urls?: { glb?: string | null } | null;
  thumbnail_url?: string | null;
  rigged_character_glb_url?: string | null;
  animation_glb_url?: string | null;
}

export interface MeshyTask {
  id: string;
  /** `text-to-3d`, `remesh`, `rig`, `animate`; made before v2: `text-to-3d-preview`, `text-to-3d-refine`. */
  type?: string | null;
  status: string;
  progress?: number | null;
  consumed_credits?: number | null;
  task_error?: MeshyTaskError | null;
  output?: MeshyOutput | null;
}

/** A refused request, with its HTTP status and Meshy's error code. */
export class MeshyError extends Error {
  constructor(message: string, readonly status: number, readonly code: string | null) { super(message); }
}

const headers = () => ({ Authorization: `Bearer ${MESHY_KEY}`, "Content-Type": "application/json" });

/** "code: message" from an error body or a failed task (either part may be missing). */
export function reasonOf(e: MeshyTaskError | null | undefined): string {
  return [e?.code, e?.message].filter(Boolean).join(": ");
}

/** `Retry-After` (seconds) as a wait in ms, kept within sane bounds. */
export function pollDelay(retryAfter: string | null): number {
  const s = Number(retryAfter);
  if (!retryAfter || !Number.isFinite(s) || s <= 0) return POLL_MS;
  return Math.max(POLL_MIN_MS, Math.min(POLL_MAX_MS, s * 1000));
}

/**
 * Start a task. `call` names it in the job's archive; `fail` words the error, because
 * retry.ts reads those words to decide whether to try again and where to resume.
 */
export async function meshyCreate(
  job: ProviderJob, call: string, path: string, body: Record<string, unknown>,
  fail: (status: number, reason: string) => string,
): Promise<string> {
  // A data-URI model (dev, no CDN) would put megabytes in the archive
  const shown = typeof body.model_url === "string" ? { ...body, model_url: body.model_url.slice(0, 120) } : body;
  job.archive({ call, request: shown });
  const res = await fetch(`${MESHY_API}/${path}`, { method: "POST", headers: headers(), body: JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as { id?: string; result?: string } & MeshyTaskError;
  job.archive({ call, status: res.status, response: json });
  const id = json.id ?? json.result; // `result` repeats the id for older clients (text-to-3D only)
  if (!res.ok || !id) throw new MeshyError(fail(res.status, reasonOf(json)).trim(), res.status, json.code ?? null);
  return id;
}

/** Read a task. `task` is null on a response that isn't a task (a hiccup: poll again). */
export async function meshyTask(id: string): Promise<{ task: MeshyTask | null; waitMs: number }> {
  const res = await fetch(`${MESHY_API}/tasks/${id}`, { headers: headers() });
  const waitMs = pollDelay(res.headers.get("retry-after"));
  if (!res.ok) return { task: null, waitMs };
  const task = (await res.json().catch(() => null)) as MeshyTask | null;
  return { task: task && typeof task.status === "string" ? task : null, waitMs };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

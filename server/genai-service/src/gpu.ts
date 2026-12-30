/**
 * Aweborn's own GPU box, seen from the genai service (2026-12-23; nothing here
 * runs until the settings below are set, and production does not set them).
 *
 * The box (stack aweborn-gpu, server/gpu-worker) is an EC2 machine that is
 * stopped when nobody needs it. This file is the only thing that starts it:
 *
 *   wake()   "a player is here": start the box if it is stopped, or tell an
 *            awake worker to stay awake. Returns at once.
 *   ready()  wake, then wait until the worker answers. A job calls this.
 *
 * The box stops ITSELF after its quiet time (the worker shuts the machine down
 * and EC2 stops it), so a crash here can never leave it running.
 *
 *   GPU_WORKER_URL                http://<the box on the Tailnet>:8190   (unset = no GPU box)
 *   GPU_WORKER_TOKEN              shared with the box
 *   GPU_INSTANCE_ID               the EC2 instance to start
 *   GPU_AWS_ACCESS_KEY_ID / GPU_AWS_SECRET_ACCESS_KEY   the keeper user (may start that one instance)
 *   GPU_REGION                    default us-east-1
 *   GPU_USD_PER_HOUR              what an awake hour costs, for mana (default 0.98, a g6.2xlarge; the deployment sets 1.21 for the g5.2xlarge)
 *   IMAGE_PROVIDER=ours           pictures for everyone are made on the box (default: today's provider)
 *   GPU_IMAGE_RECIPE              default z-image-turbo
 */
import { DescribeInstancesCommand, EC2Client, StartInstancesCommand } from "@aws-sdk/client-ec2";
import type { Provider } from "./providers.js";

export type BoxState = "pending" | "running" | "stopping" | "stopped" | "shutting-down" | "terminated" | "unknown";

export interface GpuDeps {
  workerUrl: string;
  token: string;
  usdPerHour: number;
  /** EC2's word for the instance. */
  boxState(): Promise<BoxState>;
  startBox(): Promise<void>;
  /** Has the box marked itself over the month's cap (tag aweborn:capped=yes)? Unset: never. */
  boxCapped?(): Promise<boolean>;
  fetch: typeof fetch;
  /** How long ready() waits for a stopped box to answer. */
  readyTimeoutMs: number;
  pollMs: number;
}

function fromEnv(): GpuDeps | null {
  const workerUrl = (process.env.GPU_WORKER_URL ?? "").replace(/\/+$/, "");
  if (!workerUrl) return null;
  const id = process.env.GPU_INSTANCE_ID ?? "";
  const key = process.env.GPU_AWS_ACCESS_KEY_ID ?? "";
  const ec2 = id && key
    ? new EC2Client({
        region: process.env.GPU_REGION ?? "us-east-1",
        credentials: { accessKeyId: key, secretAccessKey: process.env.GPU_AWS_SECRET_ACCESS_KEY ?? "" },
      })
    : null;
  let tagged = false;
  return {
    workerUrl,
    token: process.env.GPU_WORKER_TOKEN ?? "",
    usdPerHour: Number(process.env.GPU_USD_PER_HOUR ?? "0.98"),
    async boxState() {
      if (!ec2) return "unknown";
      const out = await ec2.send(new DescribeInstancesCommand({ InstanceIds: [id] }));
      const inst = out.Reservations?.[0]?.Instances?.[0];
      tagged = inst?.Tags?.some((t) => t.Key === "aweborn:capped" && t.Value === "yes") ?? false;
      return (inst?.State?.Name as BoxState | undefined) ?? "unknown";
    },
    boxCapped: async () => tagged, // as of the last boxState()
    async startBox() {
      if (ec2) await ec2.send(new StartInstancesCommand({ InstanceIds: [id] }));
    },
    fetch: (...a) => fetch(...a),
    readyTimeoutMs: 6 * 60_000,
    pollMs: 3000,
  };
}

let deps: GpuDeps | null = fromEnv();
export function setGpuForTests(d: GpuDeps | null): void { deps = d; waking = null; lastStart = 0; cappedUntil = 0; capChecked = 0; noCapacityUntil = 0; }
export const gpuConfigured = (): boolean => deps !== null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(path: string, init: RequestInit = {}, timeoutMs = 5000): Promise<Response | null> {
  if (!deps) return null;
  try {
    return await deps.fetch(`${deps.workerUrl}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${deps.token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch { return null; }
}

async function health(): Promise<{ ok: boolean; capped: boolean }> {
  const res = await call("/health", {}, 3000);
  if (!res?.ok) return { ok: false, capped: false };
  const h = (await res.json().catch(() => ({}))) as { ok?: boolean; capped?: boolean };
  return { ok: h.ok === true, capped: h.capped === true };
}

export type WakeResult = "awake" | "starting" | "off" | "capped" | "unavailable";
/** The box cannot be used right now (the month's cap, or AWS has no machine free): use today's provider. */
export class GpuUnavailable extends Error {}
let waking: Promise<WakeResult> | null = null;
let lastStart = 0;

// The month's cap (server/gpu-worker/src/meter.ts, Alex 2026-12-28: 40 awake hours; 32 since 2026-12-29, on a dearer machine).
// Once the box says it is used up, nothing here starts it until next month.
// Every few minutes a wake() looks again, in case the cap was raised.
let cappedUntil = 0;
let capChecked = 0;
const CAP_RECHECK_MS = 5 * 60_000;
function nextMonth(): number { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); }
function setCapped(yes: boolean): void {
  if (yes && Date.now() >= cappedUntil) console.log("[gpu] this month's awake hours are used up: not starting the box until next month");
  cappedUntil = yes ? nextMonth() : 0;
  capChecked = Date.now();
}
/** True while the box is over its month's cap: callers use today's provider instead. */
export const gpuCapped = (): boolean => Date.now() < cappedUntil;

// AWS can refuse to start a stopped box: it is tied to its zone, and the zone can
// be out of this machine type (InsufficientInstanceCapacity; seen 2026-12-28).
// Then nothing asks again for ten minutes.
let noCapacityUntil = 0;
const NO_CAPACITY_MS = 10 * 60_000;
/** True while the box cannot be used: callers make pictures with today's provider instead. */
export const gpuUnavailable = (): boolean => gpuCapped() || Date.now() < noCapacityUntil;

/** Starts the box if it is stopped; tells an awake worker a player is here. Never waits for the box to boot. */
export function wake(): Promise<WakeResult> {
  if (!deps) return Promise.resolve("off");
  if (gpuCapped() && Date.now() - capChecked < CAP_RECHECK_MS) return Promise.resolve("capped");
  if (Date.now() < noCapacityUntil) return Promise.resolve("unavailable");
  waking ??= (async () => {
    try {
      const h = await health();
      if (h.ok && h.capped) { setCapped(true); return "capped" as const; }
      if (h.ok) {
        setCapped(false);
        await call("/awake", { method: "POST" });
        return "awake" as const;
      }
      const state = await deps!.boxState().catch(() => "unknown" as BoxState);
      if (state !== "unknown") {
        const capped = (await deps!.boxCapped?.().catch(() => false)) ?? false;
        setCapped(capped);
        if (capped) return "capped" as const;
      }
      // "stopping": EC2 refuses a start until it has stopped; the next wake() starts it.
      if (state === "stopped" && Date.now() - lastStart > 20_000) {
        lastStart = Date.now();
        await deps!.startBox();
        console.log("[gpu] box was stopped: starting it");
      }
      return "starting" as const;
    } catch (err) {
      // The keeper's key is refused while the box is marked capped.
      if (err instanceof Error && err.name === "UnauthorizedOperation") { setCapped(true); return "capped" as const; }
      if (err instanceof Error && err.name === "InsufficientInstanceCapacity") {
        noCapacityUntil = Date.now() + NO_CAPACITY_MS;
        console.log("[gpu] AWS has no machine free for the box right now: not asking again for ten minutes");
        return "unavailable" as const;
      }
      console.error("[gpu] wake failed:", err instanceof Error ? err.message : err);
      return "starting" as const;
    } finally {
      waking = null;
    }
  })();
  return waking;
}

/** Wakes the box and waits until its worker answers. Throws if it does not within the timeout. */
export async function ready(): Promise<void> {
  if (!deps) throw new Error("no GPU box is configured");
  const until = Date.now() + deps.readyTimeoutMs;
  for (;;) {
    const w = await wake();
    if (w === "awake") return;
    if (w === "capped") throw new GpuUnavailable("this month's GPU hours are used up");
    if (w === "unavailable") throw new GpuUnavailable("AWS has no machine free for the GPU box right now");
    if (Date.now() > until) throw new Error(`the GPU box did not answer within ${Math.round(deps.readyTimeoutMs / 1000)} seconds`);
    await sleep(deps.pollMs);
  }
}

interface WorkerJob { status?: "queued" | "running" | "done" | "failed"; error?: string; seconds?: number; detail?: Record<string, unknown> }

/**
 * Runs one recipe on the box and returns the file's bytes and what the card's
 * time cost. Safe to call again with the same id after a restart: the worker
 * answers for a job it already has, and a job it lost (the box slept) is sent again.
 * `adult`: an 18+ picture. The box frames the prompt and checks the result itself, and
 * refuses the job while it has no check (server/gpu-worker/src/adult.ts).
 */
export async function runOnBox(
  id: string,
  recipe: string,
  inputs: Record<string, unknown>,
  onProgress: (percent: number) => void = () => {},
  timeoutMs = 10 * 60_000,
  opts: { adult?: boolean } = {},
): Promise<{ bytes: Buffer; seconds: number; costUsd: number; detail?: Record<string, unknown> }> {
  await ready();
  onProgress(15);
  const submit = async () => {
    const res = await call("/jobs", { method: "POST", body: JSON.stringify({ id, recipe, inputs, ...(opts.adult ? { adult: true } : {}) }) }, 15_000);
    if (!res || (res.status !== 202 && res.status !== 200)) {
      const why = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : "no answer";
      throw new Error(`the GPU box refused the job: ${res?.status ?? ""} ${why ?? ""}`.trim());
    }
  };
  await submit();
  const until = Date.now() + timeoutMs;
  let resent = false;
  for (;;) {
    const res = await call(`/jobs/${id}`);
    if (res?.status === 404 && !resent) { resent = true; await ready(); await submit(); continue; }
    const j = res?.ok ? ((await res.json().catch(() => ({}))) as WorkerJob) : {};
    if (j.status === "failed") throw new Error(`the GPU box could not make it: ${j.error ?? "failed"}`);
    if (j.status === "done") {
      const file = await call(`/jobs/${id}/file`, {}, 60_000);
      if (!file?.ok) throw new Error("the GPU box finished but its file could not be read");
      const bytes = Buffer.from(await file.arrayBuffer());
      void call(`/jobs/${id}`, { method: "DELETE" });
      const seconds = j.seconds ?? 0;
      return { bytes, seconds, costUsd: (seconds / 3600) * deps!.usdPerHour, detail: j.detail }; // detail: what a 3D job says about its stages (gpu-worker model3d.ts)
    }
    if (j.status === "running") onProgress(50);
    if (Date.now() > until) throw new Error("the GPU box took too long");
    await sleep(Math.min(1000, deps!.pollMs));
  }
}

/**
 * 18+ pictures on our own box (ADULT_FILE_PROVIDER=ours). The job is sent marked `adult`, so the
 * box frames the prompt and checks the finished picture itself before handing it over
 * (server/gpu-worker/src/adult.ts); a picture its check refuses never leaves the box and the job
 * fails. There is no fallback: an 18+ picture is never sent to an outside provider. When the box
 * cannot be used the job fails and the player is told it is not available right now.
 */
export function ourAdultImageProvider(finish: (png: Buffer, assetDir: string) => Promise<string>): Provider {
  const recipe = process.env.GPU_ADULT_IMAGE_RECIPE ?? "z-image-turbo";
  return {
    name: `ours-18-${recipe}`,
    async generate(job) {
      job.archive({ call: "gpu.image.adult", recipe, request: { prompt: job.prompt } });
      job.onProgress(5);
      job.onTask(job.id);
      const out = await runOnBox(job.id, recipe, { prompt: job.prompt }, job.onProgress, 10 * 60_000, { adult: true });
      job.onProgress(85);
      const asset = await finish(out.bytes, job.assetDir);
      job.archive({ call: "gpu.result", recipe, seconds: out.seconds, bytes: out.bytes.length });
      return { asset, costUsd: out.costUsd };
    },
  };
}

/** Pictures for everyone on our own box. `finish` turns the box's PNG into the stored file.
 *  `fallback` (today's provider) makes the picture when the box cannot be used. */
export function ourImageProvider(finish: (png: Buffer, assetDir: string) => Promise<string>, fallback?: () => Provider): Provider {
  const recipe = process.env.GPU_IMAGE_RECIPE ?? "z-image-turbo";
  return {
    name: `ours-${recipe}`,
    async generate(job) {
      job.archive({ call: "gpu.image", recipe, request: { prompt: job.prompt } });
      job.onProgress(5);
      job.onTask(job.id);
      let out: Awaited<ReturnType<typeof runOnBox>>;
      try {
        out = await runOnBox(job.id, recipe, { prompt: job.prompt }, job.onProgress);
      } catch (err) {
        if (!(err instanceof GpuUnavailable) || !fallback) throw err;
        const other = fallback();
        job.archive({ call: "gpu.unavailable", recipe, madeBy: other.name });
        return other.generate(job);
      }
      job.onProgress(85);
      const asset = await finish(out.bytes, job.assetDir);
      job.archive({ call: "gpu.result", recipe, seconds: out.seconds, bytes: out.bytes.length });
      return { asset, costUsd: out.costUsd };
    },
  };
}

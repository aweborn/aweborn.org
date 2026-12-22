import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The key is read when the modules load, so set it first
process.env.MESHY_API_KEY = "test-key";
delete process.env.MESHY_AI_MODEL;
const { pollDelay, reasonOf, meshyCreate, MeshyError } = await import("./meshy.js");
const { modelRequest, providerFor } = await import("./providers.js");
const { isRetryable, resumeTaskAfter } = await import("./retry.js");

type Call = { method: string; url: string; body?: Record<string, unknown> };

/** Stand in for Meshy: `routes` answers each request; every call is recorded. */
function fakeMeshy(routes: (c: Call) => Response): { calls: Call[]; restore(): void } {
  const real = globalThis.fetch;
  const calls: Call[] = [];
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const c: Call = { method: init?.method ?? "GET", url: String(input), body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(c);
    return routes(c);
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = real; } };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

function fakeJob(dir: string) {
  const log: Record<string, unknown>[] = [];
  const tasks: string[] = [];
  const progress: number[] = [];
  return {
    log, tasks, progress,
    job: {
      id: "job1", prompt: "a brass lantern", providerTask: null as string | null, assetDir: dir,
      onTask: (t: string) => void tasks.push(t), onProgress: (p: number) => void progress.push(p),
      archive: (e: Record<string, unknown>) => void log.push(e),
    },
  };
}

test("Retry-After sets the poll wait, within bounds", () => {
  assert.equal(pollDelay(null), 4000);
  assert.equal(pollDelay("nonsense"), 4000);
  assert.equal(pollDelay("5"), 5000);
  assert.equal(pollDelay("1"), 2000);
  assert.equal(pollDelay("600"), 15_000);
});

test("one error shape for requests and failed tasks", () => {
  assert.equal(reasonOf({ type: "invalid_input", code: "model_not_riggable", message: "No humanoid found" }), "model_not_riggable: No humanoid found");
  assert.equal(reasonOf({ code: null, message: "boom" }), "boom");
  assert.equal(reasonOf(null), "");
});

test("a model is one request: shape model, texture model, GLB only, no v1 mode", () => {
  const body = modelRequest("a brass lantern");
  assert.deepEqual(body, { prompt: "a brass lantern", ai_model: "meshy-6-lite", texture_model: "meshy-6-lite", enable_pbr: true, target_formats: ["glb"] });
  assert.equal(modelRequest("a knight", { pose: "a-pose" }).pose_mode, "a-pose");
});

test("a refused request carries Meshy's status and code", async () => {
  const net = fakeMeshy(() => json(402, { type: "insufficient_credits", code: "insufficient_credits", message: "Not enough credits", doc_url: null }));
  try {
    const { job } = fakeJob(tmpdir());
    await assert.rejects(
      meshyCreate(job, "meshy.create", "text-to-3d", { prompt: "x" }, (s, why) => `meshy create failed: ${s} ${why}`),
      (err: unknown) => {
        assert.ok(err instanceof MeshyError);
        assert.equal(err.status, 402);
        assert.equal(err.code, "insufficient_credits");
        assert.equal(err.message, "meshy create failed: 402 insufficient_credits: Not enough credits");
        assert.equal(isRetryable(err.message), false);
        return true;
      },
    );
  } finally { net.restore(); }
});

test("v2 failures: what retries, and from where", () => {
  // Not a biped is now a failed task (v1: a 422 on the request). It would fail again.
  assert.equal(isRetryable("meshy rigging failed: model_not_riggable: No humanoid character found"), false);
  assert.equal(isRetryable("meshy failed: moderation_blocked: The prompt was blocked"), false);
  assert.equal(isRetryable("meshy create failed: 400 parameter_unknown: Unknown parameter: mode"), false);
  // Meshy's own hiccups are worth another try
  assert.ok(isRetryable("meshy failed: timeout: The task took too long"));
  assert.ok(isRetryable("meshy create failed: 429 pending_task_limit_reached: Too many queued tasks"));
  assert.ok(isRetryable("meshy failed: Internal error"));
  // A failed task starts over; a refused create keeps the step it had
  assert.equal(resumeTaskAfter(new Error("meshy failed: timeout: x"), "abc"), null);
  assert.equal(resumeTaskAfter(new Error("meshy rigging 503: service_unavailable"), "remesh:abc"), "remesh:abc");
});

test("text-to-3D on v2: create → read /tasks/<id> → GLB and thumbnail from `output`", async () => {
  const glb = Buffer.from("glTF-not-really");
  const net = fakeMeshy((c) => {
    if (c.method === "POST" && c.url === "https://api.meshy.ai/openapi/v2/text-to-3d") {
      return json(202, { id: "task-1", result: "task-1", type: "text-to-3d", status: "PENDING", progress: 0, output: null }, { "Retry-After": "1" });
    }
    if (c.url === "https://api.meshy.ai/openapi/v2/tasks/task-1") {
      return json(200, {
        id: "task-1", type: "text-to-3d", status: "SUCCEEDED", progress: 100, consumed_credits: 15, task_error: null,
        output: { model_urls: { glb: "https://assets.example/model.glb" }, thumbnail_url: "https://assets.example/thumb.png" },
      });
    }
    if (c.url === "https://assets.example/model.glb") {
      return c.method === "HEAD" ? new Response(null, { headers: { "Content-Length": String(glb.length) } }) : new Response(glb);
    }
    if (c.url === "https://assets.example/thumb.png") return new Response(Buffer.from("png"));
    return json(404, { type: "not_found", code: "route_not_found", message: `unexpected ${c.method} ${c.url}` });
  });
  try {
    const dir = mkdtempSync(join(tmpdir(), "meshy-v2-"));
    const { job, tasks, progress } = fakeJob(dir);
    const out = await providerFor("model").generate(job);
    const sha = createHash("sha256").update(glb).digest("hex");
    assert.equal(out.asset, `${sha}.glb`);
    assert.ok(existsSync(join(dir, `${sha}.png`)), "thumbnail kept beside the model");
    assert.equal(out.costUsd, 0.3); // 15 credits × $0.02, as Meshy reported
    assert.deepEqual(tasks, ["task-1"]);
    assert.equal(progress.at(-1), 100);
    const create = net.calls[0];
    assert.equal(create.body?.texture_model, "meshy-6-lite");
    assert.ok(!("mode" in (create.body ?? {})), "no v1 preview / refine");
    assert.ok(!net.calls.some((c) => c.url.includes("/openapi/v1/") || /text-to-3d\/task-1/.test(c.url)), "no v1 routes");
  } finally { net.restore(); }
});

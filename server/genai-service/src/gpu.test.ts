// The genai service and the GPU worker together, with no GPU: a pretend EC2 (a
// box that is stopped until started, then takes a moment to boot), the REAL
// worker from server/gpu-worker, and a pretend ComfyUI behind it. What this
// proves is the path: asleep → started → job → bytes → stored file → cost.
// It does not prove that a recipe makes a picture; only a real box can.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { comfyClient } from "../../gpu-worker/src/comfy.ts";
import { fakeComfy } from "../../gpu-worker/src/fake-comfy.ts";
import { loadRecipes } from "../../gpu-worker/src/recipes.ts";
import { workerServer } from "../../gpu-worker/src/server.ts";
import { createWorker, type Worker } from "../../gpu-worker/src/worker.ts";
import { gpuCapped, gpuConfigured, ourAdultImageProvider, ready, runOnBox, setGpuForTests, wake, type BoxState, type GpuDeps } from "./gpu.ts";
import type { Check } from "../../gpu-worker/src/adult.ts";
import { mediaProvider } from "./media.ts";

const TOKEN = "k".repeat(32);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const listen = (s: Server, port = 0) => new Promise<number>((r) => s.listen(port, "127.0.0.1", () => r((s.address() as { port: number }).port)));
const freePort = async () => { const { createServer } = await import("node:net"); const s = createServer(); const p = await new Promise<number>((r) => s.listen(0, "127.0.0.1", () => r((s.address() as { port: number }).port))); await new Promise((r) => s.close(r)); return p; };

/** A box that is stopped until started; its worker answers `bootMs` after the start. */
async function box(opts: { bootMs?: number; fail?: boolean; png?: Buffer; adultCheck?: Check } = {}) {
  const out = mkdtempSync(join(tmpdir(), "aw-gpu-out-"));
  const fake = fakeComfy(out, { runMs: 20, fail: opts.fail, png: opts.png });
  const comfyPort = await listen(fake.server);
  const port = await freePort();
  let state: BoxState = "stopped";
  let starts = 0;
  let worker: Worker | null = null;
  let http: Server | null = null;
  let closed = false;
  let bootTimer: NodeJS.Timeout | null = null;
  const boot = async () => {
    if (closed) return;
    worker = createWorker({ comfy: comfyClient(`http://127.0.0.1:${comfyPort}`, { outputDir: out, pollMs: 10 }), recipes: loadRecipes(fileURLToPath(new URL("../../gpu-worker/recipes", import.meta.url))), idleMs: 60_000, adultCheck: opts.adultCheck, log: () => {} });
    http = workerServer(worker, TOKEN);
    await listen(http, port);
    state = "running";
  };
  const deps: GpuDeps = {
    workerUrl: `http://127.0.0.1:${port}`,
    token: TOKEN,
    usdPerHour: 3.6, // a cent every ten seconds: easy to check
    boxState: async () => state,
    startBox: async () => { starts++; state = "pending"; bootTimer = setTimeout(() => void boot(), opts.bootMs ?? 80); },
    fetch: (...a) => fetch(...a),
    readyTimeoutMs: 5000,
    pollMs: 25,
  };
  return {
    deps, fake,
    starts: () => starts,
    worker: () => worker,
    /** The box sleeps: the worker and everything it held are gone. */
    sleepNow: async () => { worker?.stop(); await new Promise((r) => http?.close(r) ?? r(null)); http?.closeAllConnections?.(); worker = null; http = null; state = "stopped"; },
    close: () => { closed = true; if (bootTimer) clearTimeout(bootTimer); worker?.stop(); http?.close(); http?.closeAllConnections?.(); fake.server.close(); fake.server.closeAllConnections?.(); setGpuForTests(null); },
  };
}

test("with no box configured nothing happens, and pictures stay with today's provider", async () => {
  setGpuForTests(null);
  assert.equal(gpuConfigured(), false);
  assert.equal(await wake(), "off");
  await assert.rejects(ready(), /no GPU box/);
  process.env.IMAGE_PROVIDER = "ours";
  try { assert.ok(!mediaProvider("image").name.startsWith("ours-"), "IMAGE_PROVIDER=ours alone changes nothing"); } finally { delete process.env.IMAGE_PROVIDER; }
});

test("wake starts a stopped box once and returns at once; an awake box is told a player is here", async () => {
  const b = await box({ bootMs: 60 });
  setGpuForTests(b.deps);
  try {
    assert.equal(await wake(), "starting");
    assert.equal(await wake(), "starting");
    assert.equal(b.starts(), 1, "a second wake while it boots does not start it again");
    await sleep(150);
    const before = (await b.worker()!.health()).idleForMs;
    await sleep(40);
    assert.equal(await wake(), "awake");
    assert.ok((await b.worker()!.health()).idleForMs < before + 40, "the worker's quiet clock went back to zero");
    assert.equal(b.starts(), 1);
  } finally { b.close(); }
});

test("a job sent while the box is asleep: the box is started, the job runs, the bytes and the cost come back", async () => {
  const b = await box();
  setGpuForTests(b.deps);
  try {
    const seen: number[] = [];
    const out = await runOnBox("job-asleep", "z-image-turbo", { prompt: "a tide pool" }, (p) => seen.push(p));
    assert.equal(b.starts(), 1);
    assert.equal(out.bytes.toString(), "PNG for p1");
    assert.ok(out.seconds >= 0 && Math.abs(out.costUsd - (out.seconds / 3600) * 3.6) < 1e-9, "cost is the card's seconds at the hourly rate");
    assert.ok(seen.includes(15), "progress moved once the box answered");
    await sleep(30);
    assert.equal(b.worker()!.status("job-asleep"), null, "the worker was told to forget the collected job");
  } finally { b.close(); }
});

test("a job the box lost by sleeping is sent again; a failed job says why", async () => {
  const b = await box({ bootMs: 30 });
  setGpuForTests(b.deps);
  try {
    await ready();
    // Slip the sleep in between "sent" and "asked about": the first status call finds an empty box.
    const realFetch = b.deps.fetch;
    let slept = false;
    b.deps.fetch = async (url, init) => {
      if (!slept && String(url).endsWith("/jobs/job-lost") && (init?.method ?? "GET") === "GET") { slept = true; await b.sleepNow(); await b.deps.startBox(); await sleep(60); }
      return realFetch(url, init);
    };
    const out = await runOnBox("job-lost", "z-image-turbo", { prompt: "x" });
    assert.ok(slept && out.bytes.length > 0);
    assert.equal(b.fake.calls.filter((c) => c.path === "/prompt").length, 2, "the graph was queued twice: once before the sleep, once after");
  } finally { b.close(); }

  const bad = await box({ fail: true });
  setGpuForTests(bad.deps);
  try {
    await assert.rejects(runOnBox("job-bad", "z-image-turbo", { prompt: "x" }), /could not make it/);
    await assert.rejects(runOnBox("job-none", "no-such-recipe", {}), /refused the job: 404/);
  } finally { bad.close(); }
});

test("a box that never answers fails the job after the wait, not forever", async () => {
  const b = await box({ bootMs: 60_000 });
  setGpuForTests({ ...b.deps, readyTimeoutMs: 150 });
  try {
    await assert.rejects(ready(), /did not answer/);
  } finally { b.close(); }
});

test("IMAGE_PROVIDER=ours with a box: the picture provider is ours, and a real WebP is stored", async () => {
  const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 20, g: 120, b: 200 } } }).png().toBuffer();
  const b = await box({ png });
  setGpuForTests(b.deps);
  process.env.IMAGE_PROVIDER = "ours";
  const assetDir = mkdtempSync(join(tmpdir(), "aw-gpu-assets-"));
  try {
    const provider = mediaProvider("image");
    assert.equal(provider.name, "ours-z-image-turbo");
    const archived: Record<string, unknown>[] = [];
    const out = await provider.generate({ id: "job-pic", prompt: "a blue square", providerTask: null, assetDir, onTask() {}, onProgress() {}, archive: (e) => archived.push(e) });
    assert.match(out.asset, /^[a-f0-9]{64}\.webp$/);
    assert.ok(existsSync(join(assetDir, out.asset)));
    assert.equal(readFileSync(join(assetDir, out.asset)).subarray(8, 12).toString(), "WEBP");
    assert.ok(out.costUsd >= 0);
    assert.deepEqual(archived.map((a) => a.call), ["gpu.image", "gpu.result"]);
  } finally { delete process.env.IMAGE_PROVIDER; b.close(); }
});

test("a box over its month's cap is not started; pictures go to today's provider until the mark is gone", async () => {
  const b = await box();
  let capped = true;
  setGpuForTests({ ...b.deps, boxCapped: async () => capped });
  process.env.IMAGE_PROVIDER = "ours";
  try {
    assert.equal(mediaProvider("image").name, "ours-z-image-turbo");
    assert.equal(await wake(), "capped");
    assert.equal(b.starts(), 0, "a capped box is never started");
    assert.equal(gpuCapped(), true);
    await assert.rejects(ready(), /used up/);
    assert.ok(!mediaProvider("image").name.startsWith("ours-"), "today's provider makes pictures meanwhile");
    capped = false;
    assert.equal(await wake(), "capped", "it does not look again straight away");
  } finally { delete process.env.IMAGE_PROVIDER; b.close(); }
  assert.equal(gpuCapped(), false, "a fresh start forgets");
});

test("AWS has no machine free: the start is refused once, the picture is made by today's provider, and nothing asks again for a while", async () => {
  const b = await box();
  let asked = 0;
  setGpuForTests({ ...b.deps, startBox: async () => { asked++; throw Object.assign(new Error("no capacity"), { name: "InsufficientInstanceCapacity" }); } });
  process.env.IMAGE_PROVIDER = "ours";
  const assetDir = mkdtempSync(join(tmpdir(), "aw-gpu-assets-"));
  try {
    const provider = mediaProvider("image");
    assert.equal(provider.name, "ours-z-image-turbo");
    const archived: Record<string, unknown>[] = [];
    const out = await provider.generate({ id: "job-nocap", prompt: "a blue square", providerTask: null, assetDir, onTask() {}, onProgress() {}, archive: (e) => archived.push(e) });
    assert.ok(existsSync(join(assetDir, out.asset)), "a picture was still made");
    assert.ok(archived.some((a) => a.call === "gpu.unavailable"));
    assert.equal(await wake(), "unavailable");
    assert.equal(asked, 1, "AWS was asked once");
    assert.ok(!mediaProvider("image").name.startsWith("ours-"), "new asks go straight to today's provider");
  } finally { delete process.env.IMAGE_PROVIDER; b.close(); }
});

test("18+ pictures on our box: sent marked adult, stored only if the box's check passes, never made anywhere else", async () => {
  const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 120, g: 20, b: 60 } } }).png().toBuffer();
  const finish = async (bytes: Buffer, dir: string) => { const { writeFileSync } = await import("node:fs"); writeFileSync(join(dir, "made.png"), bytes); return "made.png"; };
  const job = (id: string, assetDir: string, archived: Record<string, unknown>[] = []) => ({ id, prompt: "a figure study", providerTask: null, assetDir, onTask() {}, onProgress() {}, archive: (e: Record<string, unknown>) => void archived.push(e) });

  // The box's check passes: the file is stored, and the generator got the box's own frame.
  let judged = 0;
  const ok = await box({ png, adultCheck: async () => { judged++; return { ok: true }; } });
  setGpuForTests(ok.deps);
  const dir = mkdtempSync(join(tmpdir(), "aw-gpu-adult-"));
  try {
    const provider = ourAdultImageProvider(finish);
    assert.equal(provider.name, "ours-18-z-image-turbo");
    const out = await provider.generate(job("adult-1", dir));
    assert.equal(out.asset, "made.png");
    assert.equal(judged, 1, "the box judged the picture");
    const sent = JSON.stringify(ok.fake.calls.filter((c) => c.path === "/prompt").at(-1)!.body);
    assert.ok(sent.includes("a figure study") && sent.includes("not a photograph"), "the box framed the prompt");
  } finally { ok.close(); }

  // The check refuses, and a box with no check at all: the job fails and nothing is stored.
  for (const adultCheck of [async () => ({ ok: false, why: "minor" }), undefined] as (Check | undefined)[]) {
    const b = await box({ png, adultCheck });
    setGpuForTests(b.deps);
    const d = mkdtempSync(join(tmpdir(), "aw-gpu-adult-"));
    try {
      await assert.rejects(ourAdultImageProvider(finish).generate(job(adultCheck ? "adult-2" : "adult-3", d)), adultCheck ? /refused by the output check/ : /refused the job/);
      assert.equal(existsSync(join(d, "made.png")), false);
    } finally { b.close(); }
  }
  setGpuForTests(null);
});

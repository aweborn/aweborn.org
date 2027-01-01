/**
 * The model3d recipe through the worker, with a pretend ComfyUI and pretend
 * mesh and rig tools. No GPU: what is proven is the order of the steps, the
 * fallbacks, that the card is always given back, and that every result is a
 * valid GLB with an idle clip.
 */
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
// @ts-expect-error the validator ships no types
import validator from "gltf-validator";
import { animationsOf, parseGlb } from "./animate.ts";
import { comfyClient } from "./comfy.ts";
import { fakeComfy } from "./fake-comfy.ts";
import { animalGlb, boxGlb } from "./glb-fixtures.ts";
import type { Model3dTools } from "./model3d.ts";
import { loadRecipes } from "./recipes.ts";
import { workerServer } from "./server.ts";
import { createWorker, type Job } from "./worker.ts";

const TOKEN = "t".repeat(32);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const listen = (s: Server) => new Promise<string>((r) => s.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${(s.address() as { port: number }).port}`)));

async function box(tools: Partial<Model3dTools> | null) {
  const outputDir = mkdtempSync(join(tmpdir(), "aw-comfy-out-"));
  const fake = fakeComfy(outputDir);
  const steps: string[] = [], lines: string[] = [];
  const pretend: Model3dTools = {
    takeCard: async () => { steps.push("take"); },
    releaseCard: async () => { steps.push("release"); },
    shape: async (png) => { steps.push(`shape(${png.toString().slice(0, 3)})`); return { glb: boxGlb(), peakVramMb: 9000, faces: 12 }; },
    rig: async () => { steps.push("rig"); return { glb: animalGlb(), peakVramMb: 12000 }; },
    ...tools,
  };
  const worker = createWorker({ comfy: comfyClient(await listen(fake.server), { outputDir, pollMs: 10 }), recipes: loadRecipes(fileURLToPath(new URL("../recipes", import.meta.url))), idleMs: 60_000, model3d: tools === null ? undefined : pretend, log: (l) => lines.push(l) });
  const http = workerServer(worker, TOKEN);
  const url = await listen(http);
  const call = (path: string, init: RequestInit = {}) => fetch(`${url}${path}`, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" } });
  const make = async (id: string, inputs: Record<string, unknown>) => {
    const res = await call("/jobs", { method: "POST", body: JSON.stringify({ id, recipe: "model3d", inputs }) });
    if (res.status !== 202) return { status: res.status, ...(await res.json() as object) } as unknown as Job & { status: number | string };
    for (let i = 0; i < 300; i++) {
      const j = (await (await call(`/jobs/${id}`)).json()) as Job;
      if (j.status === "done" || j.status === "failed") return j;
      await sleep(10);
    }
    throw new Error("job never finished");
  };
  const file = async (id: string) => Buffer.from(await (await call(`/jobs/${id}/file`)).arrayBuffer());
  return { fake, steps, lines, outputDir, call, make, file, close: () => { worker.stop(); http.close(); fake.server.close(); } };
}

const valid = async (glb: Buffer) => {
  const report = await validator.validateBytes(new Uint8Array(glb));
  assert.equal(report.issues.numErrors, 0);
  assert.ok(report.info.animationCount >= 1);
};

test("3D models are off unless the box has the tools", async () => {
  const b = await box(null);
  const j = await b.make("m0", { prompt: "a hanging lantern" });
  assert.equal(j.status, 503);
  assert.match(String(j.error), /3D models are off/);
  assert.equal(((await (await b.call("/health")).json()) as { model3d: boolean }).model3d, false);
  b.close();
});

test("a thing: picture, card taken, mesh, card given back, an ambient idle that fits the words", async () => {
  const b = await box({});
  const j = await b.make("m1", { prompt: "a hanging iron lantern with a secret", seed: 5 });
  assert.equal(j.status, "done", j.error);
  assert.equal(j.contentType, "model/gltf-binary");
  assert.deepEqual(b.steps, ["take", "shape(PNG)", "release"]);
  const d = j.detail!;
  assert.equal(d.idle.tier, "ambient");
  assert.deepEqual(d.idle.clips, ["sway"]);
  assert.equal(d.rule, "hanging");
  assert.equal(d.rig, "not tried");
  assert.deepEqual(Object.keys(d.stages), ["picture", "shape", "animate"]);
  assert.equal(d.peakVramMb.shape, 9000);
  const glb = await b.file("m1");
  await valid(glb);
  assert.deepEqual(animationsOf(glb), ["idle", "talk"]);
  assert.equal(d.talk.tier, "ambient");
  assert.equal(parseGlb(glb).json.nodes.find((n: { name?: string }) => n.name === "idle_pivot").translation[1], 3, "it hangs from its top");

  // The picture's prompt was wrapped for a plain background; ComfyUI was cleared for the mesh model.
  const sent = JSON.stringify(b.fake.calls.find((c) => c.path === "/prompt")!.body);
  assert.match(sent, /a hanging iron lantern with a secret\. A single object/);
  assert.match(sent, /"seed":5/);
  assert.ok(b.fake.calls.some((c) => c.path === "/free"));
  // Nothing a player wrote is logged or left on disk.
  assert.ok(!b.lines.join("\n").includes("secret"));
  assert.match(b.lines.join("\n"), /m1: done recipe=model3d .*idle=ambient:sway rig=not tried/);
  assert.deepEqual(readdirSync(b.outputDir), []);
  assert.deepEqual(readdirSync(tmpdir()).filter((f) => f.startsWith("aweborn-3d-")), []);
  b.close();
});

test("a creature: rigged, and the idle is on its skeleton", async () => {
  const b = await box({});
  const j = await b.make("m2", { prompt: "a red fox" });
  assert.equal(j.status, "done", j.error);
  assert.deepEqual(b.steps, ["take", "shape(PNG)", "rig", "release"]);
  assert.equal(j.detail!.idle.tier, "rigged");
  assert.equal(j.detail!.idle.joints, 16);
  assert.equal(j.detail!.rig, "ok");
  assert.equal(j.detail!.peakVramMb.rig, 12000);
  assert.match(JSON.stringify(b.fake.calls.find((c) => c.path === "/prompt")!.body), /a red fox\. One single figure/);
  const glb = await b.file("m2");
  await valid(glb);
  assert.ok(parseGlb(glb).json.skins.length === 1);
  // It can speak: a second clip on the same skeleton, and the job says which bone it took for the head.
  assert.deepEqual(animationsOf(glb), ["idle", "talk"]);
  assert.equal(j.detail!.talk.tier, "rigged");
  assert.equal(parseGlb(glb).json.nodes[j.detail!.talk.head!].name, "neck");
  b.close();
});

test("a rig that fails or looks broken falls back to the ambient idle, and the card is still given back", async () => {
  const thrown = await box({ rig: async () => { throw new Error("exit 1: CUDA out of memory"); } });
  let j = await thrown.make("m3", { prompt: "a robed wizard" });
  assert.equal(j.status, "done", j.error);
  assert.equal(j.detail!.idle.tier, "ambient");
  assert.deepEqual(j.detail!.idle.clips, ["breathe"]);
  assert.match(j.detail!.rig, /^failed: exit 1/);
  assert.deepEqual(thrown.steps.slice(-1), ["release"]);
  await valid(await thrown.file("m3"));
  thrown.close();

  const broken = await box({ rig: async () => ({ glb: animalGlb("one-bone"), peakVramMb: 1 }) });
  j = await broken.make("m4", { prompt: "a robed wizard" });
  assert.equal(j.status, "done", j.error);
  assert.equal(j.detail!.idle.tier, "ambient");
  assert.match(j.detail!.rig, /^refused: /);
  assert.ok(!parseGlb(await broken.file("m4")).json.skins, "the unrigged mesh is what is handed over");
  broken.close();
});

test("a mesh that cannot be made fails the job, and the card is given back", async () => {
  const b = await box({ shape: async () => { throw new Error("exit 1: TRELLIS made no mesh from this picture"); } });
  const j = await b.make("m5", { prompt: "a crystal" });
  assert.equal(j.status, "failed");
  assert.match(j.error!, /made no mesh/);
  assert.deepEqual(b.steps, ["take", "release"]);
  b.close();
});

test("the caller can name the motion and switch the rig off; a bad motion is refused before anything runs", async () => {
  const b = await box({});
  let j = await b.make("m6", { prompt: "a red fox", motion: "bob+spin", rig: "off" });
  assert.equal(j.status, "done", j.error);
  assert.deepEqual(j.detail!.idle.clips, ["bob", "spin"]);
  assert.ok(!b.steps.includes("rig"));
  j = await b.make("m7", { prompt: "a red fox", motion: "moonwalk" });
  assert.equal(j.status, 400);
  assert.equal(b.steps.filter((s) => s === "take").length, 1);
  b.close();
});

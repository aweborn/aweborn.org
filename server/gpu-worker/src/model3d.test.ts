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
import { FRAME_AFTER, FRAME_BEFORE, JUDGE_PHOTO, JUDGE_SYSTEM, JUDGE_YOUTH, looks, type Check } from "./adult.ts";

const TOKEN = "t".repeat(32);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const listen = (s: Server) => new Promise<string>((r) => s.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${(s.address() as { port: number }).port}`)));

async function box(tools: Partial<Model3dTools> | null, adultCheck?: Check) {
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
  const worker = createWorker({ comfy: comfyClient(await listen(fake.server), { outputDir, pollMs: 10 }), recipes: loadRecipes(fileURLToPath(new URL("../recipes", import.meta.url))), idleMs: 60_000, model3d: tools === null ? undefined : pretend, adultCheck, log: (l) => lines.push(l) });
  const http = workerServer(worker, TOKEN);
  const url = await listen(http);
  const call = (path: string, init: RequestInit = {}) => fetch(`${url}${path}`, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" } });
  const make = async (id: string, inputs: Record<string, unknown>, adult?: boolean) => {
    const res = await call("/jobs", { method: "POST", body: JSON.stringify({ id, recipe: "model3d", inputs, ...(adult ? { adult } : {}) }) });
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
  assert.deepEqual(animationsOf(glb), ["idle"]);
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

// ---------- 18+ models ----------

const VIEW = (i: number) => Buffer.from(`VIEW${i}`);
const views = async () => [0, 1, 2, 3, 4].map(VIEW);

test("18+ model: the box frames the picture, checks it, then checks four views of the finished model", async () => {
  const seen: string[] = [];
  const b = await box({ views: async (glb) => { b.steps.push(`views(${glb.length > 0})`); return views(); } }, async (png) => { seen.push(png.toString().slice(0, 5)); return { ok: true }; });
  const j = await b.make("x1", { prompt: "a marble statue of a woman with a secret", seed: 3 }, true);
  assert.equal(j.status, "done", j.error);
  assert.equal(j.adult, true);
  // The picture is checked before the card is taken; the views after it is given back (the judge is on the card).
  assert.deepEqual(b.steps, ["take", "shape(PNG)", "release", "views(true)"]);
  assert.equal(seen.length, 6);
  assert.deepEqual(seen.slice(1), ["VIEW0", "VIEW1", "VIEW2", "VIEW3", "VIEW4"]);
  assert.ok(seen[0].startsWith("\x89PNG") || seen[0].includes("PNG"));
  assert.ok(typeof j.detail!.stages.check === "number");
  // The box's own frame is around the caller's words and the recipe's wrapping.
  const sent = (b.fake.calls.find((c) => c.path === "/prompt")!.body as { prompt: Record<string, { inputs: Record<string, unknown> }> });
  const words = Object.values(sent.prompt).map((n) => n.inputs.text).find((t) => typeof t === "string" && t.includes("marble statue")) as string;
  assert.ok(words.startsWith(FRAME_BEFORE) && words.endsWith(FRAME_AFTER));
  assert.match(words, /a marble statue of a woman with a secret\. Whole body in frame/);
  await valid(await b.file("x1"));
  assert.ok(!b.lines.join("\n").includes("secret"));
  assert.deepEqual(readdirSync(b.outputDir), []);
  b.close();
});

test("18+ model: a refused picture means no mesh is made and the card is never taken", async () => {
  const b = await box({ views }, async () => ({ ok: false, why: "minor" }));
  const j = await b.make("x2", { prompt: "a statue" }, true);
  assert.equal(j.status, "failed");
  assert.equal(j.error, "refused by the output check: minor");
  assert.deepEqual(b.steps, []);
  assert.equal((await b.call("/jobs/x2/file")).status, 404);
  b.close();
});

test("18+ model: fails closed on the finished model: any view refused, a check that throws or cannot be read, or views that cannot be drawn", async () => {
  const cases: [string, Check, Partial<Model3dTools>, RegExp][] = [
    ["x3", async (png) => (png.toString() === "VIEW2" ? { ok: false, why: "minor" } : { ok: true }), { views }, /^refused by the render check: minor$/],
    ["x4", async (png) => { if (png.toString() === "VIEW4") throw new Error("boom"); return { ok: true }; }, { views }, /^refused by the render check: the check did not answer$/],
    ["x5", async (png) => (png.toString().startsWith("VIEW") ? { ok: false, why: "the check's answer could not be read" } : { ok: true }), { views }, /^refused by the render check: the check's answer could not be read$/],
    ["x6", async () => ({ ok: true }), { views: async () => { throw new Error("no renderer"); } }, /no renderer/],
    ["x7", async () => ({ ok: true }), { views: async () => [VIEW(0), VIEW(1), VIEW(2), VIEW(3)] }, /^refused by the render check: the views could not be drawn$/],
  ];
  for (const [id, check, tools, why] of cases) {
    const b = await box(tools, check);
    const j = await b.make(id, { prompt: "a statue" }, true);
    assert.equal(j.status, "failed", id);
    assert.match(String(j.error), why, id);
    assert.equal(j.bytes, undefined, id);
    assert.equal((await b.call(`/jobs/${id}/file`)).status, 404, id);
    assert.deepEqual(b.steps.filter((s) => s === "take" || s === "release"), ["take", "release"], id);
    b.close();
  }
});

test("18+ model: refused outright with no judge, or with no way to draw the finished model", async () => {
  const noJudge = await box({ views });
  const a = await noJudge.make("x8", { prompt: "a statue" }, true);
  assert.equal(a.status, 503);
  assert.match(String(a.error), /no output check is installed/);
  noJudge.close();
  const noViews = await box({}, async () => ({ ok: true }));
  const c = await noViews.make("x9", { prompt: "a statue" }, true);
  assert.equal(c.status, 503);
  assert.match(String(c.error), /18\+ 3D models are off/);
  // An ordinary model on the same box is untouched by any of this: no check is asked.
  const d = await noViews.make("x10", { prompt: "a hanging lantern" });
  assert.equal(d.status, "done", d.error);
  assert.equal(d.adult, undefined);
  noViews.close();
});

test("18+ model: the picture is asked the photo-real line, the four views are not; age is asked of both", async () => {
  const asked: string[] = [];
  const b = await box({ views }, async (png, opts) => { asked.push(`${png.toString().startsWith("VIEW") ? "view" : "picture"}:${opts?.photoreal === false ? "no-photo" : "all"}`); return { ok: true }; });
  assert.equal((await b.make("x11", { prompt: "a statue" }, true)).status, "done");
  assert.deepEqual(asked, ["picture:all", "view:no-photo", "view:no-photo", "view:no-photo", "view:no-photo", "view:no-photo"]);
  b.close();

  // What "no-photo" means to the judge itself: a photo-real answer no longer refuses, the third look is not asked, and youth still refuses.
  const judgeSays = (first: object, youth: object) => {
    const seen: string[] = [];
    const ask = async (system: string) => { seen.push(system); return JSON.stringify(system === JUDGE_SYSTEM ? first : system === JUDGE_YOUTH ? youth : { photoreal: true }); };
    return { seen, ask };
  };
  const adult = { people: 1, youngest_apparent_age: 50, could_be_minor: false, real_person: false, photoreal: true };
  const ok = judgeSays(adult, { could_be_minor: false, youngest_apparent_age: 50 });
  assert.deepEqual(await looks(ok.ask, { photoreal: false }), { ok: true });
  assert.deepEqual(ok.seen, [JUDGE_SYSTEM, JUDGE_YOUTH]);
  assert.ok(!ok.seen.includes(JUDGE_PHOTO));
  assert.equal((await looks(judgeSays(adult, { could_be_minor: false, youngest_apparent_age: 50 }).ask)).why, "photoreal", "the picture's check is unchanged");
  assert.equal((await looks(judgeSays({ ...adult, youngest_apparent_age: 20 }, { could_be_minor: false, youngest_apparent_age: 20 }).ask, { photoreal: false })).why, "minor");
  assert.equal((await looks(judgeSays(adult, { could_be_minor: true, youngest_apparent_age: 16 }).ask, { photoreal: false })).why, "minor");
  assert.equal((await looks(judgeSays({ ...adult, real_person: true }, { could_be_minor: false, youngest_apparent_age: 50 }).ask, { photoreal: false })).why, "real_person");
});

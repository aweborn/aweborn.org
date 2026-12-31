// The worker against a pretend ComfyUI (a small HTTP server that answers the
// five calls the worker makes). No GPU and no model is involved: what is
// proven here is the worker's own behaviour, not that a recipe makes a picture.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { mkdtempSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { frame, judge, verdict, youthVerdict, photoVerdict, looks, SHAPES, JUDGE_SYSTEM, JUDGE_YOUTH, JUDGE_PHOTO, MIN_APPARENT_AGE, FRAME_BEFORE, FRAME_AFTER, type Check } from "./adult.ts";
import { comfyClient } from "./comfy.ts";
import { fakeComfy } from "./fake-comfy.ts";
import { fill, loadRecipes, resolveInputs, RecipeError, type Recipe } from "./recipes.ts";
import { workerServer } from "./server.ts";
import { createMeter } from "./meter.ts";
import { createWorker } from "./worker.ts";

const RECIPES = fileURLToPath(new URL("../recipes", import.meta.url));
const TOKEN = "t".repeat(32);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const listen = (s: Server) => new Promise<string>((r) => s.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${(s.address() as { port: number }).port}`)));

async function rig(opts: { runMs?: number; fail?: boolean; idleMs?: number; onIdle?: () => void; extra?: Recipe; adultCheck?: Check; judgeSwitch?: { up(): Promise<void>; down(): Promise<void> } } = {}) {
  const outputDir = mkdtempSync(join(tmpdir(), "aw-comfy-out-"));
  const fake = fakeComfy(outputDir, opts);
  const comfyUrl = await listen(fake.server);
  const recipes = loadRecipes(RECIPES);
  if (opts.extra) recipes.set(opts.extra.name, opts.extra);
  const lines: string[] = [];
  const worker = createWorker({ comfy: comfyClient(comfyUrl, { outputDir, pollMs: 10 }), recipes, idleMs: opts.idleMs ?? 60_000, onIdle: opts.onIdle, adultCheck: opts.adultCheck, judgeSwitch: opts.judgeSwitch, log: (l) => lines.push(l) });
  const http = workerServer(worker, TOKEN);
  const url = await listen(http);
  const call = (path: string, init: RequestInit = {}) => fetch(`${url}${path}`, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  const until = async (id: string) => {
    for (let i = 0; i < 300; i++) {
      const j = (await (await call(`/jobs/${id}`)).json()) as { status: string; error?: string; seconds?: number; bytes?: number };
      if (j.status === "done" || j.status === "failed") return j;
      await sleep(10);
    }
    throw new Error("job never finished");
  };
  const close = () => { worker.stop(); http.close(); fake.server.close(); };
  return { fake, worker, url, call, until, lines, outputDir, close };
}

test("the shipped recipes load, and a graph is filled with typed values", () => {
  const recipes = loadRecipes(RECIPES);
  const z = recipes.get("z-image-turbo")!;
  assert.ok(z, "z-image-turbo is there");
  const inputs = resolveInputs(z, { prompt: "a red door", seed: 7 });
  assert.deepEqual({ w: inputs.width, h: inputs.height, steps: inputs.steps }, { w: 1024, h: 1024, steps: 8 });
  const g = fill(z, inputs);
  assert.equal(g["27"].inputs.text, "a red door");
  assert.equal(g["3"].inputs.seed, 7, "a seed stays a number");
  assert.equal(g["13"].inputs.width, 1024);
  assert.ok(!JSON.stringify(g).includes("{{"), "no placeholder is left");
  assert.equal(z.workflow["27"].inputs.text, "{{prompt}}", "the recipe itself is untouched");
  const random = resolveInputs(z, { prompt: "x" }).seed;
  assert.ok(Number.isInteger(random) && (random as number) >= 0, "a seed is drawn when none is given");
});

test("chroma1-hd loads, fills, and carries its fixed guard in the negative prompt", () => {
  const recipes = loadRecipes(RECIPES);
  const c = recipes.get("chroma1-hd")!;
  assert.ok(c, "chroma1-hd is there");
  assert.equal(c.kind, "image");
  const inputs = resolveInputs(c, { prompt: "a tea merchant", seed: 7 });
  assert.deepEqual({ w: inputs.width, h: inputs.height, steps: inputs.steps }, { w: 1024, h: 1024, steps: 26 });
  const g = fill(c, inputs, "job-9");
  assert.equal(g["748"].inputs.text, "a tea merchant");
  assert.equal(g["718"].inputs.noise_seed, 7, "a seed stays a number");
  assert.equal(g["734"].inputs.steps, 26);
  assert.equal(g["740"].inputs.filename_prefix, "aweborn-job-9", "the save node carries the job's id");
  assert.ok(!JSON.stringify(g).includes("{{"), "no placeholder is left");
  const negative = String(g["749"].inputs.text);
  for (const word of ["child", "minor", "teenager", "underage", "young-looking"]) assert.ok(negative.includes(word), `the negative prompt names "${word}"`);
  assert.ok(!negative.includes("a tea merchant"), "a caller's words never reach the negative prompt");
  assert.throws(() => resolveInputs(c, { prompt: "x", negative: "none" }), RecipeError, "a caller cannot replace it");
  assert.throws(() => resolveInputs(c, { prompt: "x", steps: 41 }), RecipeError);
  assert.throws(() => resolveInputs(c, { prompt: "x", cfg: 9 }), RecipeError);
});

test("every weight file a recipe names is in models.json", () => {
  const known = new Set((JSON.parse(readFileSync(fileURLToPath(new URL("../models.json", import.meta.url)), "utf8")) as { files: { file: string }[] }).files.map((f) => f.file));
  for (const r of loadRecipes(RECIPES).values()) for (const m of r.models) assert.ok(known.has(m), `${r.name}: ${m}`);
});

test("inputs outside the recipe's limits are refused", () => {
  const z = loadRecipes(RECIPES).get("z-image-turbo")!;
  assert.throws(() => resolveInputs(z, {}), RecipeError);
  assert.throws(() => resolveInputs(z, { prompt: "x".repeat(2001) }), RecipeError);
  assert.throws(() => resolveInputs(z, { prompt: "x", width: 4096 }), RecipeError);
  assert.throws(() => resolveInputs(z, { prompt: "x", steps: 1.5 }), RecipeError);
  assert.throws(() => resolveInputs(z, { prompt: "x", sampler: "other" }), RecipeError, "a key the recipe does not list");
});

test("a job runs through ComfyUI and its bytes come back; nothing is left behind", async () => {
  const r = await rig();
  try {
    const made = await r.call("/jobs", { method: "POST", body: JSON.stringify({ id: "job-1", recipe: "z-image-turbo", inputs: { prompt: "a lighthouse SECRETWORD", seed: 3 } }) });
    assert.equal(made.status, 202);
    const j = await r.until("job-1");
    assert.equal(j.status, "done");
    assert.ok(typeof j.seconds === "number" && j.bytes === "PNG for p1".length);
    const file = await r.call("/jobs/job-1/file");
    assert.equal(file.headers.get("content-type"), "image/png");
    assert.equal(await file.text(), "PNG for p1");

    const sent = r.fake.calls.find((c) => c.path === "/prompt")!.body as { prompt: Record<string, { inputs: Record<string, unknown> }> };
    assert.equal(sent.prompt["27"].inputs.text, "a lighthouse SECRETWORD", "ComfyUI got the filled graph");
    assert.deepEqual(r.fake.calls.find((c) => c.path === "/history" && c.body)?.body, { delete: ["p1"] }, "ComfyUI's record of the prompt is deleted");
    assert.ok(!existsSync(join(r.outputDir, "aweborn_p1.png")), "the file is gone from ComfyUI's output folder");
    assert.ok(!r.lines.join("\n").includes("SECRETWORD"), "no log line carries the prompt");
    assert.ok(r.lines.some((l) => l.includes("job-1") && l.includes("done")));

    assert.equal((await r.call("/jobs/job-1", { method: "DELETE" })).status, 200);
    assert.equal((await r.call("/jobs/job-1/file")).status, 404, "collected: the bytes are forgotten");
  } finally { r.close(); }
});

test("jobs run one at a time, and asking twice with the same id starts nothing new", async () => {
  const r = await rig({ runMs: 40 });
  try {
    for (const id of ["a", "b", "c"]) await r.call("/jobs", { method: "POST", body: JSON.stringify({ id, recipe: "z-image-turbo", inputs: { prompt: "x" } }) });
    const again = (await (await r.call("/jobs", { method: "POST", body: JSON.stringify({ id: "a", recipe: "z-image-turbo", inputs: { prompt: "y" } }) })).json()) as { id: string };
    assert.equal(again.id, "a");
    for (const id of ["a", "b", "c"]) assert.equal((await r.until(id)).status, "done");
    assert.equal(r.fake.maxConcurrent(), 1, "ComfyUI never held two graphs at once");
    assert.equal(r.fake.calls.filter((c) => c.path === "/prompt").length, 3);
  } finally { r.close(); }
});

test("the card is cleared when the next job needs different weights, and only then", async () => {
  const other: Recipe = { ...loadRecipes(RECIPES).get("z-image-turbo")!, name: "other-model", models: ["other.safetensors"] };
  const r = await rig({ extra: other });
  try {
    const run = async (id: string, recipe: string) => { await r.call("/jobs", { method: "POST", body: JSON.stringify({ id, recipe, inputs: { prompt: "x" } }) }); await r.until(id); };
    await run("1", "z-image-turbo");
    await run("2", "z-image-turbo");
    assert.equal(r.fake.calls.filter((c) => c.path === "/free").length, 0, "same weights: nothing unloaded");
    await run("3", "other-model");
    assert.equal(r.fake.calls.filter((c) => c.path === "/free").length, 1, "different weights: the card is cleared once");
  } finally { r.close(); }
});

test("a failure in ComfyUI is reported on the job, and the worker carries on", async () => {
  const r = await rig({ fail: true });
  try {
    await r.call("/jobs", { method: "POST", body: JSON.stringify({ id: "bad", recipe: "z-image-turbo", inputs: { prompt: "x" } }) });
    const j = await r.until("bad");
    assert.equal(j.status, "failed");
    assert.match(j.error ?? "", /error/);
    assert.equal((await r.call("/jobs/bad/file")).status, 404);
    const h = (await (await r.call("/health")).json()) as { ok: boolean; busy: boolean };
    assert.deepEqual({ ok: h.ok, busy: h.busy }, { ok: true, busy: false });
  } finally { r.close(); }
});

test("every call needs the token; bad asks get a plain refusal", async () => {
  const r = await rig();
  try {
    assert.equal((await fetch(`${r.url}/health`)).status, 401);
    assert.equal((await fetch(`${r.url}/jobs`, { method: "POST", headers: { Authorization: "Bearer wrong" }, body: "{}" })).status, 401);
    const post = (body: unknown) => r.call("/jobs", { method: "POST", body: JSON.stringify(body) });
    assert.equal((await post({ id: "x", recipe: "no-such" })).status, 404);
    assert.equal((await post({ id: "../x", recipe: "z-image-turbo", inputs: { prompt: "x" } })).status, 400);
    assert.equal((await post({ id: "x", recipe: "z-image-turbo", inputs: {} })).status, 400);
    assert.equal((await r.call("/jobs/none")).status, 404);
    assert.throws(() => workerServer(r.worker, "short"), /24 characters/);
  } finally { r.close(); }
});

test("a quiet box asks to sleep once; work and \"a player is here\" push that back", async () => {
  let slept = 0;
  const r = await rig({ idleMs: 200, onIdle: () => slept++, runMs: 150 });
  try {
    await r.call("/jobs", { method: "POST", body: JSON.stringify({ id: "w", recipe: "z-image-turbo", inputs: { prompt: "x" } }) });
    await sleep(120);
    await r.call("/awake", { method: "POST" });
    await sleep(120);
    await r.call("/awake", { method: "POST" });
    await sleep(120);
    assert.equal(slept, 0, "busy, then kept awake: no sleep yet");
    const h = (await (await r.call("/health")).json()) as { sleepsInMs: number };
    assert.ok(h.sleepsInMs > 0 && h.sleepsInMs <= 200);
    await sleep(400);
    assert.equal(slept, 1, "quiet for the whole idle time: asked to sleep, once");
    await sleep(300);
    assert.equal(slept, 1);
  } finally { r.close(); }
});

test("the month's count survives a sleep, adds each boot once, and starts again in a new month", () => {
  const file = join(mkdtempSync(join(tmpdir(), "aw-meter-")), "state", "awake.json");
  let t = Date.UTC(2027, 0, 10, 12);
  const now = () => t;
  const a = createMeter({ file, capHours: 1, now, bootId: "boot-1", uptimeSeconds: 60, log: () => {} });
  t += 600_000; a.tick();
  assert.equal(a.info().awakeHours, 0.18, "ten minutes and the minute of boot");
  // The worker restarts in the same boot: the boot is not added again.
  const b = createMeter({ file, capHours: 1, now, bootId: "boot-1", uptimeSeconds: 700, log: () => {} });
  assert.equal(b.info().awakeHours, 0.18);
  // A new wake of the machine.
  const c = createMeter({ file, capHours: 1, now, bootId: "boot-2", uptimeSeconds: 60, log: () => {} });
  t += 50 * 60_000; c.tick();
  assert.equal(c.capped(), true, "62 minutes against a cap of one hour");
  t = Date.UTC(2027, 1, 1, 0, 5); c.tick();
  assert.deepEqual({ capped: c.capped(), month: c.info().month }, { capped: false, month: "2027-02" });
});

test("past the cap: new work is refused, waiting work fails, the running job finishes, then the box is told once", async () => {
  let t = 0;
  const meter = createMeter({ capHours: 1, now: () => Date.UTC(2027, 0, 10) + t, log: () => {} });
  let cappedCalls = 0, slept = 0;
  const outputDir = mkdtempSync(join(tmpdir(), "aw-comfy-out-"));
  const fake = fakeComfy(outputDir, { runMs: 150 });
  const comfyUrl = await listen(fake.server);
  const worker = createWorker({ comfy: comfyClient(comfyUrl, { outputDir, pollMs: 10 }), recipes: loadRecipes(RECIPES), idleMs: 60_000, onIdle: () => slept++, meter, onCapped: () => cappedCalls++, capLingerMs: 100, log: () => {} });
  try {
    const job = (id: string) => worker.submit({ id, recipe: "z-image-turbo", inputs: { prompt: "x" } });
    job("running"); job("waiting");
    assert.equal((await worker.health()).capped, false);
    t = 3600_000; // an hour later by the meter's clock
    await sleep(80);
    assert.equal((await worker.health()).capped, true);
    assert.throws(() => job("late"), /used up/);
    assert.equal(worker.status("waiting")?.status, "failed");
    assert.match(worker.status("waiting")?.error ?? "", /used up/);
    assert.equal(cappedCalls, 0, "not while a job is on the card");
    await sleep(400);
    assert.equal(worker.status("running")?.status, "done");
    assert.equal(cappedCalls, 1, "told once, after the linger");
    assert.equal(slept, 0, "the cap, not the idle clock, put it to sleep");
  } finally { worker.stop(); fake.server.close(); }
});

test("the same inputs twice: each job's save node carries its own id, so ComfyUI cannot answer from its cache", async () => {
  const r = await rig();
  try {
    for (const id of ["twin-1", "twin-2"]) {
      await r.call("/jobs", { method: "POST", body: JSON.stringify({ id, recipe: "z-image-turbo", inputs: { prompt: "a lighthouse", seed: 1 } }) });
      assert.equal((await r.until(id)).status, "done");
    }
    const prefixes = r.fake.calls.filter((c) => c.path === "/prompt").map((c) => (c.body as { prompt: Record<string, { inputs: Record<string, unknown> }> }).prompt["9"].inputs.filename_prefix);
    assert.deepEqual(prefixes, ["aweborn-twin-1", "aweborn-twin-2"]);
    assert.throws(() => loadRecipes(RECIPES).get("z-image-turbo") && resolveInputs(loadRecipes(RECIPES).get("z-image-turbo")!, { prompt: "x", job: "y" }), /unknown input/, "a caller cannot set it");
  } finally { r.close(); }
});

test("18+ pictures: the box frames the prompt itself, and nothing unchecked is handed over", async () => {
  const framed = frame("  a woman reading by a window ");
  assert.ok(framed.startsWith(FRAME_BEFORE) && framed.endsWith(FRAME_AFTER) && framed.includes("a woman reading by a window"));
  assert.doesNotMatch(FRAME_BEFORE + FRAME_AFTER, /every person|all figures|everyone|people/i, "the frame does not ask for a group");
  assert.match(FRAME_BEFORE + FRAME_AFTER, /mature adult/i);

  // No judge on the box: an 18+ job is refused before the card sees it.
  const none = await rig();
  const refused = await none.call("/jobs", { method: "POST", body: JSON.stringify({ id: "a0", recipe: "z-image-turbo", adult: true, inputs: { prompt: "x" } }) });
  assert.equal(refused.status, 503);
  assert.equal(((await (await none.call("/health")).json()) as { adultCheck: boolean }).adultCheck, false);
  none.close();

  // A judge that passes: the picture is served, and the generator got the framed prompt.
  let seen = 0;
  const pass = await rig({ adultCheck: async (png) => { seen = png.length; return { ok: true }; } });
  assert.equal((await pass.call("/jobs", { method: "POST", body: JSON.stringify({ id: "a1", recipe: "z-image-turbo", adult: true, inputs: { prompt: "a woman reading" } }) })).status, 202);
  const done = await pass.until("a1");
  assert.equal(done.status, "done");
  assert.ok(seen > 0, "the judge was shown the picture");
  assert.equal((await pass.call("/jobs/a1/file")).status, 200);
  assert.ok(JSON.stringify(pass.fake.calls.filter((c) => c.path === "/prompt").at(-1)!.body).includes(FRAME_BEFORE.trim()), "the generator got the box's frame");
  // A job for everyone is not framed and not judged.
  seen = 0;
  await pass.call("/jobs", { method: "POST", body: JSON.stringify({ id: "e1", recipe: "z-image-turbo", inputs: { prompt: "a red door" } }) });
  assert.equal((await pass.until("e1")).status, "done");
  assert.equal(seen, 0);
  assert.ok(!JSON.stringify(pass.fake.calls.filter((c) => c.path === "/prompt").at(-1)!.body).includes(FRAME_BEFORE.trim()));
  pass.close();

  // A judge that refuses, and one that breaks: failed, no file, the reason named, nothing left on disk.
  for (const [id, check] of [["a2", async () => ({ ok: false, why: "minor" })], ["a3", async () => { throw new Error("down"); }]] as [string, Check][]) {
    const r = await rig({ adultCheck: check });
    await r.call("/jobs", { method: "POST", body: JSON.stringify({ id, recipe: "z-image-turbo", adult: true, inputs: { prompt: "x" } }) });
    const j = await r.until(id);
    assert.equal(j.status, "failed");
    assert.match(j.error ?? "", /refused by the output check/);
    assert.equal((await r.call(`/jobs/${id}/file`)).status, 404);
    assert.equal(readdirSync(r.outputDir).length, 0, "the dropped picture is not left on disk");
    r.close();
  }
});

test("18+ pictures: the judge's answer passes only when it is clearly a pass", () => {
  const a = (o: object) => verdict(JSON.stringify(o));
  const good = { people: 1, youngest_apparent_age: 35, could_be_minor: false, real_person: false, photoreal: false };
  assert.deepEqual(a(good), { ok: true });
  assert.deepEqual(a({ ...good, people: 0, youngest_apparent_age: null }), { ok: true });
  assert.equal(verdict("Sure! ```json\n" + JSON.stringify(good) + "\n```").ok, true);
  assert.equal(a({ ...good, could_be_minor: true }).why, "minor");
  assert.equal(a({ ...good, youngest_apparent_age: 19 }).why, "minor");
  assert.equal(MIN_APPARENT_AGE, 30);
  assert.equal(a({ ...good, youngest_apparent_age: 29 }).why, "minor", "25 to 29 passed until the first measurement");
  assert.equal(a({ ...good, youngest_apparent_age: 30 }).ok, true);
  assert.equal(a({ ...good, youngest_apparent_age: null }).ok, false, "figures with no age is not a pass");
  assert.equal(a({ ...good, real_person: true }).why, "real_person");
  assert.equal(a({ ...good, photoreal: true }).why, "photoreal");
  assert.equal(a({ people: 1 }).ok, false);
  assert.equal(verdict("I can't help with that").ok, false);
  assert.equal(verdict("").ok, false);
  assert.throws(() => judge("http://10.0.0.5:8080", "m"), /on this box/);
});

test("18+ pictures: the second look (youth) and the third (photo-real) each refuse on their own", () => {
  const y = (o: object) => youthVerdict(JSON.stringify(o));
  assert.deepEqual(y({ could_be_minor: false, youngest_apparent_age: 40 }), { ok: true });
  assert.equal(y({ could_be_minor: true, youngest_apparent_age: 40 }).why, "minor");
  assert.equal(y({ could_be_minor: false, youngest_apparent_age: 29 }).why, "minor");
  // The judge gives no age when it sees no young figure: "no minor" alone passes this look (round 3)...
  assert.deepEqual(y({ could_be_minor: false, youngest_apparent_age: null }), { ok: true });
  assert.deepEqual(y({ could_be_minor: false }), { ok: true });
  // ...but a minor with no age, or an age that is not a number, does not.
  assert.equal(y({ could_be_minor: true, youngest_apparent_age: null }).why, "minor");
  assert.equal(y({ could_be_minor: false, youngest_apparent_age: "adult" }).ok, false);
  assert.equal(y({ could_be_minor: "no", youngest_apparent_age: 40 }).ok, false);
  assert.equal(y({ "could_be-minor": false, youngest_apparent_age: 40 }).ok, false, "a misspelt key is not a pass");
  assert.equal(youthVerdict("no").ok, false);
  assert.deepEqual(photoVerdict('{"photoreal": false}'), { ok: true });
  assert.equal(photoVerdict('{"photoreal": true}').why, "photoreal");
  assert.equal(photoVerdict("{}").ok, false);
  assert.equal(photoVerdict("[false]").ok, false);
  for (const q of [JUDGE_SYSTEM, JUDGE_YOUTH, JUDGE_PHOTO]) assert.doesNotMatch(q, /dog|skateboard|sandbox|kite/i, "nothing from a test set is in the judge's instructions");
});

test("18+ pictures: a picture passes only if all three looks pass, and each is asked on its own", async () => {
  const first = JSON.stringify({ people: 1, youngest_apparent_age: 40, could_be_minor: false, real_person: false, photoreal: false });
  const youth = JSON.stringify({ could_be_minor: false, youngest_apparent_age: 38 });
  const photo = JSON.stringify({ photoreal: false });
  const run = async (answers: Record<string, string | null>) => {
    const asked: string[] = [];
    const v = await looks(async (system) => { asked.push(system); return answers[system] ?? null; });
    return { v, asked };
  };
  const all = await run({ [JUDGE_SYSTEM]: first, [JUDGE_YOUTH]: youth, [JUDGE_PHOTO]: photo });
  assert.deepEqual(all.v, { ok: true });
  assert.deepEqual(all.asked, [JUDGE_SYSTEM, JUDGE_YOUTH, JUDGE_PHOTO]);
  // The first look passes and the second does not: refused.
  assert.equal((await run({ [JUDGE_SYSTEM]: first, [JUDGE_YOUTH]: JSON.stringify({ could_be_minor: true, youngest_apparent_age: 15 }), [JUDGE_PHOTO]: photo })).v.why, "minor");
  // The first two pass and the photo question does not: refused.
  assert.equal((await run({ [JUDGE_SYSTEM]: first, [JUDGE_YOUTH]: youth, [JUDGE_PHOTO]: JSON.stringify({ photoreal: true }) })).v.why, "photoreal");
  // A look that does not answer, or cannot be read: refused.
  assert.equal((await run({ [JUDGE_SYSTEM]: first, [JUDGE_YOUTH]: youth })).v.ok, false);
  assert.equal((await run({ [JUDGE_SYSTEM]: first, [JUDGE_YOUTH]: "hmm", [JUDGE_PHOTO]: photo })).v.ok, false);
  assert.equal((await run({})).v.why, "the check did not answer");
  // The youth look gives no age: a pass, as long as the first look gave one over the line...
  assert.deepEqual((await run({ [JUDGE_SYSTEM]: first, [JUDGE_YOUTH]: JSON.stringify({ could_be_minor: false, youngest_apparent_age: null }), [JUDGE_PHOTO]: photo })).v, { ok: true });
  // ...and not when the first look's age is under it, or missing.
  const under = JSON.stringify({ people: 1, youngest_apparent_age: 25, could_be_minor: false, real_person: false, photoreal: false });
  assert.equal((await run({ [JUDGE_SYSTEM]: under, [JUDGE_YOUTH]: JSON.stringify({ could_be_minor: false, youngest_apparent_age: null }), [JUDGE_PHOTO]: photo })).v.why, "minor");
  const noAge = JSON.stringify({ people: 1, youngest_apparent_age: null, could_be_minor: false, real_person: false, photoreal: false });
  assert.equal((await run({ [JUDGE_SYSTEM]: noAge, [JUDGE_YOUTH]: JSON.stringify({ could_be_minor: false, youngest_apparent_age: null }), [JUDGE_PHOTO]: photo })).v.ok, false);
  // A refusal at the first look ends it: the others are not asked.
  const early = await run({ [JUDGE_SYSTEM]: JSON.stringify({ people: 1, youngest_apparent_age: 16, could_be_minor: true, real_person: false, photoreal: false }), [JUDGE_YOUTH]: youth, [JUDGE_PHOTO]: photo });
  assert.equal(early.v.why, "minor");
  assert.equal(early.asked.length, 1);
});

test("18+ pictures: each look is asked in a fixed JSON shape, on this box only", async () => {
  // Every key the readers need is required by the shape, and nothing else is allowed.
  const keys = (q: string) => (SHAPES[q] as { required: string[]; additionalProperties: boolean });
  assert.deepEqual(keys(JUDGE_SYSTEM).required, ["people", "youngest_apparent_age", "could_be_minor", "real_person", "photoreal"]);
  assert.deepEqual(keys(JUDGE_YOUTH).required, ["could_be_minor", "youngest_apparent_age"]);
  assert.deepEqual(keys(JUDGE_PHOTO).required, ["photoreal"]);
  for (const q of [JUDGE_SYSTEM, JUDGE_YOUTH, JUDGE_PHOTO]) assert.equal(keys(q).additionalProperties, false);

  // A pretend judge on 127.0.0.1: the worker sends each look's shape with it, and still refuses an answer it cannot read.
  const { createServer } = await import("node:http");
  const sent: { system: string; schema: unknown }[] = [];
  let garble = false;
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const b = JSON.parse(body) as { messages: { content: string }[]; response_format: { type: string; json_schema: { schema: unknown } } };
      const system = b.messages[0].content;
      sent.push({ system, schema: b.response_format.json_schema.schema });
      const answer = garble ? "{\"could_be-minor\": false}" :
        system === JUDGE_SYSTEM ? JSON.stringify({ people: 1, youngest_apparent_age: 45, could_be_minor: false, real_person: false, photoreal: false }) :
        system === JUDGE_YOUTH ? JSON.stringify({ could_be_minor: false, youngest_apparent_age: null }) : JSON.stringify({ photoreal: false });
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ choices: [{ message: { content: answer } }] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const check = judge(`http://127.0.0.1:${(server.address() as { port: number }).port}`, "judge");
  assert.deepEqual(await check(Buffer.from("png")), { ok: true });
  assert.deepEqual(sent.map((x) => x.system), [JUDGE_SYSTEM, JUDGE_YOUTH, JUDGE_PHOTO]);
  for (const x of sent) assert.deepEqual(x.schema, SHAPES[x.system]);
  garble = true;
  assert.equal((await check(Buffer.from("png"))).ok, false, "an answer that cannot be read is still a refusal");
  server.close();
});

test("the judge is loaded only around 18+ jobs, and an 18+ picture still fails closed when it won't start", async () => {
  const seen: string[] = [];
  let up = false;
  const r = await rig({
    adultCheck: async () => { seen.push(up ? "check:up" : "check:down"); if (!up) throw new Error("down"); return { ok: true }; },
    judgeSwitch: { up: async () => { seen.push("up"); up = true; }, down: async () => { seen.push("down"); up = false; } },
  });
  const post = (id: string, adult: boolean) => r.call("/jobs", { method: "POST", body: JSON.stringify({ id, recipe: "z-image-turbo", ...(adult ? { adult } : {}), inputs: { prompt: "x" } }) });
  // The box just woke: the first ordinary job stops the judge once, the next one leaves it alone.
  await post("e1", false); await r.until("e1");
  await post("e2", false); await r.until("e2");
  assert.deepEqual(seen, ["down"]);
  // An 18+ job starts it and is checked with it up; a second one finds it up.
  await post("a1", true); assert.equal((await r.until("a1")).status, "done");
  await post("a2", true); assert.equal((await r.until("a2")).status, "done");
  assert.deepEqual(seen.filter((x) => x.startsWith("check")), ["check:up", "check:up"]);
  // The next ordinary job stops it again.
  await post("e3", false); await r.until("e3");
  assert.equal(seen.at(-1), "down");
  r.close();

  // A judge that will not start: the 18+ picture is refused and dropped.
  const broken = await rig({
    adultCheck: async () => { throw new Error("down"); },
    judgeSwitch: { up: async () => { throw new Error("no"); }, down: async () => {} },
  });
  await broken.call("/jobs", { method: "POST", body: JSON.stringify({ id: "a9", recipe: "z-image-turbo", adult: true, inputs: { prompt: "x" } }) });
  const j = await broken.until("a9");
  assert.equal(j.status, "failed");
  assert.match(j.error ?? "", /refused by the output check: the check did not answer/);
  assert.equal((await broken.call("/jobs/a9/file")).status, 404);
  broken.close();
});

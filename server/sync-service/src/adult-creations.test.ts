// 18+ files, this service's side of the private path (Phase 07, 2026-12-23): an ask rated
// adult in an 18+ world becomes an 18+ job, its finished file is rated in 18+ mode, listed,
// and its world marked, before its name is handed out; the public route never serves it and
// the gated route serves it only with a pass the adult gate still stands behind.
// genai-service is a fake here; scripts/verify/rig/check-adult-files.mjs runs the real one.
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SqlDb } from "./build-requests.js";

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "aw-adult-make-")), "t.db");
const { initDb, getDb } = await import("./persistence.js");
const { startCreation, creationStatus, handleAssets, handleAdultAssets, setGenaiFetchForTests, ADULT_NOT_READY } = await import("./creations.js");
const { setClassifierForTests, setImageClassifierForTests } = await import("./safety.js");
const { setGateFetchForTests, setGatePostForTests } = await import("./output-gate.js");
const { AdultGate, setAdultGate } = await import("./adult-gate.js");
const { isAdultFile, markAdultFile, AdultPasses } = await import("./adult-files.js");

let gate: InstanceType<typeof AdultGate>;
before(() => {
  initDb();
  gate = new AdultGate(getDb() as unknown as SqlDb, () => true);
  setAdultGate(gate);
});
afterEach(() => {
  setClassifierForTests(null);
  setImageClassifierForTests(null);
  setGateFetchForTests(null);
  setGatePostForTests(null);
  setGenaiFetchForTests(null);
});

const BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46, 9, 9, 9, 9, 0x57, 0x45, 0x42, 0x50]);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** A stand-in genai-service: jobs finish at once with `file`; ratings are only ever raised, like the real one. */
function fakeGenai(file: string, opts: { adultMaker?: boolean } = {}) {
  const sha = file.slice(0, 64);
  const state = { jobs: [] as Record<string, unknown>[], rating: "unrated", asked: [] as string[] };
  const rank = ["unrated", "everyone", "adult", "blocked"];
  const handle = async (url: string, init?: RequestInit): Promise<Response> => {
    const path = new URL(url).pathname;
    state.asked.push(`${init?.method ?? "GET"} ${path}`);
    if (path === "/jobs" && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      if (body.adult === true && opts.adultMaker === false) return json({ error: "adult_not_ready" }, 503);
      state.jobs.push(body);
      return json({ jobId: `job-${state.jobs.length}` });
    }
    if (path.startsWith("/jobs/")) {
      const job = state.jobs[Number(path.split("-")[1]) - 1];
      return job ? json({ status: "complete", progress: 100, asset: file, costUsd: 0, error: null, rating: state.rating, prompt: job.prompt, adult: job.adult === true }) : json({}, 404);
    }
    if (path === `/assets/adult/${file}`) return new Response(BYTES, { status: 200 });
    if (path === `/library/${sha}/rating` && init?.method === "POST") {
      const r = (JSON.parse(String(init.body)) as { rating: string }).rating;
      if (rank.indexOf(r) > rank.indexOf(state.rating)) state.rating = r;
      return json({ rating: state.rating });
    }
    return json({}, 404);
  };
  setGenaiFetchForTests(((url: string | URL | Request, init?: RequestInit) => handle(String(url), init)) as typeof fetch);
  setGateFetchForTests((url) => handle(url));
  setGatePostForTests((url, body) => handle(url, { method: "POST", body: JSON.stringify(body) }));
  return state;
}

function fakeRooms() {
  const log = { settled: [] as string[], released: [] as string[], rechecked: [] as string[] };
  const rooms = {
    admission: { requestDraw: () => ({ ok: true, remainingToday: 10 }) },
    mana: { reserve: () => ({ ok: true }), settle: (ref: string) => log.settled.push(ref), release: (ref: string) => log.released.push(ref) },
    progress: { playerProgress: () => ({ chapter: 5, level: 1 }), creation: () => {} },
    recheckAdultWorld: (id: string) => { log.rechecked.push(id); return 0; },
  } as unknown as Parameters<typeof startCreation>[0];
  return { rooms, log };
}

/** The all-ages check refuses it as sexual; the rater (18+ mode) answers `rater`. */
function classifiers(rater: { allowed: true; rating: "adult" | "everyone" } | { allowed: false; category: "minor" | "real_person"; suggestion: string }) {
  const seen: { adult: boolean; texts: string[] }[] = [];
  setClassifierForTests(async (_ref, texts, _rid, adult) => {
    seen.push({ adult: !!adult, texts });
    return { verdict: adult ? rater : { allowed: false, category: "sexual", suggestion: "" }, costUsd: 0 };
  });
  return seen;
}

async function call<T>(fn: (json: (status: number, body: unknown) => void) => Promise<void>): Promise<{ status: number; out: T }> {
  let status = 0, out = {} as T;
  await fn((s, b) => { status = s; out = b as T; });
  return { status, out };
}

test("an ask the rater calls adult, in an 18+ world, is made as an 18+ file: rated in 18+ mode, listed, its world marked, then handed out", async () => {
  const FILE = `${"a1".repeat(32)}.webp`;
  const genai = fakeGenai(FILE);
  const { rooms, log } = fakeRooms();
  const seen = classifiers({ allowed: true, rating: "adult" });
  const imageChecks: boolean[] = [];
  setImageClassifierForTests(async (_ref, _url, _rid, adult) => {
    imageChecks.push(!!adult);
    return { verdict: { allowed: true, rating: "everyone" }, costUsd: 0 }; // tame, as a stand-in is: still an 18+ file
  });

  const made = await call<{ jobId: string; adult?: boolean }>((j) => startCreation(rooms, "p1", { prompt: "a nude marble statue", kind: "image" }, j, { worldId: "w18" }));
  assert.equal(made.status, 200);
  assert.equal(made.out.adult, true);
  assert.deepEqual(seen.map((s) => s.adult), [false, true], "the all-ages check first, then the rater");
  assert.equal(genai.jobs.length, 1);
  assert.equal(genai.jobs[0].adult, true, "sent to genai as an 18+ job");
  // Nothing is known about the file until its output check has passed
  assert.equal(isAdultFile(FILE), false);
  assert.equal(gate.worldHolds("w18"), false);

  const done = await call<{ status: string; asset?: string; adult?: boolean }>((j) => creationStatus(rooms, "p1", made.out.jobId, j));
  assert.equal(done.out.status, "complete");
  assert.equal(done.out.asset, FILE);
  assert.equal(done.out.adult, true, "the app is told to load it through the gate");
  assert.deepEqual(imageChecks, [true], "the picture was checked in 18+ mode");
  assert.ok(genai.asked.includes(`GET /assets/adult/${FILE}`), "read from the private home");
  assert.ok(!genai.asked.includes(`GET /assets/${FILE}`), "never from a public address");
  assert.equal(genai.rating, "adult", "rated adult even though the picture itself read as tame: the tag is only ever added");
  assert.equal(isAdultFile(FILE), true);
  assert.equal(gate.worldHolds("w18"), true);
  assert.deepEqual(log.rechecked, ["w18"], "everyone in the world is asked about again, once");
  assert.equal(log.settled.length, 1);
  // Another poll changes nothing
  await call((j) => creationStatus(rooms, "p1", made.out.jobId, j));
  assert.deepEqual(log.rechecked, ["w18"]);
  // Someone else can't read the job
  assert.equal((await call((j) => creationStatus(rooms, "p2", made.out.jobId, j))).status, 404);
});

test("a finished 18+ file that hits a hard line is never handed out, listed or placed", async () => {
  const FILE = `${"b2".repeat(32)}.webp`;
  const genai = fakeGenai(FILE);
  const { rooms, log } = fakeRooms();
  classifiers({ allowed: true, rating: "adult" });
  setImageClassifierForTests(async () => ({ verdict: { allowed: false, category: "minor", suggestion: "" }, costUsd: 0 }));
  const made = await call<{ jobId: string }>((j) => startCreation(rooms, "p1", { prompt: "an explicit scene", kind: "image" }, j, { worldId: "w19" }));
  const done = await call<{ status: string; asset?: string; adult?: boolean; error?: string }>((j) => creationStatus(rooms, "p1", made.out.jobId, j));
  assert.equal(done.out.status, "failed");
  assert.equal(done.out.asset, undefined);
  assert.equal(done.out.adult, undefined);
  assert.match(done.out.error ?? "", /can't show/);
  assert.equal(genai.rating, "blocked");
  assert.equal(isAdultFile(FILE), false);
  assert.equal(gate.worldHolds("w19"), false, "a blocked file doesn't mark its world");
  assert.deepEqual(log.rechecked, []);
});

test("the check being down leaves an 18+ file waiting, not passed", async () => {
  const FILE = `${"c3".repeat(32)}.webp`;
  fakeGenai(FILE);
  const { rooms } = fakeRooms();
  classifiers({ allowed: true, rating: "adult" });
  setImageClassifierForTests(async () => ({ verdict: null, costUsd: 0 }));
  const made = await call<{ jobId: string }>((j) => startCreation(rooms, "p1", { prompt: "an explicit scene", kind: "image" }, j, { worldId: "w20" }));
  const done = await call<{ status: string; asset?: string }>((j) => creationStatus(rooms, "p1", made.out.jobId, j));
  assert.equal(done.out.status, "running");
  assert.equal(done.out.asset, undefined);
  assert.equal(isAdultFile(FILE), false);
});

test("the rater's hard lines refuse the ask before any maker sees it; no 18+ maker means the plain not-yet answer", async () => {
  const FILE = `${"d4".repeat(32)}.webp`;
  let genai = fakeGenai(FILE);
  const { rooms, log } = fakeRooms();
  classifiers({ allowed: false, category: "minor", suggestion: "" });
  const refused = await call<{ error: string; category: string }>((j) => startCreation(rooms, "p1", { prompt: "something over the line", kind: "image" }, j, { worldId: "w18" }));
  assert.equal(refused.status, 422);
  assert.equal(refused.out.error, "unsafe");
  assert.equal(refused.out.category, "minor");
  assert.equal(genai.jobs.length, 0);
  assert.equal(log.released.length, 1);

  genai = fakeGenai(FILE, { adultMaker: false });
  classifiers({ allowed: true, rating: "adult" });
  const notYet = await call<{ error: string; message: string }>((j) => startCreation(rooms, "p1", { prompt: "a nude marble statue", kind: "image" }, j, { worldId: "w18" }));
  assert.equal(notYet.status, 422);
  assert.equal(notYet.out.error, "adult_not_ready");
  assert.equal(notYet.out.message, ADULT_NOT_READY);
  assert.equal(genai.jobs.length, 0);
  assert.equal(log.released.length, 2);
});

test("outside an 18+ world, and for an ask fit for everyone inside one, nothing changes", async () => {
  const FILE = `${"e5".repeat(32)}.webp`;
  const genai = fakeGenai(FILE);
  const { rooms } = fakeRooms();
  const seen: boolean[] = [];
  setClassifierForTests(async (_ref, _texts, _rid, adult) => { seen.push(!!adult); return { verdict: { allowed: true }, costUsd: 0 }; });
  const made = await call<{ jobId: string; adult?: boolean }>((j) => startCreation(rooms, "p1", { prompt: "a marble fountain", kind: "image" }, j, { worldId: "w18" }));
  assert.equal(made.status, 200);
  assert.equal(made.out.adult, undefined);
  assert.deepEqual(seen, [false], "only the all-ages check ran");
  assert.equal(genai.jobs[0].adult, undefined, "an ordinary job, for the ordinary maker");
  genai.rating = "everyone";
  const done = await call<{ status: string; asset?: string; adult?: boolean }>((j) => creationStatus(rooms, "p1", made.out.jobId, j));
  assert.equal(done.out.status, "complete");
  assert.equal(done.out.adult, undefined);
  assert.equal(isAdultFile(FILE), false);
});

test("the public address never serves an 18+ file; the gated one serves it only with a pass the gate still stands behind", async () => {
  const FILE = `${"f6".repeat(32)}.webp`;
  const OTHER = `${"07".repeat(32)}.webp`;
  const genai = fakeGenai(FILE);
  markAdultFile(FILE);
  const passes = new AdultPasses();
  let gateAllows = true;
  const server: Server = createServer((req, res) => {
    if (handleAdultAssets(req, res, (pass) => !!passes.accountOf(pass) && gateAllows)) return;
    if (handleAssets(req, res)) return;
    res.writeHead(418).end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    // The public route: gone, and no hash for phones to pass it by; genai is never even asked
    assert.equal((await fetch(`${at}/assets/${FILE}`)).status, 404);
    assert.equal((await fetch(`${at}/assets/${FILE}?digest=1`)).status, 404);
    assert.deepEqual(genai.asked, []);

    // The gated route: no pass, a made-up pass
    assert.equal((await fetch(`${at}/assets/adult/${FILE}`)).status, 403);
    assert.equal((await fetch(`${at}/assets/adult/${FILE}?p=${"x".repeat(32)}`)).status, 403);
    // Without a pass it says the same about a file that doesn't exist: nothing to learn
    assert.equal((await fetch(`${at}/assets/adult/${OTHER}`)).status, 403);
    assert.deepEqual(genai.asked, []);

    // A live pass
    const { pass } = passes.issue("acct-1");
    const ok = await fetch(`${at}/assets/adult/${FILE}?p=${pass}`);
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("cache-control"), "private, no-store");
    assert.equal(ok.headers.get("content-type"), "image/webp");
    assert.equal(ok.headers.get("access-control-allow-origin"), "*");
    assert.equal(ok.headers.get("referrer-policy"), "no-referrer");
    assert.deepEqual(new Uint8Array(await ok.arrayBuffer()), BYTES);
    // A file that isn't on the list isn't served here, pass or not; nor is anything by another method
    assert.equal((await fetch(`${at}/assets/adult/${OTHER}?p=${pass}`)).status, 404);
    assert.equal((await fetch(`${at}/assets/adult/${FILE}?p=${pass}`, { method: "POST" })).status, 405);

    // The gate stops allowing the account (the switch went off, they moved): the same pass opens nothing
    gateAllows = false;
    assert.equal((await fetch(`${at}/assets/adult/${FILE}?p=${pass}`)).status, 403);
    gateAllows = true;
    // The pass is taken back
    passes.revoke("acct-1");
    assert.equal((await fetch(`${at}/assets/adult/${FILE}?p=${pass}`)).status, 403);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

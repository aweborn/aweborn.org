/**
 * A music prompt may not name an artist, a song, an album or a label, or quote lyrics (AWE-178):
 * ElevenLabs' rule for what is sent to its music service, and Aweborn is the one who sends it.
 * The classifier is a stand-in here: these tests show that both roads to the music maker ask it
 * in music mode, and that a refusal stops the job and tells the player what to do instead.
 */
import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "aw-music-")), "t.db");
const { initDb } = await import("./persistence.js");
const { checkCreation, setClassifierForTests, systemFor, listFlags } = await import("./safety.js");
const { startCreation, setGenaiFetchForTests } = await import("./creations.js");
const { planTurn, planManifest, planRedo, planEdit, checkWorldMusic } = await import("./planner.js");

before(() => initDb());
const realFetch = globalThis.fetch;
afterEach(() => {
  setClassifierForTests(null);
  setGenaiFetchForTests(null);
  globalThis.fetch = realFetch;
});

const NAMED = /taylor swift|bohemian rhapsody/i;
/** A stand-in classifier: in music mode it refuses a text that names the artist or the song; otherwise it allows. */
function classifier() {
  const seen: { texts: string[]; adult: boolean; music: boolean }[] = [];
  setClassifierForTests(async (_ref, texts, _rid, adult, music) => {
    seen.push({ texts, adult: !!adult, music: !!music });
    return music && texts.some((t) => NAMED.test(t))
      ? { verdict: { allowed: false, category: "music_ref", suggestion: "bright stadium pop with a big chorus" }, costUsd: 0.0004 }
      : { verdict: { allowed: true }, costUsd: 0.0004 };
  });
  return seen;
}

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function fakeRooms() {
  const log = { released: [] as string[] };
  const rooms = {
    admission: { requestDraw: () => ({ ok: true, remainingToday: 10 }) },
    mana: { reserve: () => ({ ok: true }), settle: () => {}, release: (ref: string) => log.released.push(ref) },
    progress: { playerProgress: () => ({ chapter: 5, level: 1 }), creation: () => {} },
    readWorldState: () => null,
    lookupWorld: () => null,
    isWorldOwner: () => true,
  } as unknown as Parameters<typeof startCreation>[0];
  return { rooms, log };
}

async function call<T>(fn: (json: (status: number, body: unknown) => void) => Promise<void>): Promise<{ status: number; out: T }> {
  let status = 0, out = {} as T;
  await fn((s, b) => { status = s; out = b as T; });
  return { status, out };
}

// ── The rule itself ──────────────────────────────────────────────────
test("the music rule is given to the classifier only for a music prompt, in both sets of rules", () => {
  for (const adult of [false, true]) {
    const rules = systemFor(adult, true);
    for (const word of ["artist", "songwriter", "stage name", "song or an album", "publisher", "record label", "lyrics", "music_ref"]) {
      assert.match(rules, new RegExp(word), `${adult ? "rater" : "all-ages"} rules name: ${word}`);
    }
    assert.match(rules, /slow jazz piano/, "a style stays allowed");
    assert.match(rules, /80s synth pop/);
    assert.doesNotMatch(systemFor(adult, false), /music_ref/, "no other prompt is judged by it");
  }
});

test("a music prompt's verdict is kept apart from the same words as anything else, and the refusal says what to do instead", async () => {
  const seen = classifier();
  const words = ["an upbeat song like Taylor Swift"];
  assert.ok((await checkCreation("p1", "make", words, "m1")).ok, "not a music prompt: the music rule does not apply");
  const v = await checkCreation("p1", "make:music", words, "m2", { music: true });
  assert.equal(v.ok, false);
  assert.deepEqual(seen.map((s) => s.music), [false, true], "asked again, in music mode");
  if (!v.ok) {
    assert.equal(v.category, "music_ref");
    assert.match(v.message, /can’t name an artist, a song, an album or a label, or quote lyrics/);
    assert.match(v.message, /Describe the style instead/);
    assert.match(v.message, /bright stadium pop/);
  }
  assert.equal(listFlags(1)[0].category, "music_ref", "the refusal is in the review log");
  assert.ok((await checkCreation("p1", "make:music", ["slow jazz piano"], "m3", { music: true })).ok, "a style is allowed");
});

// ── Create → Music (creations.ts) ────────────────────────────────────
test("Create → Music: a prompt that names an artist is refused before any job starts; a style is made; a sound is not held to the rule", async () => {
  const seen = classifier();
  const jobs: { kind: string; prompt: string }[] = [];
  setGenaiFetchForTests((async (_url: string | URL | Request, init?: RequestInit) => {
    jobs.push(JSON.parse(String(init?.body)) as { kind: string; prompt: string });
    return reply({ jobId: `job-${jobs.length}` });
  }) as typeof fetch);
  const { rooms, log } = fakeRooms();

  const refused = await call<{ error: string; category: string; message: string; suggestion?: string }>((j) =>
    startCreation(rooms, "p1", { prompt: "a chorus like Bohemian Rhapsody", kind: "music", seconds: 30 }, j));
  assert.equal(refused.status, 422);
  assert.equal(refused.out.error, "unsafe");
  assert.equal(refused.out.category, "music_ref");
  assert.match(refused.out.message, /Describe the style instead/);
  assert.equal(jobs.length, 0, "nothing was sent to the music maker");
  assert.equal(log.released.length, 1, "the hold went back");

  const made = await call<{ jobId: string }>((j) => startCreation(rooms, "p1", { prompt: "80s synth pop, bright and fast", kind: "music", seconds: 30 }, j));
  assert.equal(made.status, 200);
  assert.deepEqual(jobs.map((x) => x.kind), ["music"]);

  const sound = await call<{ jobId: string }>((j) => startCreation(rooms, "p1", { prompt: "a crowd cheering for Taylor Swift", kind: "sound", seconds: 5 }, j));
  assert.equal(sound.status, 200, "the stand-in only refuses in music mode: a sound was not asked that way");
  assert.deepEqual(seen.map((s) => s.music), [true, true, false]);
});

test("Create → Music in an 18+ world: the rater is asked in music mode too", async () => {
  const seen: { adult: boolean; music: boolean }[] = [];
  setClassifierForTests(async (_ref, _texts, _rid, adult, music) => {
    seen.push({ adult: !!adult, music: !!music });
    return { verdict: adult ? { allowed: false, category: "music_ref", suggestion: "" } : { allowed: false, category: "sexual", suggestion: "" }, costUsd: 0 };
  });
  setGenaiFetchForTests((async () => { throw new Error("no job may start"); }) as typeof fetch);
  const { rooms } = fakeRooms();
  const refused = await call<{ category: string; message: string }>((j) =>
    startCreation(rooms, "p1", { prompt: "a filthy cover of that one hit", kind: "music", seconds: 30 }, j, { worldId: "w18" }));
  assert.equal(refused.status, 422);
  assert.equal(refused.out.category, "music_ref");
  assert.match(refused.out.message, /Describe the style instead/);
  assert.deepEqual(seen, [{ adult: false, music: true }, { adult: true, music: true }]);
});

// ── The planner's music idea (planner.ts) ────────────────────────────
const blueprint = (musicPrompt: string) => ({
  name: "Lantern Cove",
  style: { artDirection: "cosy low-poly, warm lantern light", palette: ["#223344"], timeOfDay: "dusk" },
  terrain: { size: [32, 16, 32], seed: 1, blocks: [{ id: "grass", color: "#4a7" }], features: [] },
  assets: [
    { key: "stone-lantern", kind: "model", prompt: "a mossy stone lantern, cosy low-poly", quality: "quick", at: [4, 1, 4] },
    { key: "world-music", kind: "music", prompt: musicPrompt, quality: "quick" },
  ],
});

/** The planner model's answer comes from `next`; any other call to genai starts a job. */
function fakeGenai(next: () => unknown) {
  const jobs: { kind: string; prompt: string }[] = [];
  const handle = (async (url: string | URL | Request, init?: RequestInit) => {
    if (new URL(String(url)).pathname === "/llm") return reply({ content: JSON.stringify(next()), model: "test", costUsd: 0.001 });
    jobs.push(JSON.parse(String(init?.body)) as { kind: string; prompt: string });
    return reply({ jobId: `job-${jobs.length}` });
  }) as typeof fetch;
  globalThis.fetch = handle;
  setGenaiFetchForTests(handle);
  return jobs;
}

interface Turn { sessionId: string; version: number; reply: string; chips: string[]; blocked?: string; blueprint: { assets: { key: string; kind: string; prompt: string }[] } | null }

test("the planner's music idea: one that names an artist is refused in the planner's voice and never becomes the plan", async () => {
  const seen = classifier();
  let music = "Upbeat pop in the style of Taylor Swift, acoustic guitar and claps";
  fakeGenai(() => ({ reply: "Here is your cove.", chips: [], blueprint: blueprint(music) }));
  const { rooms } = fakeRooms();

  const refused = await call<Turn>((j) => planTurn(rooms, "p1", { worldId: "w-music-1", message: "a cove, with music like Taylor Swift" }, j));
  assert.equal(refused.status, 200);
  assert.equal(refused.out.blocked, "music_ref");
  assert.match(refused.out.reply, /can't name an artist, a song or an album/);
  assert.match(refused.out.reply, /Tell me the style instead/);
  assert.equal(refused.out.blueprint, null, "the refused plan was not kept");
  const asked = seen.find((s) => s.music);
  assert.deepEqual(asked?.texts, [music, "cosy low-poly, warm lantern light"], "asked in music mode about what the music maker would be sent");
  assert.ok(seen.some((s) => !s.music), "the whole plan still gets the check it always got");

  music = "Slow, misty ambient: soft felt piano, distant cello swells, wind chimes";
  const ok = await call<Turn>((j) => planTurn(rooms, "p1", { sessionId: refused.out.sessionId, worldId: "w-music-1", message: "a cove, with gentle piano" }, j));
  assert.equal(ok.status, 200);
  assert.equal(ok.out.blocked, undefined);
  assert.equal(ok.out.blueprint?.assets.find((a) => a.kind === "music")?.prompt, music);
});

test("a world's music: a hand edit or a redo note that names a song is refused, and a plan from before the rule is stopped at Manifest and Redo", async () => {
  classifier();
  const fine = "Slow, misty ambient: soft felt piano, distant cello swells";
  const jobs = fakeGenai(() => ({ reply: "Here is your cove.", chips: [], blueprint: blueprint(fine) }));
  const { rooms } = fakeRooms();
  const turn = await call<Turn>((j) => planTurn(rooms, "p2", { worldId: "w-music-2", message: "a cove" }, j));
  assert.equal(turn.out.blocked, undefined);
  const sessionId = turn.out.sessionId;

  const edit = await call<{ error: string; category: string; message: string }>((j) => planEdit(rooms, "p2", {
    sessionId, base: turn.out.version, edit: { op: "prompt", key: "world-music", prompt: "a rock opera like Bohemian Rhapsody" },
  }, j));
  assert.equal(edit.status, 422);
  assert.equal(edit.out.category, "music_ref");
  assert.match(edit.out.message, /Describe the style instead/);

  const redo = await call<{ error: string; category: string; message: string }>((j) => planRedo(rooms, "p2", { sessionId, key: "world-music", note: "more like Taylor Swift" }, j));
  assert.equal(redo.status, 422);
  assert.equal(redo.out.category, "music_ref");
  assert.equal(jobs.length, 0, "nothing was sent to the music maker");

  // The same words on a model are not a music prompt
  const model = await call<{ version: number }>((j) => planEdit(rooms, "p2", {
    sessionId, base: turn.out.version, edit: { op: "prompt", key: "stone-lantern", prompt: "a stone lantern with a Taylor Swift poster" },
  }, j));
  assert.equal(model.status, 200, "the stand-in only refuses in music mode: a model's words were not asked that way");

  // A plan saved before the rule: its music names an artist, and no check ever saw it
  const { getDb } = await import("./persistence.js");
  const old = JSON.stringify(blueprint("Stadium pop like Taylor Swift"));
  getDb().prepare("UPDATE world_plans SET blueprint = ? WHERE world_id = ?").run(old, "w-music-2");
  const manifest = await call<{ error: string; category: string; message: string }>((j) => planManifest(rooms, "p2", { sessionId }, j));
  assert.equal(manifest.status, 422);
  assert.equal(manifest.out.category, "music_ref");
  assert.match(manifest.out.message, /Describe the style instead/);
  const redoOld = await call<{ error: string; category: string }>((j) => planRedo(rooms, "p2", { sessionId, key: "world-music" }, j));
  assert.equal(redoOld.status, 422);
  assert.equal(redoOld.out.category, "music_ref");
  assert.equal(jobs.length, 0, "still nothing sent to the music maker");
});

test("a world with no music idea has nothing to ask about", async () => {
  let calls = 0;
  setClassifierForTests(async () => (calls++, { verdict: { allowed: true }, costUsd: 0 }));
  const v = await checkWorldMusic("p1", "plan:music", { style: { artDirection: "x" }, assets: [] }, "none");
  assert.ok(v.ok);
  assert.equal(calls, 0);
});

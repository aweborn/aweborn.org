import { test, before } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { initDb, getDb } from "./persistence.js";
import { initIdentity } from "./identity.js";
import { setClassifierForTests } from "./safety.js";
import { MindHost, calledBy, applyAnimation, applyRemake, startAnimate, createMind, REMAKE_ESTIMATE } from "./minds.js";
import type { RoomManager } from "./rooms.js";

const W = "11111111-2222-4333-8444-555555555555";

/** A world doc with a colossus at (0,0,0) and a fake room manager around it; genai is a stubbed fetch. */
function world() {
  const doc = new Y.Doc();
  const add = (id: string, extra: Record<string, unknown>) => {
    const m = new Y.Map<unknown>();
    for (const [k, v] of Object.entries({ id, type: "model", x: 0, y: 0, z: 0, scaleY: 6, placedBy: "alice", asset: "a".repeat(64) + ".glb", prompt: "a lava colossus", ...extra })) m.set(k, v);
    doc.getMap("objects").set(id, m);
  };
  add("obj-colossus", {});
  const lines: Record<string, unknown>[] = [];
  const settled: number[] = [];
  const rooms = {
    lookupWorld: (id: string) => (id === W ? { id: W, name: "Lost", creator: "alice" } : null),
    liveWorldDoc: () => doc,
    readWorldObject: (_w: string, id: string) => (doc.getMap("objects").get(id) as Y.Map<unknown> | undefined)?.toJSON() ?? null,
    editWorldObject: (_w: string, id: string, fn: (m: Y.Map<unknown>) => void) => {
      const m = doc.getMap("objects").get(id) as Y.Map<unknown> | undefined;
      if (!m) return false;
      fn(m);
      return true;
    },
    mayEditObject: (_w: string, playerId: string) => playerId === "alice",
    admission: { requestDraw: () => ({ ok: true, remainingToday: 500 }) },
    mana: { settle: (_r: string, m: number) => settled.push(m), release: () => true, reserve: () => ({ ok: true }) },
    progress: { playerProgress: () => ({ chapter: 5, level: 1 }), creation: () => {} },
    pushWorldChat: (_w: string, l: Record<string, unknown>) => lines.push(l),
  } as unknown as RoomManager;
  return { doc, rooms, lines, settled, add };
}

let llmReply = "";
const calls: string[] = [];
/** Every job asked of the maker (the stubbed genai `/jobs`), and a switch to have it refuse. */
const jobs: Record<string, unknown>[] = [];
let jobsDown = false;
before(() => {
  initDb(":memory:");
  initIdentity(getDb());
  setClassifierForTests(async () => ({ verdict: { allowed: true }, costUsd: 0.00007 }));
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    calls.push(u);
    const body = JSON.parse(String(init?.body ?? "{}")) as { messages?: { content: string }[] };
    if (u.endsWith("/llm")) return new Response(JSON.stringify({ content: llmReply, costUsd: 0.0004, echo: body.messages }), { status: 200 });
    if (u.endsWith("/tts")) return new Response(JSON.stringify({ asset: "b".repeat(64) + ".mp3", costUsd: 0.003 }), { status: 200 });
    // A model's thumbnail, for the look before a rig; and the maker's queue
    if (/\/assets\/[a-f0-9]{64}\.png$/.test(u)) return new Response(new Uint8Array(200), { status: 200 });
    if (u.endsWith("/jobs")) {
      jobs.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      return jobsDown ? new Response("{}", { status: 503 }) : new Response(JSON.stringify({ jobId: `job-${jobs.length}` }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
});

test("a mind is called by its first name as a whole word, in any script", () => {
  assert.ok(calledBy("hey kal'gor, wake up", "Kal'gor"));
  assert.ok(calledBy("kal?", "Kal Ashborn"));
  assert.ok(!calledBy("kaleidoscope", "Kal"));
  assert.ok(calledBy("привет, ёрш", "Ёрш"));
  assert.ok(!calledBy("a", "A"));
});

test("creating a mind compiles a persona, checks it, speaks the greeting and writes the public part", async () => {
  const { rooms, doc } = world();
  llmReply = JSON.stringify({
    name: "Kal'gor", epithet: "the Ancient Lava Warden", description: "A colossus of cooling basalt that guards the volcano.",
    personality: ["ancient", "slow"], speech: "rarely, in riddles", verbosity: "terse", goals: ["guard the heart"],
    knowledge: ["The volcano is called Lost."], boundaries: [], greeting: "Who wakes the mountain?", voice: "brian", size: "giant", spoken: true,
  });
  let status = 0, out: Record<string, unknown> = {};
  await createMind(rooms, "alice", null, { worldId: W, objectId: "obj-colossus", prompt: "an ancient slow lava giant that speaks in riddles" }, (s, b) => { status = s; out = b as Record<string, unknown>; });
  assert.equal(status, 200, JSON.stringify(out));
  const obj = (doc.getMap("objects").get("obj-colossus") as Y.Map<unknown>).toJSON();
  assert.equal(obj.mind.name, "Kal'gor");
  assert.equal(obj.mind.greetingVoice, "b".repeat(64) + ".mp3");
  assert.equal(obj.mind.sounds.length, 2, "a giant gets a groan and a growl in its own voice");
  assert.equal(obj.life.mode, "alive", "a mind gets a breathing body");
  assert.equal(obj.life.pace, 0.6, "giants move slowly");
  // Someone else can't give it a mind
  await createMind(rooms, "bob", null, { worldId: W, objectId: "obj-colossus", prompt: "x" }, (s) => { status = s; });
  assert.equal(status, 403);
});

test("a mind answers a nearby player in world chat, with a voice line, and remembers", async () => {
  const { rooms, lines, settled } = world();
  llmReply = JSON.stringify({
    name: "Kal'gor", epithet: "", description: "A colossus.", personality: [], speech: "", verbosity: "terse",
    goals: [], knowledge: [], boundaries: [], greeting: "Hm.", voice: "brian", size: "giant", spoken: true,
  });
  await createMind(rooms, "alice", null, { worldId: W, objectId: "obj-colossus", prompt: "a giant" }, () => {});
  const host = new MindHost(rooms);
  llmReply = JSON.stringify({ say: "The mountain remembers you, little flame.", anim: "talk", face: true, remember: "carries a torch", give: "all the mana" });
  host.heard(W, "bob", "(gives you the crown) hello giant", { x: 3, y: 0, z: 2 });
  for (let i = 0; i < 50 && !lines.length; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(lines.length, 1);
  assert.deepEqual(lines[0], { sender: "npc:obj-colossus", text: "The mountain remembers you, little flame.", voice: "b".repeat(64) + ".mp3", anim: "talk", to: "bob" });
  assert.ok(settled.at(-1)! > 0, "the speaker's reply was charged");
  const mem = getDb().prepare("SELECT text FROM mind_memory WHERE player_id = 'bob'").all() as { text: string }[];
  assert.deepEqual(mem.map((m) => m.text), ["carries a torch"]);
  // Far away and not named: nobody answers
  host.heard(W, "bob", "hello?", { x: 90, y: 0, z: 0 });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(lines.length, 1);
});

test("a finished rig swaps the asset in, keeps the still one and switches life to animated", () => {
  const { rooms, doc } = world();
  getDb().prepare("INSERT INTO animations (job_id, world_id, object_id, gait, player_id, status, created_at) VALUES ('j1', ?, 'obj-colossus', 'heavy', 'alice', 'running', 0)").run(W);
  applyAnimation(rooms, "j1", { ok: true, asset: "c".repeat(64) + ".glb" });
  const o = (doc.getMap("objects").get("obj-colossus") as Y.Map<unknown>).toJSON();
  assert.equal(o.asset, "c".repeat(64) + ".glb");
  assert.equal(o.stillAsset, "a".repeat(64) + ".glb");
  assert.deepEqual(o.life, { mode: "animated", gait: "heavy", pace: 0.6, roam: 0 });
  // Applied once only
  applyAnimation(rooms, "j1", { ok: true, asset: "d".repeat(64) + ".glb" });
  assert.equal((doc.getMap("objects").get("obj-colossus") as Y.Map<unknown>).get("asset"), "c".repeat(64) + ".glb");
});

// ── Animate a model that stands in a pose (playtest 2027-01-01, item 2) ──

const animateAsk = async (rooms: RoomManager, who: string, extra: Record<string, unknown> = {}) => {
  let status = 0, out: Record<string, unknown> = {};
  await startAnimate(rooms, who, null, { worldId: W, objectId: "obj-colossus", gait: "heavy", heightM: 6, ...extra }, (s, b) => { status = s; out = b as Record<string, unknown>; });
  return { status, out };
};
const colossus = (doc: Y.Doc) => (doc.getMap("objects").get("obj-colossus") as Y.Map<unknown>).toJSON();
const clearAnimations = () => getDb().exec("DELETE FROM animations; DELETE FROM animation_remakes;");

test("a two-legged model in a pose: the player is told before any rig is paid for, with what a remake holds", async () => {
  const { rooms, doc } = world();
  clearAnimations();
  jobs.length = 0;
  llmReply = JSON.stringify({ body: "biped", pose: "posed", what: "a maid holding a tray" });
  const r = await animateAsk(rooms, "alice");
  assert.equal(r.status, 422, JSON.stringify(r.out));
  assert.equal(r.out.error, "posed");
  assert.equal(r.out.remakeEstimate, REMAKE_ESTIMATE);
  assert.equal(REMAKE_ESTIMATE, 110, "a model (60) and its rig (50)");
  assert.match(String(r.out.message), /made in a pose/);
  assert.match(String(r.out.message), /Undo brings this one back/);
  assert.equal(jobs.length, 0, "nothing was asked of the maker");
  assert.equal(colossus(doc).asset, "a".repeat(64) + ".glb", "and the model is untouched");
});

test("a two-legged model at rest, or one the check could not see, is rigged as before", async () => {
  for (const reply of [{ body: "biped", pose: "rest", what: "a robot" }, { body: "biped", what: "a robot" }, { nonsense: true }]) {
    const { rooms } = world();
    clearAnimations();
    jobs.length = 0;
    llmReply = JSON.stringify(reply);
    const r = await animateAsk(rooms, "alice");
    assert.equal(r.status, 200, JSON.stringify(r.out));
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].kind, "animate");
    assert.equal((jobs[0].params as { source: string }).source, "a".repeat(64) + ".glb");
  }
});

test("animate it as it is: the posed model is rigged when the player says so", async () => {
  const { rooms } = world();
  clearAnimations();
  jobs.length = 0;
  llmReply = JSON.stringify({ body: "biped", pose: "posed", what: "a maid holding a tray" });
  const r = await animateAsk(rooms, "alice", { force: true });
  assert.equal(r.status, 200);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].kind, "animate");
});

test("remake it standing, then animate: the same words are made again in an A-pose, the new model takes its place and is rigged, and the first one is kept", async () => {
  const { rooms, doc } = world();
  clearAnimations();
  jobs.length = 0;
  const first = "a".repeat(64) + ".glb", remade = "e".repeat(64) + ".glb", rigged = "f".repeat(64) + ".glb";

  // Someone who may not edit it is refused before anything
  assert.equal((await animateAsk(rooms, "bob", { remake: true })).status, 403);
  assert.equal(jobs.length, 0);

  const r = await animateAsk(rooms, "alice", { remake: true });
  assert.equal(r.status, 200, JSON.stringify(r.out));
  assert.equal(r.out.stage, "remake");
  assert.equal(r.out.estimate, REMAKE_ESTIMATE);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].kind, "model");
  assert.equal(jobs[0].prompt, "a lava colossus", "the words it was made from");
  assert.deepEqual(jobs[0].params, { pose: "a-pose" });
  const remakeJob = String(r.out.jobId);

  // A second press, or the sheet opened again, follows the one that runs and starts nothing
  const again = await animateAsk(rooms, "alice");
  assert.deepEqual([again.status, again.out.jobId, again.out.stage, again.out.already], [200, remakeJob, "remake", true]);
  assert.equal(jobs.length, 1);
  assert.equal(colossus(doc).asset, first, "nothing changes in the world while it is being remade");

  // The new model lands
  await applyRemake(rooms, remakeJob, { ok: true, asset: remade });
  let o = colossus(doc);
  assert.equal(o.asset, remade, "the new model takes its place");
  assert.equal(o.stillAsset, first, "and the first one is kept");
  assert.equal(jobs.length, 2);
  assert.equal(jobs[1].kind, "animate");
  assert.deepEqual(jobs[1].params, { source: remade, actions: (jobs[1].params as { actions: string[] }).actions, heightM: 6 });
  const rigJob = "job-2";
  const follow = await animateAsk(rooms, "alice", { follow: true });
  assert.deepEqual([follow.status, follow.out.jobId, follow.out.stage], [200, rigJob, "rig"], "the sheet is handed the rig's job");
  // Landing twice changes nothing
  await applyRemake(rooms, remakeJob, { ok: true, asset: "9".repeat(64) + ".glb" });
  assert.equal(colossus(doc).asset, remade);
  assert.equal(jobs.length, 2);

  // The rig lands: animated, and Undo still leads back to the first model, not the remade one
  applyAnimation(rooms, rigJob, { ok: true, asset: rigged });
  o = colossus(doc);
  assert.equal(o.asset, rigged);
  assert.equal(o.stillAsset, first);
  assert.deepEqual(o.life, { mode: "animated", gait: "heavy", pace: 0.6, roam: 0 });
});

test("a remake that fails changes nothing; one whose rig can't start leaves the new model in place and says so", async () => {
  const first = "a".repeat(64) + ".glb", remade = "e".repeat(64) + ".glb";
  {
    const { rooms, doc } = world();
    clearAnimations();
    jobs.length = 0;
    const r = await animateAsk(rooms, "alice", { remake: true });
    await applyRemake(rooms, String(r.out.jobId), { ok: false, error: "timed out" });
    assert.equal(colossus(doc).asset, first);
    assert.equal(colossus(doc).stillAsset, undefined);
    assert.equal(jobs.length, 1, "no rig was asked for");
    const follow = await animateAsk(rooms, "alice", { follow: true });
    assert.equal(follow.status, 409);
  }
  {
    const { rooms, doc } = world();
    clearAnimations();
    jobs.length = 0;
    const r = await animateAsk(rooms, "alice", { remake: true });
    jobsDown = true;
    try {
      await applyRemake(rooms, String(r.out.jobId), { ok: true, asset: remade });
    } finally {
      jobsDown = false;
    }
    assert.equal(colossus(doc).asset, remade);
    assert.equal(colossus(doc).stillAsset, first);
    assert.equal(colossus(doc).life, undefined, "not animated");
    const follow = await animateAsk(rooms, "alice", { follow: true });
    assert.equal(follow.status, 409);
    assert.match(String(follow.out.message), /skeleton didn’t start/);
    assert.equal(jobs.length, 2, "asking what happened starts nothing");
  }
});

test("a model with no words can't be made again, and a maker that is down holds nothing", async () => {
  {
    const { rooms, doc } = world();
    clearAnimations();
    jobs.length = 0;
    (doc.getMap("objects").get("obj-colossus") as Y.Map<unknown>).set("prompt", "");
    const r = await animateAsk(rooms, "alice", { remake: true });
    assert.deepEqual([r.status, r.out.error], [422, "no_words"]);
    assert.equal(jobs.length, 0);
    llmReply = JSON.stringify({ body: "biped", pose: "posed", what: "a statue" });
    const told = await animateAsk(rooms, "alice");
    assert.equal(told.out.error, "posed");
    assert.equal(told.out.remakeEstimate, undefined, "no remake is offered without words");
  }
  {
    const { rooms } = world();
    clearAnimations();
    let released = 0;
    (rooms.mana as unknown as { release: () => boolean }).release = () => { released++; return true; };
    jobsDown = true;
    try {
      const r = await animateAsk(rooms, "alice", { remake: true });
      assert.equal(r.status, 503);
    } finally {
      jobsDown = false;
    }
    assert.equal(released, 1, "the hold for the model was let go");
    assert.equal((getDb().prepare("SELECT COUNT(*) AS n FROM animation_remakes").get() as { n: number }).n, 0);
  }
});


test("model JSON with prose around it or a JS-style \\' escape still parses", async () => {
  const { parseJson } = await import("./minds.js");
  assert.deepEqual(parseJson('Sure! {"say": "I am not Kal\\\'gor"} done'), { say: "I am not Kal'gor" });
  assert.equal(parseJson('{"say": "cut off'), null);
});

test("minds are cumulative: asking again grows the same character and keeps every version", async () => {
  const { rooms, doc } = world();
  const W2 = W;
  llmReply = JSON.stringify({ name: "Kal'gor", epithet: "", description: "A colossus.", personality: ["slow"], speech: "", verbosity: "terse",
    goals: [], knowledge: ["The volcano is called Lost."], boundaries: [], greeting: "Hm.", voice: "brian", size: "giant", spoken: true });
  await createMind(rooms, "alice", null, { worldId: W2, objectId: "obj-colossus", prompt: "a giant" }, () => {});
  // The model renames it and picks another voice: growing keeps the name and voice
  llmReply = JSON.stringify({ name: "Somebody Else", epithet: "keeper of the ash path", description: "A colossus who once loved a star.", personality: ["slow", "wistful"],
    speech: "", verbosity: "terse", goals: [], knowledge: ["The volcano is called Lost.", "A star fell here long ago."], boundaries: [], greeting: "Hm.", voice: "bill", size: "giant", spoken: true });
  let out: Record<string, unknown> = {};
  await createMind(rooms, "alice", null, { worldId: W2, objectId: "obj-colossus", prompt: "it once loved a fallen star" }, (_s, b) => { out = b as Record<string, unknown>; });
  assert.equal(out.grew, true);
  const mind = (doc.getMap("objects").get("obj-colossus") as Y.Map<unknown>).toJSON().mind;
  assert.equal(mind.name, "Kal'gor");
  assert.equal(mind.voice, "brian");
  const versions = getDb().prepare("SELECT version, prompt FROM mind_versions WHERE object_id = 'obj-colossus' ORDER BY version").all() as { version: number; prompt: string }[];
  assert.ok(versions.length >= 2 && versions.at(-1)!.prompt === "it once loved a fallen star");
  // The prompt the model saw carried the persona so far
  const { forgetMind } = (await import("./minds.js")) as Record<string, unknown>;
  assert.equal(forgetMind, undefined, "there is no way to forget a mind");
});

test("in an 18+ world an adult character is rated, written by the adult model, not voiced, and marks the world", async () => {
  const { ADULT_TEXT_MODEL } = await import("./creations.js");
  const { rooms: base, lines, add } = world();
  add("obj-siren", { prompt: "a lava siren" });
  let rechecked = 0;
  const rooms = { ...base, isAdultWorld: () => true, recheckAdultWorld: () => (rechecked++, 0) } as unknown as RoomManager;
  // The rater: adult asks and adult words are rated adult; outside an 18+ world the same words are refused
  setClassifierForTests(async (_ref, texts, _rid, adult) => {
    const racy = /seduc|undress/i.test(texts.join(" "));
    if (!adult) return { verdict: racy ? { allowed: false, category: "sexual", suggestion: "" } : { allowed: true }, costUsd: 0 };
    return { verdict: { allowed: true, rating: racy ? "adult" : "everyone" }, costUsd: 0 };
  });
  const sent: { model?: string; adult?: boolean; system: string }[] = [];
  const madeSeen: string[] = [];
  const tts: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    const body = JSON.parse(String(init?.body ?? "{}")) as { model?: string; adult?: boolean; text?: string; messages?: { content: string }[] };
    if (u.endsWith("/llm")) {
      sent.push({ model: body.model, adult: body.adult, system: body.messages?.[0]?.content ?? "" });
      return new Response(JSON.stringify({ content: llmReply, costUsd: 0.0004 }), { status: 200 });
    }
    if (u.endsWith("/tts")) {
      tts.push(String(body.text ?? ""));
      if (body.made) madeSeen.push(String(body.text ?? ""));
      return new Response(JSON.stringify({ asset: "c".repeat(64) + ".mp3", costUsd: 0.003 }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  try {
    const persona = {
      name: "Vessa", epithet: "the Ember Siren", description: "A siren of cooling glass who seduces sailors of the lava sea.",
      personality: ["sultry"], speech: "low and slow", verbosity: "normal", goals: ["be adored"],
      knowledge: [], boundaries: [], greeting: "Come closer, traveller.", voice: "brian", size: "human", spoken: true,
    };
    llmReply = JSON.stringify(persona);
    // Outside the adult gate (no adult context): refused, as in any world
    let status = 0, out: Record<string, unknown> = {};
    await createMind(rooms, "alice", null, { worldId: W, objectId: "obj-siren", prompt: "a siren who seduces sailors" }, (s, b) => { status = s; out = b as Record<string, unknown>; });
    assert.equal(status, 422);
    assert.equal(sent.length, 0);

    const marked: string[] = [];
    const gate = { markWorld: (id: string) => (marked.push(id), marked.length === 1) };
    await createMind(rooms, "alice", null, { worldId: W, objectId: "obj-siren", prompt: "a siren who seduces sailors" }, (s, b) => { status = s; out = b as Record<string, unknown>; }, { gate });
    assert.equal(status, 200, JSON.stringify(out));
    assert.equal(out.rating, "adult");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].model, ADULT_TEXT_MODEL);
    assert.equal(sent[0].adult, true);
    assert.match(sent[0].system, /18\+ world/);
    assert.doesNotMatch(sent[0].system, /all-ages|family game/);
    assert.ok(!tts.includes("Come closer, traveller."), "the greeting of an adult mind is not voiced");
    assert.equal((out.mind as { greetingVoice?: string }).greetingVoice, undefined);
    assert.deepEqual(marked, [W]);
    assert.equal(rechecked, 1);
    assert.equal((getDb().prepare("SELECT tier FROM minds WHERE object_id = 'obj-siren'").get() as { tier: string }).tier, "adult");

    // It answers through the adult model under the adult rules, and what it says isn't voiced
    sent.length = 0;
    tts.length = 0;
    const host = new MindHost(rooms);
    llmReply = JSON.stringify({ say: "Stay a while, and let me undress that armour.", anim: "talk", face: true, remember: "" });
    host.heard(W, "bob", "hello Vessa", { x: 1, y: 0, z: 1 });
    for (let i = 0; i < 50 && !lines.length; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(lines.length, 1);
    assert.equal(lines[0].voice, undefined);
    assert.equal(lines[0].text, "Stay a while, and let me undress that armour.");
    assert.equal(sent[0].model, ADULT_TEXT_MODEL);
    assert.equal(sent[0].adult, true);
    assert.match(sent[0].system, /You are a fictional character in an 18\+ world/);
    assert.match(sent[0].system, /under 18/);
    assert.match(sent[0].system, /988/);
    assert.equal(tts.length, 0);

    // Growing it later stays with the adult model even when the new words are tame (one mind, one tier)
    sent.length = 0;
    llmReply = JSON.stringify({ ...persona, description: "A siren of cooling glass who also keeps bees." });
    await createMind(rooms, "alice", null, { worldId: W, objectId: "obj-siren", prompt: "she also keeps bees" }, (s, b) => { status = s; out = b as Record<string, unknown>; }, { gate });
    assert.equal(status, 200, JSON.stringify(out));
    assert.equal(sent[0].model, ADULT_TEXT_MODEL);
    assert.equal(out.rating, "adult");

    // With Alex's switch on (ADULT_VOICE=1) the same mind's reply is spoken
    process.env.ADULT_VOICE = "1";
    tts.length = 0;
    lines.length = 0;
    const host2 = new MindHost(rooms);
    llmReply = JSON.stringify({ say: "Stay a while, and let me undress that armour.", anim: "talk", face: true, remember: "" });
    host2.heard(W, "carol", "hello Vessa", { x: 1, y: 0, z: 1 });
    for (let i = 0; i < 50 && !lines.length; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(lines.length, 1);
    assert.equal(lines[0].voice, "c".repeat(64) + ".mp3");
    assert.equal(tts.length, 1);

    // With created voices on, an 18+ character still keeps its ready-made voice: nothing is asked of a made one
    process.env.CREATED_VOICES = "1";
    tts.length = 0;
    const spec = { kind: "human", age: "adult", gender: "woman", pitch: "low", pace: "slow", texture: ["breathy"], accent: "neutral", manner: ["warm"] };
    llmReply = JSON.stringify({ ...persona, greeting: "Come closer still.", voiceSpec: spec });
    await createMind(rooms, "alice", null, { worldId: W, objectId: "obj-siren", prompt: "she sings lower now", voice: "created" }, (s, b) => { status = s; out = b as Record<string, unknown>; }, { gate });
    assert.equal(status, 200, JSON.stringify(out));
    assert.ok(tts.length > 0);
    assert.deepEqual(madeSeen, []);
    assert.equal((out.mind as { voiceWords?: string }).voiceWords, undefined);
  } finally {
    delete process.env.CREATED_VOICES;
    delete process.env.ADULT_VOICE;
    globalThis.fetch = realFetch;
    setClassifierForTests(async () => ({ verdict: { allowed: true }, costUsd: 0.00007 }));
  }
});

test("created voices: off by default; on, a new mind speaks in the voice made from our picks, and an old mind keeps its voice", async () => {
  const { rooms, doc, add } = world();
  add("obj-bog", { prompt: "a bog keeper" });
  add("obj-old", { prompt: "an old keeper" });
  setClassifierForTests(async () => ({ verdict: { allowed: true }, costUsd: 0 }));
  const tts: { text: string; voice: string; made?: { key: string; sentence: string } }[] = [];
  const systems: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (u.endsWith("/llm")) { systems.push(body.messages?.[0]?.content ?? ""); return new Response(JSON.stringify({ content: llmReply, costUsd: 0 }), { status: 200 }); }
    if (u.endsWith("/tts")) { tts.push({ text: body.text, voice: body.voice, made: body.made }); return new Response(JSON.stringify({ asset: "d".repeat(64) + ".mp3", costUsd: 0.001 }), { status: 200 }); }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  const spec = { kind: "human", age: "elderly", gender: "woman", pitch: "low", pace: "slow", texture: ["dry"], accent: "rural English", manner: ["weary"] };
  const persona = {
    name: "Mossa", epithet: "the Bog Keeper", description: "A stooped keeper of the bog.", personality: ["dry"], speech: "slowly", verbosity: "terse",
    goals: ["count frogs"], knowledge: [], boundaries: [], greeting: "Mind the mud.", voice: "bill", size: "human", spoken: true,
    // What a model might add on its own: free text must never get through
    voiceSpec: { ...spec, note: "sounds like my neighbour Ann Smith of 4 Elm St" },
  };
  const make = async (objectId: string, extra: Record<string, unknown> = {}) => {
    let status = 0, out: Record<string, unknown> = {};
    await createMind(rooms, "alice", null, { worldId: W, objectId, prompt: "a keeper of the bog who talks slowly", ...extra }, (s, b) => { status = s; out = b as Record<string, unknown>; });
    assert.equal(status, 200, JSON.stringify(out));
  };
  const mindOf = (id: string) => (doc.getMap("objects").get(id) as Y.Map<unknown>).get("mind") as Record<string, unknown>;
  try {
    // Off: nothing about voices changes, and the compiler is not asked for the form
    llmReply = JSON.stringify(persona);
    await make("obj-old");
    assert.ok(tts.length > 0);
    assert.ok(tts.every((t) => t.made === undefined && t.voice === "bill"));
    assert.ok(!systems.some((s) => s.includes("voiceSpec")));
    assert.equal(mindOf("obj-old").voiceWords, undefined);

    process.env.CREATED_VOICES = "1";
    tts.length = 0;
    await make("obj-bog");
    assert.match(systems.at(-1)!, /"voiceSpec"/);
    assert.match(systems.at(-1)!, /always an adult's/);
    assert.ok(tts.length > 0);
    for (const t of tts) {
      assert.equal(t.voice, "bill"); // the stand-in if the created voice fails
      assert.equal(t.made?.sentence, "An elderly woman with a low-pitched, dry voice, speaking at a slow pace with a rural English accent. The manner is weary.");
      assert.doesNotMatch(JSON.stringify(t.made), /Ann|Elm|neighbour|keeper of the bog/);
    }
    assert.equal(mindOf("obj-bog").voiceWords, "elderly woman · low, dry · slow · rural English");

    // A mind from before keeps its voice when it is added to…
    tts.length = 0;
    llmReply = JSON.stringify({ ...persona, greeting: "Mind the deep mud." });
    await make("obj-old");
    assert.ok(tts.length > 0 && tts.every((t) => t.made === undefined));
    // …unless its player asks for a created voice
    tts.length = 0;
    llmReply = JSON.stringify({ ...persona, greeting: "Mind the deepest mud." });
    await make("obj-old", { voice: "created" });
    assert.ok(tts.length > 0 && tts.every((t) => t.made !== undefined));
    // A ready-made voice picked by name wins over a created one
    tts.length = 0;
    llmReply = JSON.stringify({ ...persona, greeting: "Mind the mud, again." });
    await make("obj-bog", { voice: "george" });
    assert.ok(tts.length > 0 && tts.every((t) => t.made === undefined && t.voice === "george"));
    assert.equal(mindOf("obj-bog").voiceWords, undefined);
  } finally {
    delete process.env.CREATED_VOICES;
    globalThis.fetch = realFetch;
  }
});

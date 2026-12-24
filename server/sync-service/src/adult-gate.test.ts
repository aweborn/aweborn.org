/** The adult gate: who may make and be shown adult content. Uses node:sqlite so it runs without native modules. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { AdultGate, forgetAgeCheck } from "./adult-gate.js";
import type { SqlDb } from "./build-requests.js";

const fresh = (open: string[] = ["adult"]) => {
  const db = new DatabaseSync(":memory:") as unknown as SqlDb;
  const doors = new Set(open);
  return { db, doors, gate: new AdultGate(db, (id) => !!id && doors.has(id)) };
};

test("with no way to tell where a player is, the door alone is not enough", () => {
  const { gate } = fresh();
  assert.deepEqual(gate.access("adult", "203.0.113.9"), { ok: false, reason: "place_unknown" });
  assert.equal(gate.allows("adult", null), false);
  assert.deepEqual(gate.access("nobody", "203.0.113.9"), { ok: false, reason: "door_closed" });
  assert.deepEqual(gate.access(null, null), { ok: false, reason: "door_closed" });
});

test("a passed check opens it anywhere, but never without the door", () => {
  const { gate, doors } = fresh();
  assert.equal(gate.setPassed("adult", true, "operator", 1000), true);
  assert.equal(gate.passed("adult"), true);
  assert.equal(gate.allows("adult", null), true);
  doors.delete("adult"); // the switch is turned off
  assert.deepEqual(gate.access("adult", null), { ok: false, reason: "door_closed" });
  doors.add("adult");
  assert.equal(gate.setPassed("adult", false), false);
  assert.equal(gate.allows("adult", null), false);
});

test("once a lookup exists: a place that takes the switch alone is allowed, a listed place needs the check", () => {
  const { gate } = fresh();
  gate.placeOf = (ip) => (ip === "1.1.1.1" ? { country: "US", region: "DC" } : ip === "2.2.2.2" ? { country: "US", region: "TX" } : undefined);
  assert.equal(gate.allows("adult", "1.1.1.1"), true);
  assert.deepEqual(gate.access("adult", "2.2.2.2"), { ok: false, reason: "age_check_needed" });
  assert.deepEqual(gate.access("adult", "3.3.3.3"), { ok: false, reason: "place_unknown" });
  gate.setPassed("adult", true);
  assert.equal(gate.allows("adult", "2.2.2.2"), true);
});

test("it stores that a check passed, when and how, and nothing about the person", () => {
  const { db, gate } = fresh();
  gate.setPassed("adult", true, "operator", 1234);
  assert.deepEqual({ ...(db.prepare("SELECT * FROM age_check").get() as object) }, { account_id: "adult", passed_at: 1234, method: "operator" });
});

test("a world holds adult content from the first adult thing approved in it, for good", () => {
  const { db, gate } = fresh();
  assert.equal(gate.worldHolds("w1"), false);
  assert.equal(gate.markWorld("w1", 50), true);
  assert.equal(gate.markWorld("w1", 60), false);
  assert.equal(gate.worldHolds("w1"), true);
  assert.equal(gate.worldHolds("w2"), false);
  // A new gate over the same database remembers
  assert.equal(new AdultGate(db, () => true).worldHolds("w1"), true);
});

test("deleting an account forgets its check", () => {
  const { db, gate } = fresh();
  assert.equal(forgetAgeCheck(new DatabaseSync(":memory:") as unknown as SqlDb, "adult"), false); // before the table exists
  gate.setPassed("adult", true);
  assert.equal(gate.forget("adult"), true);
  assert.equal(gate.passed("adult"), false);
  assert.equal(forgetAgeCheck(db, "adult"), false);
});

test("an 18+ ask for a file gets a plain not-yet answer in an 18+ world while no 18+ maker is set, and the usual refusal anywhere else", async () => {
  const { startCreation, ADULT_NOT_READY, setGenaiFetchForTests } = await import("./creations.js");
  const { setClassifierForTests } = await import("./safety.js");
  // The all-ages check refuses it; the rater (18+ mode) calls it adult. genai has no 18+ maker (production's default)
  setClassifierForTests(async (_ref, _texts, _rid, adult) => ({
    verdict: adult ? { allowed: true, rating: "adult" } : { allowed: false, category: "sexual", suggestion: "a marble fountain" }, costUsd: 0,
  }));
  const sent: unknown[] = [];
  setGenaiFetchForTests(async (_url, init) => {
    sent.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ error: "adult_not_ready" }), { status: 503 });
  });
  const released: string[] = [];
  const rooms = {
    admission: { requestDraw: () => ({ ok: true, remainingToday: 10 }) },
    mana: { reserve: () => ({ ok: true }), settle: () => {}, release: (ref: string) => released.push(ref) },
    progress: { playerProgress: () => ({ chapter: 1, level: 1 }) },
  } as unknown as Parameters<typeof startCreation>[0];
  const ask = async (adultHere: boolean) => {
    let status = 0, out: Record<string, unknown> = {};
    await startCreation(rooms, "p1", { prompt: "a nude statue", kind: "image" }, (s, b) => { status = s; out = b as Record<string, unknown>; }, adultHere ? { worldId: "w-adult" } : null);
    return { status, out };
  };
  const there = await ask(true);
  assert.equal(there.status, 422);
  assert.equal(there.out.error, "adult_not_ready");
  assert.equal(there.out.message, ADULT_NOT_READY);
  const elsewhere = await ask(false);
  assert.equal(elsewhere.status, 422);
  assert.equal(elsewhere.out.error, "unsafe");
  assert.equal(released.length, 2); // the hold went back both times
  // Only the 18+ world's ask reached genai, and only as an 18+ job: it never goes to a maker for everyone
  assert.equal(sent.length, 1);
  assert.equal((sent[0] as { adult?: boolean }).adult, true);
  setClassifierForTests(null);
  setGenaiFetchForTests(null);
});

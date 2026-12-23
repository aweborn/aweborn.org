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

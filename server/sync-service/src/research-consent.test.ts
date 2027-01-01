/** Taking part in research: a yes of its own. Uses node:sqlite so it runs without native modules. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ResearchConsent, forgetResearchConsent } from "./research-consent.js";
import { RESEARCH_CONSENT_VERSION as V } from "../../../shared/research-consent.js";
import type { SqlDb } from "./build-requests.js";

const fresh = () => {
  const db = new DatabaseSync(":memory:") as unknown as SqlDb;
  return { db, consent: new ResearchConsent(db) };
};
const yes = { adult: true, version: V };

test("nobody takes part until they say yes, and a yes needs the adult statement and the current text", () => {
  const { db, consent } = fresh();
  assert.equal(consent.joined("a"), false);
  assert.equal(consent.joined(null), false);
  assert.equal(consent.answered("a"), false);
  assert.equal(consent.join("a", { adult: false, version: V }, 1000), "adult_required");
  assert.equal(consent.join("a", { adult: "yes", version: V }, 1000), "adult_required");
  assert.equal(consent.join("a", { adult: true, version: "2020-01-01" }, 1000), "old_version");
  assert.equal(consent.join("a", { adult: true, version: undefined }, 1000), "old_version");
  assert.equal(consent.joined("a"), false);
  assert.equal(consent.answered("a"), false);
  assert.equal(consent.join("a", yes, 1000), null);
  assert.equal(consent.joined("a"), true);
  assert.equal(consent.joined("b"), false);
  assert.deepEqual({ ...(db.prepare("SELECT * FROM research_consent WHERE account_id = 'a'").get() as object) }, { account_id: "a", joined: 1, changed_at: 1000, version: V });
  // Saying yes again keeps the first date
  assert.equal(consent.join("a", yes, 5000), null);
  assert.equal(consent.since("a"), 1000);
  assert.equal(new ResearchConsent(db).joined("a"), true);
});

test("a yes covers play from that moment on; taking it back takes everything out, for good", () => {
  const { consent } = fresh();
  assert.equal(consent.covers("a", 500), false);
  consent.join("a", yes, 1000);
  assert.equal(consent.covers("a", 999), false); // before the yes: never
  assert.equal(consent.covers("a", 1000), true);
  assert.equal(consent.covers("a", 2000), true);
  consent.leave("a", 3000);
  assert.equal(consent.joined("a"), false);
  assert.equal(consent.covers("a", 2000), false);
  // Back in: what was withdrawn stays withdrawn
  consent.join("a", yes, 4000);
  assert.equal(consent.covers("a", 2000), false);
  assert.equal(consent.covers("a", 4500), true);
});

test("a no is remembered, so a player is asked once", () => {
  const { db, consent } = fresh();
  consent.leave("a", 1000);
  assert.equal(consent.answered("a"), true);
  assert.equal(consent.joined("a"), false);
  consent.leave("a", 9000); // nothing changes
  assert.equal((db.prepare("SELECT changed_at FROM research_consent WHERE account_id = 'a'").get() as { changed_at: number }).changed_at, 1000);
});

test("forgetting an account removes its answer", () => {
  const { db, consent } = fresh();
  consent.join("a", yes);
  consent.join("b", yes);
  assert.equal(consent.forget("a"), true);
  assert.equal(consent.forget("a"), false);
  assert.equal(consent.answered("a"), false);
  assert.equal(forgetResearchConsent(db, "b"), true);
  assert.equal(forgetResearchConsent(new DatabaseSync(":memory:") as unknown as SqlDb, "a"), false);
});

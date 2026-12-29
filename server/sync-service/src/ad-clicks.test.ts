/** Ads that lead to Aweborn: what is kept, what is reported, what is deleted (Alex, 2026-12-27). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { AdClicks, CONVERSION_NAME, KEEP_MS, MAX_NEW_PER_MIN, SAVE_WINDOW_MS } from "./ad-clicks.js";
import { eraseRows } from "./erase-player.js";
import { buildInsightsDb } from "./insights-db.js";
import { PlaySessions } from "./play-sessions.js";
import type { SqlDb } from "./build-requests.js";

const DAY = 24 * 3600_000;
const T0 = Date.UTC(2026, 11, 27, 22, 11, 5);
const CODE_A = "Cj0KCQiA_exampleClickCode-AbC123xyz";
const CODE_B = "EAIaIQobChMI-another_Code-456DEF";

function store(): { raw: DatabaseSync; db: SqlDb; clicks: AdClicks; clock: { now: number }; user: (id: string, playerId: string, anonymous: boolean) => void } {
  const raw = new DatabaseSync(":memory:");
  const db = raw as unknown as SqlDb;
  db.exec(`CREATE TABLE "user" (id TEXT PRIMARY KEY, name TEXT, email TEXT, isAnonymous INTEGER, playerId TEXT)`);
  const clock = { now: T0 };
  const clicks = new AdClicks(db, () => clock.now);
  const user = (id: string, playerId: string, anonymous: boolean) =>
    void db.prepare(`INSERT OR REPLACE INTO "user" VALUES (?, 'Zephyrine', 'zeph@example.org', ?, ?)`).run(id, anonymous ? 1 : 0, playerId);
  return { raw, db, clicks, clock, user };
}
const anon = (playerId: string) => ({ playerId, saved: false, gpc: false });
const rows = (db: SqlDb) => db.prepare("SELECT * FROM ad_clicks ORDER BY player_id").all() as Array<{ player_id: string; code: string; clicked_at: number; saved_at: number | null }>;

test("a code is kept with the arrival time and the player, exactly as it came", () => {
  const { db, clicks } = store();
  assert.equal(clicks.keep(CODE_A, anon("p1")), "kept");
  assert.deepEqual(rows(db).map((r) => ({ ...r })), [{ player_id: "p1", code: CODE_A, clicked_at: T0, saved_at: null }]);
});

test("not kept: Global Privacy Control, no player, a saved player, something that is not a code", () => {
  const { db, clicks } = store();
  assert.equal(clicks.keep(CODE_A, { playerId: "p1", saved: false, gpc: true }), "opted_out");
  assert.equal(clicks.keep(CODE_A, { playerId: null, saved: false, gpc: false }), "already_saved");
  assert.equal(clicks.keep(CODE_A, { playerId: "p1", saved: true, gpc: false }), "already_saved");
  for (const bad of [undefined, 42, "", "short", "has space in the middle of it", "a,b,c,d,e,f,g,h,i,j", "x'; DROP TABLE ad_clicks; --", "line\nbreak-line-break", "a".repeat(201)]) {
    assert.equal(clicks.keep(bad, anon("p1")), "not_a_code");
  }
  assert.equal(rows(db).length, 0);
});

test("one code per player: a later tap replaces the earlier one, until it has led to a saved player", () => {
  const { db, clicks, clock, user } = store();
  clicks.keep(CODE_A, anon("p1"));
  clock.now += DAY;
  assert.equal(clicks.keep(CODE_B, anon("p1")), "kept");
  assert.deepEqual(rows(db).map((r) => [r.code, r.clicked_at]), [[CODE_B, T0 + DAY]]);
  user("u1", "p1", false);
  assert.equal(clicks.sweep(), 1);
  assert.equal(clicks.keep(CODE_A, anon("p1")), "already_saved");
  assert.equal(rows(db)[0].code, CODE_B);
});

test("nothing is reported until the player is saved; then the file holds the code, the name and the time, and nothing else", () => {
  const { clicks, clock, user } = store();
  clicks.keep(CODE_A, anon("p1"));
  clicks.keep(CODE_B, anon("p2"));
  user("anon-1", "p1", true);
  user("anon-2", "p2", true);
  const empty = "Parameters:TimeZone=+0000\nGoogle Click ID,Conversion Name,Conversion Time\n";
  assert.equal(clicks.csv(), empty);
  // What the Save panel is told: a code is held that saving would report
  assert.equal(clicks.pending("p1"), true);
  assert.equal(clicks.pending("someone-else"), false);
  assert.equal(clicks.pending(null), false);

  // p1 is saved two days later (the same row for a passkey, a new account that inherits the player otherwise)
  clock.now = T0 + 2 * DAY + 3_000;
  user("real-1", "p1", false);
  const file = clicks.csv();
  assert.equal(file, `${empty}${CODE_A},${CONVERSION_NAME},2026-12-29 22:11:08\n`);
  for (const secret of ["p1", "p2", "real-1", "Zephyrine", "zeph@example.org", CODE_B]) assert.ok(!file.includes(secret), `the file holds ${secret}`);
  assert.equal(clicks.pending("p1"), false);
  // The time of saving is the time it was first seen, and does not move
  clock.now += 5 * DAY;
  assert.equal(clicks.csv(), file);
  assert.deepEqual(clicks.stats(), { held: 2, saved: 1 });
});

test("signing in to a player you already had is not saving a player", () => {
  const { clicks, user } = store();
  clicks.keep(CODE_A, anon("p-visitor"));
  // The visitor's character joined an existing account, whose own player is another id; the anonymous user row is gone
  user("existing", "p-home", false);
  assert.equal(clicks.sweep(), 0);
  assert.ok(!clicks.csv().includes(CODE_A));
});

test("deleted after 30 days without a saved player, after 90 days with one; saving on day 31 reports nothing", () => {
  const { db, clicks, clock, user } = store();
  clicks.keep(CODE_A, anon("p-saved"));
  clicks.keep(CODE_B, anon("p-never"));
  user("u1", "p-saved", false);
  clicks.sweep();

  clock.now = T0 + SAVE_WINDOW_MS - 1000;
  clicks.sweep();
  assert.equal(rows(db).length, 2);
  clock.now = T0 + SAVE_WINDOW_MS + 1000;
  user("u2", "p-never", false); // saved too late
  assert.equal(clicks.sweep(), 0);
  assert.deepEqual(rows(db).map((r) => r.player_id), ["p-saved"]);

  clock.now = T0 + KEEP_MS - 1000;
  assert.ok(clicks.csv().includes(CODE_A));
  clock.now = T0 + KEEP_MS + 1000;
  assert.ok(!clicks.csv().includes(CODE_A));
  assert.equal(rows(db).length, 0);
});

test("deleting a player deletes their code", () => {
  const { db, clicks } = store();
  clicks.keep(CODE_A, anon("p1"));
  clicks.keep(CODE_B, anon("p2"));
  const counts = eraseRows(db, { accountId: "u1", playerIds: ["p1"] });
  assert.equal(counts.ad_clicks, 1);
  assert.deepEqual(rows(db).map((r) => r.player_id), ["p2"]);
});

test("a flood of new codes is refused; a player's own later tap is not", () => {
  const { clicks, clock } = store();
  for (let i = 0; i < MAX_NEW_PER_MIN; i++) assert.equal(clicks.keep(CODE_A, anon(`p${i}`)), "kept");
  assert.equal(clicks.keep(CODE_A, anon("one-more")), "busy");
  assert.equal(clicks.keep(CODE_B, anon("p0")), "kept");
  clock.now += 60_000;
  assert.equal(clicks.keep(CODE_A, anon("one-more")), "kept");
});

test("the sweep works before the sign-in tables exist", () => {
  const db = new DatabaseSync(":memory:") as unknown as SqlDb;
  const clicks = new AdClicks(db, () => T0);
  clicks.keep(CODE_A, anon("p1"));
  assert.equal(clicks.sweep(), 0);
});

test("the insights copy never holds a code", () => {
  const { db, clicks } = store();
  new PlaySessions(db, () => T0);
  clicks.keep(CODE_A, anon("p1"));
  const copy = new DatabaseSync(":memory:");
  buildInsightsDb(db, copy as unknown as SqlDb, { now: T0 });
  const tables = (copy.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')").all() as Array<{ name: string }>).map((t) => t.name);
  assert.ok(tables.length > 0);
  assert.ok(!tables.includes("ad_clicks"));
  for (const t of tables) assert.ok(!JSON.stringify(copy.prepare(`SELECT * FROM "${t}"`).all()).includes(CODE_A), `${t} holds the code`);
});

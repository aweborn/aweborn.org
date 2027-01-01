/**
 * Facts records: what one holds, what it never holds, who is told, and what closing does.
 */
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Email } from "./email.js";

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "aw-facts-")), "t.db");
const { initDb, getDb } = await import("./persistence.js");
const { setImageClassifierForTests } = await import("./safety.js");
const { rateOutput, setGateFetchForTests, setGatePostForTests } = await import("./output-gate.js");
const { eraseRows } = await import("./erase-player.js");
const {
  recordFileFlag, recordAccount, readFacts, listFacts, listReads, closeFacts, answerStaff, resolveAccount,
  setupReportFacts, setFileLookupForTests, remindDue, ACCOUNT_RECORDS_PER_DAY, KEEP_FILED_MS,
} = await import("./report-facts.js");

const SHA = "c".repeat(64);
const FILE = `${SHA}.webp`;
const ACCT = "acctMeridian0000000000000000001";
const PLAYER = "cccccccc-1111-4111-8111-ccccccccccc1";
const WORLD = "33333333-2222-4333-8444-555555555555";
const ASKED = "a lighthouse keeper, the words it was made from";
const T0 = Date.parse("2026-12-29T15:00:00Z");
const mails: Email[] = [];
const genaiFacts = (over: Record<string, unknown> = {}) => ({
  sha256: SHA, file: FILE, kind: "image", provider: "ours-18-chroma", bytes: 4242, madeAt: T0 - 60_000, jobId: "job-1",
  blockedAt: T0, movedOffPublic: false, preserved: [`s3://aweborn-assets/archive/blocked/adult/${FILE}`], ...over,
});

before(() => {
  const d = initDb();
  d.exec(`
    CREATE TABLE "user" (id TEXT PRIMARY KEY, name TEXT, email TEXT, emailVerified INTEGER, image TEXT, createdAt TEXT, updatedAt TEXT, isAnonymous INTEGER, playerId TEXT);
    CREATE TABLE session (id TEXT PRIMARY KEY, expiresAt TEXT, token TEXT, createdAt TEXT, updatedAt TEXT, ipAddress TEXT, userAgent TEXT, userId TEXT);
    CREATE TABLE account (id TEXT PRIMARY KEY, accountId TEXT, providerId TEXT, userId TEXT, password TEXT);
    CREATE TABLE passkey (id TEXT PRIMARY KEY, name TEXT, publicKey TEXT, userId TEXT, credentialID TEXT);
    CREATE TABLE character (id TEXT PRIMARY KEY, accountId TEXT NOT NULL, createdAt INTEGER NOT NULL, name TEXT, nameAt INTEGER);
    CREATE TABLE creations (job_id TEXT PRIMARY KEY, ref TEXT NOT NULL, player_id TEXT NOT NULL, settled INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, kind TEXT, adult INTEGER NOT NULL DEFAULT 0, world_id TEXT);
    CREATE TABLE chat_messages (seq INTEGER PRIMARY KEY AUTOINCREMENT, world_id TEXT NOT NULL, player_id TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL);`);
  d.prepare(`INSERT INTO "user" VALUES (?, 'Meridian Vale', 'meridian@example.org', 1, NULL, '2026-11-01T10:00:00.000Z', 'x', 0, ?)`).run(ACCT, PLAYER);
  d.prepare("INSERT INTO session VALUES ('s1', 'x', 'tok-1', '2026-12-01T08:00:00.000Z', '2026-12-20T09:00:00.000Z', '203.0.113.9', 'Firefox', ?)").run(ACCT);
  d.prepare("INSERT INTO session VALUES ('s2', 'x', 'tok-2', '2026-12-28T08:00:00.000Z', '2026-12-29T14:59:00.000Z', '203.0.113.9', 'Safari', ?)").run(ACCT);
  d.prepare("INSERT INTO session VALUES ('s3', 'x', 'tok-3', '2026-12-10T08:00:00.000Z', '2026-12-10T08:30:00.000Z', '198.51.100.4', 'Safari', ?)").run(ACCT);
  d.prepare("INSERT INTO account VALUES ('a1', 'google-sub-meridian', 'google', ?, NULL)").run(ACCT);
  d.prepare("INSERT INTO account VALUES ('a2', ?, 'credential', ?, 'hash-of-a-password')").run(ACCT, ACCT);
  d.prepare("INSERT INTO passkey VALUES ('pk1', 'phone', 'pubkey-meridian', ?, 'cred-meridian')").run(ACCT);
  d.prepare("INSERT INTO character VALUES (?, ?, ?, 'Meridian', NULL)").run(PLAYER, ACCT, T0 - 86_400_000);
  d.prepare("INSERT INTO creations VALUES ('job-1', 'ref-1', ?, 1, ?, 'image', 1, ?)").run(PLAYER, T0 - 120_000, WORLD);
  d.prepare("INSERT INTO chat_messages (world_id, player_id, text, at) VALUES (?, ?, 'a line of chat nobody copies', ?)").run(WORLD, PLAYER, T0 - 5000);
  setupReportFacts({ send: async (m) => void mails.push(m), to: "files@example.org" });
});
beforeEach(() => {
  mails.length = 0;
  listFacts(); // the tables are made at first use
  getDb().exec("DELETE FROM report_facts; DELETE FROM report_facts_read;");
  setFileLookupForTests(async () => genaiFacts());
});

test("a stopped file: the record holds the account, the addresses with their times, the event, the hash and where it is preserved", async () => {
  const ref = (await recordFileFlag({ sha: SHA, file: FILE, kind: "image", check: "out:image:18" }, T0))!;
  assert.match(ref, /^F-20261229-[a-f0-9]{8}$/);
  const { status, record } = (await readFacts(ref, "admin"))!;
  assert.equal(status, "open");
  const r = record!;
  assert.equal(r.about, "file");
  assert.deepEqual(r.flagged, { how: "automatic check", at: "2026-12-29T15:00:00.000Z", source: "out:image:18" });
  assert.equal(r.role, null);
  assert.equal(r.account!.accountId, ACCT);
  assert.equal(r.account!.email, "meridian@example.org");
  assert.equal(r.account!.saved, true);
  assert.deepEqual(r.account!.signIn, [{ provider: "credential", providerAccountId: null }, { provider: "google", providerAccountId: "google-sub-meridian" }]);
  assert.equal(r.account!.passkeys, 1);
  assert.deepEqual(r.account!.characters.map((c) => [c.playerId, c.name]), [[PLAYER, "Meridian"]]);
  // One line per address: the first and the last time any session from it was seen
  assert.deepEqual(r.ipAddresses, [
    { ip: "203.0.113.9", firstSeen: "2026-12-01T08:00:00.000Z", lastSeen: "2026-12-29T14:59:00.000Z" },
    { ip: "198.51.100.4", firstSeen: "2026-12-10T08:00:00.000Z", lastSeen: "2026-12-10T08:30:00.000Z" },
  ]);
  assert.equal(r.event!.jobId, "job-1");
  assert.equal(r.event!.playerId, PLAYER); // found through the job: the sweep knows no player
  assert.equal(r.event!.askedAt, new Date(T0 - 120_000).toISOString());
  assert.equal(r.event!.stoppedAt, "2026-12-29T15:00:00.000Z");
  assert.equal(r.file!.sha256, SHA);
  assert.equal(r.file!.madeByAi, true);
  assert.equal(r.file!.maker, "ours-18-chroma");
  assert.deepEqual(r.file!.preserved, [`s3://aweborn-assets/archive/blocked/adult/${FILE}`]);
  assert.deepEqual(r.world, { id: WORLD }); // the id only: a world's name is words a player wrote
});

test("nothing anyone wrote or holds as a secret is in the record, the mail or the list", async () => {
  const ref = (await recordFileFlag({ sha: SHA, file: FILE, kind: "image", check: "out:image:18" }, T0))!;
  const everything = JSON.stringify([await readFacts(ref, "admin"), mails, listFacts(), getDb().prepare("SELECT * FROM report_facts").all()]);
  for (const never of [ASKED, "a line of chat nobody copies", "hash-of-a-password", "pubkey-meridian", "cred-meridian", "tok-1", "Firefox"]) {
    assert.ok(!everything.includes(never), `found: ${never}`);
  }
});

test("the person who files is told once, with the record's name and nothing about the account or the file", async () => {
  const ref = (await recordFileFlag({ sha: SHA, file: FILE, kind: "image", check: "out:image:18" }, T0))!;
  assert.equal(await recordFileFlag({ sha: SHA, file: FILE, kind: "image", check: "out:image:18" }, T0 + 1000), ref); // the same file again: the same record
  assert.equal(mails.length, 1);
  const [mail] = mails;
  assert.equal(mail.to, "files@example.org");
  assert.ok(mail.subject.includes(ref) && mail.text.includes(ref));
  assert.ok(mail.text.includes("911"));
  for (const never of [ACCT, PLAYER, "meridian", "203.0.113.9", SHA, WORLD, "s3://"]) {
    assert.ok(!(mail.subject + mail.text + mail.html).includes(never), `the mail holds ${never}`);
  }
  assert.equal(listFacts()[0].alerted, true);
});

test("the generation service is down: the record is still written, says what is missing, and fills in at a later read", async () => {
  setFileLookupForTests(async () => null);
  const ref = (await recordFileFlag({ sha: SHA, file: FILE, kind: "image", check: "out:image:18", playerId: PLAYER }, T0))!;
  let r = (await readFacts(ref, "admin"))!.record!;
  assert.equal(r.account!.accountId, ACCT); // the maker's own poll knew the player
  assert.deepEqual(r.file!.preserved, []);
  assert.ok(r.notHeld.some((n) => n.startsWith("The file's size, maker")));
  setFileLookupForTests(async () => genaiFacts({ movedOffPublic: true }));
  r = (await readFacts(ref, "admin"))!.record!;
  assert.equal(r.file!.movedOffPublic, true);
  assert.equal(r.file!.preserved.length, 1);
  assert.ok(!r.notHeld.some((n) => n.startsWith("The file's size, maker")));
});

test("the output check writes a record for the under-18 hard line, and for no other rule", async () => {
  const other = "d".repeat(64);
  setGateFetchForTests(async (url) => (url.includes("/assets/") ? new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47, url.includes(other) ? 1 : 2]), { status: 200 }) : null));
  setGatePostForTests(async () => new Response(JSON.stringify({ rating: "blocked" }), { status: 200 }));
  setImageClassifierForTests(async () => ({ verdict: { allowed: false, category: "real_person", suggestion: "" }, costUsd: 0 }));
  assert.equal(await rateOutput({ sha: other, file: `${other}.webp`, kind: "image", prompt: ASKED }, PLAYER, { adult: true }), "blocked");
  assert.equal(listFacts().length, 0);
  setImageClassifierForTests(async () => ({ verdict: { allowed: false, category: "minor", suggestion: "" }, costUsd: 0 }));
  assert.equal(await rateOutput({ sha: SHA, file: FILE, kind: "image", prompt: ASKED }, PLAYER, { adult: true }), "blocked");
  assert.equal(listFacts().length, 1);
  assert.equal(mails.length, 1);
  setGateFetchForTests(null); setGatePostForTests(null); setImageClassifierForTests(null);
});

test("by account reference: a player id, an account id or the e-mail finds the account; the source is a message id, not a sentence", async () => {
  assert.equal(resolveAccount(PLAYER), ACCT);
  assert.equal(resolveAccount(ACCT), ACCT);
  assert.equal(resolveAccount("Meridian@Example.org"), ACCT);
  assert.equal(resolveAccount("Meridian"), null); // a name is not a reference: two players can share one
  assert.deepEqual(await recordAccount(PLAYER, "what the reporter said, in words", "reported", T0), { ok: false, status: 400, error: "source_is_a_message_id" });
  assert.deepEqual(await recordAccount("nobody", "gmail:18c2f0aa91", "reported", T0), { ok: false, status: 404, error: "no_such_account" });
  // Whose account it is must be said: a report about a child can name the child's own account
  assert.deepEqual(await recordAccount(PLAYER, "gmail:18c2f0aa91", undefined, T0), { ok: false, status: 400, error: "role_is_reported_or_affected" });
  const theirs = await recordAccount(PLAYER, "flag:412", "affected", T0); // a refused request's id is a source too
  assert.ok(theirs.ok);
  assert.equal((await readFacts(theirs.ref, "staff"))!.record!.role, "affected");
  mails.length = 0;
  const made = await recordAccount(PLAYER, "gmail:18c2f0aa91", "reported", T0);
  assert.ok(made.ok);
  const r = (await readFacts(made.ref, "staff"))!.record!;
  assert.equal(r.about, "account");
  assert.deepEqual(r.flagged, { how: "report", at: "2026-12-29T15:00:00.000Z", source: "gmail:18c2f0aa91" });
  assert.equal(r.role, "reported");
  assert.equal(r.account!.email, "meridian@example.org");
  assert.equal(r.ipAddresses.length, 2);
  assert.equal(r.file, null);
  assert.equal(mails.length, 1); // every record made this way is seen by the person who files
  assert.ok(!mails[0].text.includes("meridian"));
});

test("by account reference: capped a day", async () => {
  for (let i = 0; i < ACCOUNT_RECORDS_PER_DAY; i++) assert.ok((await recordAccount(PLAYER, "gmail:1", "reported", T0 + i)).ok);
  assert.deepEqual(await recordAccount(PLAYER, "gmail:1", "reported", T0 + 50), { ok: false, status: 429, error: "too_many_today" });
  assert.ok((await recordAccount(PLAYER, "gmail:1", "reported", T0 + 25 * 3600_000)).ok);
});

test("every read is written down; a filed record is kept, closed to the staff reader, and only destroying it empties it", async () => {
  const ref = (await recordFileFlag({ sha: SHA, file: FILE, kind: "image", check: "out:image:18" }, T0))!;
  await readFacts(ref, "staff", T0 + 1);
  await readFacts(ref, "admin", T0 + 2);
  assert.deepEqual(listReads(ref).map((r) => r.reader), ["staff", "admin"]);
  assert.equal(closeFacts(ref, "filed", T0 + 3), true);
  assert.equal((await readFacts(ref, "admin"))!.record!.account!.accountId, ACCT); // filed: kept for the law's year
  // Filed: the chief of staff's part is over. Her reader gets the state and no record, and no read is logged for it
  assert.deepEqual(await readFacts(ref, "staff", T0 + 3), { status: "filed", record: null });
  assert.deepEqual(listReads(ref).map((r) => r.reader), ["staff", "admin", "admin"]);
  assert.equal(closeFacts(ref, "filed"), false);
  // A filed record is what the law says to keep: a wrong outcome must not empty it
  assert.equal(closeFacts(ref, "not_reportable", T0 + 4), false);
  assert.equal((await readFacts(ref, "admin"))!.record!.file!.sha256, SHA);
  assert.equal(closeFacts(ref, "destroyed", T0 + 4), true);
  assert.deepEqual(await readFacts(ref, "admin"), { status: "destroyed", record: null });
  const left = JSON.stringify(getDb().prepare("SELECT * FROM report_facts").all());
  for (const gone of [ACCT, PLAYER, "meridian", "203.0.113.9", SHA]) assert.ok(!left.includes(gone), `still there: ${gone}`);
  assert.equal(listFacts()[0].ref, ref);
  assert.equal(closeFacts("F-20261229-00000000", "not_reportable"), false);
});

test("the staff reader: nothing without the token; it lists, reads and makes a record by account, and cannot close one", async () => {
  const ref = (await recordFileFlag({ sha: SHA, file: FILE, kind: "image", check: "out:image:18" }, T0))!;
  assert.equal((await answerStaff("GET", "/health", false, null)).status, 200);
  assert.equal((await answerStaff("GET", "/facts", false, null)).status, 401);
  assert.equal((await answerStaff("GET", `/facts/${ref}`, false, null)).status, 401);
  const list = (await answerStaff("GET", "/facts", true, null)).body as { records: Record<string, unknown>[] };
  assert.deepEqual(Object.keys(list.records[0]).sort(), ["about", "alerted", "at", "closedAt", "ref", "status"]);
  const one = await answerStaff("GET", `/facts/${ref}`, true, null);
  assert.equal(one.status, 200);
  assert.equal((one.body as { record: { file: { sha256: string } } }).record.file.sha256, SHA);
  assert.deepEqual(listReads(ref).map((r) => r.reader), ["staff"]);
  assert.equal((await answerStaff("POST", "/facts/account", true, { reference: PLAYER, source: "gmail:18c2f0aa91" })).status, 400);
  assert.equal((await answerStaff("POST", "/facts/account", true, { reference: PLAYER, source: "gmail:18c2f0aa91", role: "reported" })).status, 200);
  assert.equal((await answerStaff("POST", `/facts/${ref}/close`, true, { outcome: "destroyed" })).status, 404);
  assert.equal((await answerStaff("GET", "/facts/../../etc", true, null)).status, 404);
});

test("an open record that is closed as not reportable is emptied", async () => {
  const ref = (await recordFileFlag({ sha: SHA, file: FILE, kind: "image", check: "out:image:18" }, T0))!;
  assert.equal(closeFacts(ref, "not_reportable", T0 + 1), true);
  assert.deepEqual(await readFacts(ref, "admin"), { status: "not_reportable", record: null });
  assert.ok(!JSON.stringify(getDb().prepare("SELECT * FROM report_facts").all()).includes(ACCT));
});

test("a filed record that turns a year old: one mail that it is due, and nothing is destroyed", async () => {
  const ref = (await recordFileFlag({ sha: SHA, file: FILE, kind: "image", check: "out:image:18" }, T0))!;
  const open = (await recordFileFlag({ sha: "f".repeat(64), file: "f.webp", kind: "image", check: "out:image:18" }, T0))!;
  closeFacts(ref, "filed", T0 + 1000);
  mails.length = 0;
  assert.deepEqual(await remindDue(T0 + KEEP_FILED_MS), []); // a second short of the year
  assert.deepEqual(await remindDue(T0 + KEEP_FILED_MS + 1000), [ref]); // the open one is never due
  assert.equal(mails.length, 1);
  assert.ok(mails[0].subject.includes(ref) && !mails[0].subject.includes(open));
  for (const never of [ACCT, "meridian", "203.0.113.9", SHA]) assert.ok(!mails[0].text.includes(never));
  assert.deepEqual(await remindDue(T0 + KEEP_FILED_MS + 5000), []); // once
  assert.equal((await readFacts(ref, "admin"))!.record!.account!.accountId, ACCT);
});

test("deleting the player leaves the record as it was written", async () => {
  const ref = (await recordFileFlag({ sha: SHA, file: FILE, kind: "image", check: "out:image:18" }, T0))!;
  const before = getDb().prepare("SELECT facts FROM report_facts WHERE ref = ?").get(ref);
  eraseRows(getDb() as never, { accountId: ACCT, playerIds: [PLAYER], email: "meridian@example.org" });
  assert.equal(getDb().prepare(`SELECT COUNT(*) AS n FROM "user"`).get().n, 0);
  assert.deepEqual(getDb().prepare("SELECT facts FROM report_facts WHERE ref = ?").get(ref), before);
});

/**
 * Facts records (2026-12-29): the facts of a flagged file, or of an account named in a
 * report, written down by the service so that the report sheet for NCMEC needs nobody to open
 * the file (docs/legal/reporting-runbook.md, Part A, steps 3 and 5; docs/operations/report-facts.md).
 *
 * Two ways a record is written:
 *   - the output check stops a file on the under-18 hard line (output-gate.ts): `recordFileFlag`;
 *   - someone names an account from a report that reached privacy@: `recordAccount`.
 * Either way the person who files is told by mail that a record exists and what it is called.
 *
 * What a record holds, as far as this service has it: the account (id, e-mail, how it signs in,
 * its characters), the addresses its sessions were opened from with the times, when and how the
 * file was made and stopped, the file's hash and where it is preserved (by reference), that it
 * was made by AI, and the world's id.
 *
 * What a record never holds, and nothing here ever reads: the picture, any chat line, the words
 * a file was made from, a world's name, the check's reason in words, or any description of content. The mail and
 * the logs carry the record's name and nothing else. Keep it that way: every field is listed in
 * `FactsRecord` below and in the doc, and a new one is Alex's decision.
 *
 * Readers: the admin routes (Alex, MANA_ADMIN_TOKEN) and the staff reader (`answerStaff`, its own
 * port and token, off unless both are set). Every read is written to `report_facts_read`.
 * A record is kept when its account is deleted (erase-player.ts leaves these tables alone); it
 * is emptied when the person who files closes it as not reportable or as destroyed.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { getDb } from "./persistence.js";
import type { Email } from "./email.js";

const GENAI_URL = process.env.GENAI_URL ?? "http://genai-service:3001";
const RUNBOOK = "https://github.com/aweborn/aweborn.org/blob/main/docs/legal/reporting-runbook.md";

/** The check's categories that write a record. Only the under-18 hard line (Phase 07, decision 7). */
export const RECORDED_CATEGORIES: ReadonlySet<string> = new Set(["minor"]);
/** Records by account reference a day, over every caller: a real report is rare, a loop is not. */
export const ACCOUNT_RECORDS_PER_DAY = 10;
const REF = /^F-\d{8}-[a-f0-9]{8}$/;
/** What may be given as the source of a report: a message id or a short label, never a sentence. */
const SOURCE = /^[A-Za-z0-9@._:#-]{1,80}$/;

export type Outcome = "not_reportable" | "filed" | "destroyed";
/** Whose account a record by reference is: a report about a child can name the child's own account. */
export type AccountRole = "reported" | "affected";
const ROLES: readonly AccountRole[] = ["reported", "affected"];
/** A filed record is kept for a year from the report (runbook, steps 6 and 9). */
export const KEEP_FILED_MS = 365 * 24 * 3600_000;
const OUTCOMES: readonly Outcome[] = ["not_reportable", "filed", "destroyed"];

export interface AccountFacts {
  accountId: string;
  /** A saved player, or a guest who never saved one. */
  saved: boolean;
  /** The e-mail as stored, when it is a real one (a guest has only a placeholder). */
  email: string | null;
  emailVerified: boolean;
  /** The name on the account, if the way in gave one (Google does). */
  name: string | null;
  createdAt: string | null;
  /** How the account signs in: the provider and, for an outside one, its id for this person. */
  signIn: { provider: string; providerAccountId: string | null }[];
  passkeys: number;
  /** Its characters: the public player id and the name it chose. */
  characters: { playerId: string; name: string | null; createdAt: string | null }[];
}

export interface FactsRecord {
  ref: string;
  version: 1;
  writtenAt: string;
  about: "file" | "account";
  /**
   * What led to the record, and when the record was made. Not "when Aweborn knew": under the
   * runbook that is the moment the person who files decides (step 4), and the 24 hours run from there.
   */
  flagged: { how: "automatic check" | "report"; at: string; source: string };
  /** A record by account only: is this the account the report is about, or the account of the person it happened to. */
  role: AccountRole | null;
  account: AccountFacts | null;
  /** Each address the account's open sessions were started from, with the first and last time it was seen. */
  ipAddresses: { ip: string; firstSeen: string | null; lastSeen: string | null }[];
  /** When and how the file came to be. Files only. */
  event: {
    how: "made by Aweborn's AI maker at the player's request";
    askedAt: string | null; madeAt: string | null; stoppedAt: string | null;
    jobId: string | null; playerId: string | null;
  } | null;
  file: {
    sha256: string; name: string; kind: string; bytes: number | null;
    madeByAi: true; maker: string | null;
    /** Where it is preserved, by reference only. */
    preserved: string[];
    /** Has it left every public path. Asked again at each read until it has. */
    movedOffPublic: boolean;
  } | null;
  /** The id only. Its name is words a player wrote, and may not be this account's: the admin page has it. */
  world: { id: string } | null;
  /** What this service does not hold, so the sheet says so instead of leaving a blank. */
  notHeld: string[];
}

// ── Outside this module: mail, the world's name, the generation service ──────────────
type Send = (mail: Email) => Promise<void>;
let send: Send | null = null;
let alertTo = "";
/** index.ts: where the alert goes. Without it nothing is mailed. */
export function setupReportFacts(opts: { send: Send; to: string }): void {
  send = opts.send;
  alertTo = opts.to;
}

interface GenaiFacts {
  sha256: string; file: string; kind: string; provider: string; bytes: number;
  madeAt: number; jobId: string | null; blockedAt: number | null; movedOffPublic: boolean; preserved: string[];
}
type FileLookup = (sha: string) => Promise<GenaiFacts | null>;
const viaGenai: FileLookup = async (sha) => {
  const res = await fetch(`${GENAI_URL}/library/${sha}/facts`, { signal: AbortSignal.timeout(5000) }).catch(() => null);
  if (!res?.ok) return null;
  return ((await res.json().catch(() => null)) as { facts?: GenaiFacts } | null)?.facts ?? null;
};
let fileLookup: FileLookup = viaGenai;
/** Tests swap the generation service. */
export function setFileLookupForTests(fn: FileLookup | null): void {
  fileLookup = fn ?? viaGenai;
}

// ── Storage ────────────────────────────────────────────────────────────────────────────
let ready = false;
function db() {
  const d = getDb();
  if (!ready) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS report_facts (
        ref TEXT PRIMARY KEY, at INTEGER NOT NULL, about TEXT NOT NULL,
        sha TEXT UNIQUE,                       -- a file has one record, however often the check meets it
        status TEXT NOT NULL DEFAULT 'open',   -- open | not_reportable | filed | destroyed
        closed_at INTEGER, alerted_at INTEGER,
        filed_at INTEGER, reminded_at INTEGER, -- when it was marked filed; when its year-end reminder went out
        facts TEXT NOT NULL);                  -- the FactsRecord; '{}' once emptied
      CREATE TABLE IF NOT EXISTS report_facts_read (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT NOT NULL, at INTEGER NOT NULL, reader TEXT NOT NULL);`);
    ready = true;
  }
  return d;
}
/** Tests open a new database per file; the lazy tables follow it. */
export function resetReportFactsForTests(): void {
  ready = false;
}

const has = (table: string) => !!db().prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
/** Better Auth writes dates as text or as a number, by version: one form out. */
function iso(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : /^\d+$/.test(String(v)) ? Number(v) : Date.parse(String(v));
  if (!Number.isFinite(n)) return null;
  return new Date(n < 1e11 ? n * 1000 : n).toISOString();
}
const newRef = (now: number) => `F-${new Date(now).toISOString().slice(0, 10).replace(/-/g, "")}-${randomBytes(4).toString("hex")}`;

// ── Gathering: rows about the account, and nothing anyone wrote ───────────────────────
/** The account behind a player id, an account id or a real e-mail. Null if it names none, or more than one. */
export function resolveAccount(reference: string): string | null {
  const r = reference.trim();
  if (!r || r.length > 200) return null;
  if (has("user")) {
    const byId = db().prepare(`SELECT id FROM "user" WHERE id = ?`).get(r) as { id: string } | undefined;
    if (byId) return byId.id;
  }
  if (has("character")) {
    const byChar = db().prepare("SELECT accountId FROM character WHERE id = ?").get(r) as { accountId: string } | undefined;
    if (byChar) return byChar.accountId;
  }
  if (has("user") && r.includes("@")) {
    const byMail = db().prepare(`SELECT id FROM "user" WHERE lower(email) = lower(?)`).all(r) as { id: string }[];
    if (byMail.length === 1) return byMail[0].id;
  }
  return null;
}

function gatherAccount(accountId: string): { account: AccountFacts | null; ipAddresses: FactsRecord["ipAddresses"] } {
  const d = db();
  const user = has("user")
    ? (d.prepare(`SELECT * FROM "user" WHERE id = ?`).get(accountId) as Record<string, unknown> | undefined)
    : undefined;
  if (!user) return { account: null, ipAddresses: [] };
  const email = typeof user.email === "string" && !user.email.endsWith(".invalid") ? user.email : null;
  const signIn = has("account")
    ? (d.prepare("SELECT providerId, accountId FROM account WHERE userId = ? ORDER BY providerId").all(accountId) as { providerId: string; accountId: string | null }[])
        // "credential" is a password on our side: its id is the account's own, not an outside one
        .map((a) => ({ provider: a.providerId, providerAccountId: a.providerId === "credential" ? null : a.accountId }))
    : [];
  const passkeys = has("passkey") ? (d.prepare("SELECT COUNT(*) AS n FROM passkey WHERE userId = ?").get(accountId) as { n: number }).n : 0;
  const characters = has("character")
    ? (d.prepare("SELECT id, name, createdAt FROM character WHERE accountId = ? ORDER BY createdAt").all(accountId) as { id: string; name: string | null; createdAt: number }[])
        .map((c) => ({ playerId: c.id, name: c.name, createdAt: iso(c.createdAt) }))
    : [];
  const seen = new Map<string, { first: string | null; last: string | null }>();
  if (has("session")) {
    for (const s of d.prepare("SELECT ipAddress, createdAt, updatedAt FROM session WHERE userId = ?").all(accountId) as { ipAddress: string | null; createdAt: unknown; updatedAt: unknown }[]) {
      if (!s.ipAddress) continue;
      const first = iso(s.createdAt), last = iso(s.updatedAt) ?? first;
      const e = seen.get(s.ipAddress) ?? { first, last };
      if (first && (!e.first || first < e.first)) e.first = first;
      if (last && (!e.last || last > e.last)) e.last = last;
      seen.set(s.ipAddress, e);
    }
  }
  return {
    account: {
      accountId, saved: !user.isAnonymous, email, emailVerified: !!user.emailVerified && email !== null,
      name: typeof user.name === "string" && user.name ? user.name : null, createdAt: iso(user.createdAt),
      signIn, passkeys, characters,
    },
    ipAddresses: [...seen].map(([ip, t]) => ({ ip, firstSeen: t.first, lastSeen: t.last })).sort((a, b) => (a.firstSeen ?? "").localeCompare(b.firstSeen ?? "")),
  };
}

const IP_NOTE = "IP addresses: only those the account's sessions were opened from, for sessions that still exist. The address of each single request is not kept.";

function save(rec: FactsRecord, now: number, sha: string | null): void {
  db().prepare("INSERT INTO report_facts (ref, at, about, sha, facts) VALUES (?, ?, ?, ?, ?)").run(rec.ref, now, rec.about, sha, JSON.stringify(rec));
}

// ── Writing a record ───────────────────────────────────────────────────────────────────
export interface FileFlag {
  sha: string; file: string; kind: string;
  /** Which check stopped it (the surface name, e.g. "out:image:18"). Not its reason. */
  check: string;
  /** The maker, when the caller knows (the maker's own poll). The sweep finds it through the job. */
  playerId?: string | null;
}

/**
 * The output check stopped a file on a recorded hard line: write its record and tell the person
 * who files. Returns the record's name, or null if nothing could be written. Never throws: the
 * file is already refused, and this must not undo that.
 */
export async function recordFileFlag(flag: FileFlag, now = Date.now()): Promise<string | null> {
  try {
    const d = db();
    const already = d.prepare("SELECT ref FROM report_facts WHERE sha = ?").get(flag.sha) as { ref: string } | undefined;
    if (already) return already.ref;
    const notHeld: string[] = [IP_NOTE];
    const g = await fileLookup(flag.sha).catch(() => null);
    if (!g) notHeld.push("The file's size, maker and place of preservation: the generation service did not answer when this was written. Asked again at each read.");
    else if (!g.preserved.length) notHeld.push("Where the file is preserved: the generation service has no bucket set.");
    const job = g?.jobId && has("creations")
      ? (d.prepare("SELECT player_id, world_id, created_at FROM creations WHERE job_id = ?").get(g.jobId) as { player_id: string; world_id: string | null; created_at: number } | undefined)
      : undefined;
    const playerId = flag.playerId ?? job?.player_id ?? null;
    const accountId = playerId ? resolveAccount(playerId) : null;
    const { account, ipAddresses } = accountId ? gatherAccount(accountId) : { account: null, ipAddresses: [] };
    if (!playerId) notHeld.push("The account: no record ties this file to a player (the job is older than the record of who asked, or the player was deleted).");
    else if (!account) notHeld.push("The account: the player id is known, the account behind it was not found (it may have been deleted).");
    if (!job?.world_id) notHeld.push("The world and place: kept with a job only when it was asked for in an 18+ world. The place inside a world is not kept.");
    else notHeld.push("The place inside the world is not kept.");
    const rec: FactsRecord = {
      ref: newRef(now), version: 1, writtenAt: new Date(now).toISOString(), about: "file",
      flagged: { how: "automatic check", at: new Date(now).toISOString(), source: flag.check.slice(0, 40) },
      role: null, account, ipAddresses,
      event: {
        how: "made by Aweborn's AI maker at the player's request",
        askedAt: iso(job?.created_at), madeAt: iso(g?.madeAt), stoppedAt: iso(g?.blockedAt) ?? new Date(now).toISOString(),
        jobId: g?.jobId ?? null, playerId,
      },
      file: {
        sha256: flag.sha, name: flag.file, kind: flag.kind, bytes: g?.bytes ?? null, madeByAi: true, maker: g?.provider ?? null,
        preserved: g?.preserved ?? [], movedOffPublic: g?.movedOffPublic ?? false,
      },
      world: job?.world_id ? { id: job.world_id } : null,
      notHeld,
    };
    save(rec, now, flag.sha);
    console.log(`[report-facts] ${rec.ref} written (a file the check stopped)`);
    await alert(rec.ref, "file", now);
    return rec.ref;
  } catch (err) {
    console.error("[report-facts] could not write a record:", (err as Error).message);
    return null;
  }
}

export type AccountResult = { ok: true; ref: string } | { ok: false; status: number; error: string };

/**
 * A record for an account named in a report (privacy@), by reference: a player id, an account
 * id or the account's e-mail. `source` is where the report is (a message id), never what it says.
 * `role` says whose account it is, so the sheet never presents the account of the person it
 * happened to as the person reported.
 */
export async function recordAccount(reference: unknown, source: unknown, role: unknown, now = Date.now()): Promise<AccountResult> {
  if (typeof reference !== "string" || !reference.trim()) return { ok: false, status: 400, error: "reference_needed" };
  if (!ROLES.includes(role as AccountRole)) return { ok: false, status: 400, error: "role_is_reported_or_affected" };
  if (typeof source !== "string" || !SOURCE.test(source)) return { ok: false, status: 400, error: "source_is_a_message_id" };
  const d = db();
  const today = (d.prepare("SELECT COUNT(*) AS n FROM report_facts WHERE about = 'account' AND at > ?").get(now - 24 * 3600_000) as { n: number }).n;
  if (today >= ACCOUNT_RECORDS_PER_DAY) return { ok: false, status: 429, error: "too_many_today" };
  const accountId = resolveAccount(reference);
  if (!accountId) return { ok: false, status: 404, error: "no_such_account" };
  const { account, ipAddresses } = gatherAccount(accountId);
  if (!account) return { ok: false, status: 404, error: "no_such_account" };
  const rec: FactsRecord = {
    ref: newRef(now), version: 1, writtenAt: new Date(now).toISOString(), about: "account",
    flagged: { how: "report", at: new Date(now).toISOString(), source },
    role: role as AccountRole, account, ipAddresses, event: null, file: null, world: null,
    notHeld: [IP_NOTE, "No file or chat is tied to this record: it was asked for by account, from a report. When the report itself arrived is in the mailbox, not here."],
  };
  save(rec, now, null);
  console.log(`[report-facts] ${rec.ref} written (an account named in a report)`);
  await alert(rec.ref, "account", now);
  return { ok: true, ref: rec.ref };
}

/** Step 3: tell the person who files. The record's name, when, and where to read it. Nothing else. */
async function alert(ref: string, about: "file" | "account", now: number): Promise<void> {
  if (!send || !alertTo) return;
  const when = new Date(now).toISOString().replace("T", " ").slice(0, 16) + " UTC";
  const text = [
    about === "file"
      ? `Aweborn's automatic check stopped a file at ${when} and locked it away. Nobody has seen it.`
      : `A facts record was made at ${when} for an account named in a report.`,
    ``,
    `Facts record: ${ref}`,
    `Read it with the staff tool (ops/tools/staff-report-facts read ${ref}) or the admin route (GET /api/admin/report-facts/${ref}).`,
    ``,
    `What to do: ${RUNBOOK} (Part A). You decide whether it is reportable; if it is, the report is filed within 24 hours of that decision.`,
    `If a child appears to be in danger now: 911 or tips.fbi.gov first.`,
    ``,
    `This mail holds no picture, no chat and no description, and neither does the record.`,
  ].join("\n");
  await send({
    to: alertTo,
    subject: about === "file" ? `ACTION: a file was flagged (${ref})` : `Facts record made for a reported account (${ref})`,
    text,
    html: `<pre style="font: 14px/1.5 ui-monospace, monospace; white-space: pre-wrap">${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre>`,
  });
  db().prepare("UPDATE report_facts SET alerted_at = ? WHERE ref = ?").run(now, ref);
}

// ── Reading and closing ────────────────────────────────────────────────────────────────
export interface FactsLine { ref: string; at: string; about: string; status: string; closedAt: string | null; alerted: boolean }

/** Every record by name, newest first: no account, no address, no hash. */
export function listFacts(limit = 100): FactsLine[] {
  return (db().prepare("SELECT ref, at, about, status, closed_at, alerted_at FROM report_facts ORDER BY at DESC LIMIT ?").all(Math.min(500, Math.max(1, limit))) as {
    ref: string; at: number; about: string; status: string; closed_at: number | null; alerted_at: number | null;
  }[]).map((r) => ({ ref: r.ref, at: new Date(r.at).toISOString(), about: r.about, status: r.status, closedAt: r.closed_at ? new Date(r.closed_at).toISOString() : null, alerted: !!r.alerted_at }));
}

/** One record. The read is written down first, with who asked. Null: no such record. */
export async function readFacts(ref: string, reader: "admin" | "staff", now = Date.now()): Promise<{ status: string; record: FactsRecord | null } | null> {
  if (!REF.test(ref)) return null;
  const d = db();
  const row = d.prepare("SELECT status, facts FROM report_facts WHERE ref = ?").get(ref) as { status: string; facts: string } | undefined;
  if (!row) return null;
  // Once a report is filed, preparing it is over: access is limited to what the law's year of keeping
  // needs (18 U.S.C. § 2258A(h)(3)), which is the person who files. The staff reader gets the state only.
  if (reader === "staff" && row.status !== "open") return { status: row.status, record: null };
  d.prepare("INSERT INTO report_facts_read (ref, at, reader) VALUES (?, ?, ?)").run(ref, now, reader);
  const rec = JSON.parse(row.facts) as Partial<FactsRecord>;
  if (!rec.ref) return { status: row.status, record: null }; // emptied when it was closed
  const full = rec as FactsRecord;
  if (full.file && !full.file.movedOffPublic) {
    // The move off the public paths runs a moment after the check, and again at start if it failed: ask again
    const g = await fileLookup(full.file.sha256).catch(() => null);
    if (g) {
      full.file = { ...full.file, bytes: g.bytes, maker: g.provider, preserved: g.preserved, movedOffPublic: g.movedOffPublic };
      full.event = full.event && { ...full.event, madeAt: full.event.madeAt ?? iso(g.madeAt), jobId: full.event.jobId ?? g.jobId };
      full.notHeld = full.notHeld.filter((n) => !n.startsWith("The file's size, maker"));
      d.prepare("UPDATE report_facts SET facts = ? WHERE ref = ?").run(JSON.stringify(full), ref);
    }
  }
  return { status: row.status, record: full };
}

/**
 * The person who files closes a record. `not_reportable` and `destroyed` empty it (the account,
 * the addresses and the hash go; its name, dates and outcome stay). `filed` keeps it: the law's
 * year of preservation starts (runbook, step 6), and only `destroyed` ends it. The year is counted
 * from the moment it is marked filed here, so mark it on the day of the report.
 */
export function closeFacts(ref: string, outcome: Outcome, now = Date.now()): boolean {
  if (!REF.test(ref) || !OUTCOMES.includes(outcome)) return false;
  // open → not_reportable | filed | destroyed; filed → destroyed only. A filed record is what the law says
  // to keep for a year: a wrong "not reportable" on it must not empty it.
  const from = outcome === "destroyed" ? "('open', 'filed')" : "('open')";
  const r = outcome === "filed"
    ? db().prepare("UPDATE report_facts SET status = 'filed', closed_at = ?, filed_at = ? WHERE ref = ? AND status = 'open'").run(now, now, ref)
    : db().prepare(`UPDATE report_facts SET status = ?, closed_at = ?, facts = '{}', sha = NULL WHERE ref = ? AND status IN ${from}`).run(outcome, now, ref);
  if (r.changes > 0) console.log(`[report-facts] ${ref} closed: ${outcome}`);
  return r.changes > 0;
}

/**
 * A filed record has turned a year old: tell the person who files, once, that it and the file are
 * due to be destroyed (runbook, step 9). Nothing is destroyed here: law enforcement may have asked
 * for it to be kept longer, and only that person knows. Returns the names mailed.
 */
export async function remindDue(now = Date.now()): Promise<string[]> {
  if (!send || !alertTo) return [];
  const due = db().prepare("SELECT ref FROM report_facts WHERE status = 'filed' AND filed_at IS NOT NULL AND filed_at <= ? AND reminded_at IS NULL").all(now - KEEP_FILED_MS) as { ref: string }[];
  for (const { ref } of due) {
    const text = [
      `Facts record ${ref} was marked filed a year ago.`,
      ``,
      `The year the law says to keep it has ended. Unless law enforcement asked for it to be kept longer: destroy the preserved file, close the record as destroyed (POST /api/admin/report-facts/${ref}/close with {"outcome":"destroyed"}) and close its line in the report register.`,
      `Nothing was destroyed by this mail. ${RUNBOOK} (Part A, step 9).`,
    ].join("\n");
    await send({ to: alertTo, subject: `Due to be destroyed: facts record ${ref}`, text, html: `<pre style="font: 14px/1.5 ui-monospace, monospace; white-space: pre-wrap">${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre>` });
    db().prepare("UPDATE report_facts SET reminded_at = ? WHERE ref = ?").run(now, ref);
  }
  return due.map((d) => d.ref);
}

export function listReads(ref: string): { at: string; reader: string }[] {
  return (db().prepare("SELECT at, reader FROM report_facts_read WHERE ref = ? ORDER BY id").all(ref) as { at: number; reader: string }[])
    .map((r) => ({ at: new Date(r.at).toISOString(), reader: r.reader }));
}

// ── Routes ─────────────────────────────────────────────────────────────────────────────
function tokenMatches(req: IncomingMessage, token: string): boolean {
  const got = Buffer.from((req.headers.authorization ?? "").replace(/^Bearer\s+/i, ""));
  const want = Buffer.from(token);
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * `/api/admin/report-facts*` (Bearer MANA_ADMIN_TOKEN): the person who files.
 *   GET  /api/admin/report-facts                 → { records } (names and states only)
 *   GET  /api/admin/report-facts/:ref            → { status, record, reads }
 *   POST /api/admin/report-facts/account { reference, source, role } → { ref }
 *   POST /api/admin/report-facts/:ref/close { outcome: not_reportable | filed | destroyed } → { ok }
 */
export function handleReportFactsAdmin(
  req: IncomingMessage, res: ServerResponse, path: string, token: string, cors: Record<string, string>,
  readJson: (req: IncomingMessage) => Promise<unknown>,
): boolean {
  if (!path.startsWith("/api/admin/report-facts")) return false;
  const json = (status: number, body: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors });
    res.end(JSON.stringify(body));
  };
  if (req.method === "OPTIONS") {
    res.writeHead(204, { ...cors, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Max-Age": "600" });
    res.end();
    return true;
  }
  void (async () => {
    if (!token) return json(503, { error: "admin_disabled" });
    if (!tokenMatches(req, token)) return json(401, { error: "unauthorized" });
    const rest = path.slice("/api/admin/report-facts".length);
    if (rest === "" && req.method === "GET") return json(200, { records: listFacts() });
    if (rest === "/account" && req.method === "POST") {
      const body = (await readJson(req).catch(() => null)) as { reference?: unknown; source?: unknown; role?: unknown } | null;
      const r = await recordAccount(body?.reference, body?.source, body?.role);
      return r.ok ? json(200, { ref: r.ref }) : json(r.status, { error: r.error });
    }
    const close = /^\/(F-\d{8}-[a-f0-9]{8})\/close$/.exec(rest);
    if (close && req.method === "POST") {
      const body = (await readJson(req).catch(() => null)) as { outcome?: unknown } | null;
      if (!OUTCOMES.includes(body?.outcome as Outcome)) return json(400, { error: "outcome_needed" });
      return closeFacts(close[1], body!.outcome as Outcome) ? json(200, { ok: true }) : json(404, { error: "not_found_or_closed" });
    }
    const one = /^\/(F-\d{8}-[a-f0-9]{8})$/.exec(rest);
    if (one && req.method === "GET") {
      const r = await readFacts(one[1], "admin");
      return r ? json(200, { ...r, reads: listReads(one[1]) }) : json(404, { error: "not_found" });
    }
    return json(404, { error: "not_found" });
  })().catch((err: unknown) => {
    console.error("[report-facts] admin route failed:", (err as Error).message);
    if (!res.headersSent) json(500, { error: "internal" });
  });
  return true;
}

export interface Reply { status: number; body: unknown }

/**
 * The staff reader: what the chief of staff's tool may ask (ops/tools/staff-report-facts).
 *   GET  /health            → { ok }                      (no token: is it switched on)
 *   GET  /facts             → { records }                 names and states only
 *   GET  /facts/:ref        → { status, record }          an open record; the read is logged. Once it is
 *                                                         closed, filed included, the state and no record
 *   POST /facts/account { reference, source, role } → { ref }   a record for an account named in a report
 * It cannot close or empty a record, and it has no route to any file. Pure, so it is tested without a socket.
 */
export async function answerStaff(method: string, path: string, authorized: boolean, body: unknown): Promise<Reply> {
  if (method === "GET" && path === "/health") return { status: 200, body: { ok: true } };
  if (!authorized) return { status: 401, body: { error: "unauthorized" } };
  if (method === "GET" && path === "/facts") return { status: 200, body: { records: listFacts() } };
  if (method === "POST" && path === "/facts/account") {
    const b = body as { reference?: unknown; source?: unknown; role?: unknown } | null;
    const r = await recordAccount(b?.reference, b?.source, b?.role);
    return r.ok ? { status: 200, body: { ref: r.ref } } : { status: r.status, body: { error: r.error } };
  }
  const one = /^\/facts\/(F-\d{8}-[a-f0-9]{8})$/.exec(path);
  if (one && method === "GET") {
    const r = await readFacts(one[1], "staff");
    return r ? { status: 200, body: r } : { status: 404, body: { error: "not_found" } };
  }
  return { status: 404, body: { error: "not_found" } };
}

/**
 * Listen for the staff tool on its own port. Off unless REPORT_FACTS_PORT and REPORT_FACTS_TOKEN
 * are both set: the port is a hostPort that only the Tailnet reaches and the token is held by
 * the chief of staff alone, and both are Alex's to make (docs/operations/report-facts.md).
 */
export function startStaffReader(port = Number(process.env.REPORT_FACTS_PORT ?? 0), token = process.env.REPORT_FACTS_TOKEN ?? ""): boolean {
  if (!port || token.length < 24) return false;
  createServer((req, res) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => { size += c.length; if (size <= 4096) chunks.push(c); });
    req.on("end", () => {
      let body: unknown = null;
      try { body = chunks.length && size <= 4096 ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : null; } catch { /* not JSON: treated as no body */ }
      answerStaff(req.method ?? "GET", (req.url ?? "/").split("?")[0], tokenMatches(req, token), body)
        .catch((err: unknown) => {
          console.error("[report-facts] staff reader failed:", (err as Error).message);
          return { status: 500, body: { error: "internal" } } as Reply;
        })
        .then((r) => {
          res.writeHead(r.status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
          res.end(JSON.stringify(r.body));
        });
    });
  }).listen(port, () => console.log(`[report-facts] staff reader on port ${port}`));
  return true;
}

/**
 * Money out is tied to the bank (Phase 05; Alex, 2026-12-31: "spend needs to
 * be tied … We might need a connection between Mercury and the game").
 *
 * A small scheduled function (infra/cloudformation.yml, `aweborn-bank-ledger`)
 * reads Aweborn's bank account with a read-only token and posts here, for
 * each payment that left it: the bank's id, the day it posted, the amount,
 * the bank's own kind, and the label a person gave it in the bank. Nothing
 * else: who was paid, memos and account numbers never leave that function,
 * so this server cannot store or show them.
 *
 * Each labeled payment becomes one draw in the ledger (shared/bank-labels.ts
 * says what each label means), with the ref `mercury:<id>`, so a payment is
 * drawn once however often it is posted. What is not labeled yet is held, not
 * guessed: the ledger cannot be edited, so a wrong label could never be taken
 * back. Alex gets a private email while something waits.
 *
 * Nothing counted twice:
 *   - Payments before `BANK_LEDGER_START` are ignored; that time is entered by
 *     hand, a month at a time, from the bank's statements.
 *   - Moves between Aweborn's own accounts, and payments labeled "Not
 *     spending", are seen and draw nothing.
 *   - The ledger already draws creations as they settle and card costs at
 *     fulfilment. A payment whose label covers one of those ("AI compute",
 *     "Cards") draws only the part the ledger has not drawn already since the
 *     start, so the pool is level with the bank at each such payment.
 *   - A payment already entered by hand under its ref is not entered again.
 */

import type Database from "better-sqlite3";
import { parseBankLabel } from "../../../shared/bank-labels.js";
import type { Email } from "./email.js";
import type { ManaLedger } from "./mana.js";

/** The ledger ref of a bank payment. */
export const BANK_REF = "mercury:";
/** Kinds the bank itself marks as a move between Aweborn's own accounts. */
const OWN_TRANSFER_KINDS = new Set(["internalTransfer", "treasuryTransfer"]);
/** A payment above this waits for a person, so a leaked key can't empty the pool in one call. */
export const BANK_MAX_PAYMENT_DOLLARS = 5000;
export const BANK_MAX_BATCH = 500;

const DAY = 86_400_000;
const CHECK_MS = 6 * 3600_000;
const RESEND_MS = 7 * DAY;
/** A payment may wait this long for its label before the email. */
const HELD_GRACE_MS = 2 * DAY;
/** The function runs every 6 hours; this long without it means it is broken (or its token was deleted). */
const SILENT_MS = 2 * DAY;

export type HeldReason = "no_label" | "unknown_label" | "needs_function" | "large";

export interface BankResult {
  started: boolean;
  /** Payments drawn in this call, and their dollars. */
  booked: number;
  bookedDollars: number;
  /** Seen and nothing drawn: own transfers, "Not spending", or fully covered by what the ledger drew already. */
  skipped: number;
  /** Waiting for a label (all of them, not only this call's). */
  held: number;
  /** Already dealt with in an earlier call. */
  known: number;
  beforeStart: number;
  invalid: number;
}

export interface BankStatus {
  start: string | null;
  lastRunAt: number | null;
  /** What the bank holds, as last reported (dollars), and how far the pool is from it. */
  balanceDollars: number | null;
  poolDollars: number;
  gapDollars: number | null;
  booked: { count: number; dollars: number };
  skipped: number;
  held: { id: string; postedOn: string; dollars: number; reason: HeldReason }[];
}

interface TxnRow {
  id: string;
  posted_at: number;
  cents: number;
  state: "booked" | "skipped" | "held";
  label: string | null;
  covers: string | null;
  drawn_cents: number;
  reason: string | null;
  first_seen: number;
}

/** `2027-01-01` → that day's first millisecond, UTC. Anything else → null (not started). */
export function parseStart(v: string | undefined | null): number | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const ms = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

export class BankTie {
  private timer: NodeJS.Timeout | null = null;
  private startMs: number | null;

  constructor(
    private db: Database.Database,
    private ledger: ManaLedger,
    private opts: {
      /** `BANK_LEDGER_START`, a day as YYYY-MM-DD (UTC). Unset or malformed = nothing is entered. */
      start: string | undefined;
      send: (mail: Email) => Promise<void>;
      to: string;
      now?: () => number;
      maxPaymentDollars?: number;
    },
  ) {
    this.startMs = parseStart(opts.start);
    db.exec(`
      CREATE TABLE IF NOT EXISTS bank_txn (
        id          TEXT PRIMARY KEY,
        posted_at   INTEGER NOT NULL,
        cents       INTEGER NOT NULL CHECK (cents > 0),
        state       TEXT    NOT NULL CHECK (state IN ('booked','skipped','held')),
        label       TEXT,
        covers      TEXT,
        drawn_cents INTEGER NOT NULL DEFAULT 0,
        reason      TEXT,
        first_seen  INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bank_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS alert_log (key TEXT PRIMARY KEY, at INTEGER NOT NULL);
    `);
  }

  private now(): number {
    return (this.opts.now ?? Date.now)();
  }

  /** The start day as written, or null while the tie is not started. */
  get start(): string | null {
    return this.startMs === null ? null : new Date(this.startMs).toISOString().slice(0, 10);
  }

  /** One call from the bank function: the payments that left the account, and what the bank holds. */
  ingest(body: unknown): BankResult {
    const out: BankResult = { started: this.startMs !== null, booked: 0, bookedDollars: 0, skipped: 0, held: 0, known: 0, beforeStart: 0, invalid: 0 };
    if (this.startMs === null) return out;
    const b = (body ?? {}) as { transactions?: unknown; balanceDollars?: unknown };
    const list = Array.isArray(b.transactions) ? b.transactions.slice(0, BANK_MAX_BATCH) : [];
    const clean: { id: string; postedAt: number; cents: number; kind: string; category: string | null; tag: string | null }[] = [];
    for (const raw of list) {
      const t = (raw ?? {}) as Record<string, unknown>;
      const postedAt = typeof t.postedAt === "string" ? Date.parse(t.postedAt) : NaN;
      const cents = typeof t.dollars === "number" && Number.isFinite(t.dollars) ? Math.round(t.dollars * 100) : NaN;
      if (typeof t.id !== "string" || !/^[\w-]{1,80}$/.test(t.id) || !Number.isFinite(postedAt) || !(cents > 0) || postedAt > this.now() + DAY) {
        out.invalid++;
        continue;
      }
      const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.slice(0, 80) : null);
      clean.push({ id: t.id, postedAt, cents, kind: typeof t.kind === "string" ? t.kind : "", category: text(t.category), tag: text(t.tag) });
    }
    // Oldest first, so "what the ledger already drew" is taken up in the order the money left
    clean.sort((a, b2) => a.postedAt - b2.postedAt || (a.id < b2.id ? -1 : 1));
    const maxCents = Math.round((this.opts.maxPaymentDollars ?? BANK_MAX_PAYMENT_DOLLARS) * 100);

    for (const t of clean) {
      if (t.postedAt < this.startMs) {
        out.beforeStart++;
        continue;
      }
      const prior = this.db.prepare("SELECT state FROM bank_txn WHERE id = ?").get(t.id) as { state: TxnRow["state"] } | undefined;
      if (prior && prior.state !== "held") {
        out.known++;
        continue;
      }
      const ref = BANK_REF + t.id;
      if (this.ledger.hasDraw(ref)) {
        // entered by hand, or drawn just before a crash: it is in the ledger once, and stays once
        this.put(t, "booked", { label: "entered by hand", drawn: t.cents });
        out.known++;
        continue;
      }
      if (OWN_TRANSFER_KINDS.has(t.kind)) {
        this.put(t, "skipped", { label: "own transfer" });
        out.skipped++;
        continue;
      }
      // The line in the note is the more deliberate of the two, so it wins over the category
      const parsed = parseBankLabel(t.tag ?? t.category);
      if (!parsed.ok) {
        this.put(t, "held", { reason: parsed.reason });
        continue;
      }
      if (parsed.skip) {
        this.put(t, "skipped", { label: "not spending" });
        out.skipped++;
        continue;
      }
      if (t.cents > maxCents) {
        this.put(t, "held", { reason: "large" });
        continue;
      }
      const { label, fn } = parsed;
      let drawCents = t.cents;
      if (label.covers) {
        const sums = this.db
          .prepare("SELECT COALESCE(SUM(cents), 0) AS paid, COALESCE(SUM(drawn_cents), 0) AS drawn FROM bank_txn WHERE state = 'booked' AND covers = ?")
          .get(label.covers) as { paid: number; drawn: number };
        const ledgerOwn = this.ledger.drawnSince(label.covers, this.startMs, BANK_REF); // mana = cents
        drawCents = Math.max(0, Math.min(t.cents, Math.round(sums.paid + t.cents - ledgerOwn - sums.drawn)));
      }
      this.db.transaction(() => {
        if (drawCents > 0) {
          this.ledger.recordDraw({
            purpose: label.purpose,
            fn,
            nature: label.nature,
            dollars: drawCents / 100,
            periodDays: label.periodDays,
            ref,
            note: label.note,
            at: t.postedAt,
          });
        }
        this.put(t, "booked", { label: label.name, covers: label.covers, drawn: drawCents });
      })();
      if (drawCents > 0) {
        out.booked++;
        out.bookedDollars = Math.round(out.bookedDollars * 100 + drawCents) / 100;
      } else {
        out.skipped++;
      }
    }
    out.held = (this.db.prepare("SELECT COUNT(*) AS n FROM bank_txn WHERE state = 'held'").get() as { n: number }).n;
    this.setState("last_run_at", String(this.now()));
    if (typeof b.balanceDollars === "number" && Number.isFinite(b.balanceDollars)) this.setState("balance_cents", String(Math.round(b.balanceDollars * 100)));
    return out;
  }

  /** For Alex (admin token): where the tie stands, and what waits for a label. No payees: this server never has them. */
  status(): BankStatus {
    const lastRun = this.getState("last_run_at");
    const balance = this.getState("balance_cents");
    const poolDollars = Math.round(this.ledger.state().pool) / 100;
    const balanceDollars = balance === null ? null : Number(balance) / 100;
    const booked = this.db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(drawn_cents), 0) AS c FROM bank_txn WHERE state = 'booked' AND drawn_cents > 0").get() as { n: number; c: number };
    const skipped = this.db.prepare("SELECT COUNT(*) AS n FROM bank_txn WHERE state = 'skipped' OR (state = 'booked' AND drawn_cents = 0)").get() as { n: number };
    const held = this.db.prepare("SELECT * FROM bank_txn WHERE state = 'held' ORDER BY posted_at").all() as TxnRow[];
    return {
      start: this.start,
      lastRunAt: lastRun === null ? null : Number(lastRun),
      balanceDollars,
      poolDollars,
      gapDollars: balanceDollars === null ? null : Math.round((poolDollars - balanceDollars) * 100) / 100,
      booked: { count: booked.n, dollars: booked.c / 100 },
      skipped: skipped.n,
      held: held.map((h) => ({ id: h.id, postedOn: new Date(h.posted_at).toISOString().slice(0, 10), dollars: h.cents / 100, reason: h.reason as HeldReason })),
    };
  }

  startWatch(): void {
    if (this.timer || this.startMs === null) return;
    this.timer = setInterval(() => void this.check().catch((err: unknown) => console.error("[bank] notice failed:", (err as Error).message)), CHECK_MS);
    this.timer.unref();
  }

  /**
   * The private email (at most weekly): payments that have waited two days
   * for a label, or the bank function gone silent. Returns true if one went out.
   */
  async check(): Promise<boolean> {
    if (this.startMs === null) return false;
    const now = this.now();
    const s = this.status();
    const waiting = (this.db.prepare("SELECT * FROM bank_txn WHERE state = 'held' AND first_seen <= ? ORDER BY posted_at").all(now - HELD_GRACE_MS) as TxnRow[]);
    // Silence only counts once the start day is behind us: before it there is nothing to post
    const silent = now >= this.startMs + SILENT_MS && (s.lastRunAt === null || now - s.lastRunAt > SILENT_MS);
    if (!waiting.length && !silent) return false;
    const last = this.db.prepare("SELECT at FROM alert_log WHERE key = 'bank'").get() as { at: number } | undefined;
    if (last && now - last.at < RESEND_MS) return false;
    this.db.prepare("INSERT INTO alert_log (key, at) VALUES ('bank', ?) ON CONFLICT(key) DO UPDATE SET at = excluded.at").run(now);
    const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
    const why: Record<HeldReason, string> = {
      no_label: "no label yet",
      unknown_label: "a label that is not on the list",
      needs_function: "Compensation needs its function: Compensation / program, / management or / fundraising",
      large: `above ${usd(Math.round((this.opts.maxPaymentDollars ?? BANK_MAX_PAYMENT_DOLLARS) * 100))}: enter it by hand`,
    };
    const lines: string[] = [];
    if (waiting.length) {
      lines.push(
        `${waiting.length} payment${waiting.length > 1 ? "s" : ""} from the bank ${waiting.length > 1 ? "are" : "is"} not in the public ledger yet (${usd(waiting.reduce((n, w) => n + w.cents, 0))} in all).`,
        `Until ${waiting.length > 1 ? "they are" : "it is"}, the pool reads that much above the bank.`,
        ``,
        ...waiting.map((w) => `  ${new Date(w.posted_at).toISOString().slice(0, 10)}  ${usd(w.cents).padStart(10)}  ${why[w.reason as HeldReason] ?? w.reason}`),
        ``,
        `Give each one a label in Mercury: set its category, or add a line "ledger: <label>" to its note.`,
        `The labels: https://github.com/aweborn/aweborn.org/blob/main/shared/bank-labels.ts`,
        `The next run picks it up (every 6 hours).`,
      );
    }
    if (silent) {
      if (lines.length) lines.push(``);
      lines.push(
        s.lastRunAt === null
          ? `The bank function has never reported since the start day (${s.start}).`
          : `The bank function has not reported since ${new Date(s.lastRunAt).toISOString().slice(0, 16).replace("T", " ")} UTC.`,
        `Look at its log (aws logs tail /aws/lambda/aweborn-bank-ledger --since 2d). Mercury deletes a token that goes 45 days unused.`,
      );
    }
    if (s.gapDollars !== null) lines.push(``, `Pool ${usd(Math.round(s.poolDollars * 100))}, bank ${usd(Math.round((s.balanceDollars ?? 0) * 100))} when last read.`);
    lines.push(``, `This email is private; it names no payee, because the game's server is never told one. Next reminder in a week if it still holds.`);
    const text = lines.join("\n");
    await this.opts.send({
      to: this.opts.to,
      subject: waiting.length ? `Aweborn ledger: ${waiting.length} bank payment${waiting.length > 1 ? "s" : ""} waiting for a label` : `Aweborn ledger: the bank function is silent`,
      text,
      html: `<pre style="font: 14px/1.5 ui-monospace, monospace">${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre>`,
    });
    return true;
  }

  private put(
    t: { id: string; postedAt: number; cents: number },
    state: TxnRow["state"],
    x: { label?: string; covers?: string; drawn?: number; reason?: HeldReason },
  ): void {
    this.db
      .prepare(
        `INSERT INTO bank_txn (id, posted_at, cents, state, label, covers, drawn_cents, reason, first_seen)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET posted_at = excluded.posted_at, cents = excluded.cents, state = excluded.state,
           label = excluded.label, covers = excluded.covers, drawn_cents = excluded.drawn_cents, reason = excluded.reason`,
      )
      .run(t.id, t.postedAt, t.cents, state, x.label ?? null, x.covers ?? null, x.drawn ?? 0, x.reason ?? null, this.now());
  }

  private getState(key: string): string | null {
    return (this.db.prepare("SELECT value FROM bank_state WHERE key = ?").get(key) as { value: string } | undefined)?.value ?? null;
  }

  private setState(key: string, value: string): void {
    this.db.prepare("INSERT INTO bank_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
  }
}

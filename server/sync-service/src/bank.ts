/**
 * Money out is tied to the bank (Phase 05; Alex, 2026-12-31: "spend needs to
 * be tied … We might need a connection between Mercury and the game").
 *
 * A small scheduled function (infra/cloudformation.yml, `aweborn-bank-ledger`)
 * reads Aweborn's bank account with a read-only token and posts here, for
 * each payment that left it: the bank's id, the day it posted, the amount,
 * the bank's own kind, and its label (as given in the bank, or as found in a
 * private payee table that only the function holds). Nothing else: who was paid, memos and
 * account numbers never leave that function, so this server cannot store or
 * show them.
 *
 * What reaches the public ledger is **one total per label for each month**,
 * entered once the month has ended and dated at its end, never a payment by
 * itself: a single payment's day and amount can point at the person who was
 * paid. shared/bank-labels.ts says what each label means and gives the one
 * fixed note the public sees. The entry's ref is `mercury:<month>:<label>:<function>`
 * and is hidden, like every ref.
 *
 * A month is entered only when every payment in it has a label. What is not
 * labeled yet is held, not guessed: the ledger cannot be edited, so a wrong
 * label could never be taken back. Alex gets a private email while something
 * waits. Until a month is entered, a label can still be changed in the bank.
 *
 * Nothing counted twice:
 *   - Nothing that posted before the start day is ever entered. The start day
 *     (`BANK_LEDGER_START`) cannot be earlier than `BANK_EARLIEST_START`:
 *     everything up to the end of 2026 is entered by hand from the bank's
 *     statements.
 *   - Moves between Aweborn's own accounts, and payments labeled "Not
 *     spending", are seen and draw nothing.
 *   - The ledger already draws creations as they settle and card costs at
 *     fulfilment. A label that covers one of those ("AI compute", "Cards")
 *     draws for a month only what the bank paid beyond what the ledger had
 *     drawn by the end of that month, counted from the start day.
 *   - A payment entered by hand under the ref `mercury:<id>` is left out of
 *     the totals.
 *   - A payment the bank says was reversed before its month was entered is
 *     left out; one reversed afterwards stays in the ledger and is listed in
 *     the private status for a person.
 *
 * What the bank key can do is bounded twice: a payment above
 * `BANK_MAX_PAYMENT_DOLLARS` waits for a person, and so does a month whose
 * total is above `BANK_MAX_MONTH_DOLLARS`, until someone with the admin token
 * confirms that month at exactly that total. The ledger cannot be edited, so
 * many payments just under the first limit must not add up to anything.
 */

import type Database from "better-sqlite3";
import { BANK_LABELS, bankLabelKey, parseBankLabel, type BankLabel } from "../../../shared/bank-labels.js";
import type { ManaFunction } from "../../../shared/crdt-schema.js";
import type { Email } from "./email.js";
import type { ManaLedger } from "./mana.js";

/** The start of every ledger ref this file writes or looks for. */
export const BANK_REF = "mercury:";
/** The tie never enters anything that posted before this day: 2026 is entered by hand (treasurer agent, 2026-12-31). */
export const BANK_EARLIEST_START = "2027-01-01";
/** Kinds the bank itself marks as a move between Aweborn's own accounts. */
const OWN_TRANSFER_KINDS = new Set(["internalTransfer", "treasuryTransfer"]);
/** A payment above this waits for a person, so a leaked key can't empty the pool in one call. */
export const BANK_MAX_PAYMENT_DOLLARS = 5000;
/**
 * A month whose payments add up to more than this is not entered until a person confirms its total
 * (the admin token, `approveMonth`): the limit above is per payment, and 500 payments just under it
 * would otherwise go in at the month's close (review of pull request #54, 2027-01-01).
 */
export const BANK_MAX_MONTH_DOLLARS = 5000;
export const BANK_MAX_BATCH = 500;

const DAY = 86_400_000;
const CHECK_MS = 6 * 3600_000;
const RESEND_MS = 7 * DAY;
/** A payment may wait this long for its label before the email. */
const HELD_GRACE_MS = 2 * DAY;
/** The function runs every 6 hours; this long without it means it is broken (or its token was deleted). */
const SILENT_MS = 2 * DAY;
/** A month is entered this long after it ends, so a payment that posts late still lands in its own month. */
export const CLOSE_GRACE_MS = 3 * DAY;

export type HeldReason = "no_label" | "unknown_label" | "needs_function" | "large";

export interface BankResult {
  started: boolean;
  /** Labeled in this call and waiting for their month to end. */
  ready: number;
  /** Seen and never drawn: own transfers and "Not spending". */
  skipped: number;
  /** Waiting for a label (all of them, not only this call's). */
  held: number;
  /** Already dealt with in an earlier call. */
  known: number;
  beforeStart: number;
  invalid: number;
  /** Months entered in the ledger by this call: how many entries, and their dollars. */
  months: string[];
  entries: number;
  entriesDollars: number;
}

export interface BankStatus {
  start: string | null;
  lastRunAt: number | null;
  /** What the bank holds, as last reported (dollars), and how far the pool is from it. */
  balanceDollars: number | null;
  poolDollars: number;
  gapDollars: number | null;
  /** The last month entered in the ledger, and everything entered so far. */
  lastMonth: string | null;
  entered: { entries: number; dollars: number };
  /** Labeled and waiting for the month to end: what the next entries will be, before what the ledger already drew is taken off. */
  open: { month: string; label: string; fn: ManaFunction; payments: number; dollars: number }[];
  skipped: number;
  held: { id: string; postedOn: string; dollars: number; reason: HeldReason }[];
  /** A finished month above the ceiling, waiting for a person to confirm exactly this total. */
  heldMonth: { month: string; dollars: number; ceilingDollars: number } | null;
  /** Payments the bank reversed after their month was entered: still in the ledger, for a person to put right. */
  reversedAfter: { postedOn: string; dollars: number; month: string | null; label: string | null }[];
}

interface TxnRow {
  id: string;
  posted_at: number;
  cents: number;
  state: "ready" | "booked" | "skipped" | "held";
  label: string | null;
  fn: string | null;
  month: string | null;
  reason: string | null;
  first_seen: number;
}

const monthOf = (ms: number) => new Date(ms).toISOString().slice(0, 7);
/** First millisecond after a month (`2027-01` → 2027-02-01T00:00Z). */
function monthEnd(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return Date.UTC(y, m, 1);
}
const nextMonth = (month: string) => monthOf(monthEnd(month));

/**
 * `2027-01-01` → that day's first millisecond, UTC; a day before `earliest` counts as `earliest`.
 * Anything that is not a day → null (the tie is off).
 */
export function parseStart(v: string | undefined | null, earliest: string = BANK_EARLIEST_START): number | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const ms = Date.parse(`${v}T00:00:00Z`);
  if (!Number.isFinite(ms)) return null;
  return Math.max(ms, Date.parse(`${earliest}T00:00:00Z`));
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
      maxMonthDollars?: number;
    },
  ) {
    this.startMs = parseStart(opts.start);
    db.exec(`
      CREATE TABLE IF NOT EXISTS bank_txn (
        id          TEXT PRIMARY KEY,
        posted_at   INTEGER NOT NULL,
        cents       INTEGER NOT NULL CHECK (cents > 0),
        state       TEXT    NOT NULL CHECK (state IN ('ready','booked','skipped','held')),
        label       TEXT,
        fn          TEXT,
        month       TEXT,
        reason      TEXT,
        first_seen  INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bank_entry (
        ref         TEXT PRIMARY KEY,
        month       TEXT    NOT NULL,
        label       TEXT    NOT NULL,
        fn          TEXT    NOT NULL,
        covers      TEXT,
        paid_cents  INTEGER NOT NULL,
        drawn_cents INTEGER NOT NULL,
        at          INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bank_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS alert_log (key TEXT PRIMARY KEY, at INTEGER NOT NULL);
    `);
  }

  private now(): number {
    return (this.opts.now ?? Date.now)();
  }

  /** The start day in force, or null while the tie is off. */
  get start(): string | null {
    return this.startMs === null ? null : new Date(this.startMs).toISOString().slice(0, 10);
  }

  /**
   * One call from the bank function: payments that left the account, and what the bank holds.
   * `last: true` on the call that ends a run; only then are finished months entered, so a month
   * is never entered while part of it is still on its way.
   */
  ingest(body: unknown): BankResult {
    const out: BankResult = { started: this.startMs !== null, ready: 0, skipped: 0, held: 0, known: 0, beforeStart: 0, invalid: 0, months: [], entries: 0, entriesDollars: 0 };
    if (this.startMs === null) return out;
    const b = (body ?? {}) as { transactions?: unknown; balanceDollars?: unknown; last?: unknown };
    const list = Array.isArray(b.transactions) ? b.transactions.slice(0, BANK_MAX_BATCH) : [];
    const maxCents = Math.round((this.opts.maxPaymentDollars ?? BANK_MAX_PAYMENT_DOLLARS) * 100);
    const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.slice(0, 80) : null);

    for (const raw of list) {
      const r = (raw ?? {}) as Record<string, unknown>;
      const postedAt = typeof r.postedAt === "string" ? Date.parse(r.postedAt) : NaN;
      const cents = typeof r.dollars === "number" && Number.isFinite(r.dollars) ? Math.round(r.dollars * 100) : NaN;
      if (typeof r.id !== "string" || !/^[\w-]{1,80}$/.test(r.id) || !Number.isFinite(postedAt) || !(cents > 0) || postedAt > this.now() + DAY) {
        out.invalid++;
        continue;
      }
      const t = { id: r.id, postedAt, cents };
      if (postedAt < this.startMs) {
        out.beforeStart++;
        continue;
      }
      const prior = this.db.prepare("SELECT state FROM bank_txn WHERE id = ?").get(t.id) as { state: TxnRow["state"] } | undefined;
      if (r.reversed === true) {
        // The bank took it back. Not yet entered: it leaves the totals. Already entered: the ledger
        // cannot be edited, so it is marked for a person (status().reversedAfter).
        if (prior?.state === "booked") this.db.prepare("UPDATE bank_txn SET reason = 'reversed' WHERE id = ?").run(t.id);
        if (prior?.state === "booked" || prior?.state === "skipped") out.known++;
        else {
          this.put(t, "skipped", { label: "reversed" });
          out.skipped++;
        }
        continue;
      }
      if (prior && (prior.state === "booked" || prior.state === "skipped")) {
        out.known++;
        continue;
      }
      if (this.ledger.hasDraw(BANK_REF + t.id)) {
        // entered by hand under its own ref: it is in the ledger already and stays out of the totals
        this.put(t, "booked", { label: "entered by hand" });
        out.known++;
        continue;
      }
      if (OWN_TRANSFER_KINDS.has(typeof r.kind === "string" ? r.kind : "")) {
        this.put(t, "skipped", { label: "own transfer" });
        out.skipped++;
        continue;
      }
      // A line in the note is the most deliberate, so it decides alone. Otherwise the bank's category,
      // and where that is none of our labels, the private payee table's answer (the function sends
      // only the label it found there, never the payee).
      let parsed = parseBankLabel(text(r.tag) ?? text(r.category));
      if (!parsed.ok && !text(r.tag) && text(r.rule)) parsed = parseBankLabel(text(r.rule));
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
      // Until its month is entered, a payment follows the label it carries in the bank now
      this.put(t, "ready", { label: parsed.label.name, fn: parsed.fn });
      if (prior?.state !== "ready") out.ready++;
    }

    if (b.last === true) {
      for (const m of this.closeMonths()) {
        out.months.push(m.month);
        out.entries += m.entries;
        out.entriesDollars = Math.round(out.entriesDollars * 100 + m.cents) / 100;
      }
      this.setState("last_run_at", String(this.now()));
    }
    out.held = (this.db.prepare("SELECT COUNT(*) AS n FROM bank_txn WHERE state = 'held'").get() as { n: number }).n;
    if (typeof b.balanceDollars === "number" && Number.isFinite(b.balanceDollars)) this.setState("balance_cents", String(Math.round(b.balanceDollars * 100)));
    return out;
  }

  /**
   * Enter every month that has ended (plus a few days), oldest first, and stop at the first
   * month that still has a payment without a label: months are entered in order, whole.
   */
  private closeMonths(): { month: string; entries: number; cents: number }[] {
    const done: { month: string; entries: number; cents: number }[] = [];
    const start = this.startMs!;
    for (;;) {
      const lastClosed = this.getState("last_month");
      const oldest = this.db.prepare("SELECT MIN(posted_at) AS at FROM bank_txn WHERE state IN ('ready','held')").get() as { at: number | null };
      if (oldest.at === null) break;
      // A payment that turns up after its month was entered goes into the next month that is still open
      const firstOpen = lastClosed ? nextMonth(lastClosed) : monthOf(start);
      const month = monthOf(oldest.at) > firstOpen ? monthOf(oldest.at) : firstOpen;
      const end = monthEnd(month);
      if (this.now() < end + CLOSE_GRACE_MS) break;
      const waits = this.db.prepare("SELECT 1 FROM bank_txn WHERE state = 'held' AND posted_at < ? LIMIT 1").get(end);
      if (waits) break;
      const groups = this.db
        .prepare("SELECT label, fn, SUM(cents) AS cents FROM bank_txn WHERE state = 'ready' AND posted_at < ? GROUP BY label, fn ORDER BY label, fn")
        .all(end) as { label: string; fn: ManaFunction; cents: number }[];
      // The ceiling is on what the bank paid in the month, before anything is taken off
      const total = groups.reduce((n, g) => n + g.cents, 0);
      const held = `${month}:${total}`;
      if (total > this.maxMonthCents() && this.getState("month_ok") !== held) {
        this.setState("month_held", held);
        break;
      }
      this.setState("month_held", "");
      const at = end - 1; // the month's last millisecond
      let entries = 0;
      let cents = 0;
      this.db.transaction(() => {
        for (const g of groups) {
          const label = BANK_LABELS.find((l) => l.name === g.label) as BankLabel;
          const ref = `${BANK_REF}${month}:${bankLabelKey(label)}:${g.fn}`;
          let draw = g.cents;
          if (label.covers) {
            const sums = this.db
              .prepare("SELECT COALESCE(SUM(paid_cents), 0) AS paid, COALESCE(SUM(drawn_cents), 0) AS drawn FROM bank_entry WHERE covers = ?")
              .get(label.covers) as { paid: number; drawn: number };
            const ledgerOwn = this.ledger.drawnSince(label.covers, start, BANK_REF, end); // mana = cents
            draw = Math.max(0, Math.min(g.cents, Math.round(sums.paid + g.cents - ledgerOwn - sums.drawn)));
          }
          if (draw > 0) {
            this.ledger.recordDraw({ purpose: label.purpose, fn: g.fn, nature: label.nature, dollars: draw / 100, periodDays: label.periodDays, ref, note: label.note, at });
            entries++;
            cents += draw;
          }
          this.db
            .prepare("INSERT INTO bank_entry (ref, month, label, fn, covers, paid_cents, drawn_cents, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
            .run(ref, month, label.name, g.fn, label.covers ?? null, g.cents, draw, this.now());
        }
        this.db.prepare("UPDATE bank_txn SET state = 'booked', month = ? WHERE state = 'ready' AND posted_at < ?").run(month, end);
        this.setState("last_month", month);
      })();
      done.push({ month, entries, cents });
    }
    return done;
  }

  private maxMonthCents(): number {
    return Math.round((this.opts.maxMonthDollars ?? BANK_MAX_MONTH_DOLLARS) * 100);
  }

  private heldMonth(): { month: string; cents: number } | null {
    const m = /^(\d{4}-\d{2}):(\d+)$/.exec(this.getState("month_held") ?? "");
    return m ? { month: m[1], cents: Number(m[2]) } : null;
  }

  /**
   * A person (admin token) confirms a month that is above the ceiling, at exactly the total the
   * status shows. The next run enters it. If a payment joins the month first, the total changes
   * and the confirmation no longer fits: it is asked for again.
   */
  approveMonth(month: unknown, dollars: unknown): boolean {
    const h = this.heldMonth();
    if (!h || typeof month !== "string" || typeof dollars !== "number" || month !== h.month || Math.round(dollars * 100) !== h.cents) return false;
    this.setState("month_ok", `${h.month}:${h.cents}`);
    return true;
  }

  /** For Alex (admin token): where the tie stands, and what waits. No payees: this server never has them. */
  status(): BankStatus {
    const lastRun = this.getState("last_run_at");
    const balance = this.getState("balance_cents");
    const poolDollars = Math.round(this.ledger.state().pool) / 100;
    const balanceDollars = balance === null ? null : Number(balance) / 100;
    const entered = this.db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(drawn_cents), 0) AS c FROM bank_entry WHERE drawn_cents > 0").get() as { n: number; c: number };
    const skipped = this.db.prepare("SELECT COUNT(*) AS n FROM bank_txn WHERE state = 'skipped'").get() as { n: number };
    const held = this.db.prepare("SELECT * FROM bank_txn WHERE state = 'held' ORDER BY posted_at").all() as TxnRow[];
    const reversed = this.db.prepare("SELECT * FROM bank_txn WHERE state = 'booked' AND reason = 'reversed' ORDER BY posted_at").all() as TxnRow[];
    const hm = this.heldMonth();
    const open = this.db
      .prepare("SELECT substr(datetime(posted_at / 1000, 'unixepoch'), 1, 7) AS month, label, fn, COUNT(*) AS payments, SUM(cents) AS cents FROM bank_txn WHERE state = 'ready' GROUP BY 1, label, fn ORDER BY 1, label, fn")
      .all() as { month: string; label: string; fn: ManaFunction; payments: number; cents: number }[];
    return {
      start: this.start,
      lastRunAt: lastRun === null ? null : Number(lastRun),
      balanceDollars,
      poolDollars,
      gapDollars: balanceDollars === null ? null : Math.round((poolDollars - balanceDollars) * 100) / 100,
      lastMonth: this.getState("last_month"),
      entered: { entries: entered.n, dollars: entered.c / 100 },
      open: open.map((o) => ({ month: o.month, label: o.label, fn: o.fn, payments: o.payments, dollars: o.cents / 100 })),
      skipped: skipped.n,
      held: held.map((h) => ({ id: h.id, postedOn: new Date(h.posted_at).toISOString().slice(0, 10), dollars: h.cents / 100, reason: h.reason as HeldReason })),
      heldMonth: hm ? { month: hm.month, dollars: hm.cents / 100, ceilingDollars: this.maxMonthCents() / 100 } : null,
      reversedAfter: reversed.map((x) => ({ postedOn: new Date(x.posted_at).toISOString().slice(0, 10), dollars: x.cents / 100, month: x.month, label: x.label })),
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
    const waiting = this.db.prepare("SELECT * FROM bank_txn WHERE state = 'held' AND first_seen <= ? ORDER BY posted_at").all(now - HELD_GRACE_MS) as TxnRow[];
    // Silence only counts once the start day is behind us: before it there is nothing to post
    const silent = now >= this.startMs + SILENT_MS && (s.lastRunAt === null || now - s.lastRunAt > SILENT_MS);
    const big = s.heldMonth;
    if (!waiting.length && !silent && !big) return false;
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
      const many = waiting.length > 1;
      lines.push(
        `${waiting.length} payment${many ? "s" : ""} from the bank ${many ? "have" : "has"} no usable label (${usd(waiting.reduce((n, w) => n + w.cents, 0))} in all).`,
        `A month is entered in the public ledger only when every payment in it has a label, so ${many ? "these hold" : "this holds"} ${many ? "their" : "its"} month back.`,
        ``,
        ...waiting.map((w) => `  ${new Date(w.posted_at).toISOString().slice(0, 10)}  ${usd(w.cents).padStart(10)}  ${why[w.reason as HeldReason] ?? w.reason}`),
        ``,
        `Give each one a label in Mercury: set its category, or add a line "ledger: <label>" to its note.`,
        `The labels: https://github.com/aweborn/aweborn.org/blob/main/shared/bank-labels.ts`,
        `The next run picks it up (every 6 hours).`,
      );
    }
    if (big) {
      if (lines.length) lines.push(``);
      lines.push(
        `${big.month}: the bank's payments add up to ${usd(Math.round(big.dollars * 100))}, above the ${usd(Math.round(big.ceilingDollars * 100))} a month may reach without a person.`,
        `Nothing of that month is entered until you confirm the total. Compare it with the bank first; the steps are in HANDOFF.md ("Money out is tied to the bank").`,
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
    const body = lines.join("\n");
    await this.opts.send({
      to: this.opts.to,
      subject: waiting.length
        ? `Aweborn ledger: ${waiting.length} bank payment${waiting.length > 1 ? "s" : ""} waiting for a label`
        : big
          ? `Aweborn ledger: ${big.month} is above the monthly ceiling and waits for you`
          : `Aweborn ledger: the bank function is silent`,
      text: body,
      html: `<pre style="font: 14px/1.5 ui-monospace, monospace">${body.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre>`,
    });
    return true;
  }

  private put(t: { id: string; postedAt: number; cents: number }, state: TxnRow["state"], x: { label?: string; fn?: string; reason?: HeldReason }): void {
    this.db
      .prepare(
        `INSERT INTO bank_txn (id, posted_at, cents, state, label, fn, reason, first_seen)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET posted_at = excluded.posted_at, cents = excluded.cents, state = excluded.state,
           label = excluded.label, fn = excluded.fn, reason = excluded.reason`,
      )
      .run(t.id, t.postedAt, t.cents, state, x.label ?? null, x.fn ?? null, x.reason ?? null, this.now());
  }

  private getState(key: string): string | null {
    return (this.db.prepare("SELECT value FROM bank_state WHERE key = ?").get(key) as { value: string } | undefined)?.value ?? null;
  }

  private setState(key: string, value: string): void {
    this.db.prepare("INSERT INTO bank_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
  }
}

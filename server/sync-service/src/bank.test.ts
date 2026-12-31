/**
 * Money out is tied to the bank (bank.ts): each labeled payment is drawn once,
 * what has no label waits, and nothing the ledger drew by itself is drawn again.
 * Run: npm test (in-memory SQLite).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { ManaLedger } from "./mana.js";
import { BankTie, parseStart } from "./bank.js";
import type { Email } from "./email.js";

const DAY = 86_400_000;
// In the past, so that what these tests settle "now" counts as after the start
const START = "2026-06-01";
const T0 = Date.parse(`${START}T00:00:00Z`);
const day = (n: number) => new Date(T0 + n * DAY + 12 * 3600_000).toISOString();

function fresh(opts: { start?: string | undefined; founding?: number; max?: number } = {}) {
  const db = new Database(":memory:");
  const mana = new ManaLedger(db);
  mana.recordInflow({ source: "founding", netDollars: opts.founding ?? 1000, ref: "founding", at: T0 - 30 * DAY });
  const sent: Email[] = [];
  const clock = { now: T0 + 20 * DAY };
  const bank = new BankTie(db, mana, {
    start: "start" in opts ? opts.start : START,
    send: async (m) => void sent.push(m),
    to: "alex@example.org",
    now: () => clock.now,
    maxPaymentDollars: opts.max,
  });
  return { db, mana, bank, sent, clock };
}
const pay = (id: string, dollars: number, label: string | null, extra: Record<string, unknown> = {}) => ({
  id, postedAt: day(3), dollars, kind: "debitCardTransaction", category: label, tag: null, ...extra,
});

test("the start day: a real date or nothing", () => {
  assert.equal(parseStart(START), T0);
  for (const bad of [undefined, null, "", "soon", "2027-1-1", "2027-01-01T00:00:00Z", "2027-13-45"]) assert.equal(parseStart(bad), null, String(bad));
});

test("until a start day is set, nothing is entered and nothing is kept", () => {
  const { bank, mana, db } = fresh({ start: undefined });
  const before = mana.state().pool;
  const r = bank.ingest({ transactions: [pay("t1", 20, "Servers")], balanceDollars: 500 });
  assert.equal(r.started, false);
  assert.equal(r.booked, 0);
  assert.equal(mana.state().pool, before);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM bank_txn").get() as { n: number }).n, 0);
  assert.equal(bank.start, null);
  assert.equal(bank.status().balanceDollars, null);
});

test("a labeled payment becomes one draw with its label's categories, dated the day it posted", () => {
  const { bank, mana } = fresh();
  const r = bank.ingest({ transactions: [pay("t1", 42.5, "Servers")] });
  assert.deepEqual({ booked: r.booked, dollars: r.bookedDollars, held: r.held }, { booked: 1, dollars: 42.5, held: 0 });
  const e = mana.entries(1)[0];
  assert.equal(e.kind, "draw");
  assert.equal(e.amount, 4250);
  assert.equal(e.purpose, "servers");
  assert.equal(e.fn, "program");
  assert.equal(e.nature, "it");
  assert.equal(e.periodDays, 30);
  assert.equal(e.ref, "mercury:t1");
  assert.equal(e.at, Date.parse(day(3)));
  assert.equal(mana.state().pool, 100_000 - 4250);
});

test("posting the same payment again draws nothing more", () => {
  const { bank, mana } = fresh();
  bank.ingest({ transactions: [pay("t1", 42.5, "Servers")] });
  const pool = mana.state().pool;
  const again = bank.ingest({ transactions: [pay("t1", 42.5, "Servers"), pay("t1", 99, "Legal")] });
  assert.equal(again.booked, 0);
  assert.equal(again.known, 2);
  assert.equal(mana.state().pool, pool);
});

test("the public ledger shows a label and an amount, and nothing that could name a payee", () => {
  const { bank, mana } = fresh();
  bank.ingest({ transactions: [{ ...pay("t1", 12, "Accounting"), counterpartyName: "Jane Roe CPA", note: "invoice 7 for Jane", bankDescription: "ACH JANE ROE" }] });
  const pub = mana.publicEntries(1)[0];
  assert.equal(pub.note, "accounting fees");
  assert.equal(pub.nature, "accounting");
  assert.ok(!("ref" in pub));
  const all = JSON.stringify(mana.entries(5)) + JSON.stringify(bank.status());
  assert.ok(!/jane|roe|invoice/i.test(all), "nothing but id, day, amount and label is kept");
});

test("a line in the note wins over the category", () => {
  const { bank, mana } = fresh();
  bank.ingest({ transactions: [pay("t1", 10, "Software", { tag: "legal" })] });
  assert.equal(mana.entries(1)[0].nature, "legal");
});

test("no label, an unknown label, and compensation without a function wait; labeled later, they are drawn", () => {
  const { bank, mana } = fresh();
  const pool = mana.state().pool;
  const r = bank.ingest({ transactions: [pay("a", 10, null), pay("b", 20, "Groceries"), pay("c", 300, "Compensation")] });
  assert.equal(r.booked, 0);
  assert.equal(r.held, 3);
  assert.equal(mana.state().pool, pool, "nothing is guessed");
  assert.deepEqual(bank.status().held.map((h) => [h.id, h.reason, h.dollars]), [["a", "no_label", 10], ["b", "unknown_label", 20], ["c", "needs_function", 300]]);

  const r2 = bank.ingest({ transactions: [pay("a", 10, "Fees"), pay("b", 20, null), pay("c", 300, "Compensation / program")] });
  assert.equal(r2.booked, 2);
  assert.equal(r2.held, 1);
  assert.equal(mana.state().pool, pool - 1000 - 30_000);
  const comp = mana.entries(5).find((e) => e.ref === "mercury:c")!;
  assert.equal(comp.purpose, "compensation");
  assert.equal(comp.note, "compensation, all people combined");
});

test("a move between Aweborn's own accounts, and 'Not spending', are seen and draw nothing", () => {
  const { bank, mana } = fresh();
  const pool = mana.state().pool;
  const r = bank.ingest({ transactions: [pay("x", 500, null, { kind: "internalTransfer" }), pay("y", 500, "Servers", { kind: "treasuryTransfer" }), pay("z", 9, "Not spending")] });
  assert.equal(r.skipped, 3);
  assert.equal(r.held, 0);
  assert.equal(mana.state().pool, pool);
  assert.equal(bank.ingest({ transactions: [pay("z", 9, "Servers")] }).known, 1, "once seen, a later label changes nothing");
});

test("payments before the start day are left to the entries made by hand", () => {
  const { bank, mana } = fresh();
  const pool = mana.state().pool;
  const r = bank.ingest({ transactions: [{ ...pay("old", 80, "Servers"), postedAt: "2026-05-31T23:59:59Z" }, { ...pay("new", 5, "Servers"), postedAt: "2026-06-01T00:00:00Z" }] });
  assert.equal(r.beforeStart, 1);
  assert.equal(r.booked, 1);
  assert.equal(mana.state().pool, pool - 500);
});

test("a payment already entered by hand under its ref is not entered again", () => {
  const { bank, mana } = fresh();
  mana.recordDraw({ purpose: "other", fn: "management", dollars: 7000, nature: "legal", ref: "mercury:big" });
  const pool = mana.state().pool;
  const r = bank.ingest({ transactions: [pay("big", 7000, "Legal")] });
  assert.equal(r.booked, 0);
  assert.equal(r.known, 1);
  assert.equal(mana.state().pool, pool);
});

test("a payment split by hand in two (pay that belongs to two functions) is not entered again either", () => {
  const { bank, mana } = fresh();
  mana.recordDraw({ purpose: "compensation", fn: "program", dollars: 200, ref: "mercury:pay:1" });
  mana.recordDraw({ purpose: "compensation", fn: "management", dollars: 100, ref: "mercury:pay:2" });
  mana.recordDraw({ purpose: "other", fn: "management", dollars: 1, ref: "mercury:payroll-fee" }); // another payment's ref
  const pool = mana.state().pool;
  const r = bank.ingest({ transactions: [pay("pay", 300, "Compensation"), pay("payroll", 5, "Fees")] });
  assert.equal(r.known, 1);
  assert.equal(r.held, 0);
  assert.equal(r.bookedDollars, 5, "a ref that merely begins the same is another payment");
  assert.equal(mana.state().pool, pool - 500);
});

test("a payment above the limit waits for a person", () => {
  const { bank, mana } = fresh({ founding: 20_000 });
  const pool = mana.state().pool;
  const r = bank.ingest({ transactions: [pay("big", 5000.01, "Legal"), pay("ok", 5000, "Legal")] });
  assert.equal(r.booked, 1);
  assert.deepEqual(bank.status().held.map((h) => [h.id, h.reason]), [["big", "large"]]);
  assert.equal(mana.state().pool, pool - 500_000);
});

test("malformed payments are refused one by one", () => {
  const { bank } = fresh();
  const r = bank.ingest({
    transactions: [
      null, "x", { id: "bad id!", postedAt: day(1), dollars: 1 }, { id: "n", postedAt: "never", dollars: 1 },
      { id: "z", postedAt: day(1), dollars: 0 }, { id: "m", postedAt: day(1), dollars: -5 }, { id: "f", postedAt: day(400), dollars: 5 },
      pay("good", 1, "Fees"),
    ],
  });
  assert.equal(r.invalid, 7);
  assert.equal(r.booked, 1);
  assert.equal(bank.ingest({}).invalid, 0);
  assert.equal(bank.ingest(null).booked, 0);
});

test("AI compute billed after the creations it paid for: only the rest is drawn", () => {
  const { bank, mana } = fresh();
  // players made things worth $30 since the start; the ledger drew them as they settled
  for (const [ref, m] of [["c1", 1000], ["c2", 2000]] as const) {
    assert.ok(mana.reserve(ref, m, "p1").ok);
    mana.settle(ref, m);
  }
  const pool = mana.state().pool;
  const r = bank.ingest({ transactions: [pay("bill1", 50, "AI compute")] });
  assert.equal(r.bookedDollars, 20, "$50 paid, $30 already drawn by creations");
  assert.equal(mana.state().pool, pool - 2000);
  const e = mana.entries(1)[0];
  assert.equal(e.purpose, "servers");
  assert.equal(e.note, "AI providers, beyond what creations already drew");
  // since the start: $50 left the bank for compute, and the pool is down $50 for it
  assert.equal(100_000 - mana.state().pool, 5000);
});

test("AI compute bought ahead: drawn when paid, and the next payment draws only what creations have not", () => {
  const { bank, mana } = fresh();
  bank.ingest({ transactions: [pay("topup1", 50, "AI compute")] });
  assert.equal(mana.state().pool, 100_000 - 5000, "level with the bank when the payment is made");
  assert.ok(mana.reserve("c1", 5000, "p1").ok);
  mana.settle("c1", 5000); // the credit is used up; the pool runs $50 under the bank until the next payment
  const r = bank.ingest({ transactions: [{ ...pay("topup2", 50, "AI compute"), postedAt: day(9) }] });
  assert.equal(r.booked, 0, "the second $50 was already drawn, creation by creation");
  assert.equal(r.skipped, 1);
  assert.equal(100_000 - mana.state().pool, 10_000, "$100 left the bank, the pool is down $100");
  // a payment for more than creations drew: the difference is other use of the providers
  assert.ok(mana.reserve("c2", 1000, "p1").ok);
  mana.settle("c2", 1000);
  const r3 = bank.ingest({ transactions: [{ ...pay("topup3", 40, "AI compute"), postedAt: day(12) }] });
  assert.equal(r3.bookedDollars, 30);
  assert.equal(100_000 - mana.state().pool, 14_000);
});

test("creations before the start day do not count against a payment after it", () => {
  const { bank, mana, clock } = fresh({ start: "2030-01-01" });
  clock.now = Date.parse("2030-01-20T00:00:00Z");
  assert.ok(mana.reserve("old", 3000, "p1").ok);
  mana.settle("old", 3000); // settles today, years before that start: the months entered by hand cover it
  const r = bank.ingest({ transactions: [{ ...pay("b", 50, "AI compute"), postedAt: "2030-01-05T12:00:00Z" }] });
  assert.equal(r.bookedDollars, 50);
});

test("card costs drawn at fulfilment are not drawn again when the printer is paid", () => {
  const { bank, mana } = fresh();
  mana.recordDraw({ purpose: "cards", fn: "program", dollars: 6, ref: "card-printing:o1" });
  mana.recordDraw({ purpose: "servers", fn: "program", dollars: 99, ref: "hand-1" }); // another purpose: not counted
  const pool = mana.state().pool;
  const r = bank.ingest({ transactions: [pay("printer", 10, "Cards")] });
  assert.equal(r.bookedDollars, 4);
  assert.equal(mana.state().pool, pool - 400);
  // the tie's own card draw is not mistaken for a fulfilment draw next time
  const r2 = bank.ingest({ transactions: [{ ...pay("printer2", 3, "Cards"), postedAt: day(8) }] });
  assert.equal(r2.bookedDollars, 3);
});

test("a bill larger than what is outside the creative share shrinks it in the open", () => {
  const { bank, mana } = fresh({ founding: 100 }); // pool 10,000, creative 5,000
  const r = bank.ingest({ transactions: [pay("rent", 70, "Servers")] });
  assert.equal(r.booked, 1);
  const s = mana.state();
  assert.equal(s.pool, 3000);
  assert.equal(s.creative, 3000);
  assert.equal(s.shortfall, 2000);
});

test("status: what the bank holds against the pool", () => {
  const { bank, clock } = fresh();
  assert.equal(bank.status().gapDollars, null);
  bank.ingest({ transactions: [pay("t1", 100, "Servers"), pay("t2", 40, null)], balanceDollars: 860 });
  const s = bank.status();
  assert.equal(s.start, START);
  assert.equal(s.lastRunAt, clock.now);
  assert.equal(s.poolDollars, 900);
  assert.equal(s.balanceDollars, 860);
  assert.equal(s.gapDollars, 40, "the pool reads above the bank by the payment that waits");
  assert.deepEqual(s.booked, { count: 1, dollars: 100 });
  assert.deepEqual(s.held, [{ id: "t2", postedOn: day(3).slice(0, 10), dollars: 40, reason: "no_label" }]);
});

test("the private email: after two days of waiting, weekly at most, with no payee in it", async () => {
  const { bank, sent, clock } = fresh();
  bank.ingest({ transactions: [pay("t2", 40, null), pay("t3", 300, "Compensation")], balanceDollars: 660 });
  assert.equal(await bank.check(), false, "a payment gets two days to be labeled");
  clock.now += 2 * DAY + 1;
  bank.ingest({ transactions: [] });
  assert.equal(await bank.check(), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "alex@example.org");
  assert.match(sent[0].subject, /2 bank payments waiting for a label/);
  assert.match(sent[0].text, /\$340\.00 in all/);
  assert.match(sent[0].text, /2026-06-04\s+\$40\.00\s+no label yet/);
  assert.match(sent[0].text, /Compensation \/ program/);
  assert.equal(await bank.check(), false, "not again within the week");
  clock.now += 7 * DAY + 1;
  bank.ingest({ transactions: [pay("t2", 40, "Fees"), pay("t3", 300, "Compensation / management")] });
  assert.equal(await bank.check(), false, "nothing waits any more");
});

test("the private email also says when the bank function has gone silent", async () => {
  const { bank, sent, clock } = fresh();
  assert.equal(await bank.check(), true, "started 20 days ago and never heard from");
  assert.match(sent[0].subject, /bank function is silent/);
  assert.match(sent[0].text, /never reported/);
  clock.now += 8 * DAY;
  bank.ingest({ transactions: [] });
  assert.equal(await bank.check(), false);
  clock.now += 2 * DAY + 1;
  assert.equal(await bank.check(), true);
  assert.match(sent[1].text, /has not reported since/);

  const early = fresh();
  early.clock.now = T0 - DAY; // the start day is still ahead: silence is expected
  assert.equal(await early.bank.check(), false);
});

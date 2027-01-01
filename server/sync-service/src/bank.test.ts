/**
 * Money out is tied to the bank (bank.ts): one total per label for each month, entered once
 * the month has ended; what has no label holds its month back; nothing the ledger drew by
 * itself is drawn again; nothing from the bank but an amount reaches the public.
 * Run: npm test (in-memory SQLite).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { ManaLedger } from "./mana.js";
import { BANK_EARLIEST_START, BankTie, parseStart } from "./bank.js";
import type { Email } from "./email.js";

const DAY = 86_400_000;
const START = "2027-01-01";
const T0 = Date.parse("2027-01-01T00:00:00Z");
/** Noon on day n of 2027 (0 = January 1). */
const day = (n: number) => new Date(T0 + n * DAY + 12 * 3600_000).toISOString();
const FEB = 31, MAR = 59;
/** Four days into a month: the month before it can be entered. */
const closes = (firstDay: number) => T0 + (firstDay + 4) * DAY;

function fresh(opts: { start?: string | undefined; founding?: number; max?: number; maxMonth?: number } = {}) {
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
    maxMonthDollars: opts.maxMonth,
  });
  /** One whole run of the bank function. */
  const run = (transactions: unknown[], extra: Record<string, unknown> = {}) => bank.ingest({ transactions, last: true, ...extra });
  const settle = (ref: string, mana_: number, at: number) => {
    assert.ok(mana.reserve(ref, mana_, "p1", at).ok);
    mana.settle(ref, mana_, undefined, at);
  };
  return { db, mana, bank, sent, clock, run, settle };
}
const pay = (id: string, dollars: number, label: string | null, extra: Record<string, unknown> = {}) => ({
  id, postedAt: day(3), dollars, kind: "debitCardTransaction", category: label, tag: null, ...extra,
});
const bankDraws = (mana: ManaLedger) => mana.entries(100).filter((e) => e.kind === "draw" && e.ref?.startsWith("mercury:")).reverse();

test("the start day: a real date or nothing, and never before 2027", () => {
  assert.equal(parseStart(START), T0);
  assert.equal(parseStart("2027-03-01"), Date.parse("2027-03-01T00:00:00Z"));
  for (const bad of [undefined, null, "", "soon", "2027-1-1", "2027-01-01T00:00:00Z", "2027-13-45"]) assert.equal(parseStart(bad), null, String(bad));
  assert.equal(BANK_EARLIEST_START, "2027-01-01");
  assert.equal(parseStart("2026-10-16"), T0, "2026 is entered by hand: an earlier day counts as the first day of 2027");
  const { bank, run, mana, clock } = fresh({ start: "2026-06-01" });
  assert.equal(bank.start, "2027-01-01");
  const r = run([{ ...pay("old", 80, "Servers"), postedAt: "2026-12-31T23:59:59Z" }, { ...pay("new", 5, "Servers"), postedAt: "2027-01-01T00:00:00Z" }]);
  assert.equal(r.beforeStart, 1);
  assert.equal(r.ready, 1);
  clock.now = closes(FEB);
  run([]);
  assert.equal(mana.state().pool, 100_000 - 500, "what posted in 2026 is never entered by the tie");
});

test("until a start day is set, nothing is entered and nothing is kept", () => {
  const { bank, mana, db, run, clock } = fresh({ start: undefined });
  clock.now = closes(MAR);
  const r = run([pay("t1", 20, "Servers")], { balanceDollars: 500 });
  assert.equal(r.started, false);
  assert.equal(r.ready + r.entries, 0);
  assert.equal(mana.state().pool, 100_000);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM bank_txn").get() as { n: number }).n, 0);
  assert.equal(bank.start, null);
  assert.equal(bank.status().balanceDollars, null);
});

test("payments are never entered one by one: each label gets one total for the month, dated at its end", () => {
  const { mana, run, clock, bank } = fresh();
  const r = run([pay("s1", 42.5, "Servers"), { ...pay("s2", 7.5, "Servers"), postedAt: day(17) }, { ...pay("l1", 120, "Legal"), postedAt: day(9) }]);
  assert.equal(r.ready, 3);
  assert.equal(r.entries, 0);
  assert.equal(mana.state().pool, 100_000, "nothing while the month is running");
  assert.deepEqual(bank.status().open, [
    { month: "2027-01", label: "Legal", fn: "management", payments: 1, dollars: 120 },
    { month: "2027-01", label: "Servers", fn: "program", payments: 2, dollars: 50 },
  ]);

  clock.now = T0 + (FEB + 2) * DAY; // February 3: the month has ended, the few days of grace have not
  assert.equal(run([]).entries, 0);
  clock.now = closes(FEB);
  const closed = run([]);
  assert.deepEqual(closed.months, ["2027-01"]);
  assert.equal(closed.entries, 2);
  assert.equal(closed.entriesDollars, 170);

  const draws = bankDraws(mana);
  assert.deepEqual(draws.map((d) => [d.ref, d.amount, d.purpose, d.fn, d.nature, d.periodDays, d.note]), [
    ["mercury:2027-01:legal:management", 12_000, "other", "management", "legal", 0, "legal fees"],
    ["mercury:2027-01:servers:program", 5000, "servers", "program", "it", 30, "servers and hosting"],
  ]);
  const monthsLastMs = Date.parse("2027-02-01T00:00:00Z") - 1;
  assert.ok(draws.every((d) => d.at === monthsLastMs), "dated the last moment of the month, not the day a payment was made");
  assert.equal(mana.state().pool, 100_000 - 17_000);
  assert.equal(bank.status().lastMonth, "2027-01");
  assert.deepEqual(bank.status().open, []);
});

test("posting the same payments again enters nothing more, before or after the month is entered", () => {
  const { mana, run, clock } = fresh();
  const all = [pay("s1", 42.5, "Servers"), pay("l1", 120, "Legal")];
  run(all);
  assert.equal(run(all).ready, 0);
  clock.now = closes(FEB);
  assert.equal(run(all).entries, 2);
  const pool = mana.state().pool;
  const again = run([...all, pay("s1", 999, "Research")]);
  assert.equal(again.known, 3);
  assert.equal(again.entries, 0);
  assert.equal(mana.state().pool, pool);
});

test("a month is entered only at the end of a whole run, never on part of one", () => {
  const { mana, bank, clock } = fresh();
  clock.now = closes(FEB);
  // a run in two calls: the second brings a payment of the same month that has no label
  const first = bank.ingest({ transactions: [pay("s1", 40, "Servers")], last: false });
  assert.equal(first.entries, 0);
  const second = bank.ingest({ transactions: [pay("x", 9, null)], last: true });
  assert.equal(second.entries, 0);
  assert.equal(second.held, 1);
  assert.equal(mana.state().pool, 100_000, "half a month is not entered");
});

test("nothing from the bank but an amount reaches the public ledger or the flow", () => {
  const { mana, run, clock, bank, db } = fresh();
  const id = "0f9a1c9e-7c2b-4f1e-9d3a-5b6c7d8e9f00";
  run([{ ...pay(id, 12, "Accounting"), counterpartyName: "Jane Roe CPA", note: "invoice 7 for Jane", bankDescription: "ACH JANE ROE 4321", rule: null }]);
  clock.now = closes(FEB);
  run([]);
  const pub = mana.publicEntries(10);
  const drew = pub.find((e) => e.kind === "draw")!;
  assert.equal(drew.note, "accounting fees");
  assert.equal(drew.amount, 1200);
  assert.ok(!("ref" in drew));
  const flow = mana.flow(Date.parse("2027-02-01T00:00:00Z") + 3600_000);
  assert.deepEqual(flow.lines.map((l) => [l.fn, l.purpose, l.nature, l.amount]), [["management", "other", "accounting", 1200]]);
  const everywhere = JSON.stringify(pub) + JSON.stringify(flow) + JSON.stringify(mana.state());
  assert.ok(!/jane|roe|invoice|4321|mercury|0f9a1c9e/i.test(everywhere), "no payee, memo, description, bank id or ref in /mana, /mana/ledger or /mana/flow");
  const kept = JSON.stringify(mana.entries(10)) + JSON.stringify(bank.status()) + JSON.stringify(db.prepare("SELECT * FROM bank_txn").all()) + JSON.stringify(db.prepare("SELECT * FROM bank_entry").all());
  assert.ok(!/jane|roe|invoice|4321/i.test(kept), "and the server keeps nothing but id, day, amount and label");
});

test("a line in the note decides alone; otherwise the category, then the private payee table's answer", () => {
  const { mana, run, clock, bank } = fresh();
  run([
    pay("a", 10, "Software", { tag: "legal" }),
    pay("b", 20, "Groceries", { rule: "Servers" }), // the bank's own category is none of ours: the table answers
    pay("c", 30, null, { rule: "Insurance" }),
    pay("d", 40, "Office", { rule: "Travel" }), // a label given in the bank wins over the table
    pay("e", 50, null, { tag: "leagl", rule: "Legal" }), // a deliberate line with a slip waits; it is not guessed around
  ]);
  assert.deepEqual(bank.status().held.map((h) => [h.id, h.reason]), [["e", "unknown_label"]]);
  run([pay("e", 50, null, { tag: "legal" })]);
  clock.now = closes(FEB);
  run([]);
  assert.deepEqual(bankDraws(mana).map((d) => [d.nature, d.amount]), [["insurance", 3000], ["legal", 6000], ["office", 4000], ["it", 2000]]);
});

test("a payment without a usable label holds its whole month back; labeled later, the month is entered", () => {
  const { mana, run, clock, bank } = fresh();
  const r = run([pay("a", 10, null), pay("b", 20, "Groceries"), pay("c", 300, "Compensation"), pay("s", 40, "Servers")]);
  assert.equal(r.ready, 1);
  assert.equal(r.held, 3);
  assert.deepEqual(bank.status().held.map((h) => [h.id, h.reason, h.dollars]), [["a", "no_label", 10], ["b", "unknown_label", 20], ["c", "needs_function", 300]]);
  clock.now = closes(FEB);
  assert.equal(run([]).entries, 0);
  assert.equal(mana.state().pool, 100_000, "nothing is guessed, and a month is not entered in part");

  const r2 = run([pay("a", 10, "Fees"), pay("b", 20, "Not spending"), pay("c", 300, "Compensation / program")]);
  assert.deepEqual(r2.months, ["2027-01"]);
  assert.equal(r2.entries, 3);
  assert.equal(mana.state().pool, 100_000 - 1000 - 30_000 - 4000);
  const comp = bankDraws(mana).find((d) => d.purpose === "compensation")!;
  assert.equal(comp.ref, "mercury:2027-01:compensation:program");
  assert.equal(comp.note, "compensation, all people combined");
});

test("pay is one line a month however many people are paid, and one per Form 990 column", () => {
  const { mana, run, clock } = fresh({ founding: 50_000 });
  run([
    pay("p1", 2100, "Compensation / program"), { ...pay("p2", 1850.25, "Compensation / program"), postedAt: day(14) },
    { ...pay("p3", 900, "Compensation / management"), postedAt: day(14) },
  ]);
  clock.now = closes(FEB);
  run([]);
  assert.deepEqual(bankDraws(mana).map((d) => [d.fn, d.amount]), [["management", 90_000], ["program", 395_025]]);
  assert.ok(mana.publicEntries(20).every((e) => ![210_000, 185_025].includes(e.amount)), "no single person's pay is an entry");
});

test("until its month is entered a label can still be changed in the bank; afterwards it cannot", () => {
  const { mana, run, clock } = fresh();
  run([pay("a", 10, "Software")]);
  run([pay("a", 10, "Legal")]);
  clock.now = closes(FEB);
  run([]);
  assert.deepEqual(bankDraws(mana).map((d) => d.nature), ["legal"]);
  assert.equal(run([pay("a", 10, "Travel")]).known, 1);
  assert.equal(bankDraws(mana).length, 1);
});

test("a move between Aweborn's own accounts, and 'Not spending', are seen and draw nothing", () => {
  const { mana, run, clock } = fresh();
  const r = run([pay("x", 500, null, { kind: "internalTransfer" }), pay("y", 500, "Servers", { kind: "treasuryTransfer" }), pay("z", 9, "Not spending")]);
  assert.equal(r.skipped, 3);
  assert.equal(r.held, 0);
  clock.now = closes(FEB);
  assert.equal(run([]).entries, 0);
  assert.equal(mana.state().pool, 100_000);
  assert.equal(run([pay("z", 9, "Servers")]).known, 1, "once seen, a later label changes nothing");
});

test("Aweborn's own test gift goes out under its own label and cancels the gift it made", () => {
  const { mana, run, clock } = fresh();
  mana.recordInflow({ source: "gift", netDollars: 4.55, ref: "pi_test", at: T0 + 5 * DAY });
  run([{ ...pay("own", 5, "Test gift"), postedAt: day(5) }]);
  clock.now = closes(FEB);
  run([]);
  const d = bankDraws(mana)[0];
  assert.deepEqual([d.fn, d.purpose, d.amount], ["fundraising", "other", 500]);
  assert.match(d.note!, /test gifts/);
  assert.equal(mana.state().pool, 100_000 + 455 - 500, "what is left is the processor's fee");
});

test("months are entered in order; an empty month is passed over; a payment that turns up late joins the next open month", () => {
  const { mana, run, clock, bank } = fresh();
  run([pay("jan", 10, "Servers")]);
  clock.now = T0 + (MAR + 20) * DAY; // March 21
  const r = run([{ ...pay("mar", 30, "Servers"), postedAt: day(MAR + 2) }]);
  assert.deepEqual(r.months, ["2027-01"], "January is entered; February had nothing; March is still running");
  // the bank shows a January payment only now, after January was entered: it goes into February, the next month not yet entered
  assert.deepEqual(run([{ ...pay("late", 4, "Servers"), postedAt: day(20) }]).months, ["2027-02"]);
  clock.now = T0 + (MAR + 31 + 4) * DAY; // April 5
  const r2 = run([]);
  assert.deepEqual(r2.months, ["2027-03"]);
  assert.deepEqual(bankDraws(mana).map((d) => [d.ref, d.amount]), [
    ["mercury:2027-01:servers:program", 1000], ["mercury:2027-02:servers:program", 400], ["mercury:2027-03:servers:program", 3000],
  ]);
  assert.equal(bank.status().lastMonth, "2027-03");
});

test("a payment already entered by hand under its ref stays out of the totals, also when split in two", () => {
  const { mana, run, clock } = fresh({ founding: 20_000 });
  mana.recordDraw({ purpose: "other", fn: "management", dollars: 7000, nature: "legal", ref: "mercury:big" });
  mana.recordDraw({ purpose: "compensation", fn: "program", dollars: 200, ref: "mercury:pay:1" });
  mana.recordDraw({ purpose: "compensation", fn: "management", dollars: 100, ref: "mercury:pay:2" });
  const pool = mana.state().pool;
  const r = run([pay("big", 7000, "Legal"), pay("pay", 300, "Compensation"), pay("payroll", 5, "Fees")]);
  assert.equal(r.known, 2);
  assert.equal(r.held, 0);
  assert.equal(r.ready, 1, "a ref that merely begins the same is another payment");
  clock.now = closes(FEB);
  run([]);
  assert.equal(mana.state().pool, pool - 500);
});

test("a payment above the limit waits for a person, and holds its month until it is entered by hand", () => {
  const { mana, run, clock, bank } = fresh({ founding: 20_000 });
  run([pay("big", 5000.01, "Legal"), pay("ok", 5000, "Legal")]);
  assert.deepEqual(bank.status().held.map((h) => [h.id, h.reason]), [["big", "large"]]);
  clock.now = closes(FEB);
  assert.equal(run([]).entries, 0);
  mana.recordDraw({ purpose: "other", fn: "management", dollars: 5000.01, nature: "legal", ref: "mercury:big" });
  const r = run([pay("big", 5000.01, "Legal")]);
  assert.equal(r.entries, 1);
  assert.equal(mana.state().pool, 2_000_000 - 500_001 - 500_000);
});

test("malformed payments are refused one by one", () => {
  const { run, bank } = fresh();
  const r = run([
    null, "x", { id: "bad id!", postedAt: day(1), dollars: 1 }, { id: "n", postedAt: "never", dollars: 1 },
    { id: "z", postedAt: day(1), dollars: 0 }, { id: "m", postedAt: day(1), dollars: -5 }, { id: "f", postedAt: day(400), dollars: 5 },
    pay("good", 1, "Fees"),
  ]);
  assert.equal(r.invalid, 7);
  assert.equal(r.ready, 1);
  assert.equal(bank.ingest({}).invalid, 0);
  assert.equal(bank.ingest(null).ready, 0);
});

test("AI compute: the month's entry is what the bank paid less the creations the ledger drew that month", () => {
  const { mana, run, clock, settle } = fresh();
  settle("c1", 1000, T0 + 2 * DAY);
  settle("c2", 2000, T0 + 12 * DAY);
  settle("feb", 700, T0 + (FEB + 1) * DAY); // February's creations are not January's
  run([pay("bill1", 50, "AI compute")]);
  clock.now = closes(FEB);
  const r = run([]);
  assert.equal(r.entriesDollars, 20, "$50 paid, $30 already drawn by January's creations");
  const d = bankDraws(mana)[0];
  assert.deepEqual([d.purpose, d.fn, d.note], ["servers", "program", "AI providers, beyond what creations already drew"]);
  // since the start: $50 left the bank for compute; through January the pool is down $50 for it
  assert.equal(100_000 - mana.state().pool, 5000 + 700);
});

test("AI compute bought ahead: entered when paid, and later months draw only what creations have not", () => {
  const { mana, run, clock, settle } = fresh();
  run([pay("topup1", 50, "AI compute")]);
  clock.now = closes(FEB);
  assert.equal(run([]).entriesDollars, 50, "January: bought, nothing used yet");
  settle("c1", 5000, T0 + (FEB + 5) * DAY); // February: the credit is used up
  clock.now = closes(MAR);
  const feb = run([{ ...pay("topup2", 50, "AI compute"), postedAt: day(FEB + 20) }]);
  assert.deepEqual(feb.months, ["2027-02"]);
  assert.equal(feb.entries, 0, "the second $50 was already drawn, creation by creation");
  assert.equal(100_000 - mana.state().pool, 10_000, "$100 left the bank, the pool is down $100");
  // March: the providers are paid more than creations drew; the difference is other use of them
  settle("c2", 1000, T0 + (MAR + 3) * DAY);
  clock.now = closes(MAR + 31);
  assert.equal(run([{ ...pay("topup3", 40, "AI compute"), postedAt: day(MAR + 10) }]).entriesDollars, 30);
  assert.equal(100_000 - mana.state().pool, 14_000);
});

test("creations before the start day do not count against a payment after it", () => {
  const { run, clock, settle } = fresh();
  settle("old", 3000, T0 - 5 * DAY); // 2026: covered by the entries made by hand
  run([pay("b", 50, "AI compute")]);
  clock.now = closes(FEB);
  assert.equal(run([]).entriesDollars, 50);
});

test("card costs drawn at fulfilment are not drawn again when the printer is paid", () => {
  const { mana, run, clock } = fresh();
  mana.recordDraw({ purpose: "cards", fn: "program", dollars: 6, ref: "card-printing:o1", at: T0 + 4 * DAY });
  mana.recordDraw({ purpose: "servers", fn: "program", dollars: 99, ref: "hand-1", at: T0 + 4 * DAY }); // another purpose: not counted
  const pool = mana.state().pool;
  run([pay("printer", 10, "Cards")]);
  clock.now = closes(FEB);
  assert.equal(run([]).entriesDollars, 4);
  assert.equal(mana.state().pool, pool - 400);
  // the tie's own card entry is not mistaken for a fulfilment draw the month after
  clock.now = closes(MAR);
  assert.equal(run([{ ...pay("printer2", 3, "Cards"), postedAt: day(FEB + 8) }]).entriesDollars, 3);
});

test("a month's bills larger than what is outside the creative share shrink it in the open", () => {
  const { mana, run, clock } = fresh({ founding: 100 }); // pool 10,000, creative 5,000
  run([pay("rent", 70, "Servers")]);
  clock.now = closes(FEB);
  run([]);
  const s = mana.state();
  assert.deepEqual([s.pool, s.creative, s.shortfall], [3000, 3000, 2000]);
});

test("status: what the bank holds against the pool, what is entered, what is waiting", () => {
  const { bank, clock, run } = fresh();
  assert.equal(bank.status().gapDollars, null);
  run([{ ...pay("t1", 100, "Servers"), postedAt: day(2) }], { balanceDollars: 900 });
  clock.now = closes(FEB);
  run([{ ...pay("t2", 40, null), postedAt: day(FEB + 2) }, { ...pay("t3", 15, "Fees"), postedAt: day(FEB + 2) }], { balanceDollars: 845 });
  const s = bank.status();
  assert.equal(s.start, START);
  assert.equal(s.lastRunAt, clock.now);
  assert.equal(s.lastMonth, "2027-01");
  assert.deepEqual(s.entered, { entries: 1, dollars: 100 });
  assert.equal(s.poolDollars, 900);
  assert.equal(s.balanceDollars, 845);
  assert.equal(s.gapDollars, 55, "the pool reads above the bank by February's payments so far");
  assert.deepEqual(s.open, [{ month: "2027-02", label: "Fees", fn: "management", payments: 1, dollars: 15 }]);
  assert.deepEqual(s.held, [{ id: "t2", postedOn: day(FEB + 2).slice(0, 10), dollars: 40, reason: "no_label" }]);
});

test("the private email: after two days of waiting, weekly at most, with no payee in it", async () => {
  const { bank, sent, clock, run } = fresh();
  run([pay("t2", 40, null), pay("t3", 300, "Compensation")], { balanceDollars: 660 });
  assert.equal(await bank.check(), false, "a payment gets two days to be labeled");
  clock.now += 2 * DAY + 1;
  run([]);
  assert.equal(await bank.check(), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "alex@example.org");
  assert.match(sent[0].subject, /2 bank payments waiting for a label/);
  assert.match(sent[0].text, /\$340\.00 in all/);
  assert.match(sent[0].text, /2027-01-04\s+\$40\.00\s+no label yet/);
  assert.match(sent[0].text, /Compensation \/ program/);
  assert.match(sent[0].text, /only when every payment in it has a label/);
  assert.equal(await bank.check(), false, "not again within the week");
  clock.now += 7 * DAY + 1;
  run([pay("t2", 40, "Fees"), pay("t3", 300, "Compensation / management")]);
  assert.equal(await bank.check(), false, "nothing waits any more");
});

test("the private email also says when the bank function has gone silent", async () => {
  const { bank, sent, clock, run } = fresh();
  assert.equal(await bank.check(), true, "started 20 days ago and never heard from");
  assert.match(sent[0].subject, /bank function is silent/);
  assert.match(sent[0].text, /never reported/);
  clock.now += 8 * DAY;
  run([]);
  assert.equal(await bank.check(), false);
  clock.now += 2 * DAY + 1;
  assert.equal(await bank.check(), true);
  assert.match(sent[1].text, /has not reported since/);

  const early = fresh();
  early.clock.now = T0 - DAY; // the start day is still ahead: silence is expected
  assert.equal(await early.bank.check(), false);
});

test("many payments under the per-payment limit do not add up: a month above the ceiling waits for a person, at exactly its total", async () => {
  const { bank, mana, run, clock, sent } = fresh({ founding: 100_000 });
  const many = Array.from({ length: 12 }, (_, i) => pay(`m${i}`, 4_999, "Servers"));
  run(many);
  clock.now = closes(FEB);
  const r = run([]);
  assert.deepEqual([r.months, r.entries], [[], 0]);
  assert.equal(bankDraws(mana).length, 0, "nothing of the month is entered");
  assert.deepEqual(bank.status().heldMonth, { month: "2027-01", dollars: 59_988, ceilingDollars: 5_000 });
  assert.equal(await bank.check(), true);
  assert.match(sent[0].subject, /above the monthly ceiling/);
  assert.match(sent[0].text, /\$59988\.00/);

  assert.equal(bank.approveMonth("2027-01", 59_000), false, "not the total");
  assert.equal(bank.approveMonth("2027-02", 59_988), false, "not the month");
  assert.equal(bank.approveMonth("2027-01", "59988"), false);
  assert.equal(run([]).entries, 0);

  assert.equal(bank.approveMonth("2027-01", 59_988), true);
  // a payment that joins the month after the confirmation changes the total: asked again
  assert.equal(run([pay("late", 10, "Servers")]).entries, 0);
  assert.equal(bank.status().heldMonth?.dollars, 59_998);
  assert.equal(bank.approveMonth("2027-01", 59_998), true);
  const done = run([]);
  assert.deepEqual([done.months, done.entries, done.entriesDollars], [["2027-01"], 1, 59_998]);
  assert.equal(bank.status().heldMonth, null);
});

test("a month at or under the ceiling is entered without anyone; the ceiling counts what the bank paid, before anything is taken off", () => {
  const a = fresh({ founding: 100_000 });
  a.run([pay("a", 3_000, "Servers"), pay("b", 2_000, "Legal")]);
  a.clock.now = closes(FEB);
  assert.equal(a.run([]).entries, 2);

  const b = fresh({ founding: 100_000, maxMonth: 100 });
  b.settle("c1", 9_000, T0 + 2 * DAY); // creations already drew $90 of the $120 the providers were paid
  b.run([pay("ai", 120, "AI compute")]);
  b.clock.now = closes(FEB);
  assert.equal(b.run([]).entries, 0);
  assert.equal(b.bank.status().heldMonth?.dollars, 120);
});

test("a payment the bank reversed before its month was entered leaves the totals; one reversed afterwards is listed for a person", () => {
  const { bank, mana, run, clock } = fresh();
  run([pay("a", 40, "Servers"), pay("b", 15, "Servers")]);
  const r = run([pay("a", 40, "Servers"), { ...pay("b", 15, "Servers"), reversed: true }]);
  assert.equal(r.skipped, 1);
  clock.now = closes(FEB);
  run([]);
  assert.deepEqual(bankDraws(mana).map((d) => d.amount), [4_000]);
  assert.deepEqual(bank.status().reversedAfter, []);

  assert.equal(run([{ ...pay("a", 40, "Servers"), reversed: true }]).known, 1);
  assert.deepEqual(bankDraws(mana).map((d) => d.amount), [4_000], "the ledger is not edited");
  assert.deepEqual(bank.status().reversedAfter, [{ postedOn: "2027-01-04", dollars: 40, month: "2027-01", label: "Servers" }]);
});

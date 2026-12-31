/**
 * The labels a bank payment can carry (bank-labels.ts).
 * Run: node --import ./server/sync-service/node_modules/tsx/dist/esm/index.mjs --test shared/bank-labels.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { BANK_LABELS, NOT_SPENDING, bankLabelKey, parseBankLabel } from "./bank-labels.js";
import { isNature } from "./sky.js";

test("a label is read without regard to case, spacing or the 'ledger:' prefix", () => {
  for (const raw of ["Servers", "servers", "  SERVERS ", "ledger: servers", "Ledger:Servers"]) {
    const p = parseBankLabel(raw);
    assert.ok(p.ok && !p.skip, raw);
    assert.equal(p.label.name, "Servers");
    assert.equal(p.fn, "program");
  }
  for (const raw of ["ai   compute", "AIcompute", "ledger:aicompute"]) {
    const two = parseBankLabel(raw);
    assert.ok(two.ok && !two.skip, raw);
    assert.equal(two.label.covers, "creations");
    assert.equal(bankLabelKey(two.label), "ai-compute");
  }
});

test("a function after a slash replaces the usual one", () => {
  const p = parseBankLabel("Software / program");
  assert.ok(p.ok && !p.skip);
  assert.equal(p.fn, "program");
  assert.deepEqual(parseBankLabel("Software / nonsense"), { ok: false, reason: "unknown_label" });
  assert.deepEqual(parseBankLabel("Software / program / x"), { ok: false, reason: "unknown_label" });
});

test("compensation has no usual function: a person says which", () => {
  assert.deepEqual(parseBankLabel("Compensation"), { ok: false, reason: "needs_function" });
  const p = parseBankLabel("compensation/management");
  assert.ok(p.ok && !p.skip);
  assert.equal(p.fn, "management");
  assert.equal(p.label.purpose, "compensation");
});

test("nothing, an empty string and a made-up label are not labels", () => {
  assert.deepEqual(parseBankLabel(null), { ok: false, reason: "no_label" });
  assert.deepEqual(parseBankLabel(undefined), { ok: false, reason: "no_label" });
  assert.deepEqual(parseBankLabel("  "), { ok: false, reason: "no_label" });
  assert.deepEqual(parseBankLabel("ledger:"), { ok: false, reason: "no_label" });
  assert.deepEqual(parseBankLabel("Software subscriptions"), { ok: false, reason: "unknown_label" });
});

test("'Not spending' is seen and draws nothing", () => {
  assert.deepEqual(parseBankLabel(NOT_SPENDING), { ok: true, skip: true });
  assert.deepEqual(parseBankLabel("ledger: not spending"), { ok: true, skip: true });
  assert.deepEqual(parseBankLabel("notspending"), { ok: true, skip: true });
});

test("every label is a real ledger category, and none can book a creation or a refund", () => {
  const names = new Set<string>();
  for (const l of BANK_LABELS) {
    assert.ok(isNature(l.nature), l.name);
    assert.ok(!["creations", "refunds"].includes(l.purpose), l.name);
    assert.ok(l.periodDays >= 0 && l.periodDays <= 366, l.name);
    assert.ok(!names.has(l.name.toLowerCase()), `${l.name} is listed twice`);
    names.add(l.name.toLowerCase());
    assert.ok(!l.name.includes("/"), l.name);
    assert.match(bankLabelKey(l), /^[a-z-]+$/, "a key that can sit in a ledger ref");
    assert.ok(!/\d/.test(l.note), "the public note is fixed words, never a figure or an id");
  }
});

test("software sits with the servers, as the entries made by hand for 2026 show it, with its own note", () => {
  const p = parseBankLabel("Software");
  assert.ok(p.ok && !p.skip);
  assert.deepEqual([p.label.purpose, p.fn, p.label.note], ["servers", "management", "software and tools"]);
});

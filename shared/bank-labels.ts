/**
 * The labels a bank payment can carry (Phase 05, "Money out is tied to the bank"; Alex, 2026-12-31).
 *
 * Every dollar that leaves Aweborn's bank account becomes a labeled draw in the
 * public ledger. The label is given where the money is: as the payment's
 * category in the bank, or as a line `ledger: <label>` in its note. This file
 * is the whole list, and what each label means in the ledger (purpose,
 * Form 990 function and nature). It is public on purpose: the labels are what
 * the public sees. Who was paid is never part of a label and never leaves the bank.
 *
 * A label may name its function after a slash, `Compensation / program`.
 * Compensation has no default: pay is allocated across the functions by time
 * spent (Phase 05, "Pay, the standard way"), so a person says which.
 */

import type { ManaFunction, ManaPurpose } from "./crdt-schema.js";
import type { Nature } from "./sky.js";

export interface BankLabel {
  /** As written in the bank (matched without regard to case or spacing). */
  name: string;
  purpose: Exclude<ManaPurpose, "creations" | "refunds">;
  /** The usual function; null = the label must name one. */
  fn: ManaFunction | null;
  nature: Nature;
  /** Days the draw is released over as shooting stars (a monthly bill: 30). */
  periodDays: number;
  /**
   * The ledger already draws this kind of spending by itself as it happens
   * (creations as they settle, card costs at fulfilment). A payment with this
   * label draws only what the ledger has not drawn already.
   */
  covers?: "creations" | "cards";
  /** The public note on the draw. Never a payee. */
  note: string;
}

export const BANK_LABELS: readonly BankLabel[] = [
  { name: "Servers", purpose: "servers", fn: "program", nature: "it", periodDays: 30, note: "servers and hosting" },
  { name: "AI compute", purpose: "servers", fn: "program", nature: "it", periodDays: 0, covers: "creations", note: "AI providers, beyond what creations already drew" },
  { name: "Software", purpose: "other", fn: "management", nature: "it", periodDays: 30, note: "software and tools" },
  { name: "Compensation", purpose: "compensation", fn: null, nature: "compensation", periodDays: 30, note: "compensation, all people combined" },
  { name: "Research", purpose: "research", fn: "program", nature: "other_fees", periodDays: 0, note: "research" },
  { name: "Cards", purpose: "cards", fn: "program", nature: "other", periodDays: 0, covers: "cards", note: "card printing and postage, beyond what orders already drew" },
  { name: "Legal", purpose: "other", fn: "management", nature: "legal", periodDays: 0, note: "legal fees" },
  { name: "Accounting", purpose: "other", fn: "management", nature: "accounting", periodDays: 0, note: "accounting fees" },
  { name: "Insurance", purpose: "other", fn: "management", nature: "insurance", periodDays: 0, note: "insurance" },
  { name: "Advertising", purpose: "other", fn: "fundraising", nature: "advertising", periodDays: 0, note: "advertising and promotion" },
  { name: "Fundraising", purpose: "other", fn: "fundraising", nature: "fundraising_fees", periodDays: 0, note: "fundraising fees" },
  { name: "Office", purpose: "other", fn: "management", nature: "office", periodDays: 0, note: "office expenses" },
  { name: "Travel", purpose: "other", fn: "management", nature: "travel", periodDays: 0, note: "travel" },
  { name: "Events", purpose: "other", fn: "program", nature: "conferences", periodDays: 0, note: "events and meetings" },
  { name: "Fees", purpose: "other", fn: "management", nature: "other", periodDays: 0, note: "bank and filing fees" },
  { name: "Other", purpose: "other", fn: "management", nature: "other", periodDays: 0, note: "other expenses" },
];

/**
 * Money that left an account without being spent: a move between Aweborn's
 * own accounts, or a debit that repays something the ledger already drew
 * (a refunded gift). Seen, and nothing is drawn.
 */
export const NOT_SPENDING = "Not spending";

const FUNCTIONS: readonly ManaFunction[] = ["program", "management", "fundraising"];
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const BY_NAME = new Map(BANK_LABELS.map((l) => [norm(l.name), l]));

export type ParsedBankLabel =
  | { ok: true; skip: false; label: BankLabel; fn: ManaFunction }
  | { ok: true; skip: true }
  | { ok: false; reason: "no_label" | "unknown_label" | "needs_function" };

/** Read a label as written in the bank: `Servers`, `ledger: servers`, `Compensation / program`. */
export function parseBankLabel(raw: string | null | undefined): ParsedBankLabel {
  if (typeof raw !== "string") return { ok: false, reason: "no_label" };
  const text = norm(raw).replace(/^ledger\s*:\s*/, "");
  if (!text) return { ok: false, reason: "no_label" };
  const parts = text.split("/").map((p) => p.trim());
  if (parts.length > 2) return { ok: false, reason: "unknown_label" };
  if (parts.length === 1 && parts[0] === norm(NOT_SPENDING)) return { ok: true, skip: true };
  const label = BY_NAME.get(parts[0]);
  if (!label) return { ok: false, reason: "unknown_label" };
  if (parts.length === 2 && !FUNCTIONS.includes(parts[1] as ManaFunction)) return { ok: false, reason: "unknown_label" };
  const fn = (parts[1] as ManaFunction | undefined) ?? label.fn;
  if (!fn) return { ok: false, reason: "needs_function" };
  return { ok: true, skip: false, label, fn };
}

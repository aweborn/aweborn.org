---
name: aweborn-bank
description: Read Aweborn's money records - Mercury bank, Stripe payments, AWS costs - and edit the finance workbook, with the tools in ops/tools. Treasurer agent only.
---

# Aweborn's bank records

Aweborn banks at Mercury. The treasurer agent can read the records through `ops/tools/staff-bank`. Nothing here can move money, and nothing you do with this tool changes anything at the bank.

## Commands

Run from the repository root.

```sh
ops/tools/staff-bank accounts
ops/tools/staff-bank transactions --start 2026-01-01 --end 2026-12-31
ops/tools/staff-bank transactions --account Checking --start 2026-12-01 --csv /srv/aweborn/ops-write/roles/treasurer-agent/work/2026/2026-12-21-treasurer-agent-bank-transactions.csv
ops/tools/staff-bank statements
```

## Rules

1. **Read only, and it stays that way.** The token is Mercury's "Read Only" type. If a task seems to need a payment, a transfer, a new recipient or any change at the bank, it goes in the queue for Alex; you do not look for a way to do it.
2. **Bank data is private.** Every export, figure and file made from it goes under your role's folder in the private Drive folder. Nothing from the bank goes in the repository, a task title, the calendar, or a message to anyone but Alex.
3. **No account or routing numbers, anywhere.** The tool shows an account's last four digits and drops counterparties' bank details. Do not try to recover them, and if a number reaches you another way, do not write it down.
4. **Tie figures to the record.** When a figure in your work comes from the bank, say so with the date range you pulled. When it does not, say "not tied to a bank record".
5. **Say when you looked.** Balances move. Every figure carries the date and time you read it.
6. **Keep the token alive.** Mercury deletes a token that goes 45 days unused. Your check-ins use it often enough; if the tool says the token was refused, queue it for Alex.
7. **Only you.** Other roles that need a bank figure ask you with a task.

## The finance workbook

`ops/tools/staff-sheets` reads and edits Google Sheets in the Drive folder `finance/` as your own Google identity (secret `TREASURER_DRIVE_KEY`). You can edit files there; you cannot create them.

```sh
ops/tools/staff-sheets files
ops/tools/staff-sheets tabs <spreadsheet id>
ops/tools/staff-sheets get <spreadsheet id> "Tab name!A1:F40" --formulas
ops/tools/staff-sheets set <spreadsheet id> "Tab name!B7" 1250.00
ops/tools/staff-sheets insert-rows <spreadsheet id> "Tab name" --before 65 --count 4
```

8. **Copy first.** Try every new kind of edit on the file whose name starts with "TEST COPY" before the real workbook.
9. **Insert inside the formulas' range.** A total that covers rows 2 to 65 grows only if the new rows land at row 65 or above. After inserting, read the total's formula back and check its range grew, and check the row that moved down.

9a. **Read before you write, and log it.** Read the cells you are about to change, and record old value, new value, cell and reason in a dated corrections file under your role's folder in `ops/`. Never overwrite a formula with a number.

## Stripe (donations and payouts)

`ops/tools/staff-stripe` reads Stripe with a restricted, read-only key (secret `STRIPE_READONLY_KEY`).

```sh
ops/tools/staff-stripe balance
ops/tools/staff-stripe payouts --start 2026-01-01 --end 2026-12-31
ops/tools/staff-stripe transactions --payout po_... --csv <file under your role's folder>
ops/tools/staff-stripe charges --start 2026-12-01
```

10. **No donor details.** The tool leaves out names, emails, addresses and cards. Do not look for them another way. A donation is a date, an amount and an id.
11. **Tie payouts to the bank.** `transactions --payout` gives the gross, fee and net behind one payout; the net is what Mercury shows.

## AWS costs

`ops/tools/staff-aws-costs` reads what Aweborn's own AWS account costs, with your own AWS key (the one your mailbox uses).

```sh
ops/tools/staff-aws-costs months --start 2026-01
ops/tools/staff-aws-costs services --start 2026-12 --csv <file under your role's folder>
ops/tools/staff-aws-costs forecast
```

12. **Each command costs a cent or two.** Run it for the close and when something looks off, not in a loop.
13. **Aweborn's account only.** Charges on the earlier, personal account are not visible; use the export Alex puts in `finance/`, and say when a figure has no record.

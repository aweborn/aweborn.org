---
name: aweborn-bank
description: Read Aweborn's bank records at Mercury (balances, transactions, statements) with ops/tools/staff-bank. Read only. Treasurer agent only.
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

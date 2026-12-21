# 2026-12-21: the treasurer agent's access

What the treasurer agent was given today, and what is still open. Private figures are in the Drive folder, not here.

## In place

| Access | How | State |
| --- | --- | --- |
| Bank (Mercury), read only | `ops/tools/staff-bank`, secret `MERCURY_READONLY_TOKEN` | Tested by the agent (AWE-12): accounts, transactions, statements |
| Finance workbook, edit | `ops/tools/staff-sheets`, service account `aweborn-treasurer` (Editor on `finance/` only), secret `TREASURER_DRIVE_KEY` | Read and write tested on the test copy. `insert-rows` written, not yet run against Google |
| Stripe, read only | `ops/tools/staff-stripe`, secret `STRIPE_READONLY_KEY` (restricted key) | Tool written; not yet run against Stripe |
| AWS costs, read only, Aweborn's account | `ops/tools/staff-aws-costs`, the agent's own AWS key; `costs-read` in `infra/cloudformation-staff.yml` | Tool written; needs `infra/deploy-staff.sh` and `infra/set-staff-key.sh treasurer-agent`; not yet run against AWS |
| Earlier personal AWS account | One CSV of 2026 costs by service and month in `finance/` | Whole account, not split into Aweborn's share |

Rules for all of it: `ops/company/skills/aweborn-bank/SKILL.md`. How to reissue each secret: `ops/server/README.md`.

## Open

- The agent's first real runs of `insert-rows`, `staff-stripe` and `staff-aws-costs`.
- Editor on `finance/` covers the real workbook and the bank exports; "test copy first" is a rule, not a lock.
- The agent cannot create files in `finance/`; new files go under `ops/`.
- Alex's answers on AWE-8 (which Stripe payouts were tests, the usfund.org card attempts) and which part of the earlier AWS account's costs was Aweborn's.
- Still "to set" in the role: monthly budget and run schedule.
- Agents share one Linux user on the server, so another agent could read these secrets (see `docs/operations/paperclip-audit.md`).

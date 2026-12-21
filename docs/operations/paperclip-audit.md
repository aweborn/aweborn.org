# Paperclip: what we depend on, and how we stay able to leave

**Status (2026-12-20): first pass.** Read from the source at commit `154a9029` (2026-12-18) and from the running install, version `2026.1214.0`. Not a line-by-line security review. Parent: [Operations roadmap](./README.md). Runbook: [ops/server/README.md](../../ops/server/README.md).

## Why (Alex, 2026-12-20)

> *"We should do an audit of paperclips code and dependencies and see if we can fork it or something to make it our own. I am wary of tying a lot of our data to an app."*

## Short answer

- **We can fork it.** The license is MIT.
- **We should not, yet.** It is very large and changes daily. A fork is a second product to maintain, which is the opposite of why the agents exist.
- **What protects us instead:** nothing that matters lives only in Paperclip. Roles and rules are in this repository, the agents' output is in Drive, and Paperclip's whole database is copied to Drive every night in a standard format.

## What it is

| | |
| --- | --- |
| License | MIT, © 2025 Paperclip AI |
| Shape | One repository of 51 packages (pnpm workspace): a Node.js server, a React dashboard, a command-line tool, one adapter per coding agent, plugins |
| Size | About 19,500 files |
| Dependencies | 126 direct runtime packages across the workspace; about 1,300 once everything they pull in is counted |
| Known vulnerabilities | `pnpm audit --prod` on 2026-12-20: 0 critical, 0 high, 3 moderate, 2 low |
| Database | PostgreSQL, embedded: it runs its own copy inside the data folder |
| Sign-in | Its own accounts, stored locally (the `better-auth` library). No outside account provider |
| Pace | Dated releases; the commit we read was two days old |

The server pulls in far more than we use: SDKs for five model providers, chat connectors (Slack, Discord, Teams, Telegram, iMessage), AWS and 1Password clients, image tools, SSH. Each one is code that runs with our data whether we use the feature or not. That breadth is the main cost of the dependency.

## Where our things live

| What | Where | In Paperclip only? |
| --- | --- | --- |
| Role definitions, rules, schedules, starter tasks | This repository, [ops/company/](../../ops/company/README.md) | No |
| Each agent's live instructions | A file copy in Paperclip's data folder, made at import | Drifts from the repo if edited in the dashboard |
| Agent settings, routines, budgets | Paperclip's database | Yes, until exported or copied back here |
| Tasks, comments, approvals, run logs, costs | Paperclip's database | Yes |
| Secrets (the model token) | Paperclip's database, encrypted with a key file beside it | Yes, on purpose |
| Digests, queue items, minutes, the shared record | Drive, `aweborn/ops` | No |

Everything in Paperclip sits in one folder on the server: `/home/aweborn/.paperclip/instances/default/` (database, backups, instruction files, the secrets key).

## What leaves the server

| Destination | What | State |
| --- | --- | --- |
| `telemetry.paperclip.ing` | Usage events. Its README says no task content, prompts, paths or secrets | **Off** since 2026-12-20 (`PAPERCLIP_TELEMETRY_DISABLED=1`, `DO_NOT_TRACK=1`) |
| `registry.npmjs.org`, `pages.paperclip.ing` | Checks for a newer version and announcements | On. Reads only |
| `api.github.com` | Importing a company from GitHub; GitHub features | Only when used |
| Anthropic | The agents' model calls, through Claude Code | The point of the system |
| Sentry, OpenTelemetry | Error and trace reporting | Off unless configured; not configured |

## Risks found, in order

1. **The agents run as the same Linux user as Paperclip itself.** With "Skip permissions" on, an agent can run any command as `aweborn`. That user can read the secrets key, the Drive tokens and the database, and can run `paperclipai auth bootstrap-ceo --force`, which prints a link that creates a new administrator. So an agent that went wrong could make itself the board. The rules forbid it; nothing technical prevents it. **Fix:** run the agents as a second Linux user that cannot read Paperclip's folder or the rclone config. Not done; needs a design, because the agents also need the Drive mounts.
2. **Dashboard edits drift from the repository.** Model, engine and routine changes made in the dashboard on 2026-12-20 were copied back here by hand. **Rule:** change roles here first, then re-import; when something is changed in the dashboard, write it back the same day.
3. **A board sign-in for the command-line tool is deliberately not set up on the server.** It would let any process running as `aweborn`, the agents included, act as the board. This is why the nightly copy is the database backup and not `paperclipai company export`.
4. **Updates.** Nothing updates Paperclip by itself; the installed version stays until someone runs `paperclipai update`. That is the pin. The cost is that security fixes also wait for someone. **Rule:** review the changelog and update on purpose, about monthly, after the nightly backup has run.
5. **Spend.** On the subscription token, runs count as $0 against Paperclip's budgets, so the budgets do not stop a runaway agent. The subscription's own limits are the only brake.

## Staying able to leave

- **Nightly:** the newest database backup (`paperclip-YYYYMMDD-HHMMSS.sql.gz`, a plain PostgreSQL dump) is copied to Drive at `aweborn/ops/backups/paperclip/`; copies older than 30 days are trashed. Paperclip also keeps its own hourly backups for 7 days on the server.
- **By hand, from the dashboard:** Settings → Export writes the company back out in the same Agent Companies format this repository uses. It leaves out secrets, cost history and attachments.
- **If Paperclip disappeared tomorrow:** the roles, rules and schedules are here; the record is in Drive; the task history is in the nightly dump and can be loaded into any PostgreSQL. What would need rebuilding is the scheduler and the dashboard, around the same files.

## Fork or not

| Option | What it costs | When it makes sense |
| --- | --- | --- |
| Use upstream, pinned, with the exits above | An hour a month to review and update | Now |
| Fork and track upstream | Merging a fast-moving codebase indefinitely | If we need a change upstream will not take |
| Fork and strip to what we use | A real engineering project; we own every bug | If the breadth of dependencies becomes unacceptable |
| Replace with something small of our own | The scheduler, task list, budgets and dashboard, rebuilt | If the pilot shows we use a tenth of it |

## Not looked at yet

- The 3 moderate and 2 low advisories, one by one, and whether the affected code is reachable in our setup.
- The secrets encryption and the sign-in code, read closely.
- What the built-in `paperclip`, `complain` and `suggestion-box` skills tell an agent to do, and whether any of them sends anything out.
- Claude Code's own telemetry on the server, which is separate from Paperclip's.

## History

| Date | Change |
| --- | --- |
| 2026-12-20 | First pass written; telemetry turned off; nightly backup to Drive set up |

# 2026-12-20: the agents go live

**What Alex asked for:** finish the Paperclip setup with reasonable defaults, wire up all five agents, get the first-run check to start, put the Chief of Staff on its schedule, and give the agents the right Google Drive access.

## Done

- **Company imported** into Paperclip from `ops/company/`: 5 agents, 1 skill, starter tasks, 6 routines. $10 monthly budgets, Eastern check-in times.
- **Ubuntu locked away from Windows** on the server (no drive mount, no interop).
- **Model connection:** Alex saved a subscription token as the secret `CLAUDE_CODE_OAUTH_TOKEN`. All five agents have it, use the "Claude CLI" engine and pass the connection test.
- **Chief of Staff live:** check-in routine and digest routine on. The other four agents stay paused until Alex picks one.
- **First-run check (AWE-4) passed.** The first digest and the first queue item are in Drive under `ops/`, written by the Chief of Staff. The task ends with a question for Alex: which role next.
- **Drive:** reading through a service account of the agents' own (Viewer on `aweborn`), writing under `ops/` through Alex's account limited to files the agents created. Two paths on the server: `/srv/aweborn/drive` and `/srv/aweborn/ops-write`.

- **Models:** every role on Fable 5.2.
- **Owning the data:** Paperclip telemetry off, nightly database copy to Drive, first-pass [audit](../operations/paperclip-audit.md).

- **Mail:** a mailbox per role on Aweborn's own AWS, with a sender allowlist. Written, [not deployed](../operations/staff-mail.md). The directors' addresses are in Drive at `ops/facts/directors.md`.

## Found

- Imported tasks arrive as `backlog`. An agent only starts a task in `todo`, and moving it there wakes the agent.
- Paperclip's bundled Claude Code is too old for the default model; the "Claude CLI" engine uses the one installed on the server.
- A service account cannot create files in a personal Drive (no storage quota). Writing goes through a second connection: Alex's account with the `drive.file` permission, through an app client of Aweborn's own (rclone's shared client is rate-limited by Google).
- On the subscription token a run's cost is reported but counts as $0 against the budget.

## Open, for Alex

0. Turn on staff mail: three commands in [staff-mail.md](../operations/staff-mail.md).
1. Answer the Chief of Staff's question in AWE-4: which role to turn on next.
2. The `keys` folder: share it with the server, or keep keys in Paperclip's secrets store.
3. Stay on the mini server or move to Lightsail.
4. Run the agents as a separate Linux user from Paperclip (audit, risk 1).

Details and exact commands: [ops/server/README.md](../../ops/server/README.md).

# 2026-12-18 · The operating company and its server

**Asked (Alex):** run Paperclip on the mini Windows server, with personas for all the agents and a working pattern, the public parts in this repo and everything private in the `aweborn` Drive folder, the dashboard reachable over the Tailnet.

**Decided:** see [agent-organization.md → Decisions](../operations/agent-organization.md#decisions) (two rows dated 2026-12-18).

## Done

- **The company:** [ops/company/](../../ops/company/README.md). The five role files moved there as `agents/<role>/AGENTS.md`; the shared rules became the `aweborn-rules` skill; five starter tasks; Paperclip settings (Claude Code adapter, heartbeat intervals, a $10 monthly budget per agent as a first guess).
- **The server:** [ops/server/](../../ops/server/README.md): a runbook, `bootstrap.ps1` (Windows) and `setup-wsl.sh` (Ubuntu).
- **The private side:** [private-folder.md](../operations/private-folder.md), and an empty `aweborn/ops` folder with a README in Drive.

## Checked

- YAML and front matter parse; relative links in `ops/` and `docs/operations/` resolve; `setup-wsl.sh` passes `bash -n`.

## Not checked, not done

- **Nothing was installed or run.** The agent's session could not reach the server: its shell is not on the Tailnet, and the server's and KVM's Tailnet addresses are not recorded anywhere it could read. The scripts come from reading Paperclip's docs, not from a test install.
- The company was not imported into a Paperclip, so the package is unproven against the real importer.
- `bootstrap.ps1` was not run or parsed by PowerShell.
- How agents reach the Drive folder, mail, calendar and the bank: open ([ops/server/README.md](../../ops/server/README.md) → Not solved yet).

## Held for Alex

- Whether engineering may merge its own checked work to `main` unattended. The role file still queues every merge.

## Later the same day

- With Alex's go-ahead the agent drove the server through its KVM from Alex's Chrome: WSL2, Ubuntu, Tailscale (`aweborn-ops`), Node.js 24, the repository and Paperclip are installed, and Paperclip runs as a service bound to the Tailnet. `http://aweborn-ops:3100/api/health` answered `ok` from Alex's Mac. Exact commands: [ops/server/README.md](../../ops/server/README.md) → What was run.
- Still not done: the board account, the import, any agent run. The "Not checked" list above still holds for the package and the scripts.
- Mistakes: early on, text typed through the KVM went to a Gmail window on the server instead of PowerShell (no visible effect); the server was restarted once for WSL.

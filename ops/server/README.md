# The operations server

Where Aweborn's agents run: the always-on mini Windows machine, reachable only over the Tailnet. Paperclip is the service that runs them. Parent: [docs/operations/agent-organization.md](../../docs/operations/agent-organization.md).

**Status (2026-12-18): scripts written, not yet run on the server.** They were written from Paperclip's own docs (its repository at commit `154a9029`), not from a test install. Expect to adjust them on the first run, and record what changed here.

## Shape

```text
mini Windows server (always on)
└── WSL2: Ubuntu, with systemd
    ├── tailscaled        its own Tailnet device, named aweborn-ops
    ├── paperclip         systemd user service, listening on the Tailnet address only, port 3100
    ├── claude (CLI)      what each agent runs as
    └── /srv/aweborn/aweborn.org      a clone of this repository; every agent's working directory
```

- **Why WSL2.** Paperclip supports macOS, Linux and WSL2, not Windows itself, and needs Node.js 24.11 or newer. WSL2 is a real Linux running inside Windows.
- **Why Tailscale inside WSL.** Paperclip's `tailnet` setting listens only on a Tailscale address it finds on the machine it runs on. With Tailscale inside Ubuntu, the dashboard is `http://aweborn-ops:3100` from any of Alex's devices and nothing else can reach it.
- **Sign-in is on.** Bound to the Tailnet, Paperclip runs in its "authenticated, private" mode: the dashboard asks for a login even on the Tailnet.
- **The server holds no records.** Public things are in this repository, private things in the Drive folder ([layout](../../docs/operations/private-folder.md)). Paperclip's own database (tasks, runs, costs) is the one thing that lives here; Paperclip backs it up under `~/.paperclip/instances/`.

## Tailnet devices (found 2026-12-18)

| Device | Tailnet name | What |
| --- | --- | --- |
| The server | `mini-windows-server` | Windows; Paperclip will run inside its Ubuntu |
| Its KVM | `glkvm` | Screen, keyboard and mouse of the server in a browser, at `https://glkvm.<tailnet>.ts.net`. Its certificate is self-signed, so a browser shows a warning the first time |
| Ubuntu on the server | `aweborn-ops` | Not created yet; `setup-wsl.sh` adds it |

## Setup

Steps marked **Alex** need a person: a sign-in, a password, or a key. Nobody else types those.

1. **On Windows, in PowerShell as administrator:** run [`bootstrap.ps1`](./bootstrap.ps1). It installs WSL2 with Ubuntu and makes Ubuntu start when Windows starts. Windows may restart once.
2. **Alex:** open Ubuntu once and choose its username and password.
3. **In Ubuntu:** run [`setup-wsl.sh`](./setup-wsl.sh). It stops three times for Alex:
   - **Tailscale sign-in.** It prints a link; Alex opens it and approves the new device `aweborn-ops`.
   - **Claude sign-in.** Alex runs `claude` once and signs in, or gives the agents an API key in Paperclip's own secrets page later.
   - **Paperclip's first account.** Alex opens `http://aweborn-ops:3100` and creates the board account.
4. **Alex:** in Ubuntu, `paperclipai auth login`, and approve it in the browser. This lets the command line act as the board.
5. **In Ubuntu:** import the company:
   ```sh
   paperclipai company import /srv/aweborn/aweborn.org/ops/company --target new --new-company-name "Aweborn"
   ```
   Every agent arrives with its heartbeat off.
6. **Alex:** in the dashboard, check each agent's budget, press "Test environment" on the chief of staff, then turn on only the chief of staff's heartbeat. Its first task is [first-run-check](../company/tasks/first-run-check/TASK.md).

## Not solved yet

- **How agents reach the Drive folder.** Options: Google Drive for desktop on Windows, mounted into Ubuntu (simple, but it is Alex's whole Drive), or `rclone` with a login that can only see `aweborn/ops` (narrower; needs an identity for the agents). Until this is decided the first-run check will report that it can't reach the private folder.
- **Mail, calendar and the bank** for the roles that need them. None is connected.
- **Ubuntu starting before anyone signs in to Windows.** The startup task runs at sign-in. If the machine restarts and nobody signs in, the agents are down until someone does.
- **Which model each role uses,** and whether usage is billed through a subscription or an API key.

## Day to day

```sh
paperclipai service status      # is it running
paperclipai service logs -f     # watch it
paperclipai doctor              # check the install
paperclipai update              # update; takes a database backup first
cd /srv/aweborn/aweborn.org && git pull    # pick up role changes, then re-import
```

## History

| Date | Change |
| --- | --- |
| 2026-12-18 | Runbook and scripts written. Not run |

# The home operations server (2026-12-18 to 2026-12-22): history

> **This machine is retired.** Paperclip moved to AWS on 2026-12-22 and the home copy was deleted. The current runbook is [ops/server/README.md](../README.md). This page is kept as the record of how the first server was built and what was learned; nothing on it should be run.

> **Moving to AWS (2026-12-21).** The new machine is the stack `aweborn-ops` ([infra/cloudformation-ops.yml](../../../infra/cloudformation-ops.yml)), set up at first boot by [setup-lightsail.sh](../setup-lightsail.sh) and filled by [move-to-aws.sh](../move-to-aws.sh), run once on the home server. Plan and decisions: [docs/operations/paperclip-to-aws.md](../../../docs/operations/paperclip-to-aws.md). **Cutover done 2026-12-22:** Paperclip now runs on the AWS machine, named `aweborn-ops` on the Tailnet since the same day (dashboard http://aweborn-ops:3100; the home machine is `aweborn-ops-home`) and is stopped and disabled on the home server. Paths, users, units and secrets are the same on the new machine; the Windows, WSL and KVM parts of this page are history and the page is due a rewrite.

Where Aweborn's agents run: the always-on mini Windows machine, reachable only over the Tailnet. Paperclip is the service that runs them. Parent: [docs/operations/agent-organization.md](../../../docs/operations/agent-organization.md).

**Status (2026-12-18, 16:15): Paperclip is running.** Ubuntu on the server is on the Tailnet as `aweborn-ops`, Paperclip `2026.1214.0` runs as a systemd user service for the user `aweborn`, bound to the Tailnet address only, with sign-in on. The dashboard answers at `http://aweborn-ops:3100` from Alex's Mac. Alex created the board account and an empty company named **Aweborn** (prefix `AWE`) in the dashboard the same afternoon. **Not done:** `paperclipai auth login`, the import, any agent's sign-in to a model. No agent exists yet.

**2026-12-20: the company is loaded.** Imported from this repo through the dashboard's Import page (Settings → Import → GitHub URL `https://github.com/aweborn/aweborn.org/tree/main/ops/company`, target "Existing company: Aweborn"). Result: 5 agents, the `aweborn-rules` skill, the starter tasks and 6 routines, **all paused**. Each agent has a $10 monthly budget. Check-in times (Eastern) are in [`.paperclip.yaml`](../../company/.paperclip.yaml).

**Why they are still paused, and what turns them on:**

1. ~~No model sign-in.~~ **Done 2026-12-20 for the Chief of Staff.** Alex created a subscription token with `claude setup-token` and saved it in Paperclip as the secret `CLAUDE_CODE_OAUTH_TOKEN`. What it took to make a run work:
   - **Give the agent the secret:** Settings → Secrets → the secret → "Add agent". Only the Chief of Staff has it so far.
   - **Install Claude Code on the server:** `wsl -d Ubuntu-24.04 -u root -- bash -c "npm install -g @anthropic-ai/claude-code"` (2.1.353 at `/usr/bin/claude`).
   - **Set the agent's execution engine to "Claude CLI"** (Harness / Runtime). The default engine uses a Claude Code bundled with Paperclip (2.1.257) that is too old for the default model.
   - Result: the connection test passes and one on-demand run succeeded in 12 seconds. It found nothing to do; the imported starter tasks were not picked up, so check their status before expecting work.
   - **Spend is reported but not charged on this route.** Runs show a dollar figure marked "subscription included" and count as $0 against the budget, so the $10 budgets do not stop an agent that uses the subscription token.
   - ~~The other four agents still need the secret and the "Claude CLI" engine.~~ Done the same afternoon; all four pass the connection test.
2. ~~Lock Ubuntu away from Windows.~~ **Done 2026-12-20.** `/etc/wsl.conf` now has `[automount] enabled=false`, `mountFsTab=false`, `[interop] enabled=false`, `appendWindowsPath=false` (the old file is kept beside it as `wsl.conf.bak-2026-12-20`). After `wsl --shutdown` and a restart: `/mnt/c` is empty, no Windows program is on the path, Tailscale came back at the same address and Paperclip's health check answered `ok`.
3. **State now (2026-12-20, 15:10 Eastern):**
   - **All five agents can run.** Each has the `CLAUDE_CODE_OAUTH_TOKEN` secret and the "Claude CLI" engine, and each passed the connection test.
   - **The Chief of Staff is live.** Its check-in routine (8:05, 10:05, 13:05, 16:05 Eastern, every day) and the digest routine (Tuesday and Friday 8:37) are on.
   - **Grants, Engineering, Treasurer agent, Counsel agent are still paused,** and their four check-in routines are off. Turning one on is Alex's choice; the Chief of Staff asked him which in task AWE-4.
   - **The first-run check (AWE-4) ran and passed.** 81 seconds, reported as about $0.65 of subscription usage. Writing to Drive failed on the first pass and was fixed the same afternoon; the digest and the queue item are now in Drive at `ops/digest/2026/` and `ops/queue/2026/`, written by the Chief of Staff.
   - **Why the starter tasks sat untouched:** the import gives every task the status `backlog`, and an agent only picks up `todo`. Moving a task to `todo` wakes its agent at once. AWE-2, AWE-3 and AWE-5 are still in `backlog` on purpose.

## Drive access (2026-12-20)

- **Who the agents are in Drive:** the service account `aweborn-ops@aweborn.iam.gserviceaccount.com`, in Alex's existing Google Cloud project `aweborn` (Drive API turned on there). It has no roles in the project.
- **What it can see:** Viewer on the `aweborn` folder, Editor on `aweborn/ops`. Nothing else in Alex's Drive. Not shared: the `keys` folder (see below).
- **Its key** is one file, `/home/aweborn/.config/rclone/aweborn-ops-sa.json`, readable only by the Linux user `aweborn`. It was created in the server's own browser and piped into Ubuntu; the Windows copy was deleted. It is nowhere else. To cut the agents off: delete the key on the service account's Keys page, or remove the two shares.
- **How reading works:** `rclone` remote `aweborn:` (rooted at the folder), mounted read-only at `/srv/aweborn/drive` by the user service [`aweborn-drive.service`](../aweborn-drive.service).
- **Checked:** listing the folder and `ops/` works; a write outside `ops/` is refused for lack of permission.
- **Creating files needs a second connection.** A service account has no storage in a personal Drive (`storageQuotaExceeded`: "Service Accounts do not have storage quota"), so it can read, and edit a file Alex owns, but not own a new file. So:
- **Writing is Alex's own account, narrowed.** rclone remote `aweborn-write:`, rooted at the `ops` folder, signed in as Alex with Google's `drive.file` permission: it reaches only files this client created. A stolen token could touch what the agents wrote and nothing else. Mounted writable at `/srv/aweborn/ops-write` by [`aweborn-ops-write.service`](../aweborn-ops-write.service). Its token is in `/home/aweborn/.config/rclone/rclone.conf`, readable only by `aweborn`.
- **The app it signs in through:** OAuth client "aweborn-ops rclone" (type Desktop) in the `aweborn` Google Cloud project, beside the website's "aweborn.org" client. rclone's own shared client was tried first and Google refused it (`rate_limit_exceeded`). Created with [`drive-write-setup.sh`](../drive-write-setup.sh). To cut it off: Alex's Google Account → Security → third-party access → remove "Aweborn", or delete the client.
- **Checked 2026-12-20:** a file written through `aweborn-write:` into `ops/digest/2026/` appeared in Drive and was readable through the service account.
- **The `keys` folder is not shared with the server.** Alex asked for it (2026-12-18); the advice was to put each key a role needs into Paperclip's secrets store instead, one at a time. Undecided.

Still open: the `keys` folder question, and staying on this server or moving to Lightsail. The working directory is `/srv/aweborn/aweborn.org` on all five agents (checked 2026-12-20; the import carried it). Note: the Claude Code harness has "Skip permissions" on by default, so an agent runs commands without asking each time.

The two scripts below were not used as written; what was actually run is in "What was run" and the scripts should be brought in line with it.

## Secrets in Paperclip, and how to get each one back

None of these is backed up, on purpose: every one can be made again in a minute, and making a new one cancels the old one. What is worth keeping is this table.

| Secret in Paperclip | What it is | Who has it | To make it again |
| --- | --- | --- | --- |
| `CLAUDE_CODE_OAUTH_TOKEN` | Alex's Claude subscription token, good for a year | All five agents | `claude setup-token` on any machine signed in as Alex; paste into the secret with "Replace value" |
| `STAFF_MAIL_KEY_ID_CHIEF_OF_STAFF`, `STAFF_MAIL_SECRET_CHIEF_OF_STAFF` | Access key of IAM user `aweborn-staff-chief-of-staff` | Chief of Staff | `infra/set-staff-key.sh chief-of-staff` on Alex's Mac; it also deletes the old key |
| `MERCURY_READONLY_TOKEN` | Mercury API token, type "Read Only": balances, transactions, statements; cannot move money | Treasurer agent | Mercury → Settings → Tokens → create a new Read Only token, paste into the secret with "Replace value", then delete the old token in Mercury. Mercury deletes a token unused for 45 days |
| `TREASURER_DRIVE_KEY` | JSON key of the Google service account `aweborn-treasurer` (project `aweborn`, no project roles). Editor on the Drive folder `finance`, nothing else | Treasurer agent | Google Cloud console → IAM → Service accounts → `aweborn-treasurer` → Keys → Add key → JSON; paste the file's contents into the secret with "Replace value", delete the downloaded file, then delete the old key on the same page |
| `STRIPE_READONLY_KEY` | Stripe restricted key (`rk_live_…`): Read on Charges, Payouts, Balance, Balance transactions, Refunds, Disputes; nothing on Write | Treasurer agent | Stripe dashboard → Developers → API keys → Create restricted key; paste with "Replace value"; delete the old key in Stripe |
| `STAFF_MAIL_KEY_ID_TREASURER_AGENT`, `STAFF_MAIL_SECRET_TREASURER_AGENT` | The treasurer agent's own AWS key: its mailbox, and reading this account's costs (`costs-read` in `infra/cloudformation-staff.yml`) | Treasurer agent | `infra/set-staff-key.sh treasurer-agent` (makes a new key, deletes the old) |

Also on the server and equally replaceable: the calendar token (`ops/server/calendar-auth.py` makes it again), the Drive service-account key and the Drive write token (see "Drive access"), and Paperclip's own secrets master key, which only matters for decrypting the secrets above.

**Policy (Alex, 2026-12-21: *"a decent two way policy that balances safety and convenience"*).** If a secret can be reissued, add a row here and do not copy it anywhere. If it cannot (an encryption key for data we keep, a signing key others depend on), it belongs in `~/keys` under [CONFIG.md](../../../CONFIG.md), and should not be given to an agent at all without a decision by Alex.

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
- **The server holds no records.** Public things are in this repository, private things in the Drive folder ([layout](../../../docs/operations/private-folder.md)). Paperclip's own database (tasks, runs, costs) is the one thing that lives here; Paperclip backs it up under `~/.paperclip/instances/`.

## Tailnet devices (found 2026-12-18)

| Device | Tailnet name | What |
| --- | --- | --- |
| The server | `mini-windows-server` | Windows; Paperclip will run inside its Ubuntu |
| Its KVM | `glkvm` | Screen, keyboard and mouse of the server in a browser, at `https://glkvm.<tailnet>.ts.net`. Its certificate is self-signed, so a browser shows a warning the first time |
| Ubuntu on the server | `aweborn-ops` | Where Paperclip runs; dashboard at `http://aweborn-ops:3100` |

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
6. **Alex:** in the dashboard, check each agent's budget, press "Test environment" on the chief of staff, then turn on only the chief of staff's heartbeat. Its first task is [first-run-check](../../company/tasks/first-run-check/TASK.md).

## What was run (2026-12-18)

All from PowerShell on the server. Root steps use `wsl -u root`, so no Linux password exists anywhere.

```powershell
wsl --install                      # WSL + Virtual Machine Platform; then a restart
wsl --install -d Ubuntu-24.04 --no-launch
# Ubuntu's first-run "create a user" window was closed, not answered.
wsl -d Ubuntu-24.04 -u root -- bash -c "useradd -m -s /bin/bash aweborn; printf '[boot]\nsystemd=true\n[user]\ndefault=aweborn\n' > /etc/wsl.conf; mkdir -p /srv/aweborn; chown aweborn /srv/aweborn; loginctl enable-linger aweborn; apt-get update -qq; apt-get install -y -qq git curl ca-certificates; curl -fsSL https://tailscale.com/install.sh | sh; systemctl enable --now tailscaled"
wsl -d Ubuntu-24.04 -u root -- bash -c "tailscale up --hostname=aweborn-ops"     # prints the sign-in link; waiting on Alex
wsl -d Ubuntu-24.04 -u root -- bash -c "curl -fsSL https://deb.nodesource.com/setup_24.x | bash -; apt-get install -y nodejs"
wsl -d Ubuntu-24.04 -u aweborn -- bash -lc "git clone https://github.com/aweborn/aweborn.org /srv/aweborn/aweborn.org; npx --yes --registry https://registry.npmjs.org paperclipai install --yes"
# Keep Ubuntu running: a per-user startup entry (HKCU ...\Run, name AwebornUbuntu)
#   conhost.exe --headless wsl.exe -d Ubuntu-24.04 --exec sleep infinity
```

Then, with `aweborn-ops` on the Tailnet (single quotes, so PowerShell leaves `$(...)` alone):

```powershell
wsl -d Ubuntu-24.04 -u aweborn -- bash -lc 'cd; export XDG_RUNTIME_DIR=/run/user/$(id -u); export PATH=$HOME/.local/bin:/usr/bin:/bin; paperclipai onboard --yes --bind tailnet --install-service'
# same prefix, then:
#   paperclipai allowed-hostname aweborn-ops
#   paperclipai allowed-hostname aweborn-ops.<tailnet>.ts.net
#   paperclipai service restart
#   paperclipai auth bootstrap-ceo      # prints a one-time invite link for the first account
```

**Tailscale sign-in, learned the hard way:** every `tailscale up` prints a new link, and only the link from the command that is still waiting counts. Run it with a long `--timeout`, without piping its output, and approve that exact link while it waits.

Next, after Alex has created the board account:

```powershell
# same prefix as above
#   paperclipai auth login             # Alex approves it in the signed-in browser
#   paperclipai company import /srv/aweborn/aweborn.org/ops/company --target new --new-company-name "Aweborn"
```

**Working through the KVM:** its keyboard passes no Shift or Ctrl from an automated browser, so type nothing with capitals or symbols; put the text in Toolbox → Clipboard → "Paste To Remote Device" and press Enter in the window. A click on the remote screen often only moves the pointer; look before typing.

## Not solved yet

- ~~How agents reach the Drive folder.~~ Solved 2026-12-20; see "Drive access". Earlier note: Options: Google Drive for desktop on Windows, mounted into Ubuntu (simple, but it is Alex's whole Drive), or `rclone` with a login that can only see `aweborn/ops` (narrower; needs an identity for the agents). Until this is decided the first-run check will report that it can't reach the private folder.
- **Mail, calendar and the bank** for the roles that need them. None is connected.
- **Ubuntu starting before anyone signs in to Windows.** The startup task runs at sign-in. If the machine restarts and nobody signs in, the agents are down until someone does.
- **Which model each role uses,** and whether usage is billed through a subscription or an API key.

## What was run for Drive (2026-12-20)

```powershell
wsl -d Ubuntu-24.04 -u root -- bash -c "apt-get install -y rclone fuse3"
# Key: created on the service account's Keys page in the server's Chrome, saved to Downloads, then
$k = Get-ChildItem "$env:USERPROFILE\Downloads\aweborn-*.json" | Select-Object -First 1
Get-Content -Raw $k.FullName | wsl -d Ubuntu-24.04 -u aweborn -- bash -c 'umask 077; mkdir -p ~/.config/rclone; cat > ~/.config/rclone/aweborn-ops-sa.json'
Remove-Item $k.FullName
wsl -d Ubuntu-24.04 -u aweborn -- bash -lc 'rclone config create aweborn drive scope drive service_account_file /home/aweborn/.config/rclone/aweborn-ops-sa.json root_folder_id <id of the aweborn folder>'
# then, with XDG_RUNTIME_DIR set as above: copy aweborn-drive.service to ~/.config/systemd/user/,
#   systemctl --user daemon-reload; systemctl --user enable --now aweborn-drive.service
```

`wsl ... bash -lc '...'` from PowerShell: a `$NAME` or `$(...)` inside the quotes is expanded before bash runs the line, so do not set a variable and use it in the same command, and do not use `$(...)` on a file the same command creates. Piping from PowerShell into `wsl` still works with interop off; interop only stops Linux from starting Windows programs. In the Google Cloud console through the KVM, menus answered to the arrow keys and Enter when clicks did not.

## Day to day

**Version: `2026.1214.0`, pinned by doing nothing.** Paperclip does not update itself. Update on purpose, about monthly, after reading the changelog and after the nightly backup has run. The server's clock is Pacific time.

```sh
systemctl --user list-timers | grep backup          # when the next Drive copy runs
systemctl --user start aweborn-backup.service       # copy the newest backup to Drive now
```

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
| 2026-12-18 | Server half installed by hand through the KVM (see "What was run"). Server restarted once for WSL |
| 2026-12-20 | Other four agents given the secret and the CLI engine, all tested. Chief of Staff's check-in and digest routines on. First-run check passed except Drive writing |
| 2026-12-21 | Agents take their instructions from the repository at each run, and work from the private folder's `inbox/`; the dashboard is needed only for task threads, pausing, schedules, budgets and secrets ([docs](../../../docs/operations/working-without-the-dashboard.md)) |
| 2026-12-21 | Counsel agent turned on (weekly, Mondays 9:05 ET); owns the compliance calendar |
| 2026-12-21 | Treasurer: read-only tools for Stripe (`staff-stripe`) and AWS costs (`staff-aws-costs`); `costs-read` added to its AWS user |
| 2026-12-21 | Treasurer's own Drive identity: service account `aweborn-treasurer`, Editor on `finance` only; Sheets API turned on in project `aweborn` (Alex) |
| 2026-12-21 | Bank: read-only tool `ops/tools/staff-bank` and skill `aweborn-bank` for the treasurer agent; the Mercury token is Alex's to create and enter |
| 2026-12-21 | Calendar connected: Calendar API enabled in project `aweborn`, sign-in approved by Alex (`calendar.app.created` only), "Aweborn" calendar created, Meet link test passed ([staff-calendar.md](../../../docs/operations/staff-calendar.md)) |
| 2026-12-21 | Staff mail live for the Chief of Staff: key in Paperclip (Alex), first message sent to Alex alone and delivered to his inbox (task AWE-9). Inbound not yet tested |
| 2026-12-20 | Paperclip telemetry off (drop-in [`paperclipai-env.conf`](../paperclipai-env.conf)); nightly copy of the database backup to Drive at 03:17 server time, which is Pacific ([`backup-to-drive.sh`](../backup-to-drive.sh), `aweborn-backup.timer`); first copy made. First-pass audit: [paperclip-audit.md](../../../docs/operations/paperclip-audit.md) |
| 2026-12-20 | Every agent's model set to `claude-fable-5-2` (Alex: "all the default models to be fable or above"); one Chief of Staff run confirmed it works on the subscription token. Alex turned on the Treasurer agent |
| 2026-12-20 | Drive writing: second rclone remote `aweborn-write` (Alex's account, `drive.file`, own OAuth client), mounted at `/srv/aweborn/ops-write` |
| 2026-12-20 | Drive: service account `aweborn-ops`, Viewer on `aweborn`, Editor on `ops`; rclone mount at `/srv/aweborn/drive`, read-only. Creating files blocked by Google (no storage for service accounts) |
| 2026-12-20 | Claude Code installed on the server; Chief of Staff given the subscription token and the CLI engine; first successful run |
| 2026-12-20 | Ubuntu locked away from Windows (no drive mount, no interop); working directories checked |
| 2026-12-20 | Company imported: 5 agents, 6 routines, all paused, $10 budgets, Eastern check-in times |
| 2026-12-18 | `aweborn-ops` joined the Tailnet; Paperclip onboarded and running as a service; dashboard reachable from Alex's Mac |

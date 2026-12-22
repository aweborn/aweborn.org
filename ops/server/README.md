# The operations server

Where Aweborn's agents run: a Lightsail instance in Aweborn's AWS account, reachable only over the Tailnet. Paperclip is the service that runs them. Parent: [docs/operations/agent-organization.md](../../docs/operations/agent-organization.md). How it got here: [docs/operations/paperclip-to-aws.md](../../docs/operations/paperclip-to-aws.md). The first server, a mini Windows machine at Alex's home, is retired; its runbook is kept in [history/](./history/home-server-2026-12.md).

**Status (2026-12-22): running on AWS.** Paperclip `2026.1214.0` runs as a systemd user service for the Linux user `aweborn`, bound to the Tailnet address only, with sign-in on. The dashboard is `http://aweborn-ops:3100` from Alex's devices. Five agents; Stief (Chief of Staff), the Treasurer Agent and the Counsel Agent are on, Grants and Engineering are paused. After the move, a real run confirmed the repository, both Drive mounts, mail, calendar, bank and Stripe (tasks AWE-26 and AWE-27). Not confirmed since the move: `staff-sheets` and `staff-aws-costs`.

## Shape

```text
Lightsail instance "aweborn-ops" (Ubuntu 24.04, 4 GB, us-east-1a), stack aweborn-ops
├── tailscaled        Tailnet device aweborn-ops, tag:ops, Tailscale SSH on
├── paperclip         systemd user service of the user aweborn; Tailnet address only, port 3100
├── claude (CLI)      what each agent runs as (/usr/bin/claude)
├── /srv/aweborn/aweborn.org      a clone of this repository; every agent's working directory
├── /srv/aweborn/drive            the private Drive folder, read-only
└── /srv/aweborn/ops-write        the private folder's ops/, writable
```

- **Nothing is open to the internet** except the Lightsail browser console's SSH (`lightsail-connect`), which is the way in if the Tailnet is down.
- **Sign-in is on.** Bound to the Tailnet, Paperclip runs in its "authenticated, private" mode: the dashboard asks for a login even on the Tailnet.
- **The server holds no records.** Public things are in this repository, private things in the Drive folder ([layout](../../docs/operations/private-folder.md)). Paperclip's own database (tasks, runs, costs) and its secrets are the two things that live here. The database is dumped nightly and copied to Drive; the secrets are not copied anywhere (see "Secrets").
- **The clock is Eastern time** (`America/New_York`), set by the first-boot script. The home server's was Pacific.
- **4 GB of swap** is added at first boot as headroom.

## Getting in

| For | How |
| --- | --- |
| The dashboard | `http://aweborn-ops:3100` on the Tailnet |
| Administration (has `sudo`) | `ssh ubuntu@aweborn-ops` from one of Alex's devices |
| The agents' user (no `sudo`) | `ssh aweborn@aweborn-ops` |
| If the Tailnet is down | AWS console → Lightsail → `aweborn-ops` → Connect |

SSH is Tailscale SSH: no key files. The Tailnet policy lets Alex's own devices in as `ubuntu` or `aweborn`, and lets nothing tagged reach this machine (HANDOFF → Tailscale). A Claude session in the cloud cannot reach the Tailnet; it works through Alex's Chrome for the dashboard, and asks Alex to paste a command for the shell.

Commands for the user `aweborn` need its systemd session:

```sh
ssh aweborn@aweborn-ops
export XDG_RUNTIME_DIR=/run/user/$(id -u)     # then systemctl --user ... and paperclipai service ... work
```

## The stack

- **Template:** [infra/cloudformation-ops.yml](../../infra/cloudformation-ops.yml), stack `aweborn-ops`, registered in `infra/cfn-preview.sh` so the weekly infra check covers it, including that the instance stays IMDSv2-only.
- **Created once** with [infra/create-ops.sh](../../infra/create-ops.sh) (2026-12-21), which reads the Tailscale OAuth secret from `~/keys/AWEBORN_TAILSCALE_OPS_OAUTH_SECRET.txt` ([CONFIG.md](../../CONFIG.md)).
- **Replacing the instance loses Paperclip's database and secrets.** The stack policy and termination protection block it. Changing `InstanceBundle`, `InstanceName`, `TailnetHostname` or the UserData would replace it.
- **First boot:** the UserData joins the Tailnet, clones this repository and runs [setup-lightsail.sh](./setup-lightsail.sh), which is safe to run again. Its log is `/var/log/aweborn-ops-bootstrap.log`.
- **The Tailnet name is set in the Tailscale admin console,** not on the machine: it joined as `aweborn-ops-aws` and was renamed to `aweborn-ops` on 2026-12-22. The deployed stack's `TailnetHostname` value is still `aweborn-ops-aws`, and so are its Outputs; the template's default is now `aweborn-ops` for a future rebuild. Do not pass a new value to the live stack: it would replace the instance.

## If the machine is lost

Not rehearsed. What would be needed, in order:

1. In the Tailscale admin console, remove the dead `aweborn-ops` device, or the new one joins under another name.
2. Delete the stack and run `infra/create-ops.sh` again. First boot leaves an empty Paperclip.
3. Bring the database back from the newest dump in the private folder's `ops/backups/paperclip/`. **This Paperclip version has no restore command**; its database package has a restore function the CLI does not expose. Working this out and rehearsing it is open.
4. The secrets do not come back with the database, because `master.key` is gone. Make each one again from the table below, and sign the two Drive connections and the calendar in again ("Drive access"; `calendar-auth.py`).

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

Also on the server and equally replaceable: the calendar token (`ops/server/calendar-auth.py` makes it again), the Drive service-account key and the Drive write token (see "Drive access"), and Paperclip's own secrets master key (`~/.paperclip/instances/default/secrets/master.key`), which only matters for decrypting the secrets above. **This machine holds the only copy of all of these.** If it is lost, each is made again from this table; that is the trade the policy below accepts.

**Policy (Alex, 2026-12-21: *"a decent two way policy that balances safety and convenience"*).** If a secret can be reissued, add a row here and do not copy it anywhere. If it cannot (an encryption key for data we keep, a signing key others depend on), it belongs in `~/keys` under [CONFIG.md](../../CONFIG.md), and should not be given to an agent at all without a decision by Alex.

## Drive access

- **Who the agents are in Drive:** the service account `aweborn-ops@aweborn.iam.gserviceaccount.com`, in Alex's existing Google Cloud project `aweborn` (Drive API turned on there). It has no roles in the project.
- **What it can see:** Viewer on the `aweborn` folder, Editor on `aweborn/ops`. Nothing else in Alex's Drive. Not shared: the `keys` folder (see below).
- **Its key** is one file, `/home/aweborn/.config/rclone/aweborn-ops-sa.json`, readable only by the Linux user `aweborn`. It came across from the home server in the move of 2026-12-22 and was deleted there. It is nowhere else. To cut the agents off: delete the key on the service account's Keys page, or remove the two shares.
- **How reading works:** `rclone` remote `aweborn:` (rooted at the folder), mounted read-only at `/srv/aweborn/drive` by the user service [`aweborn-drive.service`](./aweborn-drive.service).
- **Checked:** listing the folder and `ops/` works; a write outside `ops/` is refused for lack of permission.
- **Creating files needs a second connection.** A service account has no storage in a personal Drive (`storageQuotaExceeded`: "Service Accounts do not have storage quota"), so it can read, and edit a file Alex owns, but not own a new file. So:
- **Writing is Alex's own account, narrowed.** rclone remote `aweborn-write:`, rooted at the `ops` folder, signed in as Alex with Google's `drive.file` permission: it reaches only files this client created. A stolen token could touch what the agents wrote and nothing else. Mounted writable at `/srv/aweborn/ops-write` by [`aweborn-ops-write.service`](./aweborn-ops-write.service). Its token is in `/home/aweborn/.config/rclone/rclone.conf`, readable only by `aweborn`.
- **The app it signs in through:** OAuth client "aweborn-ops rclone" (type Desktop) in the `aweborn` Google Cloud project, beside the website's "aweborn.org" client. rclone's own shared client was tried first and Google refused it (`rate_limit_exceeded`). Created with [`drive-write-setup.sh`](./drive-write-setup.sh). To cut it off: Alex's Google Account → Security → third-party access → remove "Aweborn", or delete the client.
- **Checked 2026-12-20:** a file written through `aweborn-write:` into `ops/digest/2026/` appeared in Drive and was readable through the service account.
- **The `keys` folder is not shared with the server.** Alex asked for it (2026-12-18); the advice was to put each key a role needs into Paperclip's secrets store instead, one at a time. Undecided.

- **The `keys` folder is not shared with the server.** Under the policy above, a key a role needs goes into Paperclip's secrets one at a time.

Every agent's working directory is `/srv/aweborn/aweborn.org`. The Claude Code harness has "Skip permissions" on by default, so an agent runs commands without asking each time. All agents run as the one Linux user `aweborn`, which can read Paperclip's secrets; giving agents separate users is open ([audit](../../docs/operations/paperclip-audit.md), risk 1).

## Day to day

**Version: `2026.1214.0`, pinned.** The first-boot script installs exactly that version, and Paperclip does not update itself. Update on purpose, after reading the changelog and after the nightly backup has run; then change `PAPERCLIP_VERSION` in `setup-lightsail.sh` to match.

As the user `aweborn`, with `XDG_RUNTIME_DIR` set as above:

```sh
paperclipai service status      # is it running
paperclipai service logs -f     # watch it
paperclipai doctor              # check the install
paperclipai update              # update; takes a database backup first
systemctl --user list-timers | grep backup          # when the next Drive copy runs (03:17 Eastern)
systemctl --user start aweborn-backup.service       # copy the newest backup to Drive now
systemctl --user status aweborn-drive aweborn-ops-write    # the two Drive mounts
```

Agents run `git pull` in the repository at the start of every run, so role, rule and tool changes on `main` reach them without touching the server ([working-without-the-dashboard.md](../../docs/operations/working-without-the-dashboard.md)).

## Learned on this machine

- **Install Paperclip under `umask 022`.** Ubuntu gives a new user 002. Paperclip's server package then rejects its bundled Copilot binary as group-writable ("Copilot executable has unsafe permissions") and the whole install fails; under `npx` it prints nothing and exits 1. `npm install --foreground-scripts` in a scratch folder shows the real error.
- **A move between machines** on the same Paperclip version and processor type can copy the instance folder as files, database included, with Paperclip stopped on both. [move-to-aws.sh](./move-to-aws.sh) did this on 2026-12-22 and is kept as the record; it would need its names changed to be used again.
- **Renaming a device in the Tailscale console** moves the MagicDNS name at once, and a browser's dashboard sign-in follows the name.

## Not solved yet

- **Restoring the database from a dump** ("If the machine is lost").
- **Separate Linux users** for Paperclip and for each agent.
- **Controlling Paperclip from a cloud session** without Alex's Mac ([working-without-the-dashboard.md](../../docs/operations/working-without-the-dashboard.md)).
- **What the engineering agent needs here:** [engineering-setup.md](../../docs/operations/engineering-setup.md). `gh` is installed; Chromium is not.

## History

| Date | Change |
| --- | --- |
| 2026-12-22 | This page rewritten for the AWS machine. The home server's runbook and its two setup scripts moved to [history/](./history/home-server-2026-12.md) |
| 2026-12-22 | Home server retired: its Paperclip data and tokens deleted, its device removed from the Tailnet |
| 2026-12-22 | Tailnet names swapped: this machine is `aweborn-ops` |
| 2026-12-22 | Cutover from the home server at about 11:57 Eastern with `move-to-aws.sh`; post-move checks passed in real runs (AWE-26, AWE-27) |
| 2026-12-22 | First boot fixed (`umask 022`) and completed by hand; 4 GB swap added |
| 2026-12-21 | Stack `aweborn-ops` created; Tailnet `tag:ops`, its SSH rule and OAuth client set up |
| 2026-12-18 to 2026-12-21 | On the home server: Paperclip installed, company imported, agents turned on, Drive, mail, calendar, bank, Stripe and backups connected. Full record: [history/home-server-2026-12.md](./history/home-server-2026-12.md) |

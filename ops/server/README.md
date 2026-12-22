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

## Backups

Every night at 03:17 Eastern, [backup.sh](./backup.sh) makes one archive and sends it to `s3://aweborn-backups-<account>/ops/paperclip/<year>/`:

- a fresh database dump, made by Paperclip;
- Paperclip's `secrets/` folder (the master key), `config.json` and `.env`;
- the Drive and calendar sign-ins (`~/.config/rclone`, `~/.config/aweborn`).

Alex, 2026-12-22, choosing this over a database-only backup: *"Perform the second."* It is an exception to "a reissuable secret is copied nowhere", made so that a rebuilt machine needs nothing re-entered.

- **Encrypted before it leaves the machine,** with `age`, to a public key. The private half is `~/keys/AWEBORN_OPS_BACKUP_KEY` on Alex's Mac and nowhere else ([CONFIG.md](../../CONFIG.md)). The server can make backups and cannot read them. **Lose that key and every backup is unreadable.**
- **The server's AWS key can only add objects** under `ops/` in that bucket: no read, list or delete. It belongs to the IAM user `aweborn-ops-backup` in the `aweborn-backups` stack and lives in `~/.config/aweborn-backup/env` on the server. The bucket keeps versions and drops objects after 90 days.
- **Set up or rotate:** `infra/set-ops-backup-key.sh` on Alex's Mac. It makes a new key, hands it to the server over SSH, deletes the old one, and runs one backup.
- **The older copy to Drive** (`backup-to-drive.sh`, database dump only) still runs after the S3 upload. Remove it once the rebuild drill has passed a few times.

## If the machine is lost

1. In the Tailscale admin console, remove the dead `aweborn-ops` device, or the new one joins under another name.
2. Delete the stack and run `infra/create-ops.sh`. First boot leaves an empty Paperclip (about fifteen minutes).
3. `infra/restore-ops.sh aweborn-ops` on Alex's Mac. It streams the newest backup to the new machine, where [restore.sh](./restore.sh) puts back the secrets key and the sign-ins, empties the database, loads the dump with Paperclip's own restore function ([pgtool.mjs](./pgtool.mjs); this version has no restore command), and starts everything.
4. `infra/set-ops-backup-key.sh`, because the new machine has no backup key yet.

**The drill:** `infra/test-ops-rebuild.sh` does steps 2 and 3 on a throwaway machine (`aweborn-ops-test`) as a quiet test copy, compares it with the live server, and deletes it. Run it after anything that changes the template, the first-boot script or the backup. Results go in History.

**How the database comes back,** worked out in a sandbox on 2026-12-22: stop Paperclip; start its built-in database alone (`pg_ctl`, with a larger lock table); drop and recreate the `paperclip` database; load the dump; stop the database; start Paperclip. Loading over a database that already has tables fails with "out of shared memory", which is why it is emptied first.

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

## Separate users

**Status 2026-12-22: tried on Engineering, not working. Every agent still runs as `aweborn`.**

What exists on the machine (step 7 of `setup-lightsail.sh`):

- A Linux user `agent-<role>` for each role, with a home at `/srv/aweborn/agents/<role>` holding its own copy of the repository, a `claude` settings folder and a `run` folder. The user `aweborn` is in each agent's group and may `sudo` to an agent user; not the reverse.
- **The switch**: `/usr/bin/claude` is a root-owned script, and the real Claude Code is at `/usr/local/lib/aweborn-agents/real/claude`. With no special setting the switch starts Claude Code exactly as before. When a run has `CLAUDE_CONFIG_DIR=/srv/aweborn/agents/<role>/claude`, it starts Claude Code as `agent-<role>`. No agent has that setting now, so the switch does nothing. After an npm update of Claude Code, run the setup script again to put it back.

What was learned, in the order it was hit:

1. **A command set on the agent cannot be used.** Paperclip lets an agent resume only when its start-up test passes, and the test runs the `claude` on Paperclip's own PATH. Hence the switch in place of `claude`.
2. **The instructions file.** Paperclip hands Claude Code three paths inside its own home (instructions, tool settings, skills). The switch copies them into the agent's `run` folder.
3. **The scratch folder.** Paperclip gives each run a private folder in `/tmp`. The switch shares it with the agent's group.
4. **Not solved: the shell and Paperclip's tools.** With 1 to 3 in place Claude Code starts as `agent-engineering` and the model answers, but every shell command exits 1 with no output and Paperclip's own task tools do not load (run `8e5a486b`, task AWE-33). The cause was not found.

To try again on one agent: set its Working directory to `/srv/aweborn/agents/<role>/aweborn.org` and add the variable above (Harness / Runtime), run the test, resume. To undo: remove the variable and set the folder back to `/srv/aweborn/aweborn.org`.

Each step so far was a patch around something Paperclip assumes: that the agent is the same user as Paperclip. An upgrade of Paperclip can break any of them. Before spending more on this, look at what Paperclip itself offers for running an agent apart from the server (its "environments" and sandbox runners), or give Engineering its own machine.

## Not solved yet

- **Separate Linux users** for each agent: tried 2026-12-22, not working. See "Separate users" below.
- **Controlling Paperclip from a cloud session** without Alex's Mac ([working-without-the-dashboard.md](../../docs/operations/working-without-the-dashboard.md)).
- **What the engineering agent needs here:** [engineering-setup.md](../../docs/operations/engineering-setup.md). `gh` is installed; Chromium is not.

## History

| Date | Change |
| --- | --- |
| 2026-12-22 | **Rebuild drill passed** (`infra/test-ops-rebuild.sh`, about 14:40 to 15:15 Eastern). A throwaway `aweborn-ops-test` was built from the template, the backup `paperclip-20261222-193557` was restored onto it as a quiet copy, and it matched the live server: 5 agents, 31 tasks, 6 routines, 8 secrets, same secrets key; Paperclip answered `ok`. The test stack and its Tailnet device are gone. Not covered: running an agent on the copy, the Drive mounts |
| 2026-12-22 | Backups to S3 turned on with `infra/set-ops-backup-key.sh`: put-only IAM user, encryption key made in `~/keys`, first archive uploaded (2.6 MB). The per-role Linux users were created on the live machine in the same run. **The older Drive copy failed in that run** with no message; cause not yet known |
| 2026-12-22 | First-boot script creates a Linux user, home, repository copy and launcher for each agent role. Not yet used by any agent |
| 2026-12-22 | This page rewritten for the AWS machine. The home server's runbook and its two setup scripts moved to [history/](./history/home-server-2026-12.md) |
| 2026-12-22 | Home server retired: its Paperclip data and tokens deleted, its device removed from the Tailnet |
| 2026-12-22 | Tailnet names swapped: this machine is `aweborn-ops` |
| 2026-12-22 | Cutover from the home server at about 11:57 Eastern with `move-to-aws.sh`; post-move checks passed in real runs (AWE-26, AWE-27) |
| 2026-12-22 | First boot fixed (`umask 022`) and completed by hand; 4 GB swap added |
| 2026-12-21 | Stack `aweborn-ops` created; Tailnet `tag:ops`, its SSH rule and OAuth client set up |
| 2026-12-18 to 2026-12-21 | On the home server: Paperclip installed, company imported, agents turned on, Drive, mail, calendar, bank, Stripe and backups connected. Full record: [history/home-server-2026-12.md](./history/home-server-2026-12.md) |

# The operations server

Where Aweborn's agents run: a Lightsail instance in Aweborn's AWS account, reachable only over the Tailnet. Paperclip is the service that runs them. Parent: [docs/operations/agent-organization.md](../../docs/operations/agent-organization.md). How it got here: [docs/operations/paperclip-to-aws.md](../../docs/operations/paperclip-to-aws.md). The first server, a mini Windows machine at Alex's home, is retired; its runbook is kept in [history/](./history/home-server-2026-12.md).

**Status (2026-12-22): running on AWS.** Paperclip `2026.1214.0` runs as a systemd user service for the Linux user `aweborn`, bound to the Tailnet address only, with sign-in on. The dashboard is `http://aweborn-ops:3100` from Alex's devices. Five agents; Stief (Chief of Staff), the Treasurer Agent and the Counsel Agent are on; Grants was turned on 2026-12-22 in the evening; Engineering runs since 2026-12-23, when a task is assigned to it ("Separate users" and the History below). After the move, a real run confirmed the repository, both Drive mounts, mail, calendar, bank and Stripe (tasks AWE-26 and AWE-27). Not confirmed since the move: `staff-sheets` and `staff-aws-costs`.

## Shape

```text
Lightsail instance "aweborn-ops" (Ubuntu 24.04, 4 GB, us-east-1a), stack aweborn-ops
├── tailscaled        Tailnet device aweborn-ops, tag:ops, Tailscale SSH on
├── paperclip         systemd user service of the user aweborn; Tailnet address only, port 3100
├── claude (CLI)      what each agent runs; /usr/bin/claude is the switch (see "Separate users")
├── /srv/aweborn/aweborn.org      a clone of this repository; the working directory of the agents that share the user aweborn
├── /srv/aweborn/agents/<role>    the home of the Linux user agent-<role>; in use for Engineering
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

SSH is Tailscale SSH: no key files. The Tailnet policy lets Alex's own devices in as `ubuntu` or `aweborn`, and lets nothing tagged reach this machine (HANDOFF → Tailscale). A Claude session in the cloud cannot reach the Tailnet itself; it works through Alex's Chrome, for the dashboard and for a shell (next section).

### A shell for a Claude session

Since 2026-12-22 a Claude chat session that can drive Alex's Chrome has a shell here without Alex pasting commands. It is Tailscale's own browser SSH console, so nothing extra runs on this machine and the same SSH rule applies.

1. In a tab of the session's own group, open `https://console.tailscale.com/admin/machines`.
2. The console normally opens in a pop-up window, which the session cannot reach. First make the page open it as a tab: wrap `window.open` so it calls the original with the address and the name only, without the window features.
3. `aweborn-ops` → `…` → SSH to machine → user `ubuntu` → Start SSH Session. Tailscale re-checks Alex's sign-in on the way. In the morning of 2026-12-22 that passed by itself; from that evening the new tab first shows Tailscale's "Sign in with Google" button, which the session presses, and then Google's "Choose an account" page. **That page waits for a person.** It went through while Alex was at his Mac; with him away (19:31 that evening, for the test machine) it stayed, and the session stopped there and closed the tab, because picking Alex's Google account for him is his to allow. Tried again at 20:06: the request went straight to Google's page, and its address carried `prompt=select_account`, which is Tailscale asking Google to show the chooser every time. So this will not start passing by itself again. **Alex, 2026-12-22 at 20:10, asked whether a session may click his account on that page whenever Tailscale asks for it: *"yes please".*** It covers that one click, for a shell on `aweborn-ops` or on a test machine. A session still stops at a password, a code or a consent page, and it checks first that the page is Google's own (`accounts.google.com`) and that it leads back to `login.tailscale.com`. First used at 20:13 for this machine and at 20:15 for the test machine. Once past it, the new tab is the terminal.
4. Type with the browser's keyboard. **Read the screen from a screenshot**: start a command with `clear;`, keep its output short (`tail`, `cut -c1-150`), and for a long job write to a file with `tee` and look at the end. The rows can also be read from the page (`.xterm-rows > div`, with `textContent`; `innerText` drops the spaces), but a session's own safeguard withholds page text that looks like an address with values in it (lines with `=`, `&` or `?`), and a script that rewrites those characters to get the text past it is not allowed: one was refused on 2026-12-23. Screenshots were enough for everything that day. Making the terminal's box very large (about 2300 by 3400 pixels, then a `resize` event) gave about 190 rows of 260 columns once and 54 rows the other times.
5. `sudo -u aweborn <command>` from `ubuntu`'s home fails for some programs ("Failed to restore initial working directory"): `cd /tmp` first.

For whoever uses it: this is `ubuntu`, which has `sudo`. Print no secret to the screen (no `cat` of the key, a token or `.env`). Changes to the machine still go through the repository and the setup script: push, then `sudo aweborn-setup` here. Close the tab when done; the console's own Tailnet machine is temporary and disappears. It needs Alex's Chrome open and signed in to Tailscale. Alex's Mac, with AWS and `~/keys`, stays his.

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
- **Running it again: `sudo aweborn-setup`,** never the script in `/srv/aweborn/aweborn.org`. That copy of the repository belongs to the user `aweborn`, so an agent on that user could change what root runs. The script therefore keeps a copy of the repository that only root can change, `/usr/local/lib/aweborn-agents/repo`, takes it fresh from GitHub, and hands over to itself there before it does anything else; roles, units and tools are all read from that copy. `aweborn-setup` updates the copy and starts the script from it. `sudo aweborn-selftest <role>` runs the self-test from the same copy.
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
- **When it stops working,** an alarm says so. After each upload to S3, `backup.sh` reports one number to CloudWatch (`Aweborn/Ops`, `BackupSucceeded`); the server's key may write that and nothing else there. The alarm `aweborn-ops-backup-missing` in the `aweborn-backups` stack emails Alex through `aweborn-mail-alerts` when 26 hours pass with no report, which is about three hours after a missed 03:17 run, and again when backups resume. Then look at `journalctl --user --since yesterday | grep -i backup` on the server, as `aweborn`; filtering by the unit can drop the Drive copy's last line, which is printed by a program that has already ended when the log looks it up (seen 2026-12-22). If the report itself is refused, the backup still counts and says so in that log.
- **The older copy to Drive** (`backup-to-drive.sh`, database dump only) still runs after the S3 upload. Remove it once the rebuild drill has passed a few times. Its failure does not fail the backup and does not raise the alarm.

## If the machine is lost

1. In the Tailscale admin console, remove the dead `aweborn-ops` device, or the new one joins under another name.
2. Delete the stack and run `infra/create-ops.sh`. First boot leaves an empty Paperclip (about fifteen minutes).
3. `infra/restore-ops.sh aweborn-ops` on Alex's Mac. It streams the newest backup to the new machine, where [restore.sh](./restore.sh) puts back the secrets key and the sign-ins, empties the database, loads the dump with Paperclip's own restore function ([pgtool.mjs](./pgtool.mjs); this version has no restore command), and starts everything.
4. `infra/set-ops-backup-key.sh`, because the new machine has no backup key yet.
5. Once an agent has a GitHub App: its key and its numbers were root's alone and are in no backup. On the App's page press "Generate a private key", then `infra/github/create-agent-app.sh engineering --key-file <the downloaded file>` on Alex's Mac. It reads the App's numbers from GitHub, writes them and the key on the new machine, and deletes the downloaded file. Then delete the old key on the App's page. Until this is done the agent's runs start without a GitHub token. Then prove it on the new machine: `cd /tmp && sudo -u agent-engineering -H bash -c 'cd /srv/aweborn/agents/engineering/aweborn.org && git pull -q --ff-only && infra/github/prove-lock.sh'`. (The script's first form made the App on 2026-12-23. The `--key-file` form has only been tried against stand-ins.)

**The drill:** `infra/test-ops-rebuild.sh` does steps 2 and 3 on a throwaway machine (`aweborn-ops-test`) as a quiet test copy, compares it with the live server, runs the agents' self-test for every role on it ([agent-user/selftest.sh](./agent-user/selftest.sh)), and deletes it. `KEEP=fail` leaves the machine up when the drill does not pass, to look at it; after a restore it holds a copy of the company's secrets, so delete it the same day: `infra/test-ops-rebuild.sh --delete`, or `--fresh` to delete it and run the drill again. Run it after anything that changes the template, the first-boot script, the agents' users or the backup. Results go in History.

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

Also on the server and equally replaceable: the calendar token (`ops/server/calendar-auth.py` makes it again), the Drive service-account key and the Drive write token (see "Drive access"), and Paperclip's own secrets master key (`~/.paperclip/instances/default/secrets/master.key`), which only matters for decrypting the secrets above. Since 2026-12-27 the setup script also prepares a read-only sign-in to Alex's Gmail, kept apart from all of the above: it belongs to the Linux user `aweborn-gmail` (`/var/lib/aweborn-gmail/connection.json`), no agent's user can read it, and it is in no backup. `sudo aweborn-gmail-auth <address>` makes it, and makes it again ([staff-gmail.md](../../docs/operations/staff-gmail.md); connected 2026-12-28). **This machine holds the only copy of all of these.** If it is lost, each is made again from this table; that is the trade the policy below accepts.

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

The working directory of an agent on the shared user is `/srv/aweborn/aweborn.org`. The Claude Code harness has "Skip permissions" on by default, so an agent runs commands without asking each time. Four agents run as the one Linux user `aweborn`, which can read Paperclip's secrets ([audit](../../docs/operations/paperclip-audit.md), risk 1); Engineering has a user of its own ("Separate users" below).

## Day to day

**Claude Code: `2.1.354`, pinned** in the setup script since 2026-12-22 (it installs that version on a new machine and leaves an installed one alone). **Paperclip version: `2026.1214.0`, pinned.** The first-boot script installs exactly that version, and Paperclip does not update itself. Update on purpose, after reading the changelog and after the nightly backup has run; then change `PAPERCLIP_VERSION` in `setup-lightsail.sh` to match.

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
- **`timeout` and a terminal.** Run from a terminal, `timeout 900 apt-get install …` installed its packages and then stopped for good: at its last step apt-get resets the terminal, and plain `timeout` had put it in a background process group, which may not do that. `timeout --foreground`, or no terminal on the command's input (`< /dev/null`), avoids it; the setup script now does both. First boot has no terminal and was never affected. If it happens again: the package work is finished, `dpkg --audit` shows nothing, and ending the stopped apt-get (`kill -TERM`, then `kill -CONT`) lets the script go on.
- **Installing packages can restart services by itself.** After an install, Ubuntu's `needrestart` restarts system services whose libraries changed, without asking (seen in the setup log, 2026-12-22: "Restarting services...", with two deferred and none restarted). It only reports user sessions, so it leaves Paperclip alone. An install that upgrades a library in wide use could still restart Tailscale or the SSH server for a moment.
- **The verify rig listens on every address.** `scripts/verify/rig/up.sh` starts the app and the sync service on all interfaces, with fixed development sign-in codes. On this machine that means the Tailnet too, while the rig is up. Only Alex's devices can reach this machine there, and the Lightsail firewall closes those ports to the internet.

## Separate users

**Status 2026-12-23: in use. Engineering has run its first real task as `agent-engineering`. The other four agents still run as `aweborn`.**

Engineering ran a task of two turns as the Linux user `agent-engineering` (AWE-35). It reported its own user and home, could not read Paperclip's secrets key or the Drive sign-in, could not list the private folder or write the shared copy of the repository, posted its comment and closed the task.

### What is on the machine

Step 7 of `setup-lightsail.sh` makes all of it, from the files in [agent-user/](./agent-user/).

- **A Linux user `agent-<role>` for each role.** Its home is `/srv/aweborn/agents/<role>`: `aweborn.org` (its own copy of the repository), `claude` (its Claude Code settings and sessions), `run` (each run's copies of what Paperclip hands it) and `tasks` (a working folder per task). The home is root-owned and sticky and the last three belong to root or Paperclip, so the agent cannot swap one for a link to somewhere else. `aweborn` is in each agent's group and may `sudo` to an agent user; not the reverse.
- **The switch** ([claude-switch.sh](./agent-user/claude-switch.sh)), installed as the machine's `claude` command. The real Claude Code is at `/usr/local/lib/aweborn-agents/real/claude`. With nothing special set it starts Claude Code as before. When a run has `CLAUDE_CONFIG_DIR=/srv/aweborn/agents/<role>/claude` it starts Claude Code as `agent-<role>`. After an npm update of Claude Code, run the setup script again to put the switch back.
- **The fence** ([fence.sh](./agent-user/fence.sh), unit `aweborn-agent-fence.service`). Paperclip's database answers on this machine to anyone who knows its standard password. An nftables rule keeps the agents' users off its port, and the database's socket in `/tmp` is closed to other users (`unix_socket_permissions = 0700` in its `postgresql.conf`).
- **The self-test** ([selftest.sh](./agent-user/selftest.sh)): `sudo aweborn-selftest engineering`. Without Paperclip and without calling the model, it runs a list of checks as the agent's user (what it can write, what it must not reach, the database, `sudo`), checks that Paperclip's own service manager is in the agent's group (started before the user existed, it is not, and real runs fail while every other check passes), and tests that stopping a run stops the agent's processes. The setup script runs the short form for every role; the rebuild drill runs the full one for every role.

### Turning it on for one agent

Dashboard → the agent → Harness / Runtime: set Working directory to `/srv/aweborn/agents/<role>/aweborn.org`, add the variable `CLAUDE_CONFIG_DIR` = `/srv/aweborn/agents/<role>/claude`, save, Run test. Then the agent's menu → Reset sessions (its old sessions are in `aweborn`'s settings and cannot be continued). To undo: remove the variable and set the folder back to `/srv/aweborn/aweborn.org`.

### What Paperclip assumes, and what the switch does about it

Paperclip assumes an agent is the same Linux user as itself. Each row was found by a run that failed, or by reading Paperclip's code.

| Paperclip | As another user | The switch |
| --- | --- | --- |
| Lets an agent resume only when its start-up test passes; the test runs the `claude` on its own PATH, never a command set on the agent | A launcher set as the agent's command is refused | It is that `claude` |
| Hands Claude Code three paths in its own home: instructions, tool settings, skills | "Permission denied" at start | Copies them to `run/<id>/`, read-only |
| Gives each run a private scratch folder in `/tmp` | Claude Code cannot make its temporary folder | Shares the folder with the agent's group, once, before the agent can write to it |
| Starts a task without a repository in a private folder in its own home | Claude Code cannot enter its own working directory: every command exits 1 with no output | Works in `tasks/<task>/<attempt>` in the agent's home |
| Points `AGENT_HOME` at a copy of the agent's own files in its home | Unreadable | Copies it. **Changes there are not sent back** |
| Points `GH_CONFIG_DIR` at its own GitHub settings | Unreadable, and not the agent's | Points it at the agent's home. Also sets `AWEBORN_REPO` to the agent's copy of the repository |
| Stops a run by signalling the process group it started | It may not signal another user's processes | Stays as the parent; a watcher on the agent's side ([watch.sh](./agent-user/watch.sh)) stops everything of the run when the switch ends |
| Holds a task's next message until that process group is empty | A watcher left in the group would hold every task for seconds | The watcher runs in a session of its own |

### GitHub for an agent

**In use since 2026-12-23** ([engineering-setup.md](../../docs/operations/engineering-setup.md)). That morning Alex made the App with `infra/github/create-agent-app.sh engineering` (App id 6363285, installation id 196572475; neither is a secret), and its key and numbers are on this machine. A role with no settings file has no App: the token script answers nothing for it and its runs start without a token. How it works:

- Engineering reaches GitHub as the GitHub App `aweborn`. An App has one long-lived secret, its private key, and trades it for tokens that last about an hour.
- **The key belongs to root.** `/etc/aweborn/github-app/engineering.pem` (mode 400), beside `engineering.env` with `APP_ID`, `INSTALLATION_ID` and `REPO`. Neither the agent's user nor `aweborn` can read it, so it is not in the nightly backup. It is a secret that can be reissued: to replace it, or after a rebuild, press "Generate a private key" on the App's page and run `infra/github/create-agent-app.sh engineering --key-file <the downloaded file>` ("If the machine is lost", step 5).
- **The agent gets only a token.** [github-token.sh](./agent-user/github-token.sh) runs as root through one `sudo` rule that lets an agent's user run that script and nothing else, with no arguments. It signs a request with the key and asks GitHub for a token limited to this repository and to Contents and Pull requests. `as-agent.sh` puts the token in `GH_TOKEN` at the start of a run. Each token it hands out is written to the system log. A run that outlasts its token asks again the same way, in front of the one command that needs it (`GH_TOKEN="$(sudo -n /usr/local/lib/aweborn-agents/github-token.sh)" git push`); the role file tells the agent so since 2026-12-23, when its first run went past the hour. Tried that day as `agent-engineering` (`gh api` answered with the new token), and from 13:49 the agent did it itself, several times. The task page in the dashboard shows this as `GH_TOKEN="***REDACTED***"`: it hides whatever follows `GH_TOKEN=`, and no session file of the agent holds a token-shaped string (counted with `grep`, nothing printed).
- **Why root and not the agent's own home:** code the agent runs (an install script, say) can read whatever the agent can. A token it steals stops working within the hour; a key would work from anywhere until someone noticed.
- **Tested** against a stand-in for GitHub that checks the signature, the times and the request: issued, refused, unreachable, a role with no App, not through sudo, a wrong caller, an argument, a settings file with a command in it. **Against GitHub itself, 2026-12-23:** as `agent-engineering`, [`infra/github/prove-lock.sh`](../../infra/github/prove-lock.sh) got a token, was refused a push to `main` and a push that changed a workflow file, opened two pull requests, asked for auto-merge with `gh pr merge --auto --squash`, and watched one merge and deploy and the other, under a protected path, stay open. Run it again after anything that changes the App, the rules on `main` or this part of the machine. Without `--merge` it leaves nothing behind.
- **What the App is installed on cannot be seen from here.** The token is asked for this one repository, so it looks the same whether the App is installed on this repository or on every repository of the organization. On 2026-12-23 it was on all three: GitHub's install page offers "All repositories" first. Narrowed the same morning (the organization's settings → GitHub Apps → aweborn → Repository access). `create-agent-app.sh` now reads the installation back and does not go on until it says "selected".
- **Git:** once `engineering.env` also holds `BOT_NAME` and `BOT_ID`, the setup script gives the agent's user its commit name (`aweborn[bot]`) and a git credential helper that answers with the run's `GH_TOKEN`. With no token git gets no answer and a push fails.
- **The self-test covers it:** an agent's user cannot use `sudo` for a command of its choosing, may ask for a token, and cannot pass the token script an argument.
- **Limit:** `aweborn` may run any program as an agent's user, because Paperclip needs that. So whatever runs as `aweborn`, the four shared agents included, can ask for a token the same way. That ends when they have their own users.

### Limits

- **An agent's notes in `AGENT_HOME` do not survive the run.** Notes belong in the repository or the private folder anyway.
- **The watcher is for accidents, not for a process that hides.** A program that clears its environment and detaches can outlive its run. Nothing here uses a control group.
- **Outside code an agent runs sees that agent's own environment**, which holds the Claude sign-in token and the agent's Paperclip key. Separate users protect the other agents and Paperclip, not the agent from what it runs. Claude Code documents two protections: `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`, which removes credentials from the environment of the commands it starts and puts them in their own process namespace, and its command sandbox. Neither has been tried here. Found on this machine on 2026-12-22: `bubblewrap` and `socat` are not installed, and Ubuntu 24.04 does not let an ordinary user make a user namespace (`kernel.apparmor_restrict_unprivileged_userns` is 1; `unshare --user` fails for `agent-engineering`), so both need packages and probably an AppArmor allowance first. The scrub would also remove a variable named like `PAPERCLIP_API_KEY` from the agent's own commands; whether the agent still reaches Paperclip then is the first thing to try.
- **An upgrade of Paperclip or Claude Code can break any row of the table.** After one: the self-test, then one small task for an agent that uses the switch.
- **A task whose earlier run could not be shown to have stopped stays held** ("Retry is waiting for Paperclip to verify that the previous execution stopped"). AWE-33, the first trial's task, ended that way after its queued retry was cancelled by a pause. Start a new task instead.
- **The other four agents are not moved.** Their tools read sign-ins from `aweborn`'s home (`~/.config/aweborn`, the rclone settings), and the two Drive folders are mounted for `aweborn` alone. Each needs its own answer before that agent can leave the shared user.
- **Root no longer runs the shared copy of the repository** (fixed 2026-12-22; see "The stack"). What is left: the first lines of the script in the shared copy still run as root if someone starts it there by hand, so use `sudo aweborn-setup`. And root's copy comes from `main` on GitHub, so it is as trustworthy as what may reach `main`.

## Not solved yet

- **The server's `gh` is old (2.45.0, from Ubuntu's archive).** `gh pr edit` and a plain `gh pr view` fail on it for any pull request, with "Projects (classic) is being deprecated … (repository.pullRequest.projectCards)": that version asks GitHub for something GitHub no longer answers. Found 2026-12-23 when the engineering agent's identity could not label a pull request that way. Everything the agent is told to use works (`gh pr create`, `gh pr merge --auto --squash`, `gh pr view --json`, `gh pr checks`, `gh api`; the role file has the list), so nothing was changed. The fix, when wanted: have the setup script install `gh` from GitHub's own package source instead, the way it installs Chrome, and run the rebuild drill.
- **Separate Linux users for the other four agents**, and the limits listed under "Separate users" above. Engineering has its own user.
- **Controlling Paperclip or this machine from a cloud session** without Alex's Chrome ([working-without-the-dashboard.md](../../docs/operations/working-without-the-dashboard.md)).
- **What the engineering agent needs here:** [engineering-setup.md](../../docs/operations/engineering-setup.md). The tools are in place since 2026-12-22 (`gh`, a compiler and make, Google Chrome) and GitHub's side since 2026-12-23 (the App, the lock on `main`). The agent runs since that afternoon, when a task is assigned to it.
- **This machine is slow at drawing the 3D scene.** With Chrome drawing in software, `scripts/verify/rig/check-first-minute.mjs` took 81 and 85 seconds here against 25 in a Claude session's sandbox at the same commit, and three of its eighteen checks failed here both times and passed there: "letting go stops the star" at both phone sizes, and the stick and drag comparison at one. All three measure time. So a timing check that fails here says nothing yet about the game. **And one that passes here can be wrong too** (2026-12-23): the HUD is redrawn when the speed, the keys or the FPS number change, and at this machine's 4 to 10 frames a second the FPS number changes all the time, so a part of the HUD that is not redrawn often enough looks fine here. The engineering agent's walkthrough for pull request #11 passed here and failed 3 of 72 in a session's sandbox at about 48 frames a second. Ways out, none chosen: run the walkthroughs in the pull request's checks on GitHub's machines; a larger instance; checks that count frames, not milliseconds.

## History

| Date | Change |
| --- | --- |
| 2026-12-28 | **Alex's Gmail, read only, is connected** ([staff-gmail.md](../../docs/operations/staff-gmail.md)). The setup script's new part was installed at 15:12 Eastern (the user `aweborn-gmail`, `gmail-read`, `aweborn-gmail-auth`), Alex approved the sign-in, and Stief read real mail with it (AWE-113). Seen from `agent-engineering`: the user is in no group but its own, and that user is refused by the tool. Not recorded: whether the self-test or the rebuild drill ran afterwards. A later change to `gmail-read` needs `sudo aweborn-setup` again to reach the machine |
| 2026-12-27 | **Written, not yet run on this machine:** the setup script makes a Linux user `aweborn-gmail`, one `sudo` rule that lets `aweborn` run `gmail-read` as that user, and the command `aweborn-gmail-auth`, so that Stief can read the mail under one label of Alex's Gmail without any agent holding the sign-in ([staff-gmail.md](../../docs/operations/staff-gmail.md), AWE-90). The self-check has two new lines: an agent's own user cannot reach that folder or start that program. To do after the merge: `sudo aweborn-setup`, the sign-in, and the rebuild drill |
| 2026-12-23 | **Engineering's first real run, from 12:30** ([engineering-setup.md](../../docs/operations/engineering-setup.md), "The first run"). Resumed in the dashboard at 12:28; task AWE-47 was assigned at 12:30 and the run started within seconds as `agent-engineering`, with two tokens issued at 12:30:51 (every run asks twice; why is not looked into). From this machine it opened pull requests #9 and #10, asked for auto-merge and saw both merge and deploy, then opened #11 with the label `needs-alex`. Its one turn went on until about 14:42, two hours and twelve minutes, past the life of its token, much of it waiting for walkthroughs: the rig's start script never returned when its output was piped (fixed in `c1c9d1d`), and the machine draws slowly. At 4 to 10 frames a second it also passed a walkthrough that fails on a faster machine ("Not solved yet", last entry). #11 was reviewed in three rounds from a session's sandbox, fixed by the agent each time, and merged at 14:55. Paperclip was not restarted (running since 2026-12-22 16:14) |
| 2026-12-23 | **Engineering's GitHub identity works from this machine, and `main` is locked.** Alex made the App at 09:34 with `create-agent-app.sh`; it was left installed on all three repositories of the organization and was narrowed to this one at about 10:00. At 10:32, as `agent-engineering` in its own copy, `infra/github/prove-lock.sh` held on all seven points: the token reaches this repository only; a push to `main` refused; a push changing a workflow file refused; auto-merge asked for with `gh pr merge --auto --squash`; pull request #5 under a protected path still open 45 seconds after its checks ended (then closed by the script); pull request #6 merged by itself as `89d0aa2`; that merge started a deploy, which succeeded. Six tokens were issued that morning, all in the system log (`journalctl -t aweborn-github-token`). Paperclip was not restarted (running since 2026-12-22 16:14). Record: [docs/sessions/2026-12-23-main-locked.md](../../docs/sessions/2026-12-23-main-locked.md) |
| 2026-12-23 | **The first scheduled backup since the alarm was added ran at 03:17** (archive `paperclip-20261223-081725`, copy to Drive, 12 seconds, no error). The alarm `aweborn-ops-backup-missing` went from "insufficient data" to OK at 20:15 on 2026-12-22 and its email reached Alex |
| 2026-12-22 | **The tools Engineering needs, 20:37 to 21:05 Eastern, through the setup script.** Google Chrome 159 from Google's apt repository (Ubuntu has Chromium only as a snap, which will not run for a user whose home is outside `/home`); the step cannot stop a rebuild. A compiler and make, after the project's own install failed for `agent-engineering` with "not found: make" (`better-sqlite3` is built from source). Then, as `agent-engineering` in its own checkout: `npm ci`, typecheck and all 243 tests in `server/sync-service`; `npm ci`, lint and build at the root (26 seconds for the build); headless Chrome with WebGL 2; the verify rig and `check-first-minute.mjs`, 15 of 18 (see "Not solved yet": the machine is slow at 3D). The first Chrome install hung at apt-get's last step ("Learned on this machine"); the package was in, and ending the stopped process let the script finish. Paperclip was not restarted (running since 16:15:04). Added after the drill of 20:10, so first boot has not run these two steps yet |
| 2026-12-22 | **Rebuild drill passed with the agents' users, 20:10 to 20:36 Eastern** (`infra/test-ops-rebuild.sh --fresh`, which first removed the machine the 19:21 run had kept). First boot ran from root's own copy at `cd88a7b` and for the first time included the GitHub token wiring: the two Drive folders came up closed (700, `aweborn`), Claude Code was 2.1.354, the sudo rules parsed, and first boot's own quick self-test passed for all five roles (it had failed for all five at 19:21). Bootstrap complete at 20:31:02; restore of `paperclip-20261223-002344` from 20:31; the full self-test for each role from 20:32:47; the machine left the Tailnet at about 20:35:30, which the script does only after a pass. Watched from a shell on the test machine, reading only. Not seen from there: the drill's own printed lines on Alex's Mac (the counts, and `deleted` for the stack) |
| 2026-12-22 | **Rebuild drill, 19:21 to about 19:50 Eastern: the restore passed, the new step 5 did not.** Restored from `paperclip-20261223-002344` (made at 19:23 Eastern, the first backup that also reported to CloudWatch): 5 agents, 39 tasks, 6 routines, 8 secrets, same secrets key, the copy quiet. First boot ran from root's own copy and installed the switch, the fence and the two root commands. Then the agents' self-test failed for all five roles on the same two lines: an agent's user could open `/srv/aweborn/drive` and `/srv/aweborn/ops-write`. On this machine those are Drive mounts that only `aweborn` can enter; on a machine where Drive is not connected they were plain folders open to everyone (empty there, so nothing was exposed). **Fixed in the setup script: an unmounted mount point is closed (700).** On this live machine the folders underneath the two mounts were open too. Closed at 20:14 the same evening: with no agent running, both mounts were stopped for about ten seconds, the two empty folders set to 700, and the mounts started again. Drive lists as before for `aweborn` (20 and 6 entries), the quick self-test for Engineering passes, Paperclip was not touched. Also found: the rebuilt machine installed Claude Code 2.1.356 while this one runs 2.1.354, because the version was not pinned. It is pinned now. The drill gained `--fresh` and `--delete` for a test machine that `KEEP=fail` left up |
| 2026-12-22 | **Root runs the setup script and the self-test from its own copy of the repository** (`/usr/local/lib/aweborn-agents/repo`), through `sudo aweborn-setup` and `sudo aweborn-selftest`. Run on this machine at about 19:09 Eastern: the script handed over to root's copy, finished with exit 0, the short self-test passed for all five roles and the full one for Engineering, `aweborn` cannot write root's copy, and Paperclip was not restarted (running since 16:15). Not yet run at a first boot |
| 2026-12-22 | Evening, four things. **The rebuild drill now tests the agents' users:** step 5 runs the self-test in full for every role on the rebuilt machine, and `KEEP=fail` keeps a test machine whose drill did not pass. The self-test uses the machine's own address and checks that Paperclip's service manager is in the agent's group; on this machine it passes for all five roles. **The drill has not yet been run with that step.** **The Drive copy's failure is explained and fixed:** `sort \| head -1` under `pipefail` stops the script once the folder's listing is longer than `sort` hands over in one write (98 files that evening). The run at 18:35 Eastern, with the fix, copied to Drive and put `paperclip-20261222-233507` in S3; it was also the first backup after the database socket was closed to other users. **An alarm for a backup that stops, and a wider infra check, are written and not applied:** both wait for `infra/apply-stack.sh aweborn-ci aweborn-backups` on Alex's Mac. Until then `backup.sh` logs that it could not report, and the backup is unaffected. **Pull request checks for Engineering** exist (`pr-check`, `paths`); nothing requires them until the ruleset on `main` does ([engineering-setup.md](../../docs/operations/engineering-setup.md)) |
| 2026-12-22 | **One run at a time for every agent** (`maxConcurrentRuns` 20 → 1, set in Paperclip at Alex's word). On its first evening Grants ran three times at once and two runs wrote the same tracker file. Grants turned on the same evening: tasks AWE-5, AWE-36, AWE-37 |
| 2026-12-22 | **Engineering runs as its own Linux user** (`agent-engineering`): switch, fence and self-test in [agent-user/](./agent-user/); proved in task AWE-35. The agent is paused again. The rules every agent reads now say to pull in `$AWEBORN_REPO` |
| 2026-12-22 | A Claude session gets a shell here through Tailscale's browser SSH console ("Getting in"). Used for everything in the row above |
| 2026-12-22 | **Rebuild drill passed** (`infra/test-ops-rebuild.sh`, about 14:40 to 15:15 Eastern). A throwaway `aweborn-ops-test` was built from the template, the backup `paperclip-20261222-193557` was restored onto it as a quiet copy, and it matched the live server: 5 agents, 31 tasks, 6 routines, 8 secrets, same secrets key; Paperclip answered `ok`. The test stack and its Tailnet device are gone. Not covered: running an agent on the copy, the Drive mounts |
| 2026-12-22 | Backups to S3 turned on with `infra/set-ops-backup-key.sh`: put-only IAM user, encryption key made in `~/keys`, first archive uploaded (2.6 MB). The per-role Linux users were created on the live machine in the same run. **The older Drive copy failed in that run** with no message; cause found and fixed that evening (top row) |
| 2026-12-22 | First-boot script creates a Linux user, home, repository copy and launcher for each agent role. Not yet used by any agent |
| 2026-12-22 | This page rewritten for the AWS machine. The home server's runbook and its two setup scripts moved to [history/](./history/home-server-2026-12.md) |
| 2026-12-22 | Home server retired: its Paperclip data and tokens deleted, its device removed from the Tailnet |
| 2026-12-22 | Tailnet names swapped: this machine is `aweborn-ops` |
| 2026-12-22 | Cutover from the home server at about 11:57 Eastern with `move-to-aws.sh`; post-move checks passed in real runs (AWE-26, AWE-27) |
| 2026-12-22 | First boot fixed (`umask 022`) and completed by hand; 4 GB swap added |
| 2026-12-21 | Stack `aweborn-ops` created; Tailnet `tag:ops`, its SSH rule and OAuth client set up |
| 2026-12-18 to 2026-12-21 | On the home server: Paperclip installed, company imported, agents turned on, Drive, mail, calendar, bank, Stripe and backups connected. Full record: [history/home-server-2026-12.md](./history/home-server-2026-12.md) |

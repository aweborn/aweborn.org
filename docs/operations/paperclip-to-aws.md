# Moving Paperclip to AWS

**Status: done 2026-12-22. Paperclip runs on AWS (stack `aweborn-ops`, Tailnet name `aweborn-ops`, http://aweborn-ops:3100). The home server is retired.**

Alex, 2026-12-21: *"we will have to move this to AWS anyway because it will ensure stability. I have the paperclip service running on a random machine at home that could die at any time."* And: *"move the paperclip install to a lightsail instance and have it all wired up with the infra directory because paperclip is the infra and service that runs the ops of the company."*

This reverses the choice of 2026-12-18 to run on the mini Windows server at home. That machine did its job: everything was set up and proven on it first.

## Order (Alex, 2026-12-21)

1. The counsel agent finishes correcting the compliance calendar (task AWE-16).
2. The engineering agent is set up. It needs more access than it has: a way to push branches, and a decision on merging to `main`. What it needs and the decisions: [engineering-setup.md](./engineering-setup.md).
3. Paperclip moves to a Lightsail instance, defined in `infra/` like every other stack.

## What the move has to carry

| Thing | Where it is now | Note |
| --- | --- | --- |
| Paperclip's database (company, agents, tasks, routines, secrets) | Embedded Postgres on the home server; nightly copy in the private folder's `backups/paperclip/` | Restore from the newest backup. Check that secrets survive a restore; if not, each is reissued from the table in [ops/server/README.md](../../ops/server/README.md) |
| Agent definitions | `ops/company/` in this repository | Already the source the agents read at each run |
| Tools and skills | `ops/tools/`, `ops/company/skills/` | Come with the repository clone |
| Drive mounts (read copy, writable copy) | rclone on the home server, a service account key and Alex's own sign-in | The sign-in has to be done again on the new machine |
| Calendar and Meet token | `~/.config/aweborn/` on the home server | Alex's consent again, or move the token file |
| The Claude subscription token, mail, bank, Stripe and Drive keys | Paperclip's secrets | See the first row |
| Version | `2026.1214.0`, updated only on purpose | Install the same version first; update afterwards as its own step |

## The path (worked out 2026-12-21)

Alex, 2026-12-21, later: *"Maybe we can knock that out sooner than later."* This puts the move ahead of turning on engineering, which then starts on the new machine ([engineering-setup.md](./engineering-setup.md), decision 3).

**What Paperclip itself needs for a move** (from a hosting company's migration guide, read 2026-12-21; not yet tried by us): a database dump made with `paperclipai db:backup --dir <folder>`; the instance folder `~/.paperclip/instances/default` without `db`, `logs`, `data/backups`, `config.json`, `.env` and `runtime-info.json`, which leaves `secrets/master.key` and the stored files; the same Paperclip version or newer on the new machine; the old one stopped so no agent runs twice. `config.json` is not carried: the new machine keeps its own port, hostnames and database settings. With `master.key` carried, every secret in the table in [ops/server/README.md](../../ops/server/README.md) keeps working and none has to be made again.

### Pieces in this repository

| Piece | What |
| --- | --- |
| `infra/cloudformation-ops.yml`, stack `aweborn-ops` | A Lightsail instance of its own (Ubuntu 24.04, 4 GB), no public ports except the Lightsail browser console's SSH, the same IMDS hardening and hands-free Tailnet join as `aweborn-vps`, tagged `tag:ops`. Registered in `infra/cfn-preview.sh` so the weekly check covers it |
| `ops/server/setup-lightsail.sh` | What the instance runs at first boot, replacing `bootstrap.ps1` and `setup-wsl.sh`: Node.js 24, Paperclip pinned at `2026.1214.0`, Claude Code, `rclone` and `fuse3`, `gh`, Chromium, the clone at `/srv/aweborn/aweborn.org`, the systemd units already in `ops/server/`, telemetry off |
| `ops/server/move-to-aws.sh` | The cutover, run once: stop Paperclip at home, `db:backup`, pack the instance folder and the two token folders (`~/.config/rclone`, `~/.config/aweborn`), copy machine to machine over the Tailnet, restore, fix ownership, start, check |

### Steps

1. **Build and review** the pieces above. No effect on anything running.
2. **Create the stack.** Applying is by hand, as for every stack (HANDOFF → Infrastructure stacks). The machine comes up empty, on the Tailnet as `aweborn-ops-aws` (`aweborn-ops` is the home machine until cutover).
3. **Rehearse** with last night's dump from the private folder's `backups/paperclip/`: restore it on the new machine and open the dashboard. This proves the restore works on the built-in database before the home machine is touched. Secrets will not decrypt in the rehearsal, because the key has not moved yet; that is expected.
4. **Cutover**, at a time when no run is in progress (check-ins are at 8:05, 10:05, 13:05 and 16:05 Eastern, plus the weekday roles): run `move-to-aws.sh`. About half an hour with the agents off.
5. **Check on the new machine:** health endpoint; one on-demand Chief of Staff run; she reads the private folder and writes a file under `ops/`; `staff-mail`, `staff-calendar` and `staff-bank` each answer; the nightly backup timer is listed. Then turn the routines back on.
6. **Retire the home machine:** stop and disable Paperclip there, give the name `aweborn-ops` to the new machine, remove the old device from the Tailnet, delete `~/.paperclip`, `~/.config/rclone` and `~/.config/aweborn` on it. Keep it stopped but intact for a few days first, as the way back.

### What gets better by itself

- The machine restarts and comes back without anyone signing in to Windows.
- The KVM is no longer part of anything.
- Engineering can be given its own Linux user from the first day.

## Progress

| Date | What |
| --- | --- |
| 2026-12-21 | Stack template, first-boot script and cutover script written and pushed. Not run on a real machine |
| 2026-12-21 | Tailnet: `tag:ops`, its SSH rule and tests saved; OAuth client for `tag:ops` created (HANDOFF → Tailscale). Its secret was copied to Alex's clipboard for `~/keys`, not read by the session |
| 2026-12-21 | Stack `aweborn-ops` created by Alex. The machine joined the Tailnet as `aweborn-ops-aws` (`tag:ops`), but its first boot stopped in step 5 with no error shown |
| 2026-12-22 | Cause found: Ubuntu gives a new user umask 002, and Paperclip's server package then rejects its bundled Copilot binary as group-writable ("Copilot executable has unsafe permissions"), which fails the whole install; under `npx` nothing is printed. Fixed with `umask 022` in `setup-lightsail.sh`. Rerun by hand: all six steps passed, the empty Paperclip is active and healthy. A 4 GB swap file was also added (not the cause; kept as headroom) |
| 2026-12-22 | **Cutover done, about 11:57 Eastern**, with every agent idle or paused. `move-to-aws.sh check` passed (2026.1214.0 on x86_64 both sides; instance folder 232 MB), then `send`: final dump taken, Paperclip stopped at home, folders streamed over the Tailnet. On the new machine: service active, health `ok` with `bootstrapStatus: ready`, both Drive mounts answer, backup timer listed for 03:17. At home the service and backup timer are stopped and **disabled**, so a restart there cannot start a second copy. Run through the KVM's web page from a session |
| 2026-12-22 | **Names swapped in the Tailscale admin console (about 12:05):** the AWS machine is now `aweborn-ops`, so the dashboard is http://aweborn-ops:3100 again and existing sign-ins carry on; the home machine is `aweborn-ops-home`. The names are set in the console, not on the machines ("auto-generate from OS hostname" is off for both). The stack's `TailnetHostname` parameter still says `aweborn-ops-aws`; it only matters at a rebuild |
| 2026-12-22 | **Checked by real runs (AWE-26, AWE-27), all seven OK:** `git pull`; private folder read, incoming mail listed; a file written under `ops/` and read back; `staff-mail` inbox list; `staff-calendar` list; Treasurer Agent's `staff-bank` and `staff-stripe`. Not checked: `staff-sheets`, `staff-aws-costs` |
| 2026-12-22 | **Home machine retired (about 12:20), on Alex's word:** *"please perform both those last steps… there is nothing special about that home box anymore"*. On the home server the two Drive mount services were stopped and disabled, and `~/.paperclip`, `~/.config/rclone` and `~/.config/aweborn` were deleted (checked: all three gone). `aweborn-ops-home` was removed from the Tailnet. There is no way back to the home server; the AWS machine holds the only copy of the instance and of `master.key`, with the nightly database dump in Drive |
| 2026-12-22 | Loose ends closed: [ops/server/README.md](../../ops/server/README.md) rewritten for the AWS machine (the home server's page and scripts are in `ops/server/history/`); the template's `TailnetHostname` default is `aweborn-ops`. Still open: separate Linux users, and restoring the database from a dump, which has no command in this Paperclip version |

## Decisions (Alex, 2026-12-21)

| Decision | Alex's words |
| --- | --- |
| The move comes before engineering is turned on | *"Maybe we can knock that out sooner than later"* |
| Reached over the Tailnet only, to start | *"tailnet only to start"* |
| The keys move with the machine; nothing is made again. `master.key` and the token files go from the old machine straight to the new one and are deleted at home, so one copy exists | *"please just move them, I would hate to remake everything I did this morning"* |
| 4 GB instance (`medium_3_0`) | *"4GB memory to start"* |
| Its own instance, with its own Tailnet tag, `tag:ops`, so the CI grant to `tag:server` does not reach it | *"a new tag would make sense. Something like aweborn-ops"* |

## Still open

- **Separate Linux users** for Paperclip and for the agents, which the [audit](./paperclip-audit.md) asked for and the home server never got. Whether Paperclip can start an agent as another user is not checked.
- **A public address later**, so a Claude session in the cloud can call Paperclip's API without Alex's Mac. See [working-without-the-dashboard.md](./working-without-the-dashboard.md).
- **That the treasurer agent sees the new line** in the AWS bill.

## Also wanted

An article for Alex's portfolio on how this automated company was set up (Alex, 2026-12-21). The session notes in `docs/sessions/` from 2026-12-18 onward, the audit, and the decision tables in this folder are the raw material. Not started.

# Moving Paperclip to AWS

**Status: decided 2026-12-21, not started.** Parent: [Operations roadmap](./README.md).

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

## Decisions to take when it starts

- **Who can reach it.** Today the dashboard is on the Tailnet only. On AWS it can stay that way (the existing VPS already joins the Tailnet by itself, see `phases/ops-tailscale-autojoin.md`), or get a public HTTPS address behind proper access control so that a Claude session in the cloud, a phone included, can call its API. See [working-without-the-dashboard.md](./working-without-the-dashboard.md).
- **Its own instance, or the existing VPS.** The VPS runs the game's world server; the agents hold keys to the bank records. Separate machines keep a fault in one from reaching the other.
- **Separate Linux users** for Paperclip and for the agents, which the [audit](./paperclip-audit.md) asked for and the home server never got.
- **Size and cost**, and that the treasurer agent sees the line.

## Also wanted

An article for Alex's portfolio on how this automated company was set up (Alex, 2026-12-21). The session notes in `docs/sessions/` from 2026-12-18 onward, the audit, and the decision tables in this folder are the raw material. Not started.

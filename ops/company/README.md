# Aweborn's operating company

The public half of the agent organization: who the agents are, what each may do alone, and what waits for a person. Paperclip imports this folder as a company. The plan and the decisions behind it: [docs/operations/agent-organization.md](../../docs/operations/agent-organization.md). The server it runs on: [ops/server/](../server/README.md).

**Status (2026-12-20): imported into Paperclip on the server. The Chief of Staff is live on its check-in schedule and passed the first-run check; the other four agents were ready but paused (since then: treasurer and counsel on 2026-12-21, grants on 2026-12-22, engineering on 2026-12-23). Agents can read the private folder and write under `ops/` ([server runbook](../server/README.md)).** Imported tasks arrive as `backlog`; an agent starts one when it is moved to `todo`.

| Path | What |
| --- | --- |
| [COMPANY.md](./COMPANY.md) | The company: mission, who is who, the one rule |
| [agents/](./agents/) | One folder per role. `AGENTS.md` is the role's whole definition and its instructions |
| [skills/aweborn-rules/](./skills/aweborn-rules/SKILL.md) | The rules every agent follows |
| [tasks/](./tasks/) | Starter tasks. `digest` recurs |
| [memory/](./memory/README.md) | Public lessons, by role |
| [references/role-template.md](./references/role-template.md) | The shape of a role file |
| [.paperclip.yaml](./.paperclip.yaml) | Paperclip settings: adapter, heartbeat interval, monthly budget |

## Roles

| Role | For | Reports to |
| --- | --- | --- |
| [Chief of staff, "Stief"](./agents/chief-of-staff/AGENTS.md) | Alex's queue and digest; board meeting logistics; the shared record; the only role that communicates outside the company | Alex (the board) |
| [Grants](./agents/grants/AGENTS.md) | Funding pipeline and drafts | Chief of staff |
| [Engineering](./agents/engineering/AGENTS.md) | Approved product work | Chief of staff |
| [Treasurer agent](./agents/treasurer-agent/AGENTS.md) | Books, accountant's pack, finance review, draft budget | Chief of staff |
| [Counsel agent](./agents/counsel-agent/AGENTS.md) | Page and agreement review, policies, compliance calendar | Chief of staff |

Not written yet: correspondence, outreach, ideas, reviewer. "Reports to" is Paperclip's org chart: the chief of staff hands out and collects work. It does not approve or rewrite another role's work.

"Treasurer agent" and "Counsel agent" are working names. The Treasurer in the [Bylaws](../../docs/governance/bylaws.md) is a person elected by the board; the agent does that officer's preparation and never signs as them.

## Public and private

This folder is public. Everything the agents produce is private and lives in Aweborn's Google Drive folder: [docs/operations/private-folder.md](../../docs/operations/private-folder.md).

## Changing a role

Edit the role's `AGENTS.md` in a pull request that Alex merges, then re-import the package. The running company should always be rebuildable from this folder.

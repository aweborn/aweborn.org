# Operations roadmap

> **What this is.** The plan for running Aweborn as an organization: the work that is not the game or the website. Grants, money, mail, the board, outreach, and the agents that should carry most of it.
>
> The product has its own plan tree ([MASTER_PLAN.md](../../MASTER_PLAN.md) → [PLAN.md](../../PLAN.md) → [phases/](../../phases/README.md)), and [ROADMAP.md](../../ROADMAP.md) is the product's design bible. This file is the same idea for operations: start here, find the track, follow the link to its home.

**Status (2026-12-08): first draft, written by an agent from a chat with Alex. Nothing in it is decided unless a Decisions table says so.**

## Why it exists (Alex, 2026-12-08)

> *"We need something like a meta roadmap for things that aren't the website, but for the business operations."*

> *"I don't want to ensure this thing keeps running forward, I want to visit it when I have time and energy because I like the tinkering, but I still want it to make progress and grow."*

Alex works full-time and studies part-time. Grant work, replies to people and drafts are falling behind. The goal of this roadmap is an organization that moves while he is away and waits for him without breaking.

## Start here

**Dated (Alex, 2026-12-08): the board's annual meeting is to be held in January 2027.** The chief of staff and the treasurer agent matter most because of it. No agent is running yet, so until one is, the meeting's preparation is done by hand from their role files.

**Next up (2026-12-18): install Paperclip on the mini Windows server and import the company.** Runbook: [ops/server/](../../ops/server/README.md). The company: [ops/company/](../../ops/company/README.md). Where private work goes: [private-folder.md](./private-folder.md). Paperclip is installed and running; the board account and the import are next. Session record: [docs/sessions](../sessions/2026-12-18-paperclip-company.md).

## Tracks

One row per area of the business. Each fact has one home: this table gives the state in a line and links to where the detail lives. A track with no home yet gets its own file in this folder when work on it starts.

| Track | State (2026-12-08) | Next step | Home |
| --- | --- | --- | --- |
| **Agent organization** | 🟡 Running at `http://aweborn-ops:3100`. Chief of Staff live on a schedule since 2026-12-20 and passed its first-run check; treasurer and counsel on since 2026-12-21, grants since 2026-12-22, engineering since 2026-12-23 (it runs when a task is assigned); agents read the Drive folder and write under `ops/` | Grill the open questions, correct the draft roles, run a small pilot | [agent-organization.md](./agent-organization.md), [ops/company/](../../ops/company/README.md), [paperclip-audit.md](./paperclip-audit.md), [staff-mail.md](./staff-mail.md), [staff-calendar.md](./staff-calendar.md) |
| **Grants and funding** | 🔴 Behind. Grants are the main path to paying people (business plan §7), and no pipeline exists | A tracker of opportunities and deadlines; first drafts | No home yet. [BUSINESS_PLAN.md §7](../BUSINESS_PLAN.md#7-revenue--scenarios-monthly-baseline-assumptions) has the strategy |
| **Correspondence and support** | 🔴 Behind. Mail to `hello@` and `privacy@` forwards to Alex's inbox and replies are slow | Sorted mail with drafted replies waiting for approval | No home yet. Mail setup: [CONFIG.md](../../CONFIG.md) |
| **Finance and accounting** | 🟡 Bank and accountant in place. AWS now billed to Aweborn | Monthly pack for the accountant; finish the AWS move leftovers | [aws-move.md](../aws-move.md); CPA questions in [BUSINESS_PLAN.md §9](../BUSINESS_PLAN.md#9-open-questions-for-the-attorney--cpa) |
| **Governance and board** | ✅ In force since 2026-11-19 | **Annual meeting in January 2027:** date, notice, agenda, finance review, draft budget, minutes. Post the filed documents after redaction | [governance/](../governance/README.md); meeting logistics in [roles/chief-of-staff.md](../../ops/company/agents/chief-of-staff/AGENTS.md); [shared-record.md](./shared-record.md) |
| **Legal and compliance** | 🟡 Public pages went live without the lawyer pass | Lawyer reads the changed pages; attorney questions in the business plan | [legal/](../legal/2026-11-game-layer-pages.md); [BUSINESS_PLAN.md §9](../BUSINESS_PLAN.md#9-open-questions-for-the-attorney--cpa) |
| **Cards and outreach** | 🟡 Cards exist; events and card machines are being planned | Plan the first placements and events | Product side: [Phase 08](../../phases/08-nfc-trading-cards.md). Operations side: no home yet |
| **Marketing and publishing** | 🔴 Not started | Decide what Aweborn says in public and where | No home yet. Publishing replays is a later product design ([Phase 10](../../phases/10-game-layer.md)) |
| **Infrastructure chores** | 🟡 Several open items | See the rows marked "Ops" | [phases/README.md → Open Design Questions](../../phases/README.md#open-design-questions) |

Status marks follow [phases/README.md](../../phases/README.md#status-legend), plus 📝 for a draft that is waiting on decisions.

## Standing rules for operations

These already hold everywhere in this repository. They are listed here because agents doing operations work will read this file first.

1. **Notes live in the repo, not in chats** ([AGENTS.md](../../AGENTS.md)). Decisions go in a Decisions table with the date and Alex's words.
2. **Private records stay private.** Signed originals, bank and payment details, directors' disclosures and credentials are not posted here ([governance/README.md](../governance/README.md#what-gets-published-and-what-doesnt)). Non-profit admin records live in Aweborn's Google Drive.
3. **Every secret, key and parameter is cataloged** in [CONFIG.md](../../CONFIG.md) in the same change that introduces it.
4. **The public pages move with the decisions** ([phases/README.md](../../phases/README.md#session-protocol)): Terms, Privacy and giving change in the same push as what they describe.
5. **Cards are mission, not merchandise** ([BUSINESS_PLAN.md §7b](../BUSINESS_PLAN.md#7b-cards-the-second-engine)). Anything written for funders or the public uses that framing.

## Decisions

| Date | Decision | Alex's words |
| --- | --- | --- |
| 2026-12-08 | Operations get their own roadmap, separate from the product's | *"a meta roadmap for things that aren't the website, but for the business operations"* |
| 2026-12-21 | Work reaches the agents through the private folder's inbox and the repository, not only the dashboard: [working-without-the-dashboard.md](./working-without-the-dashboard.md) | *"let's remove this dependence on the KVM, browser tab, etc. to control paperclip"* |
| 2026-12-21 | Paper mail is scanned into the inbox and routed by the chief of staff | *"just take pictures of physical mail I get"* |
| 2026-12-21 | Paperclip moves from the home server to a Lightsail instance defined in `infra/`, after the engineering agent is set up: [paperclip-to-aws.md](./paperclip-to-aws.md) | *"paperclip is the infra and service that runs the ops of the company"* |
| 2026-12-22 | Website logins live in Google Password Manager; a session prepares everything and Alex gives one approval: [logins-and-approvals.md](./logins-and-approvals.md) | *"hit a single approve button"* |

## History

| Date | Change |
| --- | --- |
| 2026-12-08 | Folder and first draft created, with the agent organization plan |
| 2026-12-08 | Draft role files added in [ops/company/](../../ops/company/README.md): chief of staff, grants, engineering, treasurer agent, counsel agent |
| 2026-12-08 | Chief of staff runs board meeting logistics; [shared-record.md](./shared-record.md) drafted |
| 2026-12-18 | Roles moved to [ops/company/](../../ops/company/README.md) as a Paperclip company; [ops/server/](../../ops/server/README.md) runbook; [private-folder.md](./private-folder.md) |
| 2026-12-21 | Inbox (paper mail, requests) and "working without the dashboard" added; counsel agent on; treasurer agent given read access to bank, Stripe and costs |
| 2026-12-21 | [engineering-setup.md](./engineering-setup.md): what turning on the engineering agent needs, and three decisions for Alex. Nothing built |
| 2026-12-22 | Paperclip moved to the Lightsail instance `aweborn-ops`; encrypted backups to S3 with a rebuild drill; the engineering agent on its own Linux user ([ops/server/README.md](../../ops/server/README.md)) |
| 2026-12-23 | The engineering agent's GitHub identity (the App `aweborn`) and the lock on `main`: built and proved ([engineering-setup.md](./engineering-setup.md)) |
| 2026-12-23 | The engineering agent resumed at 12:28 and given its first task, AWE-47: two pull requests merged themselves and deployed; a third, labelled `needs-alex`, was reviewed in three rounds and merged at 14:55 ([engineering-setup.md](./engineering-setup.md), "The first run") |

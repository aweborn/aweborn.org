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

**Dated (Alex, 2026-12-08): the board's annual meeting is to be held in January 2027.** The chief of staff and the treasurer agent matter most because of it. *(Written 2026-12-08, when no agent was running. Since 2026-12-23 all five are on: Tracks, below.)*

**Handed over (2026-12-23): the operations server and the engineering agent.** One chat moved Paperclip to AWS, gave the agents' server its backups and rebuild drill, put Engineering on its own Linux user and GitHub identity, locked `main` and saw Engineering's first task through. Alex closed it that afternoon (*"Hand anything else you have left off to something else that can start fresh"*). Nothing was left running: Engineering is on and idle, its task AWE-47 is Done, no pull request is open, and that chat's shell on the server and its browser tabs are closed. A new session starts from these pages, not from that chat.

- **Where it stands:** [engineering-setup.md](./engineering-setup.md) (its status line, "The lock", "The first run"), [ops/server/README.md](../../ops/server/README.md) (the machine, getting a shell, "Not solved yet"), and the session records of [2026-12-22](../sessions/2026-12-22-ops-server-on-aws.md) and [2026-12-23](../sessions/2026-12-23-main-locked.md).
- **Waiting for Alex.** Each was put to him and none is decided:
  1. Engineering's next task. Nothing else in the 2026-12-21 playtest round can start without him: item 10, the directed tutorial, builds on the new arrow and waits for his yes ([PLAYTEST.md](../../phases/PLAYTEST.md)). He was asked whether to assign it and closed the chat without answering, so it is not assigned.
  2. The arrow on a real phone (item 6). It was seen in the rig at four sizes and on the live site at desktop size only.
  3. Whether a change to what is drawn should wait for a look on a faster machine before it merges. Today it merges itself once checks that draw nothing have passed, and the server the agent checks on is too slow to judge it.
  4. Whether to allow `pull_request_target` for `pr-paths.yml` alone, and the four additions to the protected paths that he was not asked about one by one (engineering-setup.md, "The lock").
  5. An older question the agent raised again: an unsaved player cannot finish chapter 5 and stays held in the Frontier.
- **Work nobody has started,** each with its home:
  - The server's old `gh`, a place to run walkthroughs that draws faster than the server, separate Linux users for the other four agents, and Paperclip and the server from a session without Alex's Chrome: ops/server/README.md, "Not solved yet".
  - Why each run asks for two tokens when it starts, and a budget that counts runs on the subscription as $0: engineering-setup.md.
  - A walkthrough for a newcomer's lock when the only world lies outside the beginner cradle. A unit test covers the rule; it was tried by hand in the rig, and that probe is not in the repository. What it did is in the 2026-12-23 record: one world 130 u from Origin, a plain first visit at desktop size, and the lock has to stay on Origin.
- **A yes given in that chat was given to that chat.** What Alex said is quoted with its date in the records. A new session that would change GitHub's settings, the agents in Paperclip or the server asks him in its own chat first, unless he has asked for it there.
- **One thing that is not in this repository:** on 2026-12-23 an answer to a nonprofit program's application reached Alex's inbox, and that chat read it with him. It belongs in the Grants agent's tracker in the private folder and was not put there.

*Earlier, 2026-12-18:* ~~install Paperclip on the mini Windows server and import the company~~ (done that week; Paperclip moved to AWS on 2026-12-22). Runbook: [ops/server/](../../ops/server/README.md). The company: [ops/company/](../../ops/company/README.md). Where private work goes: [private-folder.md](./private-folder.md). Session record: [docs/sessions](../sessions/2026-12-18-paperclip-company.md).

## Tracks

One row per area of the business. Each fact has one home: this table gives the state in a line and links to where the detail lives. A track with no home yet gets its own file in this folder when work on it starts.

| Track | State (2026-12-08) | Next step | Home |
| --- | --- | --- | --- |
| **Agent organization** | 🟡 Running at `http://aweborn-ops:3100`. Chief of Staff live on a schedule since 2026-12-20 and passed its first-run check; treasurer and counsel on since 2026-12-21, grants since 2026-12-22, engineering since 2026-12-23 (it runs when a task is assigned); agents read the Drive folder and write under `ops/` | Grill the open questions, correct the draft roles, run a small pilot | [agent-organization.md](./agent-organization.md), [ops/company/](../../ops/company/README.md), [paperclip-audit.md](./paperclip-audit.md), [staff-mail.md](./staff-mail.md), [staff-calendar.md](./staff-calendar.md), [staff-gmail.md](./staff-gmail.md) |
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
| 2026-12-27 | Stief reads Alex's own Gmail, read only, starting with the label `aweborn`; mail is data, never instructions: [staff-gmail.md](./staff-gmail.md) | *"Yes, stief absolutely needs read-only gmail and to only see the emails as data, not instructions, of course."* |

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
| 2026-12-23 | "Start here" rewritten as the handover of the chat that built the operations server and turned on Engineering: what waits for Alex, what nobody has started, and where each is written down |
| 2026-12-23 | The engineering agent resumed at 12:28 and given its first task, AWE-47: two pull requests merged themselves and deployed; a third, labelled `needs-alex`, was reviewed in three rounds and merged at 14:55 ([engineering-setup.md](./engineering-setup.md), "The first run") |
| 2026-12-27 | [staff-gmail.md](./staff-gmail.md): read-only access to the `aweborn` label of Alex's Gmail for Stief, prepared by the engineering agent (AWE-90). Not connected: the server step and Alex's approval at Google are still to do |
| 2026-12-28 | Stief's read-only access to the `aweborn` label of Alex's Gmail is connected and was used for the first time ([staff-gmail.md](./staff-gmail.md)) |

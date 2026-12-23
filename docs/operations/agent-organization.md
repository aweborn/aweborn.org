# The agent organization

**Status (2026-12-18): the company and the server scripts are written; nothing is installed or running.** Decisions so far are in the table at the end. Parent: [Operations roadmap](./README.md).

## The idea (Alex, 2026-12-08)

> *"I need something generating ideas, something implementing the code. Something marketing, engineering, accounting, customer service, etc."*

> *"I want to visit it when I have time and energy because I like the tinkering, but I still want it to make progress and grow."*

A standing set of agents, one per job, keeps Aweborn moving between Alex's visits. Alex raised two tools he had heard about: an **ontology** to set guardrails, and the **Paperclip** project to run the agents.

## The one rule

**An agent acts alone on anything that can be undone. Anything that can't be undone waits in a queue for Alex.**

Nothing blocks on Alex. The queue grows until he visits, and the agents carry on with other work in the meantime.

"Can't be undone" means at least: money moving, anything sent or published in Aweborn's name, anything filed or submitted, anything a person signs or attests to, a merge to `main` (a push to `main` is the deploy), and anything that deletes data.

## Roles

**Role files (drafts, 2026-12-08): [ops/company/](../../ops/company/README.md).** One file per role, with a template and the rules every role follows. Written so far: chief of staff, grants, engineering, treasurer agent, counsel agent. The table below is the first sketch from the chat; the role files are the source from now on.

| Role | Does on its own | Queues for Alex |
| --- | --- | --- |
| **Ideas** | Writes proposals into the repo, checked against recorded decisions. A hard limit, for example three a week | Which ones to pursue |
| **Engineering** | Picks up approved work, opens pull requests, runs tests, builds a preview | Merges to `main`; anything that touches a recorded decision |
| **Marketing** | Drafts posts, development logs and outreach lists | Anything published |
| **Accounting** | Sorts bank transactions, matches receipts, prepares a monthly pack for the accountant | Moving money; anything filed |
| **Customer service** | Sorts incoming mail, drafts replies | Sending, at least at first |
| **Grants** | Finds opportunities, tracks deadlines, drafts applications | Submission and attestations |

**Added 2026-12-08 (Alex): a treasurer and a counsel are agent roles too.** See Decisions. They do the whole job of finance and legal work: analysis, drafting, review, preparing every document. What stays with a person is the thin layer the law ties to a person, not the work itself:

- The **Treasurer named in the [Bylaws](../governance/bylaws.md)** (5.4) is an officer elected by the board, and the bank and the IRS deal with people: signing a return, holding authority on the account, attesting to a funder.
- An agent is **not a licensed attorney**: its advice carries no attorney-client privilege, and it can't represent Aweborn before a court or an agency.

So each of these roles is built to prepare everything and put one item in the queue: the signature. The design should make that human layer small and explicit, so it can shrink as the law and the tools change. Open: what the two agent roles are called, so nobody reading a public document mistakes one for the bylaws officer or for a member of the bar (question 11).

Each role earns a looser queue over time. For example, customer service might later send plain acknowledgements by itself.

## What a visit looks like

Alex opens one digest: what shipped, what is waiting on him, and what it cost. He approves what he likes and tinkers where he wants. Parts of the project he enjoys building himself are marked as his, and agents leave them alone.

## Guardrails: the right-sized ontology

In this context an ontology is a formal map of an organization's concepts and how they relate. It comes from large companies, where the same word means different things in many databases and agents guess wrong. Building one is slow.

At Aweborn's size, two things already do that job:

1. **A facts-and-terms file** (to write): mission wording, EIN, board, fiscal facts, the definitions an agent must not get wrong (cards are mission, not merchandise; nobody buys mana), and hard rules such as what may never be promised to a funder. One page. Every role reads it first.
2. **The decision records already in this repo**: the Decisions tables in the phase files, [AGENTS.md](../../AGENTS.md), [BUSINESS_PLAN.md](../BUSINESS_PLAN.md) and [governance/](../governance/README.md).

A formal ontology (OWL, a knowledge graph) is worth a second look only if several agents start disagreeing about what words mean.

**Generated ontologies (Alex asked, 2026-12-08).** Tools and research pipelines exist that have a language model draft an ontology or knowledge graph from a pile of documents. A cheap experiment for later: point one at this repo and the Drive folder, and have Alex correct the result. The generated draft can't be the guardrail by itself: a guardrail is only worth having if a person has confirmed it, and the definitions that matter most here are Alex's decisions, not patterns in text.

## Where it runs

**Decided 2026-12-18 (Alex): Paperclip, on the mini Windows server, reached over the Tailnet.** Runbook: [ops/server/](../../ops/server/README.md). The company Paperclip imports: [ops/company/](../../ops/company/README.md). The comparison below is kept as the record of the choice.

**Update 2026-12-08 (Alex):** `agent-runner` is out. It stays in the table as a record of why. See Decisions.

| Option | For | Against |
| --- | --- | --- |
| **Paperclip** ([github.com/paperclipai/paperclip](https://github.com/paperclipai/paperclip)), self-hosted | Built for this: org chart, tickets, a monthly budget per agent that stops the agent when it is spent, scheduled "heartbeats", an audit log, a dashboard | A new server to run and patch. First released March 2026, so expect breaking changes. Built mainly around coding agents. Its deployment docs have not been read yet |
| ~~**`agent-runner`**~~ (ruled out 2026-12-08), the service already live on the VPS ([HANDOFF.md](../../HANDOFF.md)) | Already deployed, Tailnet-only, runs LLM agents on a schedule with an HTTP API and a run history | Today an agent is a prompt and a reply: no tools, no tickets, no budgets, no approval queue. Each of those would have to be built |
| **Scheduled tasks plus GitHub issues** as the work queue | Nothing new to run; uses tools already in hand | No dashboard and no built-in budgets; depends on one vendor's scheduler |

No recommendation is recorded here yet. In the chat, the agent's suggestion was to try the simplest option that covers a two-role pilot before adding a server.

### If it gets its own server (superseded 2026-12-18: it runs on the mini Windows server)

Alex asked whether Paperclip should run on a server in Aweborn's AWS account. The agent's answer was yes, with conditions:

- **Its own box, not the game's.** Agents run shell commands. They should not share a machine with `sync-service` and the players' data.
- **Never on the public internet. Decided 2026-12-08: it is exposed over the Tailnet only,** the same way `agent-runner` and SSH are reached today. The dashboard controls agents that hold credentials.
- **Almost no AWS permissions.** All Aweborn workloads share one account ([aws-move.md](../aws-move.md)), so a broad role would let an agent touch live infrastructure and mail. A Lightsail instance has no IAM role by default ([ops-tailscale-autojoin.md](../../phases/ops-tailscale-autojoin.md)), which is the right starting point: add narrowly scoped credentials one at a time.
- **Spend caps in two places:** a budget per agent, and an AWS budget alarm.
- **Keys follow the catalog rule.** Every key the agents use gets a row in [CONFIG.md](../../CONFIG.md) and comes from `~/keys`.
- **Built from a template**, like the rest of `infra/`, so it can be rebuilt.

The always-on Windows machine stays useful for work that needs a screen: browser and desktop chores.

## Costs and risks

- **Deadlines don't wait.** Grant dates and funder replies still need Alex on a schedule. The queue can't change that; the digest has to flag dates loudly.
- **Review debt.** Unattended engineering can produce more code than Alex can read. Cap the work in progress.
- **Idea noise.** An idea generator with no limit buries the good ones.
- **Model spend.** Six always-on roles cost real money. Start with small budgets.
- **Whose money?** Agent spend is an operating cost. By the business plan it would come from the people-and-operations share, never the creative share. To confirm.
- **Public by default.** This repository is public. Drafts of grant applications, replies to people and bookkeeping must not land here. **Decided 2026-12-08: the agents get one particular folder in Alex's Google Drive,** which he can also open from his phone. Still open: which Google identity the agents use. The agent's suggestion is an identity of their own that is shared on that one folder only, so that nothing else in the Drive (signed originals, bank records) is reachable.
- **Player data.** An operations agent has no reason to read world content or research data. If one ever does, the 18+ containment rules apply to it.

## Open questions to grill

1. **Which roles start?** Suggested: grants and engineering for three weeks. Grants is the backlog; engineering is the growth.
2. **Where does it run?** One of the three options above, or another.
3. **What may engineering merge by itself, if anything?** AGENTS.md says to ship working things to `main`. Does that standing rule cover an unattended agent, or only a session Alex started? **Answered 2026-12-22:** a pull request that passes the checks and touches no protected path merges itself; the rest wait for Alex ([engineering-setup.md](./engineering-setup.md), "The lock").
4. **Where does the queue live?** GitHub issues and pull requests, a Paperclip board, a file in Drive, or the digest alone.
5. **How does the digest reach Alex?** Email, a page, a message on his phone.
6. **What is the monthly budget,** in total and per role?
7. **Which parts are Alex's own,** off limits to agents?
8. **Private drafts live in one Drive folder (decided 2026-12-08).** Still open: which Google identity the agents use, how the folder is laid out per role, and which agent can read which part.
9. **Does the board need to approve this?** Agents acting for the organization may belong on the annual meeting agenda.
10. **Which accounts does each role get?** For example: read-only bank access for accounting; a mailbox for customer service that can draft but not send.
11. **What are the agent treasurer and agent counsel called,** and which human signs what each prepares? The Bylaws already name a Treasurer (an officer). Does the board need to adopt anything for agents to prepare its finances and legal work?

## Checklist

Updated 2026-12-18.

- [x] Read Paperclip's deployment docs (2026-12-18). It runs on macOS, Linux and WSL2, not Windows itself; needs Node.js 24.11+; has a Tailnet-only setting with sign-in; imports a company from a folder; imported agents arrive with their heartbeat off.
- [x] Write the company package and the server scripts (2026-12-18).
- [ ] Run [ops/server/](../../ops/server/README.md) on the server.
- [ ] Decide how the agents reach the Drive folder, and as whom.
- [x] Decide what engineering may merge by itself (question 3). Decided 2026-12-22: the checks merge it unless it touches a protected path or is labelled `needs-alex`. In force since 2026-12-23, when the GitHub App and the ruleset on `main` were set up and proved ([engineering-setup.md](./engineering-setup.md)).
- [ ] Answer questions 1, 2 and 6 above. Record the answers in the Decisions table below.
- [ ] Write the facts-and-terms file (one page).
- [ ] Read the five draft [role files](../../ops/company/README.md) and correct them. Fill in each budget, schedule and access row.
- [ ] Set up the pilot for the first two roles with a small budget.
- [ ] Decide what the first digest contains, and send one by hand to see if it reads well.
- [ ] Update the [operations roadmap](./README.md) with what was decided.

## Decisions

| Date | Decision | Alex's words |
| --- | --- | --- |
| 2026-12-08 | `agent-runner` is not the base for this | *"it's sort of an idea/draft instead of something I want to work on"* |
| 2026-12-08 | The agents' server and dashboard are reachable over the Tailnet only | *"we'll expose it over tailnet"* |
| 2026-12-08 | The agents work in one particular folder of Alex's Google Drive | *"we'll give it access to a particular directory in my drive... It would be accessible in my mobile"* |
| 2026-12-08 | The roles include a treasurer and a counsel, as agents. Build for agents that do this work better than most people, because Alex is rarely hands-on | *"I actually want a treasurer and counsel... we must build for that future because I don't touch this very often."* |
| 2026-12-08 | Role definitions live in this repo; what the roles produce lives in the Drive folder. Keep the human layer small and explicit | *"I agree with your analysis. We can make that human layer as small and explicit as possible"* |
| 2026-12-08 | The chief of staff emails the directors, schedules and records board meetings, and produces minutes in a form other agents read. Chief of staff and treasurer agent come first, for the January 2027 annual meeting | *"It's very important we have the treasurer agent and chief of staff agent because it's nearing the end of the year and we'll need to have the board's yearly meeting sometime in January."* |
| 2026-12-18 | Paperclip runs on the mini Windows server, which is only where it executes; the dashboard is reached over the Tailnet (replaces the AWS server idea of 2026-12-08) | *"I want to run paperclip on the mini windows server I have. Although, that's just where it will execute."* |
| 2026-12-18 | The repo holds the public personas, rules and memories; all private data stays in the `aweborn` Drive folder, in a patterned structure later agents can audit | *"The repo will hold publicly relevant personas, rules, memories while keeping all private data inside the aweborn folder"* |
| 2026-12-20 | Every role runs on Fable or above | Alex: *"I want all the default models to be fable or above"* |
| 2026-12-20 | Agent mail runs on Aweborn's own AWS, one mailbox and one IAM entry per role; not AgentMail ([staff-mail.md](./staff-mail.md)) | Alex: *"that way it'll be in the infra and everything which establishes each employee of the company and their email as entries in the infra"* |
| 2026-12-20 | Staff mailboxes accept mail only from an allowlist, starting with the directors | Alex: *"initialized with all the board member emails and maybe keep it to that to start"* |
| 2026-12-21 | Secrets: one that can be reissued is copied nowhere, only how to reissue it is recorded; one that cannot goes in `~/keys` | Alex: *"a decent two way policy that balances safety and convenience"* |
| 2026-12-21 | The chief of staff is named Stief and is the only communicator between the company and the outside | Alex: *"We'll call her Stief, the only communicator. She will act as the tunnel between public and the internal company."* |

## Sources

- Paperclip: [github.com/paperclipai/paperclip](https://github.com/paperclipai/paperclip) (MIT; Node.js server and React UI; `npx paperclipai onboard --yes`). Read on 2026-12-08: the README and two write-ups only.
- A whiteboard of this plan exists in Alex's Claude project (private).

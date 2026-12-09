# The agent organization

**Status (2026-12-08): draft from one chat. Nothing is decided and nothing is built.** Parent: [Operations roadmap](./README.md).

## The idea (Alex, 2026-12-08)

> *"I need something generating ideas, something implementing the code. Something marketing, engineering, accounting, customer service, etc."*

> *"I want to visit it when I have time and energy because I like the tinkering, but I still want it to make progress and grow."*

A standing set of agents, one per job, keeps Aweborn moving between Alex's visits. Alex raised two tools he had heard about: an **ontology** to set guardrails, and the **Paperclip** project to run the agents.

## The one rule

**An agent acts alone on anything that can be undone. Anything that can't be undone waits in a queue for Alex.**

Nothing blocks on Alex. The queue grows until he visits, and the agents carry on with other work in the meantime.

"Can't be undone" means at least: money moving, anything sent or published in Aweborn's name, anything filed or submitted, anything a person signs or attests to, a merge to `main` (a push to `main` is the deploy), and anything that deletes data.

## Roles

| Role | Does on its own | Queues for Alex |
| --- | --- | --- |
| **Ideas** | Writes proposals into the repo, checked against recorded decisions. A hard limit, for example three a week | Which ones to pursue |
| **Engineering** | Picks up approved work, opens pull requests, runs tests, builds a preview | Merges to `main`; anything that touches a recorded decision |
| **Marketing** | Drafts posts, development logs and outreach lists | Anything published |
| **Accounting** | Sorts bank transactions, matches receipts, prepares a monthly pack for the accountant | Moving money; anything filed |
| **Customer service** | Sorts incoming mail, drafts replies | Sending, at least at first |
| **Grants** | Finds opportunities, tracks deadlines, drafts applications | Submission and attestations |

Each role earns a looser queue over time. For example, customer service might later send plain acknowledgements by itself.

## What a visit looks like

Alex opens one digest: what shipped, what is waiting on him, and what it cost. He approves what he likes and tinkers where he wants. Parts of the project he enjoys building himself are marked as his, and agents leave them alone.

## Guardrails: the right-sized ontology

In this context an ontology is a formal map of an organization's concepts and how they relate. It comes from large companies, where the same word means different things in many databases and agents guess wrong. Building one is slow.

At Aweborn's size, two things already do that job:

1. **A facts-and-terms file** (to write): mission wording, EIN, board, fiscal facts, the definitions an agent must not get wrong (cards are mission, not merchandise; nobody buys mana), and hard rules such as what may never be promised to a funder. One page. Every role reads it first.
2. **The decision records already in this repo**: the Decisions tables in the phase files, [AGENTS.md](../../AGENTS.md), [BUSINESS_PLAN.md](../BUSINESS_PLAN.md) and [governance/](../governance/README.md).

A formal ontology (OWL, a knowledge graph) is worth a second look only if several agents start disagreeing about what words mean.

## Where it runs: three options

| Option | For | Against |
| --- | --- | --- |
| **Paperclip** ([github.com/paperclipai/paperclip](https://github.com/paperclipai/paperclip)), self-hosted | Built for this: org chart, tickets, a monthly budget per agent that stops the agent when it is spent, scheduled "heartbeats", an audit log, a dashboard | A new server to run and patch. First released March 2026, so expect breaking changes. Built mainly around coding agents. Its deployment docs have not been read yet |
| **`agent-runner`**, the service already live on the VPS ([HANDOFF.md](../../HANDOFF.md)) | Already deployed, Tailnet-only, runs LLM agents on a schedule with an HTTP API and a run history | Today an agent is a prompt and a reply: no tools, no tickets, no budgets, no approval queue. Each of those would have to be built |
| **Scheduled tasks plus GitHub issues** as the work queue | Nothing new to run; uses tools already in hand | No dashboard and no built-in budgets; depends on one vendor's scheduler |

No recommendation is recorded here yet. In the chat, the agent's suggestion was to try the simplest option that covers a two-role pilot before adding a server.

### If it gets its own server

Alex asked whether Paperclip should run on a server in Aweborn's AWS account. The agent's answer was yes, with conditions:

- **Its own box, not the game's.** Agents run shell commands. They should not share a machine with `sync-service` and the players' data.
- **Never on the public internet.** The dashboard controls agents that hold credentials. Reach it over the Tailnet, the same way `agent-runner` and SSH are reached today.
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
- **Public by default.** This repository is public. Drafts of grant applications, replies to people and bookkeeping must not land here. Agents need a private place for them (Aweborn's Drive).
- **Player data.** An operations agent has no reason to read world content or research data. If one ever does, the 18+ containment rules apply to it.

## Open questions to grill

1. **Which roles start?** Suggested: grants and engineering for three weeks. Grants is the backlog; engineering is the growth.
2. **Where does it run?** One of the three options above, or another.
3. **What may engineering merge by itself, if anything?** AGENTS.md says to ship working things to `main`. Does that standing rule cover an unattended agent, or only a session Alex started?
4. **Where does the queue live?** GitHub issues and pull requests, a Paperclip board, a file in Drive, or the digest alone.
5. **How does the digest reach Alex?** Email, a page, a message on his phone.
6. **What is the monthly budget,** in total and per role?
7. **Which parts are Alex's own,** off limits to agents?
8. **Where do private drafts live,** and which agent can read which folder?
9. **Does the board need to approve this?** Agents acting for the organization may belong on the annual meeting agenda.
10. **Which accounts does each role get?** For example: read-only bank access for accounting; a mailbox for customer service that can draft but not send.

## This weekend

A checklist for the first working session. None of it is done.

- [ ] Read Paperclip's deployment docs: memory, database, how each agent signs in, what it costs to run.
- [ ] Answer questions 1, 2 and 6 above. Record the answers in the Decisions table below.
- [ ] Write the facts-and-terms file (one page).
- [ ] Set up the pilot for the first two roles with a small budget.
- [ ] Decide what the first digest contains, and send one by hand to see if it reads well.
- [ ] Update the [operations roadmap](./README.md) with what was decided.

## Decisions

| Date | Decision | Alex's words |
| --- | --- | --- |
| | None yet | |

## Sources

- Paperclip: [github.com/paperclipai/paperclip](https://github.com/paperclipai/paperclip) (MIT; Node.js server and React UI; `npx paperclipai onboard --yes`). Read on 2026-12-08: the README and two write-ups only.
- A whiteboard of this plan exists in Alex's Claude project (private).

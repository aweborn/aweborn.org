# Turning on the engineering agent

**Status (2026-12-22, evening): the decisions are made and the server's side is built and tested; GitHub's side is half built.** Decided by Alex that day: the checks merge a pull request unless it touches a protected path or is labelled `needs-alex`; the agent is a GitHub App named `aweborn`; the public pages are not protected; at most 3 open pull requests; $20 a month; it runs when a task is assigned. Built: its own Linux user and copy of the repository (gaps 5 and 6), the two pull request workflows (gap 4). Not built: the App (gap 1), the ruleset on `main` and auto-merge (gaps 2 and 3), Chromium and the token helper on the server (gap 7). The agent is paused. *Earlier status, 2026-12-21: what it needs is identified; nothing is built or turned on.* Parent: [Operations roadmap](./README.md). The role: [ops/company/agents/engineering/AGENTS.md](../../ops/company/agents/engineering/AGENTS.md). This is step 2 of the order in [paperclip-to-aws.md](./paperclip-to-aws.md).

Alex, 2026-12-21: *"Can we identify how to enable the engineering department? … I want to get the engineering stuff started now."*

## Where it stands

The engineering agent exists in Paperclip, paused. It has the model token, the "Claude CLI" engine and the working directory `/srv/aweborn/aweborn.org`, and it passed the connection test (2026-12-20). Its check-in routine (weekdays 9:20 and 15:20 Eastern) is off. Its role file already says where work comes from: PLAYTEST.md, then the NEXT UP lines, then every open phase.

Read from the repository and from GitHub on 2026-12-21. The server was not reachable from the session that wrote this, so the rows marked "check on the server" are not checked.

## What is missing

| # | Gap | Why it matters | What closes it |
| --- | --- | --- | --- |
| 1 | **No way to push.** The server's clone is read-only; the `GH_TOKEN` secret named in `.paperclip.yaml` does not exist | The agent can write code and cannot hand it to anyone | A GitHub identity for the agent (see "Identity") |
| 2 | **Nothing protects `main`.** GitHub reports no ruleset and no branch protection on this repository | Any credential that can push a branch can also push `main`, and a push to `main` is the deploy. "No push to `main`" in the role file is a sentence, not a lock | A ruleset on `main` (see "The lock") |
| 3 | **The repository steers every agent.** Each agent reads its role, rules, skills and tools from `main` at every run ([working-without-the-dashboard.md](./working-without-the-dashboard.md), which says: if engineering can ever push to `main`, "this has to be rethought first") | An engineering change that reached `main` could rewrite the treasurer's rules or a tool that holds the bank token | Protected paths that only Alex can change (see "The lock") |
| 4 | **No checks on a pull request.** The only workflows are deploy, infra and backup; none runs on a pull request | Neither Alex nor an auto-merge has a signal that a branch builds and passes tests | A `pr-check` workflow: `oxlint`, `tsc -b && vite build`, `shared/` tests, `server/sync-service` and `server/genai-service` tests. **Written 2026-12-22:** `.github/workflows/pr-check.yml` (also typechecks `agent-runner`) and `.github/workflows/pr-paths.yml` |
| 5 | **One clone shared by five agents.** Every agent runs `git pull` in `/srv/aweborn/aweborn.org` and reads its instructions there | The moment engineering checks out a branch in it, the other four read their rules from an unfinished branch, and their `git pull` fails on a dirty tree | Engineering gets its own checkout. Simplest: a second clone at `/srv/aweborn/engineering/aweborn.org` as its working directory. Paperclip also has per-task git worktrees ("Isolated Workspaces", marked experimental), but those are made per task and this role takes its work from the repository, not from tasks |
| 6 | **Engineering runs other people's code next to the company's keys.** All agents run as the Linux user `aweborn`, which can read Paperclip's secrets key, the Drive tokens and the database ([audit](./paperclip-audit.md), risk 1). `npm ci` runs install scripts from about 1,300 packages as that user | The role that executes the most outside code would sit beside the bank, Stripe, mail and Drive credentials. All are read-only or narrow and can be reissued, so the harm is bounded, not zero | Its own Linux user with no read access to `~aweborn/.paperclip` and `~aweborn/.config`. Whether Paperclip can start one agent as a different user is **not checked**; on the Lightsail box it can be designed in from the start (see decision 3) |
| 7 | **Tools on the server (check on the server).** `gh` must be on the PATH (Paperclip's Claude Code adapter does not bring it). The phone-first checks need Chrome or Chromium at `/usr/bin/google-chrome` or `/usr/bin/chromium`, or `CHROME` set (`scripts/verify/rig/browser.mjs`). `npm ci` at the root and in each `server/*` | Without them the agent cannot run the checks its role requires, and will say "not checked" on every change | `apt-get install gh chromium` and the installs, as part of setup |
| 8 | **Budgets do not stop it.** On the subscription token a run counts as $0 against Paperclip's budget (audit, risk 5), and engineering is the heaviest user of the model. It shares Alex's own subscription limits | A long run could use up the allowance Alex's own sessions need | Limits in the role instead of in dollars: one piece per run, a cap on open pull requests, the twice-a-weekday schedule |
| 9 | **Blanks in the role file.** The open pull request cap ("number to set"), the parts Alex keeps for himself ("list to write"), budget and schedule ("to set"), and the status line | The agent reads these at every run | **Filled in 2026-12-22** from Alex's answers: 3 open pull requests, $20 a month, runs when a task is assigned, nothing kept for himself beyond the role file's table and its Never list |
| 10 | **The switch.** Resume the agent and turn on `check-in-engineering` in the dashboard | Needs the Tailnet, so Alex's Mac | Last step |

**Gaps 5 and 6, 2026-12-22: closed for the server's side.** Engineering runs as the Linux user `agent-engineering` in its own copy of the repository, and cannot read Paperclip's secrets key, the Drive sign-ins, the other agents' files or Paperclip's database (task AWE-35 and `ops/server/agent-user/selftest.sh`). How it works and its limits: [ops/server/README.md, "Separate users"](../../ops/server/README.md#separate-users). Two things remain for gap 6. Outside code that Engineering runs (an `npm ci` install script, say) still sees Engineering's own environment: the Claude sign-in token and its Paperclip key. And a process that hides on purpose can outlive its run. The agent is paused; the other gaps are unchanged.

## Identity

How the agent is known to GitHub. Paperclip's own guide lists a personal token and a GitHub App.

| Option | For | Against |
| --- | --- | --- |
| **A GitHub App, installed on this repository only** (Contents and Pull requests: read and write; nothing else). First called "aweborn-engineering"; Alex chose the name `aweborn` on 2026-12-22 | Its own name on every commit and pull request. A ruleset can treat it differently from Alex. It cannot change workflow files, because it is not given that permission. Fits "each employee as an entry in the infra" | Its tokens last about an hour, so a small helper on the server trades the App's private key for a fresh token at each run. One more reissuable secret |
| A fine-grained personal token on Alex's account, limited to this repository | Ten minutes to set up | It *is* Alex to GitHub. Alex is an administrator, so any rule that lets Alex push to `main` lets the token push to `main`. The lock below cannot work with it |
| A second GitHub user account for the agent | A plain long-lived token, its own name | Another account, password and two-factor device to look after |

**Suggested: the App.** It is the only one of the three where "Alex can, the agent cannot" is enforced by GitHub.

**Decided 2026-12-22: the App, named `aweborn`** (Alex: *"a (just aweborn is fine if the name doesn't conflict or anything)"*). It does not conflict: GitHub lets an App carry the name of an existing account only when that account is the App's own owner, and `aweborn` is the organization that owns this repository, so the App is registered under the organization, not under Alex's personal account. Its commits and pull requests show as `aweborn[bot]`. The private key never enters the agent's Linux user, and not `aweborn`'s either: root holds it, and a small root-owned script trades it for an hour-long token at the start of a run ([ops/server/README.md](../../ops/server/README.md#github-for-an-agent)). The script is written and tested against a stand-in; it is not installed, and not tried against GitHub. This replaces the earlier plan to keep the key in Paperclip's secrets, where every agent on the shared user could have read it.

## The lock

A ruleset on `main`, with the repository administrator role on its bypass list so that Alex and the sessions he runs keep pushing straight to `main` as [AGENTS.md](../../AGENTS.md) says:

- changes arrive by pull request;
- the `pr-check` workflow must pass;
- a second required check, `paths`, fails when the pull request touches a protected path or carries the label `needs-alex`.

Protected paths, only Alex changes these: `ops/`, `infra/`, `.github/`, `ROADMAP.md`, `CONFIG.md`, `docs/governance/`, `docs/operations/`, `LICENSE`, `docs/LICENSE`, `TRADEMARKS.md`, and in any folder the files that agents and Claude sessions take instructions from: `AGENTS.md`, `CLAUDE.md`, `.claude/`, `.mcp.json`. A pull request that touches one is still opened; it waits for Alex. The list that counts is the one in `.github/workflows/pr-paths.yml`.

**The public pages are not protected** (changed 2026-12-22). They were on this list as `public/terms.html`, `public/privacy.html` and `public/giving.html`. Alex: *"They can update the public pages like giving, privacy, etc. … I understand the risks. Keep those other limits there"*. He asked not to be argued with on this; it is decided, do not reopen it. The two license files, the trademark page and the instruction files in other folders were added the same evening by the session that wrote the workflow, as part of "rules"; Alex has not been asked about those four additions one by one.

**The label `needs-alex`.** Paths cannot tell that a change alters what the product collects, how money moves, or a recorded decision. For those the agent's role file tells it to label its own pull request, and the `paths` check then fails the same way. The label is a courtesy between the agent and Alex, not a lock: whoever can add it can remove it.

**The ruleset is a file in this repository:** [infra/github/ruleset-main.json](../../infra/github/ruleset-main.json), applied with `infra/github/apply-ruleset.sh` on Alex's Mac (it shows what exists, asks once, creates or updates the ruleset by name, and turns on auto-merge). Written 2026-12-22 and tried against a stand-in for GitHub; **not applied.** In it: `main` cannot be deleted or force-pushed; a change needs a pull request with `pr-check` and `paths` passed, as reported by GitHub Actions and by nothing else; owners of the organization are exempt.

**Try it on another branch first.** Every Claude session pushes to `main` as Alex, through a GitHub App that acts for him. Whether GitHub applies the owners' exemption to such a push is not known, and if it does not, every session's push to `main` would start failing. So: `infra/github/apply-ruleset.sh --proof` puts the same rules on a branch named `ruleset-proof` only; a session then pushes to that branch; if the push goes through, apply to `main` and run `--remove-proof`. Looked up on 2026-12-22, 20:10 Eastern: the repository has no ruleset and `main` has no protection; auto-merge is off; GitHub's activity log records the last 90 pushes to `main`, from every session, as the user `ajmedeio`, and no workflow pushes to the repository. So the owners' exemption is the only thing sessions need, and one session's proof stands for all of them. A session's access is enough to do these steps itself (it has admin on the repository), but changing what protects `main` is Alex's to say.

**One gap in the `paths` check, and what would close it.** On the `pull_request` event GitHub runs the pull request's own copy of the workflow file, so a pull request that edits `pr-paths.yml` could make its own check pass. The engineering agent cannot do that, because its App may not push workflow files. A pull request from a fork can, once someone lets its workflows run; nothing merges a fork's pull request by itself. The `pull_request_target` event closes the gap, because GitHub then runs the file as it is on `main`, and this job would be safe under it because it never checks out the pull request's code. Tried on 2026-12-22 with pull request #2: GitHub refused to start it. Since 2026-12-02 GitHub blocks `pull_request_target` in every public repository unless an Actions policy allows it (Settings → Actions → Policies; a policy can name one workflow file). Whether to make that policy for `pr-paths.yml` alone is Alex's to decide; until then the check stays on `pull_request`. The same pull request showed `paths` failing on a real change under `docs/operations/`.

Why a check and not a GitHub path rule: GitHub's own "restrict file paths" rule exists only for private and internal repositories, and this one is public. The check is written inside the workflow file itself, which the App cannot edit.

Not checked: that a required check plus auto-merge behaves this way end to end on this repository. Try it with a throwaway pull request before the agent is turned on. The repository has auto-merge turned off and no ruleset (read from GitHub on 2026-12-22), so both are still to set.

Checked on 2026-12-22 with pull request #1, opened for this and closed without merging: `pr-check` passed on GitHub (lint, build, 243 sync-service tests, 17 genai-service tests, 313 shared tests); `paths` passed, failed when the label `needs-alex` was added, and passed again when it was removed; the label change did not rerun `pr-check`. The path rules themselves were tested against 20 cases with a stand-in for GitHub, not on a real pull request. The label `needs-alex` now exists in the repository.

> **2026-12-22:** decision 3 is settled by events: Paperclip moved to AWS that day ([paperclip-to-aws.md](./paperclip-to-aws.md)), so the engineering agent is first turned on there. Gap 6 (its own Linux user) is still open on the new machine; gap 7 now reads: `gh` is installed, Chromium is not.

## Decisions for Alex

All three are decided. 1: *checks merge it, except protected paths* (Alex, 2026-12-22: *"3. b"*), with the public pages taken off the protected list. 2: the App, named `aweborn`. 3: settled by the move to AWS. The options are kept below as the record of what was weighed.

1. **Who merges engineering's pull requests** (open question 3 of the [plan](./agent-organization.md)).
   - *Alex merges everything.* What the role file says today. Safest; work piles up while he is away, which is what he said he did not want on 2026-12-10 (*"Always merge your stuff"*, said to a session he was running).
   - *Checks merge it, except protected paths.* A pull request that passes `pr-check` and touches no protected path merges itself and deploys. Anything touching rules, infrastructure, money, data or the public pages waits for Alex. Needs the App and the lock.
   - *Everything merges itself.* Not suggested: it removes the last person from changes to the agents' own rules.
2. **A GitHub App for the agent** (see "Identity"), or one of the other two.
3. **Where it is first turned on.** The order of 2026-12-21 is engineering, then the move to Lightsail.
   - *On the home server now, as it is.* Fastest. Accepts gap 6 until the move, and the setup (clone, tools, token helper) is done twice.
   - *Build everything that lives in GitHub and this repository now; turn the agent on when it lands on Lightsail under its own Linux user.* The lock, `pr-check`, the App and the role file are most of the work and none of it depends on the server. The agent's first run waits for the move.

## Order of work, once decided

1. ~~`pr-check` workflow with the `paths` check.~~ Written 2026-12-22 as two workflows, `pr-check.yml` and `pr-paths.yml`: a label change must rerun `paths` without rerunning, or skipping, `pr-check`, and a skipped job counts as passed.
2. The GitHub App: `infra/github/create-agent-app.sh engineering` on Alex's Mac (written 2026-12-22, tried against stand-ins, not run). It opens GitHub's own Create page filled in from a manifest; Alex presses Create and then Install; the key goes from GitHub to root's folder on the server without being written or shown anywhere else. ~~Its key goes straight into Paperclip's secrets~~ (changed: see "Identity").
3. The ruleset on `main`, then a throwaway pull request to prove it. The ruleset and its script are written (2026-12-22); applying it starts with `--proof` (see "The lock").
4. ~~Role file: the Access table, the merge row, the pull request cap, Alex's own parts, schedule.~~ Done 2026-12-22. ~~`.paperclip.yaml`~~: the `GH_TOKEN` secret is removed from Engineering's inputs, because its token now comes from the server at the start of a run. ~~The budget in the dashboard~~: set to $20 on 2026-12-22 (it was $10). **The budget does not limit anything yet:** Paperclip counts a run on the Claude subscription as $0, and all five agents show $0.00 spent after two days of runs. The budget card has a "Reserve per run (USD)" setting ("an estimate held before each run starts", now zero) that may make runs count; not tried.
5. On the server: ~~engineering's own checkout and user~~ (done 2026-12-22), ~~`gh`~~ (installed), ~~Chromium~~ (Google Chrome, 2026-12-22), ~~`npm ci`~~ (ran as the agent's user the same evening, with typecheck, tests, lint and build, once the machine had a compiler and make), ~~the token helper~~ (installed, off until the App exists). One thing found there: the machine draws the 3D scene slowly, and three timing checks of `check-first-minute.mjs` fail on it that pass elsewhere ([ops/server/README.md](../../ops/server/README.md), "Not solved yet").
6. Resume the agent and assign it its first task (no routine: Alex, 2026-12-22, it runs when a task is assigned), and watch the first pull request through. Its heartbeat is off in the dashboard (checked 2026-12-22: `enabled: false` for all five agents), though the package file names a daily interval. Its first work is already named: the open items of the 2026-12-21 round in [PLAYTEST.md](../../phases/PLAYTEST.md).

## Sources

- Paperclip, "Connect an agent to a GitHub repo and have it open PRs": [docs.paperclip.ing/how-to/connect-agent-to-github](https://docs.paperclip.ing/how-to/connect-agent-to-github) (read 2026-12-21).
- GitHub, rulesets and which plans have them: [docs.github.com → Creating rulesets for a repository](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository), [Available rules for rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets).

## History

| Date | Change |
| --- | --- |
| 2026-12-21 | Written: gaps, options and the three decisions. Nothing built |

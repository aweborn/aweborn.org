# 2026-12-23: `main` is locked, the old branches are gone, and the first pull request merged itself

A morning session, from 09:50 Eastern. It finishes GitHub's side of [engineering-setup.md](../operations/engineering-setup.md): the App's reach, the ruleset on `main`, auto-merge. It also cleaned up the branches and landed the one fix that was waiting on a branch.

## What Alex asked for, in his words

- *"I don't think I locked main, I think it gave it full perms... can you take over to control github and finish if it's incomplete?"* and *"Please do all the repo management for me. I can give you a logged in github session."*
- *"since you have this access right now, delete all the branches that are already merged into main"*
- On the one branch that was not merged: *"well, make sure it gets merged and deployed"*

## What was there at 09:52

- **The App `aweborn` existed.** Alex had run `infra/github/create-agent-app.sh engineering` at 09:34. Its permissions were the intended ones (Contents and Pull requests: read and write; Metadata: read; nothing for workflows) and its key and settings were on the server. But it was installed on **all repositories** of the organization, which has three, not on this one alone.
- **Nothing protected `main`:** no ruleset, no branch protection, auto-merge off.
- Seven branches besides `main`, and no open pull request.

## How it was done

A session's own access to GitHub can read and can push, but it may not write rules or repository settings and cannot delete a branch (*"Write access to this GitHub API path is not permitted through this proxy"*). So every change below was made on GitHub's own pages in Alex's Chrome. GitHub asks for a fresh confirmation before its settings pages open ("Confirm access"); that is a passkey, and Alex pressed it at about 09:58. A session cannot do that step.

## What exists now

| Thing | State | How it was checked |
| --- | --- | --- |
| The App's reach | "Only select repositories": `aweborn/aweborn.org` | Read from the server with the App's own key: `repository_selection` went from `all` to `selected`. A token asked for as `agent-engineering` lists one repository |
| The rules, tried on a branch first | The same rules on a branch `ruleset-proof` (ruleset 30332464), then removed with the branch | A session's push went through, and GitHub said why: *"Bypassed rule violations … Changes must be made through a pull request. 2 of 2 required status checks are expected."* A push with the App's token from the server was refused: *"push declined due to repository rule violations"*. So the owners' exemption covers sessions and does not cover the App |
| The ruleset `main` (id 30332660) | Active on the default branch: no deletion, no force push, a pull request with `pr-check` and `paths` passed as reported by GitHub Actions; owners of the organization exempt. Imported from [infra/github/ruleset-main.json](../../infra/github/ruleset-main.json) with Rulesets → New ruleset → Import a ruleset | Read back through the API: equal to the file in every field the file sets. GitHub filled in its defaults for the rest: all three merge methods allowed, and "Require an additional approval for unattributed Copilot pull requests", which does nothing while no approval is required. GitHub now reports `main` as protected |
| Auto-merge, and deleting a branch once its pull request merges | On (Settings → General) | Read back through the API |
| Branches | `main` only. Six deleted, one merged (below) | GitHub's list of branches |
| Pull request #3 | Merged itself at 10:21 as `d3b52ac`; the deploy ended at 10:22 | Below |
| `infra/github/prove-lock.sh` | New: tries the lock with an agent's own GitHub identity, from the server | Against a stand-in for GitHub: 16 cases. Against GitHub: see "The proof with Engineering's identity" |

## The branches

GitHub's own comparison with `main` for each, then the commits themselves.

- **Contained in `main`, deleted:** `grants-on`, `wasd-turn-layout`, `meshy-api-v2`, `first-session-polish` (each 0 commits ahead).
- **One commit ahead, but the same change is on `main` under another hash, deleted:** `wasd-default-controls` (`014c6dc`, on `main` as `d4b1de2`) and `builders-ask-to-build` (`453a902`, on `main` as `661e918`). Compared line by line: no difference.
- **Not merged: `make-on-ground`.** One commit, the fix that puts a made model on the ground. The session that wrote it on 2026-12-22 had asked Alex whether to deploy it and had no answer. Kept, and reported to Alex.

A branch `session-telemetry` appeared at 10:21 from another session (one commit, not on `main`). This session did not touch it.

## Pull request #3: the first one through the lock

On Alex's word the fix went to `main` as a pull request from `make-on-ground`, opened at 10:20:28 with auto-merge asked for. `paths` passed in 4 seconds and `pr-check` in 48 (install, lint, build, every test suite); GitHub merged it by itself at 10:21:34, 66 seconds after it was opened, and deleted the branch; the push started Deploy (run 51367541880), which put the frontend out by 10:22:26.

The fix had typechecked but had never been tried in the app. It was tried after the merge, in the sandbox rig, with a new walkthrough: [check-make-on-ground.mjs](../../scripts/verify/rig/check-make-on-ground.mjs). On ground 7 m high the made model stands on the ground 2.5 m in front of its maker; the code from before the fix puts its middle at 0.5 m, inside the ground, and the walkthrough fails there. The script the live site serves has the new placing and no longer has the fixed height. Not tried: a real making on the live site, which spends mana. The phase file has the row: [07-genai-creation.md](../../phases/07-genai-creation.md), 2026-12-23.

## Two things from yesterday, settled

- **The backup alarm's emails arrive.** Alex pasted the one that came: `aweborn-ops-backup-missing` went from "insufficient data" to OK at 20:15 Eastern on 2026-12-22, sent to his own address. One OK email and no alarm email is what a working backup produces. Yesterday's record said the emails had not been seen.
- **In chat the session had predicted an alarm email first, then an OK.** That was wrong: an alarm that has never had data starts as "insufficient data", and goes straight to OK when the first report arrives.

## Still open

- Whether to allow `pull_request_target` for `pr-paths.yml` alone, which would close the gap that a pull request can carry its own copy of that check ([engineering-setup.md](../operations/engineering-setup.md), "The lock"). The App cannot use the gap; a fork's pull request could, and nothing merges one of those by itself.
- The four additions to the protected paths that Alex was not asked about one by one (the two license files, the trademark page, instruction files in any folder).
- Resuming the Engineering agent and assigning its first task. It is still paused.

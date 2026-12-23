# 2026-12-22: the operations server on AWS, its backups, and Engineering's own user

One long session, morning to evening. The runbook with every detail is [ops/server/README.md](../../ops/server/README.md); this is the short record of what changed and what is still open.

## What Alex asked for, in his words

- *"I want to cutover completely by end of this session."* Then: *"there is nothing special about that home box anymore."*
- On backups: *"Perhaps the dumps should go to S3 because then the stack is isolated and self-defining? We will want to test a rebuild just like we've done with the aweborn-vps. We should create the separate linux users."* On what the backup holds: *"Perform the second"* (the database and the secrets, encrypted).
- When the separate users did not work at first: *"we will continue hammering the shell failures until we succeed … And we NEED to find a way to give you my shell access."*
- In the evening, five answers: the infra check may read the rest (*"1. yes"*); an alarm when the nightly backup stops (*"2. yes"*); the checks merge Engineering's pull requests except protected paths (*"3. b"*); a GitHub App, *"just aweborn is fine if the name doesn't conflict"*; and *"They can update the public pages like giving, privacy, etc. … Keep those other limits there."*

## What exists now

| Thing | State | How it was checked |
| --- | --- | --- |
| Paperclip on the Lightsail instance `aweborn-ops`, Tailnet only | Live since about 11:57 Eastern | Real agent runs after the move (AWE-26, AWE-27) |
| The home server | Retired: data and tokens deleted, device removed from the Tailnet | Read back on the machine before it was removed |
| Nightly backup to S3, encrypted to a key only in `~/keys` | Running; the newest archive that day is from 18:35 Eastern | Rebuild drill, 14:40 to 15:15: restored onto a throwaway machine and matched the live one |
| The older copy to Drive | Fixed in the evening (a `sort \| head` pipe failed on a long listing) | The 18:35 run copied to Drive |
| A shell on the server for a Claude session | Through Tailscale's browser SSH console in Alex's Chrome | Used for every server check below |
| Engineering as its own Linux user, `agent-engineering` | Works; the agent is paused | Task AWE-35: it ran as that user and could not read the secrets key, the Drive sign-ins, the private folder or the shared repository copy. The self-test passes for all five roles |
| The infra check | Green since run 51193622357 | Drift detection on all eight stacks |
| Pull request checks, `pr-check` and `paths` | In the repository; not required by anything yet | Pull request #1, closed without merging; 20 path cases against a stand-in |
| Root's own copy of the repository for the setup script and the self-test (`sudo aweborn-setup`, `sudo aweborn-selftest`) | On the live machine since about 19:09 | Run there: handed over, exit 0, self-test passed, `aweborn` cannot write the copy, Paperclip not restarted |
| The ruleset for `main` and the script that applies it; the script that gives an agent a GitHub token | Written, not applied, not installed | Each against a stand-in for GitHub |

## The evening drill

Run from 19:21 with the new step 5. The restore passed (backup of 19:23, counts and secrets key equal to live). The agents' self-test failed for all five roles on one thing: the two Drive mount points are open folders on a machine where Drive is not mounted. Fixed in the setup script (closed to all but `aweborn` while unmounted). The same run showed Claude Code was not pinned; it is now. `KEEP=fail` left that run's test machine up. Alex started a second run (`--fresh`, which deletes that machine first) at about 20:08, and it passed: first boot complete at 20:31 with both folders closed and the quick self-test passing for all five roles, the restore, the full self-test for each role, and the machine gone from the Tailnet at 20:35. Details in [ops/server/README.md](../../ops/server/README.md), History.

## After the drill: what Engineering needs on the server

From 20:13 the session had a shell without Alex at the keyboard (his yes to clicking his account on Google's page when Tailscale asks). With it, the same evening: the two Drive folders on the live machine closed; Google Chrome and a compiler installed through the setup script; and, as `agent-engineering` in its own checkout, the project's installs, typecheck, 243 tests, lint, build and one browser walkthrough. The install had failed for lack of `make`, so an agent could not have installed the project before. The walkthrough showed the machine is slow at 3D: three timing checks fail there that pass in a sandbox at the same commit. Details and the lessons (a `timeout` that stops apt-get under a terminal) are in [ops/server/README.md](../../ops/server/README.md).

## Written and waiting for Alex

- Applied by Alex at about 19:20, per his terminal log: `infra/apply-stack.sh aweborn-ci aweborn-backups` (the wider read access for the infra check, and the alarm `aweborn-ops-backup-missing`). The check that followed (run 51207149270) was in sync. The log of the backup at 19:23 has no line saying its report to CloudWatch was refused. Whether the alarm's emails arrived was not seen from here.
- Applied by Alex at about 20:08: `infra/apply-stack.sh aweborn-ci` once more, for the five staff users, whose path `/staff/` the first version left out. The check after it (run 51215581501, started by this session) found all eight stacks in sync and read the staff users; only the six Lambda functions stay unchecked.
- The GitHub App `aweborn`: `infra/github/create-agent-app.sh engineering`. The ruleset on `main` and auto-merge: `infra/github/apply-ruleset.sh --proof` first. Both are in [engineering-setup.md](../operations/engineering-setup.md), "Order of work"; neither script has been run against GitHub.

## Open

- Outside code that Engineering runs can read Engineering's own Claude sign-in and Paperclip key. Claude Code documents two protections (hiding credential variables from commands; a sandbox for commands); neither has been tried here.
- The other four agents still share the user `aweborn`.
- Chromium is not on the server, so Engineering cannot run the phone-first checks there.
- The dollar budget does not limit an agent on the subscription sign-in; Paperclip counts those runs as $0.
- `staff-sheets` and `staff-aws-costs` have not been used since the move.

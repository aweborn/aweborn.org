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

## Written and waiting for Alex

- `git pull && AWS_PROFILE=aweborn infra/apply-stack.sh aweborn-ci aweborn-backups`: the wider read access for the infra check, and the alarm `aweborn-ops-backup-missing`. The alarm will email once right after it is created, because no backup has reported yet; one backup run turns it back to OK.
- The rebuild drill with its new step 5 (the agents' self-test on the rebuilt machine): `KEEP=fail AWS_PROFILE=aweborn infra/test-ops-rebuild.sh`.
- The GitHub App `aweborn`, the ruleset on `main`, and auto-merge: [engineering-setup.md](../operations/engineering-setup.md), "Order of work".

## Open

- Outside code that Engineering runs can read Engineering's own Claude sign-in and Paperclip key. Claude Code documents two protections (hiding credential variables from commands; a sandbox for commands); neither has been tried here.
- The other four agents still share the user `aweborn`.
- Chromium is not on the server, so Engineering cannot run the phone-first checks there.
- The dollar budget does not limit an agent on the subscription sign-in; Paperclip counts those runs as $0.
- `staff-sheets` and `staff-aws-costs` have not been used since the move.

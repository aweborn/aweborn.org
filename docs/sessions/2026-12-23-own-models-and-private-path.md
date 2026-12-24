# 2026-12-23: our own models (a plan) and the private path for 18+ files (built)

Chat with Claude, at Alex's request. First: *"I want us to self host. and I want us to figure out the private path for 18+ content… instead of disparate solutions for this, I think it's time we make a plan to host our own models."* Then: *"start the private path and perhaps send a message to counsel to kickoff the NCMEC paperwork if that's required. I didn't expect this cost... I wonder if vast.ai is more reasonable? … Is there no GPU managed service for this kind of thing?"*

## Decided by Alex

- **Aweborn runs its own models** for pictures, 3D, music, sounds, voice and later video, instead of adding a provider per kind. No Venice key.
- **The private path for 18+ files is started now.**

- **Later that night:** the private path was merged (pull request #20) and deployed. **Vast.ai is out** (*"a no go as it bans obscene content"*) and **a long first wait is off the table**, which pointed at Google Cloud Run.
- **20:42 Eastern: the host is AWS.** *"Yes, let's do AWS, we've settled on it."* EC2 in Aweborn's own account, woken when a player arrives and asleep when the game is empty, so the first wait is hidden. One cloud, paid by the TechSoup credit. Cloud Run is the fallback.

Not decided: whether text ever moves, which 18+ picture model comes first. The choices are at the end of [the plan](../research/2026-12-self-hosted-models/README.md#for-alex-to-decide).

## Written

- [The plan](../research/2026-12-self-hosted-models/README.md): the host, the models kind by kind, what safety work moves in-house, the stages.
- Its cost section was corrected the same night. The first version set AWS switched off when idle against a Vast.ai card left on all month. Like for like, Vast.ai is a third to a half of AWS per hour; at today's traffic that is tens of dollars a month; Vast.ai's terms ban "obscene" content. Managed GPU services exist: Google Cloud Run with a GPU and AWS SageMaker Asynchronous Inference both scale to zero under terms with no clause against legal adult content.

## Built

[Phase 07 → Built 2026-12-23 (night)](../../phases/07-genai-creation.md#built-2026-12-23-night-the-private-path-for-18-files) has the table, the choices made to fill gaps, and what is not built. In short: 18+ pictures and sounds have a private home that the CDN cannot read, a tag, a list on the sync service, refusal before a world for everyone keeps them, and delivery only with a 5-minute pass from the adult gate.

**Nothing a player can do changed.** The only 18+ maker is a stand-in, and it is off.

| Setting | Service | Default | What it does |
|---|---|---|---|
| `ADULT_FILE_PROVIDER` | genai | unset | `stub` turns on the stand-in 18+ maker for pictures, sounds, music and voice: a labelled card or a synthesized tone. For proving the path on a test server. Unset, an 18+ ask for a file answers `adult_not_ready`. |

## Written, waiting for the GPU limit

Alex, 20:47 Eastern: *"please get the stack and worker setup. It's alright that it can't go out yet."* The stack `aweborn-gpu`, the worker, the first recipe, the genai service's side and the wake call from the sync service: [Phase 07 → Written 2026-12-23 (late)](../../phases/07-genai-creation.md#written-2026-12-23-late-the-gpu-stack-and-the-worker-not-created-no-gpu-has-run-it). Tested without a GPU. Nothing is created and nothing a player can do changed. What to do when the limit is granted: [server/gpu-worker/README.md](../../server/gpu-worker/README.md#before-the-box-is-created-alex-or-a-session-at-his-word).

**21:22 Eastern:** merged (pull request #26) and deployed at Alex's word; the Deploy and the infra check both passed. The Tailnet is ready for the box: the tag `tag:gpu`, a grant from the game server to its port 8190, and an SSH rule for Alex's devices. The OAuth client for the box is left for the day it is created. Alex: *"We'll pick this back up when we get the approval. We're still waiting on the TechSoup credit anyway."*

## Sent

- A request to the counsel agent, in the private folder's inbox: the duty to report under 18 U.S.C. § 2258A from primary sources, the NCMEC provider registration prepared for one approval by Alex, a draft reporting runbook, the hash-matching application, calendar entries, and lawyer questions 38 to 43. Nothing goes to NCMEC, Microsoft or anyone outside Aweborn without Alex.

## For Alex

1. ~~A Google Cloud project with billing.~~ Not needed: the host is AWS. **Filed 2026-12-23:** the request to raise the limit for On-Demand G and VT instances in us-east-1 from 0 to 8 vCPUs. AWS answers by email; nothing is rented until a box is started.
2. ~~Apply `infra/cloudformation-assets.yml`.~~ **Done 2026-12-23, 20:29 Eastern**, at Alex's word ("please apply yourself"). The session cannot reach AWS from its own workspace, so it used AWS CloudShell in Alex's signed-in browser: a change set made without executing it, read (one change, `GenaiWriter`'s policy, in place), executed, and the policy read back from IAM.
3. **To see the path work** on a test server: set `ADULT_FILE_PROVIDER=stub` on the genai service, mark a test account as age-checked, and ask for something the all-ages check refuses inside an 18+ world.

## Checked, and not

- Checked: `scripts/verify/rig/check-adult-files.mjs` (26 checks across the real genai service and the sync service's code); the unit and service tests of both services; type checks, lint and the site build.
- Not checked: the picture and sound loaders in a browser; the bucket moves against real S3 (the tests use the local disk); two tests of the insights database (`insights-db.test.ts`) fail in the session's sandbox with and without this change. The sandbox cannot build the native SQLite package and runs on a stand-in for it; the pull-request check runs the real one.

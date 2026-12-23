# Working with the agents without the dashboard

Alex, 2026-12-21: *"let's remove this dependence on the KVM, browser tab, etc. to control paperclip."*

**Since 2026-12-22 the server is a Lightsail instance, not the mini server, and the KVM is out of the picture** ([ops/server/README.md](../../ops/server/README.md)). The rest of this page still holds: the Tailnet is the only way in, and a cloud session still needs Alex's Mac for the dashboard.

Paperclip's dashboard and API live on the Tailnet, on the mini server. A Claude session in the cloud cannot reach the Tailnet, so until now anything done to Paperclip went through Alex's Mac: its browser for the dashboard, and a KVM for the server's own keyboard. Both stop working when the Mac is closed.

What replaces them is the two places every agent already reads, and a session can already write to from anywhere, a phone included.

| To do this | Use this | Needs the Mac? |
| --- | --- | --- |
| Give an agent work | A file in `inbox/requests/` in the private folder. The chief of staff turns it into a task at her next check-in (8:05, 10:05, 13:05, 16:05 Eastern) | No |
| Hand over a letter or a document | A scan in `inbox/mail/` | No |
| Change what a role does, its rules, a skill or a tool | Edit the role file, skill or tool in this repository and push. Every agent runs `git pull` and reads its role file and skills from the repository at the start of each run; where Paperclip's copy differs, the repository wins | No |
| Read what an agent did | Its files under `roles/<role>/`, `queue/`, `digest/` and `facts/` in the private folder | No |
| Read a task's thread, pause or resume an agent, change a schedule or budget, add or replace a secret | The dashboard, on the Tailnet | **Yes** |
| Change the server itself (packages, services, mounts) | The server's shell: `ssh ubuntu@aweborn-ops` from one of Alex's devices (Tailscale SSH). Until 2026-12-22 this was a KVM | **Yes** |

## What this costs

- **Work waits for a check-in.** A request dropped at 4:30 pm is picked up at 8:05 the next morning. Urgent things still go through the dashboard.
- **The repository now steers the agents directly.** A push to `main` changes what every role does at its next run, with no step in Paperclip. Only Alex and the sessions he runs can push to `main`. *Until 2026-12-23 this line read: the engineering agent's role forbids it and it has no credential; if that ever changes, this has to be rethought first.* It changed that day and was rethought in [engineering-setup.md](./engineering-setup.md), "The lock": the engineering agent now has a GitHub credential, and what keeps it from steering the other agents is GitHub, not its role file. GitHub refuses its push to `main`, and a pull request of its that touches `ops/` (every role, rule, skill and tool), `infra/`, `.github/` or an instruction file fails a required check and waits for Alex. Both were tried with the agent's own identity.
- **Requests are not proof of who wrote them.** Agents can write into the same folder, so a request carries the weight of a task and cannot change rules, access, budgets or schedules. Those stay in the repository (pushed by Alex) and the dashboard.

## Not done, and why

Paperclip can issue an API key for a board user, limited to this company. That would let a session call Paperclip directly, but only from somewhere that can reach it: the key does not make the Tailnet reachable from the cloud. Making it reachable means publishing Paperclip's address to the internet behind that key, or moving Paperclip to a cloud server. Both are Alex's decisions (the dashboard was kept on the Tailnet on purpose, 2026-12-08), and neither is needed for the table above.

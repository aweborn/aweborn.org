# Session records

One short file per working session that changed a lot: what was asked, what was decided, what was built, how it was checked, and what is still open. They are a record, not the source of truth: decisions live in the phase files' Decisions tables, and the state of the work lives in each phase file's "Start here" and in [`phases/README.md`](../../phases/README.md). A session record points to those; it doesn't repeat them.

Name: `YYYY-MM-DD-what-it-was.md`. Write it before the session ends (AGENTS.md → "Notes live in the repo").

| Session | What |
|---------|------|
| [2026-11-23 to 24: the game layer's first pass](./2026-11-23-game-layer-first-pass.md) | Phase 10 slices 1 to 7 as a rough draft, the 18+ switch merged in, a match's own arena copy, position checks, delete my player |
| [2026-12-20: the agents go live](./2026-12-20-agents-live.md) | Company imported, all five agents connected to a model, Chief of Staff on its schedule, first-run check passed, Drive read access. Drive writing still blocked |
| [2026-12-21: the treasurer agent's access](./2026-12-21-treasurer-access.md) | Read-only bank, Stripe and AWS cost tools, edit access to the finance workbook, and what is still untested |
| [2026-12-22: the operations server on AWS](./2026-12-22-ops-server-on-aws.md) | Paperclip moved to Lightsail and the home server retired, encrypted backups to S3 with a rebuild drill, Engineering on its own Linux user, a shell for Claude sessions, pull request checks. The GitHub App and the ruleset are still to make |
| [2026-12-23: session telemetry and the insights service](./2026-12-23-session-telemetry.md) | Every opening of the game leaves a row (time stayed, first load, frames, the first minute); a private insights database and service on the game server for the agents; no data in the repository; Privacy updated. Not yet checked on a phone or in production |
| [2026-12-23: files from a nearby phone](./2026-12-23-files-from-a-nearby-phone.md) | Alex's idea, his three decisions, lab measurements of first load, and the browser version built: models and sounds pass between phones on a mesh link, checked against a hash the server names. Tried with two headless browsers, not on phones. The Stripe fix found on the way waits as pull request #16 |
| [2026-12-23: wallet-size cards and painted card art](./2026-12-23-card-paintings.md) | The printed card becomes credit-card size; every card's art becomes a painting of its world in the Origin card's style, with a Ghost's in mist and an empty world's from its name and colour; photos come off cards. Not yet seen on a phone or in print |
| [2026-12-18: the operating company and its server](./2026-12-18-paperclip-company.md) | Roles turned into a Paperclip company under `ops/company/`, a runbook and scripts for the mini Windows server, the private folder layout. Written, not installed |
| [2026-12-23: `main` is locked](./2026-12-23-main-locked.md) | The App narrowed to this repository, the ruleset on `main`, auto-merge, the merged branches deleted, the placement fix as pull request #3, and the lock tried with Engineering's own GitHub identity. In the afternoon the engineering agent's first run: pull requests #9 and #10 merged themselves, #11 reviewed in three rounds and merged |
| [2026-12-23: adult content, first pass](./2026-12-23-adult-content-first-pass.md) | Aweborn is for everyone (Terms and Privacy); the rater, the adult gate, adult lore and adult minds on verified hosts; who can make adult pictures and 3D models; nothing run against a real model |

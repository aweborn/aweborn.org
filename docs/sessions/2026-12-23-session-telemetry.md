# 2026-12-23: session telemetry and the insights service

**Asked (Alex):** make the telemetry usable as feedback for improving the game, figured out without him, starting from retention: frame rate and latency on the player's device, first-load performance, how long people stay in a session, and whether the first seconds need a directed tutorial.

**Where the record is:** the plan, findings and proposals are in [docs/research/2026-12-telemetry-feedback](../research/2026-12-telemetry-feedback/README.md); the fields in [docs/telemetry](../telemetry/README.md); This page only says what was done and checked.

**Corrected by Alex the same day.** The first build was set up to commit a daily report to this repository. Alex: *"ABSOLUTELY NO publishing of data to the public repo. Make an insights database or something and give engineering access to it"*, and *"the insights should be closer to the aweborn-vps, not with ops"*. No report was ever generated or committed. The workflow and the `docs/insights/` folder were removed before the pull request merged, and the insights moved into a private database and service on the game server.

## Built

- `shared/session-report.ts`: the report, its cleaner, a frame-time tally, a coarse device family.
- `src/lib/sessionTelemetry.ts`: counts in the browser and reports 5 s in, every 30 s while visible, and on hide. Hooks in `main.tsx`, `App.tsx`, `CanvasErrorBoundary.tsx`, `OnboardingHint.tsx`, `useCRDT.ts` (round trip). The build's commit is baked in (`vite.config.ts`).
- `server/sync-service/src/play-sessions.ts`: the `play_sessions` table; `POST /api/telemetry/session`; rate caps; 400-day retention; deleted with the player (`erase-player.ts`).
- `server/sync-service/src/insights.ts`: the report; `GET /api/admin/insights`, `npm run insights`.
- `server/sync-service/src/insights-db.ts`: the insights database, rebuilt hourly from the snapshot by the CronJob `insights-build`. Sessions without ids, a report and headline numbers per day (kept), a dictionary.
- `server/sync-service/src/insights-server.ts`: the insights service, a pod of its own on the game server, read-only, port 1240, Tailnet only. Both are in `infra/k3s/sync-service-deployment.yaml`.
- `ops/tools/staff-insights` and the skill `aweborn-insights`: how an agent reads it, and the rule that none of it goes in the repository.
- Privacy: "How a session went", its retention line, and the deletion list. Legal note: Addendum 4.
- Engineering's role reads the insights first, has the skill, and has the service in its access table.
- HANDOFF: the insights service, and the Tailnet line it needs.

## Decided by the agent, for Alex to overrule

- Rows are kept 400 days.
- Everyone's sessions count (not only players behind the 18+ switch), in totals only, apart from the research records.
- A visitor with no player still gets a row, with no id.
- The insights database holds sessions row by row with the ids removed, not only totals. Privacy says so.
- The service runs on the game server from the sync-service image, not on a machine of its own.
- Access is by the Tailnet policy (the agents' server to port 1240), with no key per agent. Which roles may use it is said in their role files.

## Checked

- Sync service: 251 tests pass, typecheck clean. Shared: 316 tests pass. Frontend: `tsc -b`, `vite build`, `oxlint` (no new warnings).
- `scripts/verify/rig/check-session-telemetry.mjs` against the real server and frontend in headless Chrome at 390 × 844: all 19 checks pass.
- The build job and the service run for real against that check's database; `staff-insights` against the service: health, report, metrics, tables, a query, a refused write, an unreachable service.

## Not checked

- On a real phone. Safari's handling of a request sent as the page closes is the thing to watch: if phone sessions all show a length that is a multiple of 30 s, the closing report is being lost.
- In the cluster on the game server: that the deploy creates the table, the hourly job finds the snapshot and can write `/var/lib/aweborn/insights`, and the pod answers on port 1240 over the Tailnet and not from the internet.
- From the agents' server itself. The Tailnet grant was added the same day and its tests passed on save; `ops/tools/staff-insights health` on that server is the remaining check.

## After the merge (same day)

- Merged as pull request #4; the deploy run was green for the server and the frontend.
- The insights service answers `/health` over the Tailnet from Alex's Mac. Its database had not been built yet at that moment (the job runs at :17).
- The Tailnet policy now lets `tag:ops` reach `tag:server:1240` (HANDOFF → Insights service).
- No UI changed, so the four-viewport pass in AGENTS.md was not run.

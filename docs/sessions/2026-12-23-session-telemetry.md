# 2026-12-23: session telemetry and the insights report

**Asked (Alex):** make the telemetry usable as feedback for improving the game, figured out without him, starting from retention: frame rate and latency on the player's device, first-load performance, how long people stay in a session, and whether the first seconds need a directed tutorial.

**Where the record is:** the plan, findings and proposals are in [docs/research/2026-12-telemetry-feedback](../research/2026-12-telemetry-feedback/README.md); the fields in [docs/telemetry](../telemetry/README.md); the output in [docs/insights](../insights/README.md). This page only says what was done and checked.

## Built

- `shared/session-report.ts`: the report, its cleaner, a frame-time tally, a coarse device family.
- `src/lib/sessionTelemetry.ts`: counts in the browser and reports 5 s in, every 30 s while visible, and on hide. Hooks in `main.tsx`, `App.tsx`, `CanvasErrorBoundary.tsx`, `OnboardingHint.tsx`, `useCRDT.ts` (round trip). The build's commit is baked in (`vite.config.ts`).
- `server/sync-service/src/play-sessions.ts`: the `play_sessions` table; `POST /api/telemetry/session`; rate caps; 400-day retention; deleted with the player (`erase-player.ts`).
- `server/sync-service/src/insights.ts`: the report, a published form that withholds groups under five sessions, `GET /api/admin/insights`, `npm run insights`.
- `.github/workflows/insights.yml`: daily, on the hourly snapshot, commits `docs/insights/latest.md` and `latest.json`.
- Privacy: "How a session went", its retention line, and the deletion list. Legal note: Addendum 4.
- Engineering's role reads the report first.

## Decided by the agent, for Alex to overrule

- Rows are kept 400 days.
- Everyone's sessions count (not only players behind the 18+ switch), in totals only, apart from the research records.
- A visitor with no player still gets a row, with no id.
- The published report withholds anything built on fewer than five sessions.
- Engineering gets the published report and nothing else.

## Checked

- Sync service: 248 tests pass, typecheck clean. Shared: 316 tests pass. Frontend: `tsc -b`, `vite build`, `oxlint` (no new warnings).
- `scripts/verify/rig/check-session-telemetry.mjs` against the real server and frontend in headless Chrome at 390 × 844: all 19 checks pass.

## Not checked

- On a real phone. Safari's handling of a request sent as the page closes is the thing to watch: if phone sessions all show a length that is a multiple of 30 s, the closing report is being lost.
- Against production: the insights workflow's first run, and that the deploy created the table.
- No UI changed, so the four-viewport pass in AGENTS.md was not run.

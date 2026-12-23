---
name: aweborn-insights
description: Read how the game is doing from its own telemetry - do people stay, do they come back, how did it run on their device, where does the first minute lose them - with ops/tools/staff-insights. Read only, and private.
---

# Aweborn's insights

The game records how each session went. The insights service, on the game server, turns that into a small database every hour: a report per day, headline numbers per day, and one row per session with the player left out. `ops/tools/staff-insights` reads it. Fields and meanings: [docs/telemetry](../../../../docs/telemetry/README.md).

## Commands

Run from the repository root.

```sh
ops/tools/staff-insights health                       # when it was last built
ops/tools/staff-insights report                       # the latest day's report, as a page
ops/tools/staff-insights metrics --metric came_back_7d --days 90
ops/tools/staff-insights tables                       # every table, column and metric, explained
ops/tools/staff-insights sql "SELECT build, COUNT(*) AS sessions, ROUND(AVG(visible_ms)/1000) AS stay_s FROM human_sessions GROUP BY build"
```

Start with `report`. Use `sql` for a question the report does not answer; `tables` first, so you know what the columns mean. Query `human_sessions`, which leaves out our own scripted checks.

## Rules

1. **Private. Nothing from it goes in the repository.** Alex, 2026-12-23: *"ABSOLUTELY NO publishing of data to the public repo."* The repository is public, and so is every pull request, commit message, branch name, issue and workflow log. No figure, table, row or chart from the insights database goes in any of them, or in a task title. In public, say which number a change is meant to move ("this should raise the share of first visits that move the star"), never what the number is.
2. **Figures go in the private folder.** Anything you write down from it goes under your role's folder in the private Drive folder (`/srv/aweborn/ops-write/roles/<role>/work/<year>/`), named by date. Alex reads it there.
3. **Read only.** The service refuses anything but a read. There is nothing to fix by writing to it; if a number looks wrong, the fix is in the code that builds it (`server/sync-service/src/insights.ts`, `insights-db.ts`).
4. **Small numbers are anecdotes.** Every rate comes with `n`, how many sessions or players it rests on. Under 30, say so and do not act on it alone. A week with ten sessions tells you about ten people.
5. **It says what happened, not why.** Slow devices and short stays moving together does not show that one causes the other. Say what you saw, what you think explains it, and what would tell the two apart.
6. **Say when you looked.** Name the day of the report and the window it covers.
7. **No one is in it, and do not look for anyone.** There is no player id, name, text or position. `player` is a number that means nothing outside the file. Do not try to work out who a row is, and do not join it to anything else.
8. **If it cannot be reached or is stale,** say so in your notes and queue it for Alex. Do not guess the numbers.

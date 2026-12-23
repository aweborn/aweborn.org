# Insights

[latest.md](./latest.md) is the game's own report on itself: do people stay, how far does a first-time player get, and how did it run on their device. It is written once a day by [`.github/workflows/insights.yml`](../../.github/workflows/insights.yml) from the latest hourly snapshot of the production database, and the history of that file is the history of the numbers. `latest.json` is the same thing for a program.

It is the published form: counts, rates and percentiles only, with anything built on fewer than five sessions withheld. No player, session or device can be picked out of it.

What each number means: [docs/telemetry](../telemetry/README.md). Why it exists and what to do with it: [the telemetry-feedback note](../research/2026-12-telemetry-feedback/README.md).

**For Engineering:** read `latest.md` before choosing work. A change that is meant to move a number says which one in its pull request; the "By build" table is where to look a week later.

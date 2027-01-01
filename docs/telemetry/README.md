# Telemetry: what the game records about how it ran

One place to look up what each recorded field means. Started 2026-12-23 with the session record; the older tables (flight path, matches, planner history and the rest) are listed in [the telemetry-feedback note](../research/2026-12-telemetry-feedback/README.md#what-is-recorded-today) and still need their fields written out here.

What players are told is on the [Privacy page](../../public/privacy.html) ("How a session went"). If a field is added here, Privacy changes in the same push.

## `play_sessions`: one row per opening of the game

Asked for by Alex, 2026-12-23: *"A really good starting baseline is just retention - tracking telemetry of fps data, does the user experience a lot of latency on their device? … Perhaps the first thing to track is how long players stay in the game over a session."*

| | |
| --- | --- |
| Written by | The browser (`src/lib/sessionTelemetry.ts`): 5 s after the page loads, every 30 s while it is visible, and as it is hidden or closed. Each report replaces the last for that page load |
| Cleaned by | `cleanSessionReport` in `shared/session-report.ts`: every field clamped and typed, unknown fields dropped |
| Stored by | `server/sync-service/src/play-sessions.ts`, in `universe.db` (so the hourly backups cover it) |
| Route | `POST /api/telemetry/session` (our own pages only; a session cookie is welcome, not required) |
| Kept | 400 days. Deleted with the player |
| Read by | `insights.ts`, and copied without its ids into the insights database (below) |
| Never holds | Positions, text, names, the full browser description, an IP address |

| Field | Meaning |
| --- | --- |
| `sid` | Random, new on every page load. Not a player or a device |
| `player_id` | The character. Empty for a visitor the game couldn't give a player (cookies blocked, or gone before sign-in finished) |
| `first_at`, `last_at` | Server time the session began (first report minus time already visible) and of the latest report |
| `reports` | How many reports were kept for this session |
| `build` | Short commit the frontend was built from. This is what lets one version be compared with the next |
| `visit` | Which visit this is on this browser, from 1. Counted in the browser's own storage |
| `entry` | `ad` (one of Aweborn's ads on Google; the click code itself is never in this record: [ad-clicks.ts](../../server/sync-service/src/ad-clicks.ts)), `world-link` (a card or `/w/…` link) or `direct` |
| `standalone` | Opened from the home screen as an installed app |
| `automated` | A scripted browser (`navigator.webdriver`): our own checks. Left out of every report |
| `os`, `browser` | Coarse families read from the User-Agent on the server (`ios`, `android`, `mac`, …; `safari`, `chrome`, …). The string itself is not kept |
| `touch`, `vw`, `vh`, `dpr`, `cores`, `memory` | Touch screen, viewport in CSS pixels, pixel ratio, processor cores, memory in GB (Chrome only; 0 = unknown) |
| `visible_ms` | Time the page was visible. **This is "how long they stayed".** A phone locking its screen stops the clock |
| `t_ttfb` | ms from the start of the page load to the first byte |
| `t_app` | …to the app's first render |
| `t_scene` | …to the loading screen going away: the 3D scene is up. **This is "first load"**. Until 2026-12-23 the canvas could still be black at this moment (the sky waited for a sprite from another site), so earlier values can be seconds short of when a player saw space: [what first load is made of](../research/2026-12-first-load/README.md#in-seconds-on-three-connections) |
| `t_input` | …to the first touch, click or key |
| `t_move` | …to the star (or the player's body inside a world) being 3 units from where it was at that first touch |
| `t_world` | …to first being inside a world. A card for a world lands inside it, so insights count an *entry* only when this comes after `t_input`. **Since 2026-12-31 Origin is a world here too** (see `worlds`): someone who starts in Firstlight is "inside a world" as soon as they land, and whether that falls before or after their first touch is chance. From that build on, "entered a world themselves" no longer says that a newcomer found a world; `tut_step` says how far a first visit got |
| `frames` | Frames counted while visible |
| `frame_p50`, `frame_p95` | Median and 95th-percentile frame time in ms (16.7 = 60 a second; 33 = 30) |
| `slow_share` | Share of frames slower than 50 ms |
| `stalls` | Freezes longer than a quarter second |
| `first_frames`, `first_p50`, `first_slow_share` | The same for the ten seconds after the scene came up |
| `q_setting`, `q_tier`, `q_declines` | Display quality: `auto` or the tier chosen, the tier in use, and how many times Auto stepped down |
| `rtt` | Median round trip to the game server in ms (from the heartbeat pings) |
| `ob_step`, `ob_state` | The old controls guide (retired 2026-12-28 with Phase 11's tutorial; rows from before keep their values): steps got through (0–3) and `showing`, `completed` (entered a world), `dismissed`, or `before` (done on an earlier visit). New rows hold 0 and `showing` or `before` |
| `tut_step` | The furthest step of the required tutorial this session reached (`shared/firstlight.ts` → `stepNumber`): 0 no ladder was read, 1 walk, 2 sprint, 3 jump, 4 the gate, 5 a block, 6 the door, 7 flying, 8 the required set is done |
| `g_plant`, `g_plan`, `g_create`, `g_game` | The furthest step of each making tool's guide that this session had in hand (`shared/guides.ts` → `guideNumber`; Phase 11, 2026-12-31): 0 the guide was not in hand this session, then the step's place in its guide from 1 (1 is always "save your player first", which a saved player never sees, so their first is 2), and one more than the last step when the tool was used. "I know this" leaves the number where it was. Plant a world: 2 out to space, 3 a spot and open Plant, 4 name it, 5 step inside, 6 finished. Plan: 2 into a world of their own, 3 open Plan, 4 describe the land, 5 shape it, 6 finished. Create: 2 into their world, 3 open Create, 4 describe one thing, 5 it is being made, 6 finished. Games: 2 into their world, 3 open Game, 4 set up and save, 5 finished |
| `worlds` | Worlds entered this session. **Origin counts since 2026-12-31** (Alex: *"we can keep it inside the 'went into a world' number"*). From 2026-12-28 to that day it was left out, because a first-timer lands inside it, in Firstlight; before 2026-12-28 Origin had no inside. So rows of the three periods are not the same measure: a first-timer who starts in Firstlight has 1 here without having found a world. The same holds for `t_world` |
| `gl` | `ok`, `none` (the device has no WebGL) or `crashed` (the scene fell back) |

Frame times come from the page's own animation frames, so they include everything that makes the game feel slow, not just drawing. A gap over 2 s is taken as the tab coming back and not counted.

## From telemetry to insights

```text
the player's browser        measures the session (src/lib/sessionTelemetry.ts)
        │  POST /api/telemetry/session
sync-service                cleans it and records it in universe.db, linked to the character (play-sessions.ts)
        │  the hourly snapshot (:07), a copy: the live database is never read for this
insights-build  (:17)       rebuilds the insights database, leaving the ids behind (insights-db.ts)
        │  /var/lib/aweborn/insights/insights.db, on the game server
insights-service            answers read-only questions from it, on the Tailnet only (insights-server.ts)
        │  http://aweborn-vps:1240
the agents                  ops/tools/staff-insights (skill aweborn-insights)
```

Alex, 2026-12-23: *"ABSOLUTELY NO publishing of data to the public repo. Make an insights database or something and give engineering access to it. Eventually other agents will need the insights as well such as business, product, and marketing."* And: *"the insights should be closer to the aweborn-vps, not with ops"*; *"The insights service would read telemetry data and create insights."*

**Private, all of it.** No figure from the game's telemetry goes in this repository, a pull request, a commit message or a workflow log. The reports and numbers exist in two places: the game's database and the insights database, both on the game server.

### The insights database

A second SQLite file beside the game's. Rebuilt every hour; the report and metric history is kept, the sessions are replaced, so a deleted player's sessions are gone from it within the hour.

| Table | Holds |
| --- | --- |
| `sessions` | One row per opening of the game: every field above except `sid` and `player_id`. `player` is a number given in order of first visit, valid inside this file only; it answers "did they come back" and identifies no one |
| `human_sessions` | The same without scripted browsers. Start here |
| `daily_report` | The report for each day it was built, as JSON and as a page |
| `metrics` | The headline numbers of each day's report, `(day, metric, value, n)`: a trend is one SELECT |
| `dictionary` | What every table, column and metric means. `staff-insights tables` prints it |
| `meta` | When it was built, and from which snapshot |

### The insights service

A pod of its own on the game server (`insights-service`, in `infra/k3s/sync-service-deployment.yaml`), from the sync-service image. It opens the file read-only and answers `/health`, `/report`, `/report.json`, `/metrics`, `/dictionary` and `POST /query` (one read-only statement, 5,000 rows at most). A heavy question slows that pod and not the game.

- **Who can reach it:** port 1240 is not open in the server's firewall and has no public route, so only the Tailnet. Alex's own devices can already (`http://aweborn-vps:1240/report`). The agents' server needs one line in the Tailnet policy: [HANDOFF.md → Insights service](../../HANDOFF.md#insights-service).
- **Giving another agent access** (business, product, marketing): add the `aweborn-insights` skill to its role file. Every agent on the operations server reaches the service the same way; the role file is what says it may.
- **If it grows:** the service reads a file and serves it, so it can move to a machine of its own by moving that file's build and this pod. Nothing else knows where it lives but `INSIGHTS_URL` in the tool.

### The report

`insights.ts` computes it. Also available live to an admin, `GET /api/admin/insights?days=30` on the sync service, and from a copy of the database with `npm run insights -- --db <copy> [--days 30] [--json]` in `server/sync-service`. Both print real figures: keep the output out of the repository.

What it answers, and the thresholds it uses (constants at the top of `insights.ts`):

- **Do people stay.** Session length; the share gone within 10, 30 and 60 seconds; the share who stay five minutes; who comes back within a week, the next day, ever.
- **The first minute**, first visits only: opened → app on screen → scene up → touched something → moved the star → entered a world, with the median time to each, and how far through the controls guide people got.
- **How it ran.** Load time, frames a second, round trip, by kind of device. *Choppy* = one frame in twenty slower than 34 ms. *Slow load* = the scene took more than 8 s.
- **Does a slow device go with leaving.** Session length and "moved the star" for smooth against choppy sessions and fast against slow loads.
- **By build**, newest first: the before and after of every change.
- **Baseline** from tables that existed before sessions were recorded.

A group under 30 is marked ⚠︎: read it as an anecdote.

## Checks

- `server/sync-service/src/play-sessions.test.ts`, `insights-db.test.ts` (no id reaches the insights database; history is kept; the service refuses every write), `shared/session-report.test.ts`
- `scripts/verify/rig/check-session-telemetry.mjs`: a real browser opens the game twice and the row, the refusals and the insights route are checked

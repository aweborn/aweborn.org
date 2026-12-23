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
| Read by | `insights.ts`, in totals only |
| Never holds | Positions, text, names, the full browser description, an IP address |

| Field | Meaning |
| --- | --- |
| `sid` | Random, new on every page load. Not a player or a device |
| `player_id` | The character. Empty for a visitor the game couldn't give a player (cookies blocked, or gone before sign-in finished) |
| `first_at`, `last_at` | Server time the session began (first report minus time already visible) and of the latest report |
| `reports` | How many reports were kept for this session |
| `build` | Short commit the frontend was built from. This is what lets one version be compared with the next |
| `visit` | Which visit this is on this browser, from 1. Counted in the browser's own storage |
| `entry` | `world-link` (a card or `/w/…` link) or `direct` |
| `standalone` | Opened from the home screen as an installed app |
| `automated` | A scripted browser (`navigator.webdriver`): our own checks. Left out of every report |
| `os`, `browser` | Coarse families read from the User-Agent on the server (`ios`, `android`, `mac`, …; `safari`, `chrome`, …). The string itself is not kept |
| `touch`, `vw`, `vh`, `dpr`, `cores`, `memory` | Touch screen, viewport in CSS pixels, pixel ratio, processor cores, memory in GB (Chrome only; 0 = unknown) |
| `visible_ms` | Time the page was visible. **This is "how long they stayed".** A phone locking its screen stops the clock |
| `t_ttfb` | ms from the start of the page load to the first byte |
| `t_app` | …to the app's first render |
| `t_scene` | …to the loading screen going away: the 3D scene is up. **This is "first load"** |
| `t_input` | …to the first touch, click or key |
| `t_move` | …to the star (or the player's body inside a world) being 3 units from where it was at that first touch |
| `t_world` | …to first being inside a world. A card for a world lands inside it, so insights count an *entry* only when this comes after `t_input` |
| `frames` | Frames counted while visible |
| `frame_p50`, `frame_p95` | Median and 95th-percentile frame time in ms (16.7 = 60 a second; 33 = 30) |
| `slow_share` | Share of frames slower than 50 ms |
| `stalls` | Freezes longer than a quarter second |
| `first_frames`, `first_p50`, `first_slow_share` | The same for the ten seconds after the scene came up |
| `q_setting`, `q_tier`, `q_declines` | Display quality: `auto` or the tier chosen, the tier in use, and how many times Auto stepped down |
| `rtt` | Median round trip to the game server in ms (from the heartbeat pings) |
| `ob_step`, `ob_state` | The controls guide: steps got through (0–3) and `showing`, `completed` (entered a world), `dismissed`, or `before` (done on an earlier visit) |
| `worlds` | Worlds entered this session |
| `gl` | `ok`, `none` (the device has no WebGL) or `crashed` (the scene fell back) |

Frame times come from the page's own animation frames, so they include everything that makes the game feel slow, not just drawing. A gap over 2 s is taken as the tab coming back and not counted.

## Reading it: insights

`server/sync-service/src/insights.ts` turns the table into counts, rates and percentiles. No id of any kind is in its output (a test checks this).

| How | What you get |
| --- | --- |
| [docs/insights/latest.md](../insights/latest.md) | The published form, committed once a day by `.github/workflows/insights.yml` from the latest hourly snapshot. Anything built on fewer than 5 sessions is withheld |
| `GET /api/admin/insights?days=30` with the admin token | The full form, live |
| `npm run insights -- --db <copy of universe.db> [--days 30] [--json] [--public]` in `server/sync-service` | Either form, from a copy. Never point it at the live file |

What the report answers, and the thresholds it uses (constants at the top of `insights.ts`):

- **Do people stay.** Session length; the share gone within 10, 30 and 60 seconds; the share who stay five minutes; who comes back within a week, the next day, ever.
- **The first minute**, first visits only: opened → app on screen → scene up → touched something → moved the star → entered a world, with the median time to each, and how far through the controls guide people got.
- **How it ran.** Load time, frames a second, round trip, by kind of device. *Choppy* = one frame in twenty slower than 34 ms. *Slow load* = the scene took more than 8 s.
- **Does a slow device go with leaving.** Session length and "moved the star" for smooth against choppy sessions and fast against slow loads.
- **By build**, newest first: the before and after of every change.
- **Baseline** from tables that existed before sessions were recorded.

A group under 30 is marked ⚠︎: read it as an anecdote.

## Checks

- `server/sync-service/src/play-sessions.test.ts`, `shared/session-report.test.ts`
- `scripts/verify/rig/check-session-telemetry.mjs`: a real browser opens the game twice and the row, the refusals and the insights route are checked

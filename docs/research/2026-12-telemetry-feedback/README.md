# Telemetry as the game's own feedback

**Status (2026-12-23): the first loop is built and deployed.** Each opening of the game is recorded (how long people stay, first load, frames, the first minute), a report is computed from it, and the published form of that report is committed to the repository once a day where Engineering reads it: [docs/insights/latest.md](../../insights/latest.md). What each field means: [docs/telemetry](../../telemetry/README.md). There is almost no data yet, so nothing here has been concluded from players. Still open: definitions for creative, cooperative and exploratory behaviour, and the questions at the end.

Alex, 2026-12-22:

> *"Can you file a note for engineering to work on making the telemetry data usable to use as feedback to improve the game."*
>
> *"For example, engineering's goal is to maximize creative, cooperative, exploratory behavior and to understand those patterns."*
>
> *"If engineering could ingest the telemetry data and gather insights about how to improve the game toward those goals, they could build the game without my bias and human input."*

Alex, 2026-12-23, after reading the first version of this note:

> *"What I'd like you to do though is just break the problem down and figure it out yourself. If I gave this to a junior researcher they would figure it out themselves and give me the output to review and critique."*
>
> *"A really good starting baseline is just retention - tracking telemetry of fps data, does the user experience a lot of latency on their device? Do we need to tune the game a little or optimize the performance of the first load? Perhaps the first thing to track is how long players stay in the game over a session. And the engineering team might need to improve the first few seconds of play like introducing a tutorial mode they need to move through in a very directed and gentle manner."*

So the order is: **retention and performance first**, as the baseline every later change is judged against; the three behaviours after.

## How the problem breaks down

| Question | What answers it | State |
| --- | --- | --- |
| Do people stay? | Time visible per session; share gone in 10, 30, 60 s | Recorded from 2026-12-23 |
| Do they come back? | The same character on a later day, within a week | Recorded; needs 8 days before the first cohort can be read |
| Does the game run well on their device? | Frame times, freezes, Auto quality stepping down, no-WebGL and crashes, by kind of device | Recorded |
| Is the first load too slow? | Time to the app, and to the 3D scene | Recorded |
| Is the connection slow? | Round trip to the server | Recorded |
| Where in the first minute do people stop? | Opened → scene → first touch → moved → entered a world; steps of the controls guide | Recorded |
| Does a slow device go with leaving? | Session length for smooth against choppy, fast load against slow | Computed; needs 30 or more sessions on each side to mean anything |
| Did a change help? | The same numbers per build | Computed |
| Are people creative, cooperative, exploratory? | Not defined yet (see "Next") | Open |

## Built 2026-12-23

- **The record.** One row per opening of the game, `play_sessions`, written from the browser. No positions, text or names. Kept 400 days, deleted with the player. Privacy was updated in the same push ("How a session went"); the changed sentences are listed for the lawyer in [docs/legal](../../legal/2026-11-game-layer-pages.md) (Addendum 4).
- **The report.** `insights.ts`: staying, coming back, the first-minute funnel, performance by device, performance against staying, per build, per day, and a baseline from older tables. Counts and rates only; a test checks no id is in the output.
- **The loop to Engineering.** A daily job runs the report on the hourly snapshot (a copy, never the live database) and commits the published form, with groups under five sessions withheld, to `docs/insights/`. Engineering's role now reads it first. This settles question 2 below as "aggregates only" unless Alex says otherwise.
- **Checked** by unit tests and by a real browser opening the game twice (`scripts/verify/rig/check-session-telemetry.mjs`): the row, the load milestones in order, first touch and first movement, frame percentiles, the second visit as visit 2 for the same player, junk and other sites refused, scripted browsers left out. **Not checked:** on a real phone, and against production.

## What can be said before any player data

Measured in this repository on 2026-12-23, not from players:

1. **The first load is heavy.** Before anything appears the browser downloads and compiles about 2.3 MB of JavaScript (about 670 kB compressed: `index` 484 kB and a shared chunk 186 kB) and 223 kB of CSS (40 kB compressed). Everything is in the first bundle: sign-in, the Stripe gift form, the planner, the game panel. On a mid-range phone on mobile data that is plausibly several seconds before the loading screen even starts. `t_app` and `t_scene` will say how many. If they are slow, the fix is known: load the panels when they are opened.
2. **The controls guide is a card of text.** `OnboardingHint.tsx` shows three steps (steer, fly, enter a world) in a corner while the whole HUD is live. It advances when the player does the thing or taps Next, and it can be closed at once. It does not hold anything back, point at the control, or point at a world. That matches what Alex saw in person: people did not know what to touch, and moving frightened them.
3. **Until now nothing measured any of this.** The only record of a first minute was Alex watching it.

## How Engineering should use the report (proposed rules, to argue with)

These are the agent's thresholds, chosen to be plain and to be corrected. Each needs at least 30 first visits in the window before it is acted on; below that the report marks the number ⚠︎.

| If the report shows | Then the next piece of work is |
| --- | --- |
| Fewer than 7 in 10 first visits that saw the scene went on to move the star, or the median time to first movement is over 15 s | The first minute: the directed tutorial below |
| Median time to the scene on phones over 5 s, or more than 15% of loads over 8 s | The first load: split the bundle, start the scene before the panels |
| More than 1 in 5 phone sessions choppy | Frame rate: start touch devices a tier lower, and look at what the first ten seconds draw |
| More than 1 in 20 sessions with no WebGL or a crashed scene | The fallback: those people see no game at all |
| Choppy or slow-load sessions stay less than half as long as the others | Performance before the tutorial: people are leaving before any guide could help |
| None of the above, and people still leave inside a minute | The game has nothing to do yet in the first minute. That is a design question for Alex, not a tuning one |

After a change ships, the "By build" table a week later is the judge. A change that was meant to move a number and didn't is written up as such, not left in.

## The tutorial (proposal; not built)

Alex: *"a tutorial mode they need to move through in a very directed and gentle manner."*

Suggested shape, for a first visit only:

1. **One thing on screen at a time.** The star, the sky, and the single control for the current step. The rest of the HUD arrives when the step is done.
2. **Look.** "Drag anywhere to look around." The star does not move yet, so nothing can go wrong. Done when they have turned a little.
3. **Fly.** THRUST appears and pulses. "Hold to fly. Let go to stop." A nearby world is marked with a pointer, so there is somewhere to go. Done after a couple of seconds of flight.
4. **Arrive.** The pointer leads to that world; ENTER appears when close. Inside, one line of welcome and the guide is over.
5. **Always skippable**, never shown again, and a card for a world still lands inside that world (the guide then starts at "look" inside it).

It would reuse the pointer-to-the-nearest-world idea already open in [PLAYTEST.md](../../../phases/PLAYTEST.md) (2026-12-21). Its success is measured by what is now recorded: the share of first visits that move the star, the time to first movement, the share that enter a world themselves, and session length, old build against new.

**Recommendation:** build it now and let the numbers judge it afterwards. Twenty people watched in person is better evidence that the first minute fails than the first thirty rows will be; what the rows add is whether the fix worked. It is in PLAYTEST.md as a proposal waiting for Alex's yes.

## Next

1. **Read the first real numbers.** At the rate cards go out, 30 first visits is a few weeks away; the first week-long retention cohort is readable from about 2026-12-31.
2. **Check it on a phone and in production** (see "Not checked").
3. **Define the three behaviours** from what is already recorded (the starting points are in piece 2 of the build order below), add them to the report, and bring them to Alex as numbers to accept or change.
4. **The rest of Phase 09 9D:** which world a flight sample is in, movement inside worlds, rollups.

## The goal, in one line

Engineering reads what players did, learns which parts of the game lead to **creative, cooperative and exploratory** behaviour, and uses that to choose and judge its own work, so the game's direction comes from the players' behaviour and not from Alex's taste.

This is the same telemetry the mission rests on ([docs/mission](../../mission/README.md), Decisions 2026-12-22: *"I really believe we will find answers in the telemetry"*). The research asks what makes people cooperate well; this note asks the game to be steered by the same numbers.

## What is recorded today

Read from the code on 2026-12-22. All of it sits in the sync service's SQLite database on the game server.

| What | Where | Detail | Kept |
| --- | --- | --- | --- |
| Flight in space | `flight_samples` (`telemetry.ts`, Phase 09 9D) | A position about every 2 s while moving, and gravity on or off. Space only: no world, no movement inside a world, no inputs | 14 days |
| Matches | `matches`, `match_frames`, `match_players` (`match-store.ts`, Phase 10) | Setup, teams, positions about 10 times a second, events, result. `researchCopy` is the de-identified form | Forever |
| Making a world | `plan_sessions`, `plan_events`, `world_plans` (`planner.ts`); export in `replay.ts` | Every planner turn, edit, restore and redo | Forever |
| Creations | `creations.ts` and the genai service's archive | What was made, by which research ID | Forever |
| Awe | `xp_event` (`progress.ts`) | Each grant with its kind (creation, match and others) | Forever |
| Worlds found | `world_index`, `character_location` (`identity.ts`) | Which worlds a character has sighted and visited | Forever |
| Chat | `chat_messages` (`moderation.ts`) | World and space chat lines | See Privacy |
| Games | `world_games`, `game_library` and their versions | Rules and arenas players made, and reuse of them | Forever |
| Research IDs | `research_identity` (`research.ts`) | The only table that maps a research ID to a player | Until the player is erased |

## What was missing before any of it was feedback (2026-12-22; items 1, 3, 4 and 5 are answered by what was built on 2026-12-23)

1. **Nothing reads it.** There is one admin route that returns one player's flight path as JSON, and the planner export. No report, no rollup, no measure.
2. **The three behaviours have no definition.** "Creative", "cooperative" and "exploratory" are not yet numbers anyone could compute.
3. **The first minute is invisible.** The current priority ([PLAYTEST.md](../../../phases/PLAYTEST.md), 2026-12-21) is non-gamers floundering on opening. Nothing records whether a new player moved at all, reached a world, or left in the first 60 seconds. Today only Alex standing in the room sees that.
4. **Nothing ties a behaviour to a version of the game.** A change ships and there is no way to compare the week before with the week after.
5. **Engineering cannot reach the data.** Its role gives it no access to the game server, AWS or the database, on purpose.
6. **Phase 09 9D is half done:** no rollups, no world or interior movement, no input segments.

## The first plan (2026-12-22, kept as a record)

Piece 1 is begun ([docs/telemetry](../../telemetry/README.md) covers the session record; the older tables still need writing out). Pieces 3, 4 and 6 are built for retention and performance. Piece 2 (the three behaviours) is open. The first-minute events of piece 5 are built; the rest of it is open.

Pieces 1 to 3 change nothing about what is collected and need no new access, so Engineering can take them as they stand.

1. **A data dictionary.** `docs/telemetry/README.md`: every table above, each field, what writes it, how long it is kept, and whether Privacy describes it. One place to look, kept current by a test that fails when a table is added without an entry (the pattern of `shared/actions.test.ts`).
2. **Proposed measures for the three behaviours,** computable from what is already recorded, written up for Alex to accept or change. Starting points, not decisions:
   - *Creative:* share of sessions that make something; planner turns and hand edits per world; variety of what one player makes; games and minds reused by others.
   - *Cooperative:* worlds with more than one maker; matches finished against matches left; "play again together"; players who come back to the same people.
   - *Exploratory:* distinct worlds visited per session; distance flown from the start; time to the first world; first-time visits against repeats.
   - *And the first minute:* did the player move, how long until they did, did they reach a world, did they come back another day.
3. **An insights script,** `scripts/insights/`, that runs those measures over a copy of the database and writes a dated report into the repository (`docs/insights/YYYY-MM-DD.md`): counts and rates only, split by game version, no IDs, nothing about one person. Humans and NPCs kept apart, and the load-test and check-script bots left out. It must run against a backup or a fixture, never as a heavy query on the live server.
4. **A daily summary the agent is allowed to read.** The game server runs the script and publishes only the aggregate (to the repository or a bucket). Engineering never sees a row about a person and still needs no server access. *Waits on question 2.*
5. **The missing events,** each with Privacy updated in the same change: first-minute events from the client, which world a sample is in, movement inside worlds, the 9D rollups. *Changes what is collected, so each one is Alex's ([Engineering's role](../../../ops/company/agents/engineering/AGENTS.md), "Queues").*
6. **The loop.** Each report ends with what moved, a guess at why, and proposed changes. A change that ships names the measure it expects to move; the next report says whether it did. Every such change is logged as a game version so the before and after can be compared.

## Things to be honest about

- **There is very little data yet.** About 20 people have opened the game, most for a minute. Numbers from that are anecdotes. The first useful output is likely the first-minute funnel, which matches what Alex saw in person; the three behaviours need far more players before a rate means anything.
- **Steering the game by a measure changes what the measure means.** If awe is paid for "cooperation" as counted, players will do the counted thing. The measures used to steer should be watched for that, and some kept only for observing.
- **The game is also the research instrument.** If Engineering tunes it toward cooperation, the research can no longer treat the game as a fixed setting. Logging every change as a version (piece 6) turns that from a problem into the experiment itself: *match → observe → re-match*, applied to the game's own design.
- **"Without my bias and human input" has an edge today.** Engineering's role says recorded decisions are not re-decided, undecided ideas get a proposal and are not built, and anything that changes what is collected waits for Alex. So for now the loop ends in proposals and in changes inside what is already decided. Widening that is question 4.
- **Privacy already allows the use.** It says gameplay information is used "to improve the game", combined across many players. A per-person view would not be covered, and is not needed.

## Questions for the grill

1. **The definitions.** Are the measures in piece 2 what Alex means by creative, cooperative and exploratory? Is there a fourth (connection, trust, coming back)?
2. **Reach.** Aggregates only for Engineering (piece 4, recommended), or read access to a de-identified copy of the database? *Built as aggregates only, 2026-12-23; Alex can change it.*
3. **Whose traces.** Research uses only players behind the 18+ switch. Product feedback under "improve the game" could use everyone's, in aggregate. Everyone, or the research filter here too? *Built as everyone, in totals only, and kept apart from the research records; Privacy says so. Question 26 for the lawyer.*
4. **How far the loop goes alone.** Proposals for Alex (today's role), or may Engineering ship a change on its own when the measure it names supports it, within the protected paths?
5. **When the goals pull apart.** A change that raises exploring and lowers cooperating: which wins, or does it stop and ask?
6. **Order.** The first-minute items in PLAYTEST.md come before new features. Pieces 1 to 3 beside them, or after? *Done beside them: this is how the first-minute fixes get judged.*
7. **The published report.** `docs/insights/latest.md` is public, like the rest of the repository, with groups under five sessions withheld. Is that the right line, or should it be private until there are more players?

## Related

- [Phase 09 → 9D Telemetry](../../../phases/09-authoritative-flight.md) (flight samples; what is left)
- [Phase 10](../../../phases/10-game-layer.md) (match records, the hard rule of replay)
- [RESEARCH.md](../../../RESEARCH.md) (data principles, the research filter, the open question "which signals actually indicate a good match")
- [docs/mission](../../mission/README.md) (the evidence is telemetry; Q6, the bridge from play to work)

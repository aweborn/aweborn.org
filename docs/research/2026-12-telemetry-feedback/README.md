# Telemetry as the game's own feedback

**Status:** asked for by Alex, 2026-12-22, as work for Engineering. The goal is his. The plan below it is the agent's suggestion: not grilled, nothing built. The first three pieces need no decision and can be built; the rest wait on the questions at the end.

Alex, 2026-12-22:

> *"Can you file a note for engineering to work on making the telemetry data usable to use as feedback to improve the game."*
>
> *"For example, engineering's goal is to maximize creative, cooperative, exploratory behavior and to understand those patterns."*
>
> *"If engineering could ingest the telemetry data and gather insights about how to improve the game toward those goals, they could build the game without my bias and human input."*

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

## What is missing before any of it is feedback

1. **Nothing reads it.** There is one admin route that returns one player's flight path as JSON, and the planner export. No report, no rollup, no measure.
2. **The three behaviours have no definition.** "Creative", "cooperative" and "exploratory" are not yet numbers anyone could compute.
3. **The first minute is invisible.** The current priority ([PLAYTEST.md](../../../phases/PLAYTEST.md), 2026-12-21) is non-gamers floundering on opening. Nothing records whether a new player moved at all, reached a world, or left in the first 60 seconds. Today only Alex standing in the room sees that.
4. **Nothing ties a behaviour to a version of the game.** A change ships and there is no way to compare the week before with the week after.
5. **Engineering cannot reach the data.** Its role gives it no access to the game server, AWS or the database, on purpose.
6. **Phase 09 9D is half done:** no rollups, no world or interior movement, no input segments.

## Suggested build order (the agent's, smallest first)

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
2. **Reach.** Aggregates only for Engineering (piece 4, recommended), or read access to a de-identified copy of the database?
3. **Whose traces.** Research uses only players behind the 18+ switch. Product feedback under "improve the game" could use everyone's, in aggregate. Everyone, or the research filter here too?
4. **How far the loop goes alone.** Proposals for Alex (today's role), or may Engineering ship a change on its own when the measure it names supports it, within the protected paths?
5. **When the goals pull apart.** A change that raises exploring and lowers cooperating: which wins, or does it stop and ask?
6. **Order.** The first-minute items in PLAYTEST.md come before new features. Pieces 1 to 3 beside them, or after?

## Related

- [Phase 09 → 9D Telemetry](../../../phases/09-authoritative-flight.md) (flight samples; what is left)
- [Phase 10](../../../phases/10-game-layer.md) (match records, the hard rule of replay)
- [RESEARCH.md](../../../RESEARCH.md) (data principles, the research filter, the open question "which signals actually indicate a good match")
- [docs/mission](../../mission/README.md) (the evidence is telemetry; Q6, the bridge from play to work)

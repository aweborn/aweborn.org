# Aweborn Research: why the game exists

> **Status:** draft v0.2 (2026-11-23: matches added, see "Matches" below; not yet reviewed by a lawyer or an IRB). v0.1 (2026-10-13) was written with Alex in the Phase 05 design session. ROADMAP is the design bible for the *game*; this file is the *why*. The mission itself is being re-examined with Alex in [docs/mission](docs/mission/README.md) (grill opened 2026-12-22).

## Origin: MatchRank (2023)

Aweborn began as **MatchRank**, an idea Alex wrote about in a 2023 graduate-school statement of purpose:

- About half of U.S. employees are disengaged, feel ill-cared for and lack direction (Gallup, 2022), and it got worse with the pandemic and remote work.
- Most of us need a **sense of belonging** to be engaged and do our best work.
- That may be fixed **systematically**: match every person with at least three people: an expert aligned individual (**mentor**), a novice aligned individual (**mentee**) and, most importantly, an aligned **peer**.
- MatchRank: methods that take an organization as input and output matched teams of people who can build **earned, secure relationships** with each other. It draws on social computing (Bernstein) and team organization (Valentine) research, and on years of deliberate pair programming.

**Today MatchRank is called Aweborn.** The mission: merge psychological-safety, personality and team-dynamics research to systematically build great teams, so a working day feels like a regular good day.

## Why a game

Surveys measure what people *say* about themselves. A shared creative universe shows what people *do* together: who they explore with, how they co-create, how they recover when a creation fails, who keeps coming back to whom.

What the research already suggests, and what it means for us:

| Finding | Implication for Aweborn |
|---|---|
| **How a team works together** matters alongside who is on it. Psychological safety ranked first in Google's study of its own teams (Project Aristotle), and research links it clearly to learning and sharing (Edmondson; Frazier et al., 2017). Its link to measured performance is less certain | Safety is a property of a team that grows over time, not a trait of one person. We need to observe teams, not just score individuals |
| Groups have a measurable **collective intelligence**, first tied to social sensitivity and evenly shared turn-taking (Woolley et al., 2010). What it means is disputed, and the turn-taking link did not hold in two later studies, one of them on game teams (Bates & Gupta, 2017; Kim et al., 2017) | Those are things we can observe in co-creation |
| Personality traits predict team outcomes only modestly | Personality is one signal, never the whole match |
| Rotating people across teams can find better combinations (Salehi & Bernstein, *Hive*, 2018) | **Match → observe → re-match** beats predicting the perfect team once |
| Game behavior carries real signal about players (stealth assessment, Shute; Yee et al.) | Play can be measured without interrupting it |

**Working hypothesis:** teams formed by *matching, watching real collaboration and re-matching* will show more psychological safety and better shared outcomes than teams formed by profiles alone. Aweborn is the place to test that, at scale, in play.

## How the game serves the research

- **Manifesting together.** Creating with others is the core loop; it generates the collaboration traces we study.
- **Scaffolded levels.** Players climb through the Gen AI studio tools step by step, so journeys are comparable across players.
- **The shared universe.** No one owns mana; everyone's curiosity and generosity grow reality for everyone. The game rewards contributing to the commons.
- **Games inside worlds.** Players turn a world into a game (boundaries, rules, a goal, teams, a lobby, NPC players). Every rule, team assignment and outcome is data, so each match is a well-described trial of *match → observe → re-match*.

## Data principles (confirmed by Alex, 2026-10-13)

1. **Disclosed for running the game; a player's own yes for research** (changed 2026-12-31, see principle 5; until then this read "Disclosed, no consent form"). The [Privacy Policy](https://aweborn.org/privacy.html) says plainly what gameplay we record and why (first updated for research 2026-10-13; for match records 2026-11-23). Before recording anything new (e.g. movement histories, co-creation traces), the policy is updated first and the change is listed in its "Changes" section. (Until 2026-12-29 this said "players are told in the game"; Alex removed in-game notices that day: "rip that out and put it in just the privacy page".)
2. **Pseudonymous and aggregated.** Research uses gameplay traces keyed by random IDs, separate from account data (email, sign-in). We analyze patterns across players and journeys, not individuals.
3. **Minimal.** Only gameplay events. No content of private messages, no data from outside the game, no selling of player data and no ad use, ever. (Added 2026-12-27. Separate from research, and holding nothing research records: for a visitor who arrives from one of Aweborn's own ads on Google and then saves a player, Google is told that the tap led to a saved player. The [Privacy Policy](https://aweborn.org/privacy.html#ads) says exactly what is sent, under "Ads that lead to Aweborn"; Alex, 2026-12-27: Aweborn itself shows no ads, and ads elsewhere that link into it are a different thing.) What Aweborn may publish, share or offer as guidance to organizations, including for a fee, is **findings**: patterns across many players that identify no one (Alex, 2026-12-22: *"there's a big line between aggregated insights as consulting guidance … compared to selling telemetry data"*). Whether and how findings are sold is on the attorney's list before any sale.
4. **Explicit opt-in when it becomes about *you*.** Anything that profiles an identified person (a personality read-out, being matched into a real team at work) is opt-in and revocable.
5. **Research is opt-in, and for adults only** (Alex, 2026-12-31: *"If research thinks it needs to be a separate 'take part in research' toggle, then that makes sense. We need to tune it the way academia will expect it so we can publish. Please do that, but it can only be open for people 18+ because we only want to research on adults."*). Aweborn is for everyone, and nobody is asked their age. A saved player turns on **Take part in research** in the player panel: it is off until they read what they are agreeing to, state that they are 18 or older, and agree. The words are in [`shared/research-consent.ts`](shared/research-consent.ts) and follow what US research rules ask a person be told ([45 CFR 46.116](https://www.law.cornell.edu/cfr/text/45/46.116)): that it is research and what for, what is studied, risks and benefits, how it is kept, a contact, that it is voluntary and can be stopped. The server keeps the yes, its date and the version of the text. Research uses only what those players do, say and make, **from the moment of their yes**; stopping takes all of it out, and a later yes starts afresh. It does not need the 18+ switch, which has nothing to do with research any more. That covers match traces (built), and the chat and AI-creation history (a rule: nothing reads those for research yet, and whatever does must ask `covers()` in `research-consent.ts`). Everyone else's play is kept to run the game and is not studied as theirs. **Not settled:** the adult statement is the player's own word, which review boards generally accept only for low-risk studies ([one university's guidance](https://www.fau.edu/research-admin/research-integrity/human-subjects-irb/toolkit/internet-based-human-subjects-research/)); what players do in 18+ worlds is sensitive and may need more (Alex decided on 2026-12-31 that it stays in; Open questions).
6. **Publishing.** When results are published with a university partner, that partner's IRB reviews the protocol (de-identified gameplay data is usually exempt or quick). For match records, a lawyer and the partner's IRB confirm the approach below before anything is published.

## Matches (decided by Alex, 2026-11-23; rule 3 changed 2026-12-31; [Phase 10](phases/10-game-layer.md) Q1b, Q7, Q10a, Q10b)

1. **Every match is recorded, for everyone who plays in it,** and can be replayed: the game version (rules, arena, NPC roster), who played, the teams and how they were formed, each player's position about ten times a second, the events (zone entries, scores, an NPC holding a dropped player's slot and the return) and the result. The hard rule: any match can be traced by replaying its telemetry.
2. **Kept indefinitely.** A replay is linked to the character that played (*"a character's assets"*). People in the world's lobby can open its recent matches, and anyone with a replay's link can watch it. Publishing replays outside Aweborn is not part of this; it gets its own design later.
3. **Taking part in research is the filter** (since 2026-12-31, principle 5; from 2026-11-23 until then it was the 18+ switch, Q10b). Each match stamps who was taking part when it began. A research copy (`researchCopy` in `match-store.ts`) uses a player's own trace only if they were taking part then and their yes still covers that match. Players who are not taking part appear in research only as anonymous stand-ins. Players who were candidates through the 18+ switch were not carried over: they are asked once in the game, and their earlier matches are not used as theirs.
4. **Research IDs.** Research copies of match records are keyed by research ID, not player ID or character name (rule 2 above).
5. **Erasure.** When a player asks to be forgotten, the replay stays (it also belongs to the other players), the player becomes an anonymous stand-in in it, and the link to their research ID is removed. The same holds for what they wrote: their chat messages and planner conversations are kept as written, detached from the player (chat as “A former player”, planner history under a random stand-in per world), so a world's history has no gaps. The text itself is not altered, so it can still identify its author by what it says.
6. **Humans and NPCs are always told apart.** Each participant is recorded as human or NPC, with which NPC, behavior and level; NPCs are labelled as AI in the world. Scores and wins come from rules, never from a language model, so outcomes are reproducible.
7. **Rewards are awe** for finishing a match. No money or mana prizes, so nobody plays for a payout.
8. **Before publication:** a lawyer and the university partner's IRB confirm all of the above.

**Aweborn is for everyone, with 18+ content kept in veiled 18+ worlds** (Alex, 2026-11-24; confirmed 2026-12-23: *"This game is for everyone and there is 18+ content"*). The Terms and Privacy say so since 2026-12-23 ([note](docs/research/2026-12-minors-and-age-check/README.md)). Still for the lawyer: what the law asks once Aweborn knows a player is under 13 (parental consent), and research ethics review. Matches recorded before the switch existed have only anonymous stand-ins.

## Open questions

- Which signals actually indicate a good match: co-creation frequency, turn-taking in shared builds, return visits, recovery after failures?
- How do we validate in-game matches against real workplace outcomes, and with which partner organizations? What is known so far, for and against: [the evidence review](docs/research/2026-12-cooperation-evidence/README.md) (2026-12-24).
- University partner (UMD?) for publishing.
- An ethics board has not seen the consent text or the study. Until one has, nothing is published (the text says so). Is a self-stated "I am 18 or older" enough for it?
- What players do in 18+ worlds stays in research, for adults taking part (Alex, 2026-12-31: *"no - we only research in 18+ people who will likely be playing in 18+ worlds."*). Open: what an ethics board will require for it, likely a stronger adult check than a stated age and stricter protection ([the list](docs/research/2026-12-first-conference/README.md#what-an-ethics-board-is-likely-to-ask-for-because-18-worlds-are-in)).
- Where to publish first, and what each conference asks about ethics review: [the shortlist and plan](docs/research/2026-12-first-conference/README.md) (2026-12-24, a recommendation, not decided).
- Matches: does a stand-in's movement trace count as de-identified? (For the lawyer and the IRB: [docs/legal/2026-11-game-layer-pages.md](docs/legal/2026-11-game-layer-pages.md).)

## References

- Harter, J. "Is quiet quitting real?" Gallup, 2022.
- Allen, K.-A. et al. "Belonging: A review of conceptual issues, an integrative framework, and directions for future research." *Australian Journal of Psychology* 73(1), 2021.
- Edmondson, A. "Psychological safety and learning behavior in work teams." *Administrative Science Quarterly* 44(2), 1999.
- Woolley, A. W. et al. "Evidence for a collective intelligence factor in the performance of human groups." *Science* 330, 2010.
- Salehi, N. & Bernstein, M. S. "Hive: Collective design through network rotation." *CSCW*, 2018.
- Shute, V. J. "Stealth assessment in computer-based games to support learning." 2011.
- Hannay, J. E. et al. "The effectiveness of pair programming: A meta-analysis." *Information and Software Technology* 51(7), 2009.

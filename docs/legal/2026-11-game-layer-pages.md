# Game layer: changes to Privacy, Terms and RESEARCH.md, for legal review

**Date:** 2026-11-23. **Status: not reviewed by a lawyer or an IRB.** The pages are written to be shippable as they stand, but [Phase 10](../../phases/10-game-layer.md) ("Before slice 2") says: lawyer pass first, then recording ships in the same push as the pages.

**What changed in the product:** worlds can hold games. Every match is recorded for everyone in it, kept indefinitely, and watchable as a replay.

## Decisions behind the text (Alex, 2026-11-23, Phase 10 Decisions table)

| Key | Decision |
|-----|----------|
| Q1b | Hard rule: any match can be traced by replaying its telemetry. |
| Q10a | Record and replay every match, for everyone. Replays are linked to the character ("a character's assets") and kept forever. Publishing to social media is a later, separate design. |
| Q10b | A player who opts into 18+ content is automatically a research candidate: disclosed, no consent form. Others appear in research as anonymous stand-ins. Supersedes the 2026-11-20 separate research opt-in. A lawyer and the university partner's IRB confirm before publication. |
| Erasure (under Q10b) | The replay stays (it is also the other players'), the erased player becomes an anonymous stand-in, the research-ID link is deleted. |
| Q7 | NPC players are always labelled as AI in the world and in the record. A rule, never a language model, decides scores. |
| Q8 | The record notes when an NPC holds a dropped player's slot and when the player returns. |
| Q9 | Rewards are awe. No money or mana prizes. Limits against farming awe. |
| Q13 | Games (rules, arena, NPC roster) can be saved to the Library and reused, credited to their makers. |
| Q5b / slice 1 | The arena's footprint is a stage: only the creator and builders change it. |

## Every sentence added or changed

"New" means there was no text before. Wording is quoted from the pages; where a passage is long, the first and last words are given and the page has the rest.

### `public/privacy.html`

| # | Section | Before → after | Decision |
|---|---------|----------------|----------|
| P1 | Date | "Last updated: November 10, 2026" → "November 23, 2026" | standing rule |
| P2 | What we collect → Your progress | "…which creation finished, or another player's first visit…" → adds "which match you finished," | Q9 |
| P3 | same | New, after "We keep only those totals, not the path you flew.": "Matches are different: see “Games and matches” below." | Q10a (the old sentence would otherwise be false inside a match) |
| P4 | What we collect → Live presence | New, at the end: "None of this paragraph's time limits apply to what a match records (next)." | Q10a (the 14-day and 30-day limits there do not cover match records) |
| P5 | What we collect → **Games and matches** (new bullet, `#matches`) | New: "A world's makers can turn it into a game, and every match is recorded, for everyone who plays in it." Then the list of what the record holds (world; game version; who played with character name and random player ID; human or NPC; teams and how formed; position about ten times a second; events; result), "That is enough to play the whole match back.", "You are in a match record only if you join a match.", "We keep match records with no end date…" | Q1b, Q10a, Q7, Q8 |
| P6 | What we collect → **Replays can be watched by others** (new bullet, `#replays`) | New: who can watch live (the lobby), what a replay shows (character name, team, movements, score, which were NPCs), the character's list, the lobby's recent matches, "anyone who has a replay's link can watch it, whether or not they played or have saved a player", and "we don't take one down because one player asks". | Q10a, Q8 part 3 |
| P7 | What we collect → **NPC players** (new bullet) | New: "They are always labelled as AI in the world, in replays and in the match record…" | Q7 |
| P8 | What we collect → **Games in the Library** (new bullet) | New: saving publishes the game (rules, arena with what stands in it, NPC roster), shows makers' character names, "Every version of a game is kept, because a replay needs the version it was played on." | Q13, Q10a |
| P9 | How we use it | New bullet: "To run matches: referee them by the game's rules, show them to people watching, and keep their replays." | Q10a |
| P10 | Research → **How people play together** (new bullet, `#match-research`) | New: what is studied; "The copies we study carry research IDs, never player IDs or character names."; "Our analyses use a player's own trace only if that player has chosen to turn on 18+ content."; the stand-in sentence; "So turning on 18+ content also makes your match play research data. There is no separate research form, and we'll say this again where you make that choice."; "That choice isn't in the game yet; until it is, every player in our match research is an anonymous stand-in." | Q10b |
| P11 | Research → Before we record more | "(for example movement histories)" → "(for example how you move inside a world outside a match)" | Q10a (movement in matches is now recorded, so the old example was out of date) |
| P12 | Research → Publishing | New, at the end: "Before we publish any research that uses match records, a lawyer and our university partner's research ethics board review the approach described here. Replays are a separate thing: they are part of the game, and who can watch them is described under “Replays can be watched by others” above." | Q10b |
| P13 | How long we keep it | New bullet: "Match records and replays are kept with no end date. If you ask us to delete your player, the replays … stay … you become an anonymous stand-in … the link between your player and its research ID is deleted … Your movements, team and score in those matches remain, with nothing that says they were yours. People who already watched a replay, or who remember who played, may still know which player you were." | Q10a, erasure |
| P14 | How long we keep it | New bullet: "Every version of a world's game, and of a game saved to the Library, is kept for as long as replays that were played on it are kept." | Q10a, Q13 |
| P15 | Your choices and rights | New bullet: "Matches are optional. You can explore, build and watch without joining one, and only joining a match puts you in its record." | Q10a |
| P16 | Your choices and rights | After "…delete your player and everything linked to it." adds: "Replays of matches you played are the one exception: they stay, with you as an anonymous stand-in (see “How long we keep it”)." | erasure |

### `public/terms.html`

| # | Section | Before → after | Decision |
|---|---------|----------------|----------|
| T1 | Date | "November 10, 2026" → "November 23, 2026" | standing rule |
| T2 | **Games and matches** (new section, `#games`, before Community rules), bullet 1 | New: who can make a game; "Inside the arena, only the creator and builders can add, move, kick or remove things; this is the exception to “Who can change a world” above." | Q2, Q5b (already enforced since slice 1; Terms did not say it) |
| T3 | same, bullet 2 | New: "Every match is recorded and can be replayed." What is recorded, "kept with no end date", link to Privacy. | Q1b, Q10a |
| T4 | same, bullet 3 | New: "Others can watch." … "Don't join a match if you don't want that." | Q10a |
| T5 | same, bullet 4 | New: "Replays stay." Linked to the character; "it belongs to everyone who played in it"; erasure makes you a stand-in. | Q10a, erasure |
| T6 | same, bullet 5 | New: "NPCs are always labelled as AI, in the world and in the record. Scores and wins are decided by the game's rules, never by an AI language model." | Q7 |
| T7 | same, bullet 6 | New: "Finishing a match earns your character awe (experience). There are no money or mana prizes. We may limit how much awe matches give (for example each day, or for matches played only against NPCs)." | Q9 |
| T8 | same, bullet 7 | New: Library games are public, reusable, credited; "the versions of your game that matches ran on are kept with those replays even if you later change or remove the game." | Q13, Q10a |
| T9 | same, bullet 8 | New: "The community rules below apply in matches and in the games you make." | none (clarifies existing rules) |
| T10 | Research | After "…where you get a choice." adds four sentences: research uses a player's own match play only if they turned on 18+ content; others are stand-ins; "this is disclosed here and in the Privacy Policy, and there is no separate research form"; "That choice isn't in the game yet." | Q10b |

### `RESEARCH.md`

| # | Section | Before → after | Decision |
|---|---------|----------------|----------|
| R1 | Status line | "draft v0.1 (2026-10-13)…" → "draft v0.2 (2026-11-23: matches added … not yet reviewed by a lawyer or an IRB). v0.1…" | — |
| R2 | How the game serves the research | New bullet: "Games inside worlds." | Phase 10 goal |
| R3 | Data principles, rule 1 | "(updated 2026-10-13)" → "(first updated for research 2026-10-13; for match records 2026-11-23)" | standing rule |
| R4 | Data principles, rule 6 | Adds: "For match records, a lawyer and the partner's IRB confirm the approach below before anything is published." | Q10b |
| R5 | **Matches** (new section) | Eight numbered rules (recording, kept indefinitely and who can watch, the 18+ filter, research IDs, erasure, humans vs NPCs, awe, review before publication) and a "Not settled here" paragraph (18+ for all vs. an 18+ opt-in). | Q1b, Q7, Q9, Q10a, Q10b |
| R6 | Open questions | New bullet pointing here. | — |

## Where the pages and the decisions disagree (left open on purpose)

1. **"Opts into 18+" vs. "you must be 18 or older".** Terms ("Who can play"), Privacy ("Age") and RESEARCH.md rule 5 say everyone is an adult. The decision speaks of an 18+ *opt-in*, which is not built, and of Aweborn being "for everyone" (2026-11-20, still an open item). The new text does not decide it. It says the choice "isn't in the game yet" and that until then everyone in match research is a stand-in. **If Alex means match research to start before the opt-in exists, P10, T10 and R5 must change.**
2. **Research without an opt-in exists today for other data.** Privacy says everyone's AI-creation history and chat are studied (chat under the player ID, not a research ID). The 18+ filter was decided for the game layer only; those sections are unchanged. The policy now has two research bases side by side.
3. **"Keyed by a research ID, not the player ID".** True of the research copy (as written in P10). The match record itself, as specified in `shared/match.ts`, stores each human's player ID and character name, and anyone with the replay's link can fetch it. P5 and P6 say so.
4. **"Delete your player and everything linked to it"** and **"We study journeys, not individuals"** (Privacy) now have an exception and a strain, respectively: replays stay (P13, P16), and a match record is an individual's trace.
5. **RESEARCH.md rule 1** ("players are told in the game" before anything new is recorded) and Privacy "Changes": an in-game notice is needed when recording ships. Not part of these files.
6. **Terms, "What you create":** the licence "ends when the content is deleted". Game versions (rules, arena) are kept as long as replays are (T8, P14).
7. **`research.ts` → `forgetPlayer`** today deletes planner history and the research-ID row only. P13 and T5 are true only once it also rewrites match records (name and ID to a stand-in) and drops the replay from the character's list.

## Questions for the lawyer

1. **Indefinite retention vs. erasure.** Is turning a person into a stand-in (name and IDs removed; movement trace, team and score kept) enough for an erasure request under GDPR/UK GDPR art. 17 and the US state laws? Is "they also belong to the other players" a sound reason to keep the rest? Does "no end date" meet storage limitation, or do we need a stated period or review cycle? What about backups (90 days) and copies already downloaded?
2. **Replays show several people.** Anyone with a link can see every player's character name and movements. Is disclosure in Terms and Privacy enough, or does each player need a setting (hide my name in replays, lobby-only)? Does a character name count as personal data when it is a pseudonym the player chose? What should happen when one player in a replay objects?
3. **Is a stand-in anonymous?** A ten-times-a-second movement trace may be re-identifiable (play style, who else was there, time). May we call it "anonymous", or only "pseudonymous"/"de-identified"? Does this change what can be published as a data set?
4. **Behavioural data.** Does movement and team-play telemetry, kept indefinitely and used to study how people cooperate, amount to profiling, or become sensitive data in any jurisdiction (inferences about personality or psychology)? Is a data protection impact assessment needed?
5. **Lawful basis for research without a consent form.** The 18+ opt-in doubles as entry into research. Under GDPR, is that consent (then it is bundled and may not be "freely given" or "specific"), or should the basis be legitimate interests or the research provisions (art. 89)? In the US, is disclosure enough? Must leaving research be as easy as joining, and what happens to a player's past traces if they turn 18+ content off?
6. **IRB.** Does the university partner's IRB accept disclosure-only (a waiver of informed consent under the Common Rule, 45 CFR 46.116(f)) for identifiable-by-key gameplay data? Must review happen before *collection* rather than before *publication* for the data to be usable? Is recording for the game first and research second (secondary use) the right framing?
7. **Minors, if ever allowed.** Today everyone must be 18+, but nothing verifies age. If under-18s or under-13s are admitted later: COPPA (persistent identifiers, public replays), state age-appropriate design and minors' privacy laws, parental consent for research (45 CFR 46 subpart D), and whether records made before the change that turn out to be minors' must be purged.
8. **US state privacy laws.** Do any apply to a non-profit of this size (several exempt non-profits; Colorado, Oregon, Delaware, New Jersey, Maryland and Minnesota do not fully)? If so: notice at collection, the retention statement ("no end date"), deletion exceptions, and whether public replays are a "sale" or "sharing" (we think not).
9. **Creators' content.** The licence in Terms ends on deletion, but game versions are kept as long as their replays. Does the licence clause need an explicit exception? Is the Library credit wording enough for reuse and derived versions?
10. **Third parties in a replay link.** A replay link works for people who never accepted the Terms. Any duty toward the players shown, or toward viewers?
11. **NPC labelling.** Does "always labelled as AI" satisfy the bot-disclosure laws that may apply (for example California's), now and when NPCs later talk through a language model?
12. **Later: Social Publication.** Not described anywhere on the pages. Confirm nothing in the new text could be read as permission to publish replays outside Aweborn.

## Addendum: the 18+ switch is built (2026-11-23; made a plain toggle 2026-11-24)

**Status: not reviewed by a lawyer or an IRB.** The switch is on the branch `age-18plus-opt-in`, not deployed. It ships in the same push as these pages, after the lawyer pass.

**What changed in the product:** a saved player can turn on *18+ content* in the player panel. It is a toggle: no date of birth and no other entry (Alex, 2026-11-24). Turning it on is the player's statement that they are 18 or older, and it makes the player's match play research data (Q10b).

**What is stored** (table `age_door`, one row per account): whether the switch is on and when it last changed. Each match also records, per human player, whether they were behind the switch when it began (`match_players.research_ok`).

**Decisions behind it (Alex, 2026-11-24, [Phase 07](../../phases/07-genai-creation.md) "Changed 2026-11-24"):** Aweborn is for everyone, with 18+ content kept in veiled 18+ worlds; the door is a toggle; a real age check only in the states and countries whose law requires one; a world is 18+ or everyone from creation and never switches.

### Every sentence added or changed

| # | Page, section | Before → after |
|---|---------------|----------------|
| D1 | Privacy → What we collect → **The 18+ switch (optional)** (new bullet, `#door`) | New: "A saved player can turn on 18+ content in the player panel. Turning it on is your statement that you are 18 or older. We keep whether the switch is on and when it last changed. Turning it on also makes how you play in matches part of our research". |
| D2 | Privacy → Research → How people play together (P10) | "…and we'll say this again where you make that choice. That choice isn't in the game yet; until it is, every player in our match research is an anonymous stand-in." → "…and we say this again where you make that choice: at the 18+ switch in your player panel. It covers matches that begin while your switch is on. If you turn the switch off, we stop using your traces, including those from matches you played while it was on… Matches played before you turned it on are never used as yours." |
| D3 | Privacy → How long we keep it | New bullet: "Your 18+ choice (whether the switch is on, and when it last changed) is kept until you ask us to delete your player." |
| D4 | Privacy → Your choices and rights | New bullet: "The 18+ switch is optional, and you can turn it off again at any time in the player panel. That also takes your match play out of our research." |
| D5 | Terms → Research (T10) | "That choice isn't in the game yet." → "You make that choice with the 18+ switch in your player panel. Turning it on says that you are 18 or older. You can turn it off again at any time." |
| D6 | RESEARCH.md → Matches, rule 3 | Adds how it is built and the two rules a research copy follows (behind the door when the match began, and still). |
| D7 | RESEARCH.md → "Not settled here" | Rewritten: Aweborn is for everyone with 18+ in veiled worlds; rule 5 and the Terms change with a lawyer. |

**In the game, at the switch:** "18+ content · for players 18 or older" and, beside the switch before it is tapped, "Turning this on also makes how you play in matches part of Aweborn's research, under a random research ID, never your name. How research works [link to Privacy `#match-research`]".

### Where the pages and the decisions now disagree

1. **"For everyone" vs. "you must be 18 or older".** Alex decided on 2026-11-24 that Aweborn is for everyone. Terms ("Who can play"), Privacy ("Age") and RESEARCH.md rule 5 still say every player is 18+. They are left as they are until the lawyer has answered question 7 above, because opening to under-18s and under-13s is where COPPA and the rules on research with minors begin, and today everyone's chat and AI-creation history is studied with no opt-in.
2. **D3 and erasure.** No route deletes a player today (a known gap). `forgetDoor(accountId)` exists for it; until it is called, D3 is true only when a person does the deletion by hand.
3. **The age check where the law requires one is not built.** The toggle is the same everywhere today. Before 18+ content is shown in a place whose law demands a real check, either the check or a block for that place has to exist.

### More questions for the lawyer

13. **A toggle as the statement of age.** Is tapping a switch labelled "18+ content · for players 18 or older" an acceptable basis for (a) treating a player as an adult research subject, and (b) showing 18+ content where no law demands a real check?
14. **Which places need the real check,** and may 18+ content simply be unavailable there until a vendor is chosen?
15. **Turning the switch off.** We take the player's earlier matches out of research as well. Is that required, merely cautious, or does it conflict with research already published?
16. **For everyone.** What must be true before the Terms stop saying 18+: a minimum age (13?), parental consent below it, research limited to players behind the 18+ switch for *all* data and not only matches, minds (companion-chat rules for minors)?

## Addendum 2: 18+ worlds (2026-11-24)

**Status: not reviewed by a lawyer.** Same branch, not deployed.

**What changed in the product:** a world is for everyone or 18+, chosen by its maker when it is made and never changed. Only players with the 18+ switch on can make, see into, enter or build in an 18+ world; everyone else sees it veiled, with no name. **What may be made is the same in every world**: the checks that refuse sexual, hateful or gory requests still run inside 18+ worlds. That changes later, with its own review.

| # | Page, section | Text |
|---|---------------|------|
| W1 | Terms → What you create → **18+ worlds** (new bullet, `#adult-worlds`) | "A world is for everyone or 18+. Its maker chooses when the world is made, and the choice can't be changed afterwards. A world planted inside an 18+ world is 18+ too. Only players who have turned on 18+ content can make an 18+ world, see into it, enter it or build in it; to everyone else it appears veiled, with no name. We don't make trading cards of 18+ worlds, and their games and minds don't go into the shared Library. Turning 18+ content on says that you are 18 or older; don't turn it on if you aren't. The community rules below apply in 18+ worlds as they do everywhere." |
| W2 | Terms → Trading cards → Ordering cards | adds "(not of an 18+ world)" |
| W3 | Privacy → The 18+ switch | adds "With it on you can see into, enter and make 18+ worlds; with it off they appear veiled, with no name, and we don't keep copies of them on your device." |
| W4 | Privacy → What we collect → **18+ worlds** (new bullet) | "When a world is made as an 18+ world, we record that with the world, permanently. Its name is shown only to players who have turned on 18+ content; everyone else, and anyone who follows a link to it, sees "18+ world"." |

### Where the pages and the product disagree

4. **W1 says "the community rules apply in 18+ worlds as they do everywhere", and the Terms still say "Don't ask for anything sexual, hateful or gory".** Both are true of the product today. When the rater replaces the all-ages refusals inside 18+ worlds, "Making things with AI" and "Community rules" change in that push.

### More questions for the lawyer

17. **An 18+ label on a space whose content rules are the same as everywhere.** Any issue with offering the label before the content rules differ? Does the label itself trigger any of the age-verification laws in question 14?
18. **Chat inside 18+ worlds** is between players behind a self-declared switch, with the same word filter as everywhere. Anything further needed before the rules inside differ?


## Addendum 3: deleting your player (2026-11-24)

**Status: not reviewed by a lawyer.** Same branch, not deployed.

> **For the lawyer, first: this narrows what "delete" means.** Until this change the Privacy page promised that deleting a player deletes their planner history and our research copy of their chat. Alex decided on 2026-11-24 that both are **kept and detached** instead: every entry stays as written (so a world's creation history and chat have no gaps), and the player ID, account ID and character name on it are replaced by a stand-in that can't be linked back. The text itself is untouched, so it can identify its author by what it says. E2, E3, E4, E7 and E8 below rewrite the sentences that promised deletion. People who typed things under the old promise are affected: see question 24.

**What changed in the product:** a saved player can delete their player themselves (player panel → "Delete my player…"). "Player" means the whole account: every character on it. The step says what is destroyed and what stays before anything happens, needs a typed word, and needs a sign-in on that device in the last 5 minutes (the same "Confirm it's you" as changing how you sign in). Until now deletion was by e-mail only and nothing in the code did it (disagreement 2 above is closed by this). The decisions per table and document are in `server/sync-service/src/erase-player.ts` (header) and its test.

| # | Page, section | Before → after |
|---|---------------|----------------|
| E1 | Privacy and Terms → Date | "November 23, 2026" → "November 24, 2026" (the 18+ addenda above had not moved it) |
| E2 | Privacy → How long we keep it → history of what you made with AI | "…is kept for research until you ask us to delete it with your player. Then we delete your planner history and the link between your player and its research ID. Our archive of individual AI requests is labelled with the research ID, not your player ID, but until we finish a way to delete it too, it can still be matched to your player through our private accounting records." → "…is kept for research with no end date. If you delete your player, your planner history stays, with your player ID replaced by a random stand-in (a different one in each world), and we delete the link between your player and its research ID. Our archive of individual AI requests stays: it is labelled with the research ID, not your player ID. When your player is deleted we also take your player ID off the private records that could connect the two (our accounting of what each request cost, and our list of creation jobs), so once our backups have expired the archive can no longer be matched to your player through our records. What you typed in a request stays in the archive as you wrote it." **Narrows deletion.** |
| E3 | Privacy → How long we keep it → chat | "Our permanent research copy of chat is kept until you ask us to delete it with your player." → "Our permanent research copy of chat is kept with no end date. If you delete your player, your messages stay in it and in the world's visible chat, as you wrote them, but your player ID is taken off them: they appear as from “A former player”." **Narrows deletion.** |
| E4 | Privacy → What we collect → Planner conversations are public | "If you ask us to delete your player, your planner history is deleted, so it leaves the story stone too." → "If you delete your player, what you said to the planner stays at the story stone, as written, under the same “Maker” number; the record of which player it came from is replaced by a random stand-in that can't be linked back to you (see “Deleting your player”)." **Narrows deletion.** |
| E5 | Privacy → Your choices and rights | The one bullet "You can ask us for a copy of your information, to correct it, or to delete your player and everything linked to it. Replays of matches you played are the one exception… Email us (below) and we'll respond within 30 days. Deleted data leaves our backups within 90 days." is now two. First: "You can ask us for a copy of your information or to correct it: email us (below) and we'll respond within 30 days." |
| E6 | same → **Deleting your player** (new bullet, `#delete-your-player`) | New: how (the panel, confirm it's you, a typed word, at once, can't be undone; unsaved players e-mail us, 30 days; backups 90 days), then five lists: **what is deleted** (sign-in methods and sessions, every character and its name, World Index, progress, 18+ choice, asks to build, mutes, what minds remember, reports about you, stopped requests, the private Library trash); **what you wrote stays, without your name** (chat and planner conversations kept as written; "The words themselves are not changed, so if what you wrote says who you are, it still will."); **what stays, with your player taken out of it, because other people use it** (worlds you created, "afterwards a world has no creator; its builders keep their rights, and nobody else gains any", things you placed, Library creations, minds and games, replays as a stand-in, reports you made without your ID or note); **what we keep because the law requires it** (donation and card order records and the mana ledger as amounts and dates without the player ID; an unmailed paid card order keeps its contact e-mail until it ships; a name shown with a donation is not linked to a player and stays unless asked); and the AI-request archive under its research ID. This replaces "Replays … are the one exception", which was no longer true. |
| E7 | Terms → Your player (new bullet, `#delete-player`) | New: "You can delete your saved player at any time in the player panel (“Delete my player…”). It deletes your sign-in, every character on your account, your progress and your World Index, and it can't be undone. What you wrote in chat and to the world planner, worlds you made, things you placed and what you shared in the Library stay, without your name, and you can't change or remove them afterwards. Our Privacy Policy lists what is deleted and what stays." |
| E8 | RESEARCH.md → Matches, rule 5 (Erasure) | Adds: "The same holds for what they wrote: their chat messages and planner conversations are kept as written, detached from the player (chat as “A former player”, planner history under a random stand-in per world), so a world's history has no gaps. The text itself is not altered, so it can still identify its author by what it says." |
| E9 | Terms → Games and matches → Replays stay (T5); Terms → Ending | "If you ask us to delete your player" → "If you delete your player"; "ask us to delete your player" → "delete your player" |

**In the game, at the are-you-sure step:** "Delete your player? This destroys everything about your player, on every device. It cannot be undone, and we can't bring any of it back." Then "What is destroyed" (sign-in, every character and its name, progress and awe, World Index, 18+ choice, asks to build, mutes, what minds remember) and "What stays, and why", which begins "What you wrote in world chat and to the planner stays, without your name. … If your words themselves say who you are, they still will.", then worlds and placed things without the name, Library items, replays with an anonymous "Player", money records, the research archive; a note on backups and on a name shown with a donation; a field "To delete your player, type DELETE"; and two buttons: "Delete my player forever" (off until the word is typed) and "Keep my player".

### Where the pages and the product disagree

5. **Unsaved (anonymous) players can't delete themselves.** The route refuses them and tells them to e-mail. An unsaved player still has rows (World Index, progress, chat, things placed) under its random ID. E4 says so ("If your player isn't saved, email us"); the person who answers that e-mail has no tool for it yet beyond running the same erase by hand.
6. **The genai-service's part is asked for, not guaranteed at once.** Job history and the Library (makers, the private trash) live in that service's own database. The sync-service tells it (`POST /forget`) and keeps the deleted player's random IDs in a queue (`erase_pending`) until it answers, retrying hourly. Until then E2 and "things of yours in the private Library trash" are not yet true for that player.
7. **Server logs.** Some log lines name a player's random ID (saving with a passkey, linking a device, saving a game). Deleting a player does not touch logs, and neither page gives a retention period for them. Privacy says only "our servers log requests (including IP address)".
8. **A typed donor name** can't be found from the player (gifts are not linked to players), so it stays unless the person asks. E4 says so.
9. **Other players' devices.** A device that visited a world keeps an offline copy of it (Privacy "On your device"). It picks up the change (name removed, chat lines gone) the next time it opens that world online; until then that copy still shows the old lines.
10. **Names inside text.** A character name typed in chat or to the planner (by the deleted player or anyone else), or said by a mind in a reply, is not found or removed: text is kept as written.
11. **Planner history keeps its research ID.** Each planner session row also carries the research ID it was studied under (as the AI-request archive does). The link from that ID to the player is deleted, but the ID still ties one former person's sessions in different worlds to each other, privately. The story stone does not use it.
12. **A planned item the deleted player added is locked.** A world's plan records who added each item, and only that player may rework or drop it. After the delete nobody is that player, so those items can no longer be reworked or dropped through the planner by anyone (what was already built from them can still be moved or removed in the world by its creator and builders). Handing them to the builders instead needs a planner change.
13. **`forgetPlayer` (research.ts) still deletes planner history.** Nothing calls it; the route uses `eraseRows`. It should be removed or pointed at `eraseRows` so nobody uses it by mistake.

### More questions for the lawyer

19. **Worlds stay, ownerless.** Is "your content stays for others, with your name removed" acceptable where the law gives a right to erasure, given the Terms' licence "ends when the content is deleted"? A player has no way to delete a world they made, before or after. Should deleting a player offer to delete worlds nobody else has built in?
20. **Reports and safety flags are deleted with the player.** Reports about the deleted player (with our copy of their chat as evidence) and their stopped requests go. Should some be retained for a period (abuse, legal claims), and should that be said on the page?
21. **A fresh start resets limits.** The same e-mail can sign up again at once as a new player, with new daily mana and world limits and no record of earlier reports. Acceptable, or should a hash of the e-mail be kept for a period to stop that (and disclosed)?
22. **Accounting retention.** We keep amounts, dates and payment references of card orders and remove the buyer's e-mail once the order is closed. Is the e-mail itself part of what non-profit accounting must retain?
23. **The notice e-mail.** After deleting, we send one last message ("Your Aweborn player was deleted… If it wasn't you: reply") to the address we just removed. Fine, or does it need saying on the page?
24. **Kept writing under an earlier promise.** People wrote chat and planner messages while the page said both would be deleted with the player. May the new rule apply to what was written before 2026-11-24, or must older text be deleted on request? Is "detached, text unchanged" erasure at all where a right to erasure applies (free text can identify its author), and do we need a way to ask for specific messages to be removed? Does this change need the "significant change: we'll let you know in the game" notice?

## Addendum 4: how a session went (2026-12-23)

**What changed in the product:** each opening of the game leaves one row of how it went: time visible, first-load times, frame times, round trip to the server, how far through the first minute the player got, and a coarse description of the device. No positions, text or names. Asked for by Alex, 2026-12-23 (*"A really good starting baseline is just retention - tracking telemetry of fps data … Perhaps the first thing to track is how long players stay in the game over a session"*). Fields: [docs/telemetry/README.md](../telemetry/README.md). Not reviewed by a lawyer.

### Every sentence added or changed (`public/privacy.html`)

| # | Section | Before → after |
|---|---------|----------------|
| S1 | Date | "December 22, 2026" → "December 23, 2026" |
| S2 | What we collect | New item "How a session went" (`#sessions`): what the row holds, what it does not, that it is linked to the random player ID to tell whether people come back, that a visitor with no player gets a row with no ID, that Aweborn studies it from a private copy with the player ID taken out and reports totals and averages, and that it is not part of the research records |
| S3 | How long we keep it | New: "Records of how a session went are deleted after 400 days. If you delete your player, the ones linked to it are deleted then." |
| S4 | Deleting your player → What is deleted | adds "the records of how your sessions went" |

### Where the pages and the product disagree

- **No notice in the game.** Privacy's "Changes" says a significant change is announced in the game, and RESEARCH.md rule 1 says players are told in the game before anything new is recorded. There is still no way to show such a notice (question 5 above, unchanged). This shipped with the page updated and no notice, as the earlier recording changes did.
- **The copy without IDs.** Every hour the rows are copied into a second, private database on the same server (the insights database) with the player ID replaced by a number that means something only inside that copy. Aweborn's software agents read that copy, row by row as well as in totals. A deleted player's rows leave it at the next hourly rebuild. Nothing from either database is published; Alex, 2026-12-23: *"ABSOLUTELY NO publishing of data to the public repo."*
- **Rows with no player.** A visitor the game couldn't give a player still gets a row. It has no ID of any kind, so it can't be found to delete on request; it goes at 400 days.

### More questions for the lawyer

25. Is a coarse device description (screen size, touch, pixel ratio, core count, memory, system and browser family) personal information where it sits beside a player ID? It is never used to recognise a device, and a row with no player has only these.
26. These rows are used to improve the game and are outside the research filter (the 18+ switch): everyone's are counted, in totals only. Is "To improve the game … using information combined across many players" enough for that, for players who have not opened the 18+ door?
27. Is 400 days a defensible length for this, given the flight path is kept 14?
28. Is the copy with the player ID replaced by a per-copy number "de-identified" in the sense the page implies, given it keeps the device description and the time of each visit? Software agents read it; does Privacy need to name them as it does?

## Addendum 5: Aweborn is for everyone (2026-12-23)

**Status: not reviewed by a lawyer.** Alex, 2026-12-23: *"minimum age is not 18, that won't be possible to enforce… This game is for everyone and there is 18+ content."* Record: [docs/research/2026-12-minors-and-age-check](../research/2026-12-minors-and-age-check/README.md).

### Every sentence added or changed

| # | Page | Section | Before → after |
|---|------|---------|----------------|
| T1 | Terms | Date | "November 24, 2026" → "December 23, 2026" |
| T2 | Terms | Who can play | "You must be 18 or older…" → "Aweborn is for everyone." 18+ worlds are veiled and only for players 18 or older who turned on 18+ content; under-18s ask a parent or guardian to agree to the terms for them |
| T3 | Terms | Research | turning on 18+ content makes "your match play research data" → adds "along with what you say in chat and what you make with AI" |
| P1 | Privacy | The 18+ switch | turning it on makes "how you play in matches" → "how you play in matches, what you say in chat and what you make with AI" part of research |
| P2 | Privacy | How creations come together | New: analyses use this history and the research copy of chat only from players who turned on 18+ content; everyone's is kept |
| P3 | Privacy | Your choices | turning the switch off also takes "your chat and what you made" out of research |
| P4 | Privacy | Children | "meant for people 18 and older. We don't knowingly collect information from children" → for everyone, no age asked, adult content behind the switch, research doesn't use children's play, no knowing collection from under-13s without a parent's permission, deletion on a parent's request |
| R1 | RESEARCH.md | Rule 5 | "Adults. Aweborn is 18+" → adults only in research: only players behind the switch are studied |

### Where the pages and the product disagree

- **The chat and creation research filter is a promise, not code.** Everyone's chat and AI-creation history is still kept in full. No research copy or analysis of either exists yet; when one is built it must filter by the switch as `researchCopy` does for matches.
- **Session records** are still counted for everyone, in totals, to improve the game (question 26).
- **Nothing stops a child turning the switch on.** It is their statement that they are 18 or older. A real check exists only as a rule for listed places (`shared/age-check-places.ts`), and is not built.

### More questions for the lawyer

29. With no age asked, when does Aweborn "know" a player is under 13, and do cards handed out at all-ages events make the service "directed to children" or "mixed audience" under the amended COPPA Rule? Is a parental-consent step needed?
30. Is "ask a parent or guardian to agree for you" enough for under-18s, and what teen privacy laws apply by state?
31. Is "our research uses only what players behind the switch do, say and make" accurate enough while everyone's chat and creation history is kept with no end date and marked as a research copy?
32. Minds in everyone worlds and players known to be minors: California SB 243 and New York's companion law.

## Addendum 6: files from a nearby phone (2026-12-23)

**What changed in the product:** phones joined by a nearby link (Play nearby, or the automatic link between phones on one network) now also pass each other the models and sounds of the world they are both in. Asked for and decided by Alex, 2026-12-23 (*"would it be faster to get some of those assets from a nearby aweborn.org connected device?"*; whether a phone asks first: *"automatic"*). How it works and its rules: [Phase 06 → Assets from a nearby device](../../phases/06-offline-mesh.md#assets-from-a-nearby-device-alex-2026-12-23). No new information is recorded by Aweborn. Not reviewed by a lawyer.

### Every sentence added or changed (`public/privacy.html`)

| # | Section | Before → after |
|---|---------|----------------|
| S1 | Playing nearby (`#nearby`) | New, after "Each phone sends only its own changes…": connected phones pass each other the models and sounds of the world they are both in, automatically; a phone gives only files it loaded itself in that world, and uses a file from another phone only after checking it is exactly the one the server has (it asks the server for the file's fingerprint first); none of it happens in an 18+ world |
| S2 | On your device | "…up to 24 worlds you visited recently, plus…" → "…up to 24 worlds you visited recently, the models and sounds you loaded there, plus…" (the models were already kept by the service worker and never named; the sounds are new) |

### Where the pages and the product disagree

- **A player's phone now sends files to other players' phones without being asked each time.** It uses the phone's battery and its Wi-Fi, never its mobile data: the link only forms between phones on one local network. There is no switch to turn it off short of leaving the network. The Terms don't mention it.
- **The models and sounds kept on the device have no limit and no expiry**, unlike the 24 worlds. They were already kept that way before this change.

### More questions for the lawyer

33. Does a player's phone handing files to strangers on the same Wi-Fi, automatically, need its own consent or a switch, or is the Privacy paragraph enough? The files are ones any visitor to that world downloads from Aweborn anyway.
34. A phone asks the server for a file's fingerprint before it takes the file from another phone, and the server gives none for a file it has blocked, so a block stops the trading within about five minutes (the answer is remembered that long). Copies already in players' browsers stay there. Is anything owed for the copies, or for the minutes?

## Addendum 7: what 18+ worlds can hold; the adult gate (2026-12-23)

**Status: not reviewed by a lawyer.** Alex, 2026-12-23: follow the documented 18+ order and use the day. Record: [Phase 07 → Built 2026-12-23](../../phases/07-genai-creation.md#built-2026-12-23-the-rater-the-adult-gate-and-adult-text).

**What changed in the product:** in an 18+ world, for a player the adult gate allows, requests and results are rated (18+ or everyone) instead of refused, with the hard lines refused everywhere. Lore rated 18+ is written by an open-weight model on verified hosts. Words rated 18+ can only be placed in 18+ worlds. An 18+ world that holds 18+ content needs the adult gate to enter, not only the switch. The gate allows an account that passed an age check; the only method today is an operator marking the account. No place lookup exists, so nobody else is allowed yet.

### Every sentence added or changed

| # | Page | Section | Before → after |
|---|------|---------|----------------|
| T4 | Terms | Making things | "Don’t ask for anything sexual, hateful or gory, real people…" → sexual or gory only barred in worlds for everyone; hateful, real people, others' characters barred in every world |
| T5 | Terms | New item "What 18+ worlds can hold" (`#adult-content`) | rated not refused; 18+ words stay in 18+ worlds; the list refused everywhere; the switch alone no longer opens a world holding 18+ content; for now only people Aweborn has confirmed as adults |
| P5 | Privacy | 18+ worlds | New: we record that a world holds 18+ content |
| P6 | Privacy | New item "Age check" (`#age-check`) | passed, when, method; operator confirmation is the only method; no photo, ID or date of birth |
| P7 | Privacy | AI providers | New: rating in 18+ worlds by the same safety model; 18+ lore by DeepSeek on DeepInfra or Parasail with no retention; OpenRouter screens everything for CSAM and may keep what it flags |
| P8 | Privacy | How long we keep it; what is deleted | adds "any age check you passed" to both |
| T6 | Terms | Minds | "nothing sexual or hateful" → nothing hateful, nothing sexual in a world for everyone; an 18+ character may be romantic or sexual, is 18+ for good, says it is an AI, steps out of character for real distress |
| P9 | Privacy | AI providers | 18+ characters (description and replies) by DeepSeek on DeepInfra or Parasail; what is said near them is sent there; voiced through OpenRouter by ElevenLabs since 2026-12-30; memories kept as long as the character exists |

### Where the pages and the product disagree

- **"Somewhere the switch is enough by law" is not built.** Terms say it; the code has the list (`shared/age-check-places.ts`) but no way to tell where a player is, so in practice only operator-checked accounts pass.
- **The rating model is Anthropic's Claude Haiku** (the same safety model). Whether classifying adult text fits Anthropic's terms is still "confirm in writing" from the Nov research; `ADULT_RATER_MODEL` switches it to another model without a code change.
- **"Parasail"** as an OpenRouter host name in the routing is unverified (DeepInfra's is confirmed); if it is wrong, requests go to DeepInfra only.
- **No rules page yet.** Decision 12 says the hard-line list and the exact rating prompts are published; they are in the open code (`server/sync-service/src/safety.ts`) but not on a page.

### More questions for the lawyer

35. Is an operator's own confirmation an acceptable "age check" in any listed place, or only a stopgap for Aweborn's own testers?
36. Obscenity: decision 7's hard lines don't name extreme categories (for example sexual violence, incest, bestiality in text). Should any be refused outright, given hosts' terms and US obscenity law? *(2026-12-30, Alex decided without waiting: sexual content with incest, bestiality, necrophilia or no consent, and gratuitous gore, are refused in every world; Phase 07, decision 7. Still open for the lawyer: whether the law asks for more.)*
37. Does text alone make an 18+ world "material harmful to minors" under the state laws, and does rated text count toward a site's share?

## Addendum 8: our own models (2026-12-23; a plan, no page changed)

Alex chose to run Aweborn's own models for pictures, 3D, music, sounds, voice and later video ([the plan](../research/2026-12-self-hosted-models/README.md)). Nothing is built and no public page changed. When a kind switches, Privacy's list of AI providers changes in the same push: that kind is then made on Aweborn's own server and sent to nobody.

### More questions for the lawyer

38. AWS: does making and serving legal adult content from EC2 fit AWS's Acceptable Use Policy and Service Terms? The policy (July 1, 2021) has no clause on sexual, "obscene" or "indecent" content; the Service Terms were not read.
39. A picture over the hard line made by Aweborn's own model and caught by Aweborn's own check before any player saw it: must it be reported to NCMEC, may it be kept (how long, how secured, who may look), or must it be destroyed? Does 18 U.S.C. § 2258A reach a stylised picture, given § 1466A is not on its list? May a software agent prepare or file the report?
40. Does running the generator ourselves change Aweborn's own exposure, as the maker, compared with passing a player's ask to a hosted provider: for obscenity (§ 1466A and state law) and for a real person's likeness?
41. Licences inside TRELLIS.2 as ComfyUI runs it: the DINOv3 picture encoder's licence and acceptable-use terms, and BiRefNet weights trained on a non-commercial dataset. Usable in a free nonprofit game that takes gifts?
42. May Llama Guard 4 (Meta's licence) and ShieldGemma 2 (Google's Gemma terms) be used to rate adult content, and do their use policies reach what is rated?
43. Music and voice from open models (ACE-Step, Kokoro): who owns the output, and does a sung track or a fixed voice carry a claim from the training data, which the licences don't speak to?
44. Other GPU hosts, if one is used for 18+ files: Google Cloud's Acceptable Use Policy (last changed 2026-10-12) names child sexual exploitation and non-consensual explicit imagery and has no clause against legal adult content; Vast.ai's terms ban "obscene" content. Is Google's reading right, and is anything short of Vast.ai's written yes enough?

**The private path (2026-12-23, night; no page changed).** 18+ pictures and sounds now have private storage and gated delivery ([Phase 07](../../phases/07-genai-creation.md#built-2026-12-23-night-the-private-path-for-18-files)). No page changed because no 18+ file can be made in production: the only maker is a stand-in that is switched off. Nothing new is kept about a player: the pass that opens 18+ files lives in memory for 5 minutes, and the new list holds file names only. When the first real 18+ maker is switched on, Privacy and Terms say in the same push where 18+ files are kept and who can open them.

## Addendum 9: no fonts from Google; when Stripe's script loads (2026-12-23)

**What changed in the product:** (1) the game, the legal pages and the prototype page now serve their fonts from aweborn.org, and the game's nebula sprite too, so opening the site no longer contacts Google Fonts or rawcdn.githack.com. (2) Stripe's payment script used to load on every opening of the game. Since pull request #16 the same day it loads when the player comes within sight of Origin, or when the donation sheet reaches its payment step (Alex: *"I definitely want it separated from the initial load. Can it load when the player sights the origin?"*). Not reviewed by a lawyer.

### Every sentence added or changed (`public/privacy.html`)

| # | Section | Before → after |
|---|---------|----------------|
| S1 | Who else is involved → Google | "…only if you choose “Continue with Google”. Our pages also load fonts from Google Fonts, which sees your IP address." → "…only if you choose “Continue with Google”." |
| S2 | Who else is involved → Stripe | "only if you donate or order cards." → "if you donate or order cards. Stripe’s payment script is also loaded when you come within sight of Origin, where giving happens, so the form is ready when you open it. Loading it lets Stripe see your IP address and details of your browser, which it uses to prevent fraud." |

### Where the pages and the product disagree

- **Before today the page said Stripe was involved "only if you donate or order cards", while Stripe's script loaded for every visitor.** S2 makes the page true for how it works now.
- **Most new players start at Origin**, so for them "within sight of Origin" is a few seconds after the game appears. A player who arrives by another world's card is not shown to Stripe until they fly to Origin or open the donation sheet.

### More questions for the lawyer

45. Stripe's script, once loaded, gathers browser details for its fraud scoring even if the player never gives. Is the S2 sentence enough notice, or should the script wait for the donation sheet in places with cookie-consent rules (the EU, the UK)?

## Addendum 10: cards are part of the mission, in the Terms and on the giving page (2026-12-27)

**What changed in the product:** nothing. Alex, 2026-12-27: *"Cards are related to the mission, make that consistent everywhere"* (decided 2026-10-14: [BUSINESS_PLAN.md §7b](../BUSINESS_PLAN.md#7b-cards-the-second-engine)). The price, the order flow and what is collected are as they were.

### Every sentence added or changed

| # | Page | Section | Before → after |
|---|------|---------|----------------|
| C1 | Terms | Date | "December 23, 2026" → "December 27, 2026" |
| C2 | Terms | Trading cards → Ordering cards | New first sentence: "Cards are part of Aweborn’s mission: each one brings a person into a world." |
| C3 | Giving | Date | "October 27, 2026" → "December 27, 2026" |
| C4 | Giving | One mana is one cent | "(gifts, card sales, grants)" → "(gifts, cards, grants)" |

In the game, the card checkout panel now says "Your order keeps the universe running." where it said "Your purchase".

### Where the pages and the product disagree

- **C2 says less than the business plan does.** The plan's position is that cards bring people into the game *and its research*. The Terms sentence stops at "into a world", because Privacy says research uses only players who have turned on 18+ content, and a card can be tapped by anyone.

### More questions for the lawyer

46. Does C2, a statement of purpose inside the Terms, help or hurt the position that card income is related to the exempt purpose (BUSINESS_PLAN.md §9, item 2)? Whether a card stays ordered at a set price or comes with a gift is with the accountant; the sentence is meant to read correctly either way.

## Addendum 11: removal of intimate images, in the Terms (2026-12-28)

**What changed in the product:** nothing. The TAKE IT DOWN Act ([47 U.S.C. § 223a](https://www.law.cornell.edu/uscode/text/47/223a), read 2026-12-24) required platforms for user-made content to have a way to ask for the removal of an intimate picture published without consent, and a clear notice of it, by May 19, 2026. Aweborn had neither. Alex approved the notice and the procedure on 2026-12-28 (*"yes"*, on the counsel agent's approval). The procedure is Part B of the [reporting runbook](./reporting-runbook.md). Written by the counsel agent; not reviewed by a lawyer.

### Every sentence added or changed (`public/terms.html`)

| # | Section | Before → after |
|---|---------|----------------|
| T1 | Date | "December 27, 2026" → "December 28, 2026" in the patch; the page read "December 29, 2026" by the time this merged (2026-12-29), and that date stands |
| T2 | Reporting | New paragraph: "If an intimate picture of you is on Aweborn without your consent, write to privacy@aweborn.org. … We remove it, and identical copies we can find, within 48 hours. You don’t need an account." |

### Where the pages and the product disagree

- **T2 promises 48 hours from when the request arrives.** Nothing in the product measures that. It holds only if a person reads `privacy@aweborn.org` every day, including weekends and holidays. Today that person is Alex.
- **"Identical copies we can find"** means the same file by its hash in the Library, and cards and thumbnails made from it. A re-drawn or re-encoded copy is not found automatically.
- The notice is in the Terms' Reporting section, with its own anchor (`/terms.html#intimate-images`). The law asks for "clear and conspicuous"; a link to it from the game's report menu would make that stronger and is not built.

### More questions for the lawyer

47. Is Aweborn a "covered platform" under the TAKE IT DOWN Act, and is T2, placed in the Terms, a "clear and conspicuous notice"?

## Addendum 12: taking part in research is its own choice (2026-12-31)

**What changed in the product:** a saved player's panel has a second switch, "Take part in research", off by default. Turning it on shows a consent text ([`shared/research-consent.ts`](../../shared/research-consent.ts), version 2026-12-31), needs a tick on "I am 18 or older", and stores the yes, its date and the text's version. The 18+ switch no longer makes anyone part of research. Players who were part of it through the 18+ switch are asked once and are out until they say yes; their earlier play is not used as theirs. Decided by Alex on 2026-12-31 ([Phase 10 → Decisions](../../phases/10-game-layer.md#decisions)). Not reviewed by a lawyer or an ethics board.

### Every sentence added or changed

- **Privacy** (`public/privacy.html`): the 18+ switch item (its last sentence); a new item "Taking part in research is your choice, and it is for adults" (`#taking-part`); "How creations come together" and "How people play together" (who is studied); "Your choices" (two items where there was one); "Children" (one sentence); "Changes" (one entry).
- **Terms** (`public/terms.html`): the Research paragraph, from "Matches are part of it" to its end.

### More questions for the lawyer

48. Is the consent text enough as an agreement to research, and does anything in it promise more than Aweborn does? In particular "what you did while it was on then leaves our research": the records themselves stay (replays, chat, the AI history), and only their use in research stops.
49. Players who turned on 18+ content between 2026-11-24 and 2026-12-31 were told their play was studied. Nothing was published and their play is no longer used as theirs. Is anything owed to them beyond the one-time question in the game?
50. What players taking part do in 18+ worlds is sensitive data, and Alex decided on 2026-12-31 that it stays in research. What must the consent say and what protection is needed for that, in the US and for players in the EU (special-category data)?

## Addendum 13: where findings come from, and no sale of data sets (2027-01-01)

**What changed in the product:** nothing. No finding has been shared or sold. The counsel agent's review of the 2026-12-22 change found that the Privacy page did not say which records findings come from, or whether a data set could be sold. Alex, 2026-12-28, chose "Yes, add both sentences" (task AWE-99). The first sentence then ended "which uses only players who have turned on 18+ content". Before it was published, research became its own choice (Addendum 12, Alex, 2026-12-31), so the sentence now names the players who chose to take part. The limit Alex approved is the same: findings for a fee come only from the research. Alex, 2027-01-01, told that the first sentence now ends this way: "Merge 59, 62, and 50". Not reviewed by an attorney.

### Every sentence added or changed

| # | Page | Section | Before → after |
|---|------|---------|----------------|
| F1 | Privacy | Date | "Last updated: December 31, 2026" → "January 1, 2027" |
| F2 | Privacy | How we use it → the paragraph on findings | Added at the end: "Findings we share or offer for a fee come only from the research described under “Research” below, which studies only players who have chosen to take part (see “Taking part in research”). We don’t sell data sets, even ones that identify no one." |
| F3 | Privacy | Changes | New entry: "Findings we share or offer for a fee come only from our research, which studies only players who chose to take part. We don’t sell data sets." |

### Where the pages and the product disagree

- **The page now promises less than Aweborn could otherwise do.** Guidance built on the records of how sessions went (which cover every player) may not be offered for a fee, and no data set may be sold. Both may still be published or shared free under "Publishing", and session records are still used to improve the game.
- **Nothing in the code enforces F2.** No code shares or sells findings at all. Whatever first does must draw only on research records of players who were taking part in research, and only on what they did while taking part.
- **The consent text does not mention a fee.** A player who turns on "Take part in research" is told findings are published as patterns across many players and that their data is never sold (`shared/research-consent.ts`, version 2026-12-31). The Privacy page says findings may be offered to organizations for a fee; the consent text does not.
- **The ethics-board promise reaches these findings.** The page and the consent text say nothing from the study will be published until a research ethics board has reviewed it. Since F2 ties shared and paid findings to that study, the safe reading is that none may be shared or offered for a fee before that review either.
- **Players have not been told in the game** that findings may be offered for a fee (the 2026-12-22 change). Alex, 2026-12-28: one line in the notice that ships with the ad click code.

### More questions for the lawyer

51. With F2 in place, does offering findings for a fee stay outside each state privacy law's definition of a "sale", and does a combined data set shared free meet those laws' tests for de-identified data?
52. Must the research consent text say that findings may be offered to organizations for a fee, and does "nothing from it will be published until [an ethics board] has [reviewed it]" also bar sharing findings privately or for a fee before that review?

## Addendum 14: what Aweborn spends is in the public ledger, by label and month (2026-12-31)

**What changed in the product:** Alex decided on 2026-12-31 that spending is tied to the public ledger and that the bank is connected to it ([Phase 05 → Decisions](../../phases/05-mana-economy.md#architecture-decisions)). What the bank pays out reaches the ledger as one total per label for each month, entered after the month ends: by hand for 2026, and from 2027 by a connection to the bank ([Phase 05 → Money out is tied to the bank](../../phases/05-mana-economy.md#money-out-is-tied-to-the-bank-alex-2026-12-31)). An entry is an amount, a date and a label with a fixed note; who was paid never reaches the game's server. Pay is one combined line. The wording is the counsel agent's (2026-12-31). Not reviewed by a lawyer. The number 13 was free on the day this was written; if another change took it first, this one is renumbered when it merges.

### Every sentence added or changed

- **Giving** (`public/giving.html`): "How mana works", first item (the labels, "never who was paid"); the note under it ("what each was for … never the name of anyone we paid"); "The living sky", second item (one sentence on pay at its end).
- **Privacy** (`public/privacy.html`): "Donations", two sentences at its end (what the ledger shows of spending and of refunds).
- **Held back until it was true, then added on 2027-01-01** with the push that set the start day (review of pull request #54, 2027-01-01): the counsel agent's sentence for "How mana works", first item, after the list of labels: "What our bank pays out is entered from the bank’s own records, once a month after the month ends." While the connection has no start day and 2026 is not entered, the page would be saying something that does not happen yet. It goes onto the giving page in the same push that sets `BANK_LEDGER_START` (HANDOFF → Donation flow, setup step 8), with "Last updated" moved to that day.
- **Terms**: nothing.
- **Left out on purpose:** the counsel agent also suggested dropping "our accountant will confirm them" from the note under "The living sky". The task did not ask for it, so it is not in this change; it is Alex's to take or leave.

### More questions for the lawyer

53. A month's total for a label can be a single payment (one legal bill, one contractor). It shows an amount and the month, never a name. Is that enough where the payee is a person, or should labels with few payees be combined further or shown per quarter?
54. Pay is shown as one combined line per Form 990 column per month. With one paid person, that line is that person's pay. Officer pay appears on a filed Form 990 anyway; is anything owed to a paid person who is not an officer before their pay can be read this way?

## Addendum 15: a voice made for a character (2027-01-02)

**What changed in the product:** Alex, 2027-01-01: *"Yes, players should get created voices. with the suggested limits"* ([the proposal and what was built](../research/2026-12-created-voices/README.md)), and the same evening: *"I already approve the privacy updates and turning the voices on"*. `CREATED_VOICES` is set on the sync service in the same push as this wording. The wording is the counsel agent's (task AWE-176), written against the code at commit `6fbc47e`; it was put onto the page by Claude from Counsel's patch, with the 18+ variant Counsel wrote for the case that characters rated 18+ are left out (they are, for now: the coordinator took Counsel's recommendation; Alex can change it). Not reviewed by an attorney.

### Every sentence added or changed

| # | Page | Section | Before → after |
|---|------|---------|----------------|
| V1 | Privacy | Who else handles it → AI providers | "Voice lines (yours, and what characters with a mind say) go through OpenRouter to ElevenLabs, and a character’s replies…" → "…go through OpenRouter to ElevenLabs, except what a character says in a voice made for it (next), and a character’s replies…" |
| V2 | Privacy | same | Added after V1: the passage from "A character can have a voice made for it." to "…in a ready-made voice through OpenRouter instead. A character rated 18+ keeps a ready-made voice." |
| V3 | Privacy | same | Not made. Counsel's V3 changed "When a character rated 18+ speaks aloud, its words go through OpenRouter to ElevenLabs to be voiced, as any character’s do." for the case that 18+ characters get made voices. They do not, so the sentence stays. If `ADULT_MADE_VOICES` is ever set, it becomes "…its words go to ElevenLabs to be voiced as any character’s do: through OpenRouter, or directly when its voice was made for it." and the last sentence of V2 goes. |
| V4 | Privacy | Changes | New entry: "A character can have a voice made for it from a short list of choices. Its voice and what it says are then handled by ElevenLabs directly (see “AI providers”)." |
| — | Terms | | Nothing. "What they make can be surprising…" and the rules for characters already cover a made voice. |
| — | RESEARCH.md | | Nothing. It does not list what is kept for a character, and the picks hold none of a player's words. The picks are part of "the character written from it", which Privacy ("Creations with a mind") already says is kept with every version. |

### What the proposal's draft said, and why it changed

- **"our own model turns your description into a short list of choices"**: the model is not Aweborn's own. It is the model that writes the character, reached through OpenRouter, which the page already names. The page now says "the AI model that writes the character".
- **"keeps the voice … so the character can go on speaking with it"**: the library keeps a limited number of voices (`VOICE_LIBRARY_MAX`) and deletes the one unused longest. The page now says so, and does not promise the voice stays.
- **"we delete each line … once it is spoken"**: kept as "after it is spoken", with what ElevenLabs itself says remains (its zero retention page, read 2027-01-01: "debugging and moderation logs may still retain data related to the generation"; "Following data deletion, database items are retained in backups for up to 30 days"). The page attributes both statements to ElevenLabs and links the page they come from.
- **Not in the draft:** that a character's reply can repeat what the player said to it, or the player's character name, so a player's words can reach ElevenLabs inside a line; that a sentence already on the page said every voice line goes through OpenRouter (V1); and that a failed made voice falls back to the ready-made one.

### Where the pages and the product disagree

- **The delete after a line.** Counsel's reading found it attempted, not guaranteed: a failed delete was retried only when the same voice next spoke. Since then (2027-01-01, `server/genai-service/src/designed-voice.ts` and `voice-library.ts`): a line reaches ElevenLabs' history a few seconds after its sound, so passes run right after the line and again 15 and 90 seconds later; every kept voice's history is swept every ten minutes; and a voice's history is gone over before the voice is deleted. Run live on the operator's page with the real account: a voice's last line was deleted. Still true: each pass reads at most 100 entries, the later passes and the sweep live in the service's memory and stop if it restarts (the next sweep starts ten minutes after it is back), and the library itself had not spoken a player's character before the switch.
- **"Your own description is not sent" holds only while the form has no free text.** `shared/voice-spec.ts` says the same. Any new field that carries a player's words makes V2 false.
- **"settings that don’t allow providers to train on it where they’re offered"** (already on the page) covers ElevenLabs too. On 2027-01-01 the account's "Data use" setting ("Improve the models for everyone") was found ON. It was turned off before this push; until then that sentence was not true of sounds and music.

### More questions for the lawyer

55. A character's spoken line can repeat what a player said to it, and it is sent to a voice provider under that provider's standard terms, which keep logs after a delete and take a licence to improve their service unless the account opts out. Is the disclosure in V2 enough, or does this need a setting for the player, in the US and for players in the EU?
56. The made voices are shared and keyed to picks, not to a player, so nothing is removed at the provider when a player is deleted. Lines already spoken may sit in the provider's logs and backups for a time. Does "Deleting your player" need a sentence saying so?

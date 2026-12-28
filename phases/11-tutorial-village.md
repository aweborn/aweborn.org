# Phase 11: Origin's interior and the tutorial village

**Status:** `[ ]` Not started. **The grill is closed (2026-12-27): every question is decided and Alex approved the build order. No code yet. Engineering: start at slice 1 of the [build order](#build-order-approved-by-alex-2026-12-27).**
**Depends on:**
- [Phase 07](./07-genai-creation.md): walking inside a world, placing, the planner, minds/NPCs
- [Phase 05](./05-mana-economy.md): the universal pool, giving, chapters and the beginner leash (`shared/progress.ts`, `CHAPTER_UNLOCKS`)
- [Phase 08](./08-nfc-trading-cards.md): where a card lands
- [Phase 10](./10-game-layer.md): a private copy of a place per player (the match arena copy), NPC hosts

**Replaces, if built:** [PLAYTEST.md](./PLAYTEST.md) item 10 (a directed tutorial in space) and its shape in [the telemetry-feedback note](../docs/research/2026-12-telemetry-feedback/README.md#the-tutorial-proposal-not-built). It also answers most of what item 9 (a 2D mode) was for.

## Goal (Alex, 2026-12-27)

> *"I want to build a tutorial and I want to change the way the aweborn origin/center thing works. We're going to make an interior for the aweborn world and the card is going to drop them in the tutorial village if they've never played before, otherwise the aweborn interior will also house the donation/mana investments guy who will be an NPC that accepts contributions to fill the universal mana well."*
>
> *"Then they won't be dropped into a 3 dimensional space to navigate because it's rather difficult to start in 3d space without first learning how to navigate an xy plane with a little pill guy."*
>
> *"Each of the tutorials unlocks the thing it teaches that way players who have never played and start the game always start with everything locked until they complete the tutorial associated with the feature."*
>
> *"The very last required stage of the tutorial is to exit the aweborn world and start flying around. That will give a fun experience to completing the tutorial - to be in a 3d space of imagination after it was piqued through the tutorials."*

In short:

- **Origin gets an interior.** It is expected to grow for years.
- **A first-time player's card lands them in the tutorial village** inside Origin, on the ground, not in space.
- **The required tutorial**, as Alex listed it: move, sprint, jump, place blocks, place a world, use the blueprint planner to make terrain, then leave Origin and fly.
- **Optional tutorials** after that. Some need sign-in (making models). Others are opt-in (the games ability, and so on).
- **Each tutorial unlocks what it teaches.** A new player starts with everything locked.
- **The giving NPC lives in the interior** and takes contributions that fill the universal mana well.

## What exists today (read from the repo, 2026-12-27)

| Thing | Today | What this phase changes |
| --- | --- | --- |
| Origin | A portal in space at the centre. **No interior** ([Phase 08](./08-nfc-trading-cards.md): "Origin has no interior, so its card arrives at the portal") | It becomes a world you stand in |
| Where a card lands | *"Every card and link lands the player inside the world"* (Alex, 2026-10-13); never gated by level | A first-timer lands in the village instead. See Q1 |
| First-minute guide | `OnboardingHint.tsx`: three text steps in a corner, whole HUD live, closable | Replaced by the village |
| Giving | `DonationPortal.tsx` / `DonationModal.tsx` when the player sights Origin in space; the golden wave | Moves to an NPC at a well inside. See Q8 |
| Chapters and levels | `shared/progress.ts`: seven chapters, chapter 5 is "one tutorial per tool", warp at chapter 7, a soft leash until then (`leash.ts`). Shown in Your journey | Tutorials and chapters must become one ladder. See Q6 |
| Guests | Fly, chat and browse free; gen AI needs a saved player ([AGENTS.md](../AGENTS.md)) | The required tutorial includes the planner. See Q3 |
| Evidence | 20+ people watched opening from a card: they don't know how to move and can't find a world ([PLAYTEST.md](./PLAYTEST.md), 2026-12-21) | The reason for this phase |

## Grill queue (closed 2026-12-27)

Kept for history. **The answers are in [Decisions](#decisions); where the two differ, Decisions wins** (Q2 took two options, Q5 was reversed).

**Q1. Which first-time players land in the village: only those with the Origin card, or anyone, whatever card they tapped?**
This changes the 2026-10-13 rule that a card always lands inside its own world.
- (a) *Recommended.* Anyone on their first visit. The card's world is remembered, and when they leave Origin at the end the pointer leads to it, so the card still pays off.
- (b) Only the Origin card. Other cards land in their world as today, with everything locked until the player goes to Origin.
- (c) Any card lands in its world first; the village is offered, not forced.

**Q1b. (new, from Alex's answer to Q1) How does the remembered card pay off?**
Alex's idea: a "last tapped card" portal inside Origin that leads to that world. If a first-timer can step through it, they never fly, and flying is the last required step.
- (a) *Recommended.* Both. The portal stands in Origin for everyone, always showing the last card tapped (useful to returning players too). For a first-timer it is lit but sealed until they have left and flown; the pointer in space leads to the card's world, and from the next visit the portal is open.
- (b) The portal is open from the start; flying is then not required.
- (c) No portal; only the pointer in space.

**Q2. Can the required tutorial be skipped?**
The earlier proposal said "always skippable". "Everything locked until the tutorial is done" says no.
- (a) *Recommended.* No skip button, but signing in to a player who already finished it restores every unlock, and the required part is short enough to finish in about two minutes (see Q3). Twenty people in a room each handed a card is the case to design for.
- (b) A visible "I've played before" skip that unlocks the required set.
- (c) No skip at all, sign-in or not.

**Q3. What is required, and what happens to the steps that cost mana?**
Placing a world and the planner are gen AI or mana today, and guests can't use gen AI.
- (a) *Recommended.* Required: move, sprint, jump, place a block, leave, fly. Placing a world and planner terrain are the **first two optional tutorials**, standing right beside the exit so most people do them, and they need a saved player like other making.
- (b) All seven required, as Alex listed. Inside the village the world and the terrain are **practice only**: a fixed, pre-made result, no model call, no mana, nothing saved. The real tools unlock after.
- (c) All seven required and real: the tutorial asks for sign-in before the planner step.

**Q4. Is the village shared or private?**
- (a) *Recommended.* You see other learners (nearest 30, as everywhere), but what you place is in your own copy and is thrown away, the way a match keeps its own arena copy. A room of 60 can't wreck each other's steps.
- (b) Fully private: nobody else is there until the tutorial is done.
- (c) Fully shared, blocks and all.

**Q5. Players who already exist: do they start locked too?**
- (a) *Recommended.* No. Anyone with a saved player or recorded progress keeps what they have; the locks are for new players. They can walk the village if they like.
- (b) Everyone is reset and walks it once.

**Q6. How do tutorial unlocks fit the seven chapters?**
- (a) *Recommended.* One ladder. The village's required part is chapters 1 to 4; the optional tutorials are chapter 5 ("one tutorial per tool"); chapter 6 (explore) and warp at 7 stay as decided 2026-10-14. Your journey shows it. Money never unlocks anything, as now.
- (b) Tutorials replace chapters; warp unlocks from a tutorial too.
- (c) Two separate systems.

**Q7. Does the beginner leash stay once a player leaves the village?**
- (a) *Recommended.* Yes, unchanged: the Frontier until chapter 6.
- (b) Leaving the village removes it.

**Q8. The giving NPC and the well.**
- (a) *Recommended.* Inside Origin there is a visible well whose level is the universal pool, and an NPC beside it. Talking to him opens today's giving sheet (Stripe unchanged). His lines are fixed text, not a model, because he speaks about money. The portal in space becomes Origin's door. Give also stays in the menu. He is never on the tutorial's path: a first-timer is not asked for money.
- (b) Same, but he is hidden until the required tutorial is done.
- (c) Same, with a model-driven mind.
The public pages ([giving](../public/giving.html), Terms, Privacy) move in the same push if any wording about how to give changes.

**Q9. Who builds the interior, and how?**
- (a) *Recommended.* It is an ordinary world record owned by Aweborn, edited only by Alex and staff, built with the game's own tools. Tutorial steps are data attached to places in it (like a game's zones), so the interior can grow without code. To hold first load, the village itself is blocks and terrain only, no models.
- (b) Hand-coded scene.

**Q10. Returning players with the Origin card: where do they land?**
- (a) *Recommended.* Inside, at the well. Consistent with "every card lands inside".
- (b) In space at the portal, as today.

**Q11. How does the village look and control?**
"An xy plane with a little pill guy."
- (a) *Recommended.* The same walking as every world, on flat ground, with the camera helped at first (it follows; looking around is taught second). What is learned carries straight over.
- (b) A fixed top-down or side view in the village only.

**Q12. Where do the optional tutorials live?**
- (a) *Recommended.* Each is a building or station in the village with an NPC teacher. Locked tools in the Make sheet say which teacher unlocks them and point there.
- (b) A list in a menu.

**Q13. Measuring it.**
Recommended: one telemetry mark per step reached (extends "how far through the first minute"), old build against new on movement, entering a world, and time stayed. Privacy is updated in the same push. Numbers stay out of the repo.

**Q14. Names.**
"Tutorial village", "the mana investments guy", "universal mana well" are working words. Names for the place, the NPC and the teachers are open.

## Build order (approved by Alex, 2026-12-27)

Four slices, each shippable alone. Portrait phone first, as always.

1. **Origin has an inside.** Origin's world record gets an interior; the portal in space is its door. A returning player's Origin card lands inside at the well (Q10). **The Mana Well** shows the universal pool; **the Wellkeeper** beside it opens today's giving sheet with fixed lines (Q8). The "last tapped card" portal stands there and leads to that world (Q1b). No tutorial yet, nothing locked.
2. **One ladder and the locks.** Tutorials, chapters and levels become one ladder in `shared/progress.ts` and Your journey (Q6). A new player starts with every tool locked; a locked tool says what unlocks it. **Existing players are moved to the village and start the ladder from the beginning** (Q5, changed; see Decisions for what is and is not reset). Signing in restores unlocks, and "I've played before" unlocks the required set (Q2). The leash is unchanged (Q7).
3. **The required tutorial.** A first-timer on any card lands in a private starting place (Q1, Q4): move, sprint, jump, alone, one control on screen at a time, camera following (Q11). A path leads into the shared village; a block is placed on the player's own plot; then out through the door and fly, with the pointer leading to the card's world and the card portal unsealing after (Q1b, Q3). Steps are data pinned to places (Q9). `OnboardingHint.tsx` and PLAYTEST item 10 retire. One telemetry mark per step, Privacy in the same push (Q13).
4. **The optional tutorials.** Place a world and planner terrain first, beside the exit (Q3); then one building and NPC teacher per tool (Q12), sign-in where the tool needs a saved player.

## Decisions

| Date | Decision |
| --- | --- |
| 2026-12-27 | **Q1: any first-timer, on any card, lands in the village; the card is remembered for after.** Alex: *"Any first timer on any card, remembered for after, perhaps in a last tapped card portal and it's a portal to that place? Idk"*. So (a). **How** the card pays off is still open: his idea is a "last tapped card" portal inside Origin that leads to that world (see Q1b). This changes the 2026-10-13 rule for first visits only. |
| 2026-12-27 | **Q1b: a "last tapped card" portal in Origin, sealed for a first-timer until they have flown.** Alex: *"Yeah, as recommended"*. The portal stands in Origin for everyone and shows the last card tapped. For a first-timer it is lit but sealed until they have left and flown; the pointer in space leads to the card's world; from then on the portal is open. |
| 2026-12-27 | **Q4: private first, then shared, with no hard cut.** Alex: *"Fully shared might be too overwhelming for some players, make the very first moments private and let it naturally and smoothly enter the fully shared world"*. The first steps are alone; the player then walks into the shared village. **Reading to confirm (not Alex's words):** the alone part is the first steps (move, sprint, jump) in a small starting place; a path or gate leads into the village where other players are visible; the practice block is placed on the player's own plot so a crowd can't undo anyone's step. |
| 2026-12-27 | ~~**Q5: existing players keep everything.**~~ Alex: *"Keep everything"*. **Replaced the same evening** (see the Q5 changed row above). |
| 2026-12-27 | **Q6 and Q7: tutorials, chapters and levels become one thing; the leash stays.** Alex: *"We want to merge the tutorials and chapters and levels. The tutorials will carry the player through the first few levels and then they need to exit the tutorial to go into space! And fly around, keep the leash"*. One ladder in `shared/progress.ts` and Your journey: the village's tutorials are the first levels, leaving and flying is the step out, and the beginner leash is unchanged (the Frontier until chapter 6; warp last). |
| 2026-12-27 | **Q8: a well and a giving NPC inside Origin.** Alex: *"8 as recommended"*. A visible well whose level is the universal pool, the NPC beside it; talking to him opens today's giving sheet (Stripe unchanged); his lines are fixed text, not a model; he is never on the tutorial's path; Give stays in the menu; the portal in space becomes Origin's door. Public pages move in the same push if wording about how to give changes. |
| 2026-12-27 | **Q9: the interior is an ordinary world, built with the game's own tools.** Alex: *"9 as recommended"*. Owned by Aweborn, edited by Alex and staff only; tutorial steps are data pinned to places; the village (**Firstlight**) is blocks and terrain only (no models) to hold first load. |
| 2026-12-27 | **Q10: a returning player's Origin card lands inside, at the well.** Alex: *"10 as recommended"*. |
| 2026-12-27 | **Q11: the village plays like the real game.** Alex: *"11 as recommended, just like the real game"*. Same walking as every world, flat ground, the camera following at first; no special top-down mode. |
| 2026-12-27 | **Q12: optional tutorials are buildings with NPC teachers.** Alex: *"12 as recommended"*. A locked tool says which teacher unlocks it and points there. |
| 2026-12-27 | **Q5 changed: existing players go through the village too.** Alex, approving the build order: *"existing players can be moved to the tutorial village and reset to the beginning. Everything else is perfect"*. This replaces his earlier *"Keep everything"* (row below). **Confirmed by Alex the same evening (*"Nope that's perfect"*, asked whether a deeper reset was meant):** what resets is the ladder (unlocks, chapter, tutorial steps): on their next visit an existing player lands in Firstlight with tools locked, and can use "I've played before" (Q2) to unlock the required set at once. Their worlds, creations, World Index, awe and account are not touched. **For engineering:** this changes players' stored progress in production, so keep each player's old progress beside the new (so it can be put back), and open that pull request with `needs-alex`. |
| 2026-12-27 | **Q13: measure every step.** Alex: *"13 yes"*. One telemetry mark per tutorial step reached; old build against new on movement, entering a world and time stayed; Privacy updated in the same push; numbers stay out of the repo. |
| 2026-12-27 | **Q14: names.** Alex: *"14 sounds perfect and fun!"* The village is **Firstlight**; the giving NPC is **the Wellkeeper**; the well is **the Mana Well**; the tutorial NPCs are **teachers**. |
| 2026-12-27 | **Build order approved**, with the change to Q5 above. Alex: *"Everything else is perfect"*. The grill is closed. |
| 2026-12-27 | **Q2: no forced walk for people who know the game.** Alex: *"As recommended and an I've played before skip"*. Signing in to a player who finished it restores every unlock, **and** there is a visible "I've played before" skip that unlocks the required set. |
| 2026-12-27 | **Q3: the required part is short; world and planner are optional.** Alex: *"As recommended, world and planner as the first optional tutorials"*. Required: move, sprint, jump, place a block, leave Origin, fly. Placing a world and planner terrain are the first two optional tutorials, beside the exit, and need a saved player like other making. |

## Session log

| Date | What |
| --- | --- |
| 2026-12-27 | Q13, Q14 and the build order decided; Q5 reversed (existing players restart in the village). **Grill closed; released to engineering.** Alex then confirmed the Q5 reset covers the ladder only. Still unconfirmed: the reading of Q4. |
| 2026-12-27 | Q8 to Q12 decided. Open: Q13 (measuring), Q14 (names), and Alex has not confirmed the reading of Q4. |
| 2026-12-27 | Q1b, Q4, Q5, Q6, Q7 decided. |
| 2026-12-27 | Q1 to Q3 decided (see Decisions); Q1b added. |
| 2026-12-27 | Alex opened the idea. Phase file written with his words, what exists, and a 14-question grill queue with recommended answers. No code. |

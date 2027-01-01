# Phase 11: Origin's interior and the tutorial village

**Status:** `[~]` In progress. The grill is closed (2026-12-27): every question is decided and Alex approved the build order. **Slice 1 (Origin has an inside) is built and live (2026-12-28): [what it is, what was checked and what was not](#slice-1-origin-has-an-inside-built-2026-12-28). Slice 2 (one ladder and the locks) is merged and live (2026-12-29, Alex: "let's merge"); it started every existing player's ladder at the beginning: [what it does, the copy that is kept and how to put it back](#slice-2-one-ladder-and-the-locks-built-2026-12-28-live). Slice 3 (the required tutorial, Firstlight) is merged and live (2026-12-29, after Alex's review): [what a player meets, the readings, what was checked](#slice-3-the-required-tutorial-built-2026-12-28-live). Slice 4 (the optional tutorials: four teachers in Firstlight) is merged and live (pull request #42, merged by Alex 2026-12-30 00:27 UTC, three minutes after slice 3; the deploy ended without error): [what a player meets, the readings, what was checked](#slice-4-the-optional-tutorials-built-2026-12-29-live). All four slices are built and live. A guided first use of each making tool follows on from the teachers (built 2026-12-31, Alex: "just build it"): [what a player meets, the readings, what was checked](#a-guided-first-use-of-each-making-tool-built-2026-12-31). No walk on a real phone is recorded here yet; the readings under each slice stand until Alex corrects one. Changed 2026-12-31 on Alex's decisions (Q1 taken back): [a card opens its own world, a way back to Origin that is always there, Origin counts as a world](#change-of-2026-12-31-a-card-opens-its-own-world-a-way-back-to-origin-origin-counts-as-a-world).**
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
- **A first-time player's card lands them in the tutorial village** inside Origin, on the ground, not in space. *(Taken back 2026-12-31: only Origin's card and a visit with no card do; any other card opens its own world.)*
- **The required tutorial**, as Alex listed it: move, sprint, jump, place blocks, place a world, use the blueprint planner to make terrain, then leave Origin and fly.
- **Optional tutorials** after that. Some need sign-in (making models). Others are opt-in (the games ability, and so on).
- **Each tutorial unlocks what it teaches.** A new player starts with everything locked.
- **The giving NPC lives in the interior** and takes contributions that fill the universal mana well.

## What exists today (read from the repo, 2026-12-27)

| Thing | Today | What this phase changes |
| --- | --- | --- |
| Origin | A portal in space at the centre. **No interior** (Phase 08, as it then said: "Origin has no interior, so its card arrives at the portal") | It becomes a world you stand in. **Done in slice 1** |
| Where a card lands | *"Every card and link lands the player inside the world"* (Alex, 2026-10-13); never gated by level | A first-timer lands in the village instead. See Q1. **Taken back 2026-12-31:** the 2026-10-13 rule holds for first-timers again; only Origin's card and no card lead to the village |
| First-minute guide | `OnboardingHint.tsx`: three text steps in a corner, whole HUD live, closable | Replaced by the village |
| Giving | `DonationPortal.tsx` / `DonationModal.tsx` when the player sights Origin in space; the golden wave | Moves to an NPC at a well inside. See Q8. **Done in slice 1** |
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

## Slice 1: Origin has an inside (built 2026-12-28)

Built by the engineering agent in one pull request. Nothing is locked and there is no tutorial yet; that is slices 2 and 3.

### What a player meets

- **The portal in space is Origin's door.** Beside it (within 5 u) the ENTER button and the enter key go inside. A tap or click on the portal goes inside from up to 40 u away; further out it says to fly closer. **The portal no longer opens the giving sheet.** Give is still in ••• More.
- **Inside, an arrival stands facing the Mana Well**, eight metres in front of it, with nothing in reach: nothing is asked of them. On a portrait phone the well is always in view; the Wellkeeper (right) and the card portal (left, behind the well) are both in view from the middle of the arrival area. Arrivals are scattered 2.25 m to either side so a crowd doesn't land on one spot, and from the edge of that one of the two is partly off screen until the player turns.
- **The Mana Well** shows the universal pool: the height of the mana in it, its glow and a column of light above it follow the pool's level, the same number the sky is drawn from. Its label says the level in words (almost dry, running low, filling, full), by the sky's own bands. It is stone: walked around, not through.
- **The Wellkeeper** stands beside the well and says nothing until a player walks up and presses TALK (or taps him). His sheet has two fixed lines, the well's level in words, **Give to the well** (opens the same giving sheet as before; Stripe untouched), a link to the giving page and **Not now**. Walking away closes it. His lines are in `shared/origin-interior.ts` and say only what `public/giving.html` says; a test fails if a word like "reward" or "unlock" gets into them.
- **The card portal** shows the last card or link this browser opened and leads into that world. With no card yet it is dim and says "Tap a card and its world opens here". It is open to everyone in this slice; sealing it for a first-timer until they have flown is slice 3 (Q1b).
- **The door** behind the arrival point leads back out to space, beside the portal. "Hold to leave" and Escape work as in any world.
- **A returning player's Origin card lands inside, at the well** (Q10). A first visit with the Origin card still arrives in space facing the portal, exactly as before.
- **Origin is closed to building.** Only its builders place, move, kick or shape anything there. For everyone else the Make sheets don't open and placing says "Origin is kept by Aweborn's builders. Fly out to a world to make things."; the server takes back anything sent anyway.

### How it is made

| Piece | Where |
| --- | --- |
| Where the four places stand, their reach, the well's level, the Wellkeeper's lines, reading back the last card | `shared/origin-interior.ts` (pure; tests beside it) |
| "A closed world": only its builders change it | `shared/world-policy.ts` → `isClosedWorld`; enforced in `server/sync-service/src/world-authority.ts` (`closed`) and `rooms.ts` → `applyWorldUpdate`; the app's half in `src/lib/worldActor.ts` → `closedToMe`, `src/stores/sheetStore.ts`, `src/stores/heldItemStore.ts` |
| Origin as a world room | `rooms.ts` → `joinWorld` no longer refuses it; its doc is made like any world's the first time someone enters |
| Deleting a player | Origin now has chat and builders' objects, so `rooms.ts` → the erase pass no longer skips it: a deleted player's lines and objects there lose their name as in any world. `check-delete-player.mjs` chats inside Origin and scans the database for it |
| Naming a builder of Origin | `POST /api/player/origin/builder` (admin token and a sign-in), with a form on `/admin-worlds.html` |
| The places, drawn | `src/components/OriginInterior.tsx` (plain shapes, no models, no textures), mounted by `WorldInterior.tsx` |
| Which place is in reach and what the button does | `src/components/Scene.tsx` → `InteriorSystem`; the button's word (TALK, LEAVE, ENTER) in `TouchInputAdapter.ts` |
| The Wellkeeper's sheet | `src/components/WellkeeperSheet.tsx` |
| The last card | `src/lib/lastCard.ts` (this browser's local storage only), written by `TeleportSystem.ts` |
| The door in from space, the Origin card | `Scene.tsx` → `FlightSystem`, `enterOriginByTap`; `TeleportSystem.ts` → `teleportTo` |

### Readings by engineering (not Alex's words; say if any is wrong)

**Postponed (Alex, 2026-12-28):** *"We'll postpone all the 'readings between the lines of the spec' to after all the slices are in."* Engineering keeps building on these readings and adds each later slice's to its own list; Alex goes through them together once slice 4 is in.

1. **The four places are fixed in code, not objects in Origin's world record.** Q9 says the interior is an ordinary world built with the game's own tools, and it is: everything else in it is. These four are fixed so that they exist before anyone has built anything, can't be carried off, and so the Wellkeeper can't be given a model-driven mind by accident (Q8). They follow the ground if builders raise it. Moving one is a one-line change in `shared/origin-interior.ts`.
2. **"Returning" means this browser has opened the game before** (the visit count the game already keeps on the device). Slice 3 replaces it with the ladder's own answer (has finished the required tutorial).
3. **A first visit with the Origin card is left exactly as it was** (in space, at the portal) until slice 3 gives it Firstlight. Landing a first-timer at the well beside the Wellkeeper would put him on a first-timer's path, which Q8 rules out.
4. **Going inside Origin is not a discovery.** It teaches the "enter a world" skill, but it is not a visit: no awe for it, and it does not end a newcomer's "has visited no world yet", which the pointer to their first world hangs on.
5. **"Edited only by Alex and staff" is done as: holding the admin token.** A signed-in player becomes a builder of Origin on `/admin-worlds.html` and can step down there. A builder of Origin cannot name another one from inside the game.
6. **The well's level is said in words, not as a percentage.** The level is "how full the creative share feels" (`shared/mana-level.ts`); a percentage beside a giving button would read as a target.
7. **A tap on the portal goes inside from up to 40 u; ENTER from 5 u.** The numbers are by arithmetic (the portal's ring has radius 3), not from a playtest.

### Checked

- Typecheck (site and sync-service), lint (no errors), every shared test, the sync-service tests.
- New tests: `shared/origin-interior.test.ts` (8) and the closed world in `server/sync-service/src/world-authority.test.ts`.
- `scripts/verify/rig/check-origin-inside.mjs`, against the real server and app in the rig: the first-visit card, the door in, the arrival, the well's stone, TALK, the sheet's lines, size and touch targets (44 px, on screen, clear of the stick, the buttons and the dock), the giving sheet opening from it, the sealed card portal, LEAVE, a world's card becoming the last card, a returning player's Origin card, a non-builder's placing refused in the app and taken back by the server, the admin route, a builder's block holding, and the card portal leading into the world. The sizes it passed at are in the pull request.
- `check-origin-inside.mjs` passed at all four sizes on the final code: 390 × 844, 360 × 740, 844 × 390 and 1440 × 900.
- `check-card-link.mjs` (updated: a returning player's Origin card now lands inside): passed.
- `check-first-minute.mjs`: four flying checks failed on the operations server (letting go of THRUST, and the stick against a drag, at both phone sizes), and on unchanged `main` there. **Cause and fix (2026-12-28, a Claude session at Alex's ask):** the game was right and the checks were timing flight by the wall clock ("sleep 500 ms") while the game flies at most four 60 Hz ticks per drawn frame; at a frame or two a second that is one frame of flight or none. The checks now count the sim's own ticks. They pass at normal speed and with the browser's CPU divided by 40 (`SLOW=40`, where the old ones failed the same way). Not rerun on the operations server itself.
- **A real fault the rewrite showed, fixed the same day** (`TouchInputAdapter.ts`): under 15 frames a second a drag on open space turned the star a third less than the finger asked (0.21 rad for 0.31), because the drag was paid out by frame time (up to 0.1 s) while the sim flew 4/60 s. It now pays out by the flight time a frame holds. Nothing changes at 15 frames a second or more.
- `check-delete-player.mjs` (now also chats inside Origin) could not be run on the operations server: it opens three pages at once and the app's five-second sign-in wait ran out. **Fixed in the rig (2026-12-28):** `session()` in `browser.mjs` loads a page again when it came up as a guest. The whole walkthrough then passed, on a machine where that wait ran out once during the run. The app's behaviour is as designed (play is never blocked on sign-in); **one thing to weigh later:** a returning player on a slow phone or weak signal is a guest for that whole load, with nothing kept, until they load again.
- The production build (`vite build`).

### Not checked

- **No person has seen it, and not on a real phone.** The pictures are from software-rendered Chrome on the operations server, with stand-in fonts.
- **Frame rate.** The server draws slowly, so nothing here says how Origin runs on a mid-range phone. It adds about 20 small meshes, two point lights and four labels.
- **The real giving sheet from the Wellkeeper.** The rig has no Stripe; the check sees the sheet open, not a payment form.
- **A crowd.** Sixty people arriving at once inside Origin was not load-tested. Presence inside is the same nearest-30 as any world; arrivals scatter over 4.5 × 3 m.
- **Building Origin with the planner or terrain tools as a builder.** A builder's block holds; shaping terrain, the planner and models there were not tried. The game tab, renaming, card paintings and planting a world inside stay refused for Origin, as before.
- **The labels over the four places are small from the arrival point** (they grow as a player walks up, like a world portal's label). Whether that reads well enough is for a person on a real phone to say.
- **Sound.** The music has had an "inside Origin" case since it was written (`MusicDriver.tsx`); it now plays for the first time and nobody has listened to it.

### For Alex

- To build in Origin: open the game signed in, then `/admin-worlds.html` → "Let me build in Origin" with the admin token.
- `ROADMAP.md` line 590 still says "Origin has no interior: the player arrives at the portal". Engineering does not edit ROADMAP.
- The space scene's portal keeps the file name `DonationPortal.tsx`; it was not renamed, to keep this change readable.

## Slice 2: one ladder and the locks (built 2026-12-28, live)

**Merged and live since 2026-12-29 (pull request #40).** Built by the engineering agent in one pull request, labelled `needs-alex`: **merging it started every existing player's ladder at the beginning**, on the server's first start with this code. Nothing else of theirs changes, and a copy is kept (below).

### The ladder now

| Chapter | Steps | What reaching it opens |
| --- | --- | --- |
| 1 First steps | walk, sprint, jump | |
| 2 Builder | place something | The Library |
| 3 Out the door | leave a world | |
| 4 First flight | fly | |
| 5 Maker | make an object, shape terrain, plant a world (the optional tutorials, slice 4) | Create, Plan, Plant a world, Games; making with mana, 600 a day |
| 6 Explorer | as before | flying beyond the Frontier |
| 7 Warp | as before | warp |

*(Since 2026-12-31 chapter 7 is Voyager and there is no warp: [what changed](#warp-is-removed-chapter-7-is-voyager-built-2026-12-31).)*

Chapters 1 to 4 are **the required set** (Q3: move, sprint, jump, place a block, leave, fly). Chapters 5, 6 and 7, the leash, the mana caps and warp keep their numbers and rules (Q7). The old first chapters' other skills (steer, switch flight mode, stop, fly close to a world, enter a world, move something) are still skills: they count for levels and for chapter 6's mastery, they are just no longer steps.

### What a player meets

- **A new player starts with every tool locked.** Library, Create, Plan, Plant a world and Games each show a small lock on their button. A tap on a locked tool opens **Your journey**, which says what unlocks it and what is left, for example "Create unlocks when you finish First flight. Still to do: place something, leave a world, fly."
- **Walking, sprinting and jumping open the Library**, because the next step is to place something. The making tools open when the required set is done.
- **"I've played before"** is in Your journey until the required set is done (Q2). One tap: the required set counts as learned and the tools open. If a locked tool brought the player there, that tool opens. **It gives no awe**, and the chapters passed that way pay none either.
- **Signing in restores the unlocks** (Q2). A device that signs in keeps playing its own character, so the required set belongs to the saved player: once any of their characters has done it, all have.
- **The steps can be done in any order and anywhere**, until slice 3 builds the village that leads through them. Walk, sprint and jump are seen wherever a player walks; fly is seen in space. **Changed 2026-12-29 (Alex, play test): walk and sprint count three metres in a straight line from where the player started, not ground covered, so stepping forward and back no longer ticks them ([PLAYTEST](./PLAYTEST.md)).**

### Existing players (Q5)

- On the server's first start with this code, every character's `chapter` and `floor` go to 1 and every step shows undone. **Awe, level, mastery, skill counts, visits, sightings, distance, worlds, creations, the World Index and the account are not touched** (a test holds each of these).
- So an existing player meets locked tools and, until they tap "I've played before" or walk the steps: the daily mana cap of a beginner, the leash at the Frontier, and no warp. After the required set they are at chapter 5. To be back at warp, a former chapter-7 player also makes an object, shapes terrain and plants a world once each (chapter 5), then passes chapter 6 at once from the counts they kept. No awe is paid twice, and the levels they earned since warp first opened still count toward their cap.
- **The copy.** Every row as it was is in the table `progress_before_village` (with the time it was copied). It is deleted with its player, like the rest of their progress.
- **Putting it back:** `POST /api/player/progress/restore-before-village` with `{ "token": <the admin token> }` gives every character back at least the chapter it had; a chapter earned since is not lowered. It can be run more than once.
- **"Moved to the village" is slice 3.** There is no village yet, so this slice resets the ladder and locks the tools; slice 3 lands everyone who hasn't done the required set in Firstlight.

### How it is made

| Piece | Where |
| --- | --- |
| The chapters, the required set, the locks and what each lock says | `shared/progress.ts` (`CHAPTERS`, `REQUIRED_SKILLS`, `TOOL_CHAPTER`, `toolLock`) |
| The ladder's own record of steps done (`stats.learned`), apart from the counts behind level and mastery | `shared/progress.ts` → `ProgressStats`; written by `server/sync-service/src/progress.ts` → `useSkill` |
| The one-time start-again, the copy and putting it back | `progress.ts` → `startEveryoneAtTheBeginning`, `restoreBeforeVillage` |
| "I've played before", and the required set shared across a saved player's characters | `progress.ts` → `playedBefore`, `inheritRequired`; routes in `index.ts` |
| Walk, sprint and jump seen | `src/systems/InteriorController.ts` → `noteSteps` |
| A locked tool opens Your journey instead | `src/stores/sheetStore.ts`, `src/stores/progressStore.ts` (`toolLockNow`, `showLock`, `playedBefore`) |
| The lock's words and the skip button | `src/components/Journey.tsx`; the small lock on buttons: `src/components/LockMark.tsx` |
| The copy goes when its player is deleted | `server/sync-service/src/erase-player.ts` |

### Readings by engineering (not Alex's words; say if any is wrong)

1. **The four required chapters and their names** (First steps, Builder, Out the door, First flight) are engineering's. Q3 gave the steps; Q6 said the village's tutorials are the first levels.
2. **A lock opens when the ladder reaches the tool's chapter, not after the tool's own tutorial**, in this slice. The Library has to be open for the step that asks the player to place something. Create, Plan, Plant a world and Games all open together when the required set is done; slice 4 can move each behind its own teacher (Q12).
3. **The locks are in the app only.** They teach; they guard nothing. What costs something is guarded where it always was (a saved player, mana, the caps). With no progress to read (an outage, still loading) nothing is locked, the same rule the leash and warp have.
4. **"I've played before" pays no awe**, and anyone may tap it, guests too.
5. **What signing in restores is the required set**, not chapters 5 to 7. Those stay each character's own, as they were before this slice.
6. **The reset takes warp, the wider leash and the higher mana cap from existing players until they are back at those chapters.** That is what "the ladder (unlocks, chapter, tutorial steps)" resets, read literally. If Alex meant only the tools to lock, the restore route puts chapters back and the locks could be made to follow the steps alone.
7. **Privacy** gained a few words in "Your progress": walking and jumping among the examples of skills counted, and "which steps of the first chapters you've done". No new kind of data: the same progress row.

### Checked

- Typecheck (site and sync-service), lint (no errors), the production build, every shared test, the sync-service tests.
- New tests: the ladder in order and out of order; "I've played before" (no awe, nothing counted as used, a second tap changes nothing); the start-again (chapter 1, every step undone; awe, level, mastery and every count the same; the copy's rows; a second boot does nothing; no awe twice; levels since warp kept); putting it back; the required set across one player's characters; the copy erased with its player; the locks' words.
- `scripts/verify/rig/check-ladder-locks.mjs` (new), against the real server and app: a first-timer at chapter 1 with a lock on the buttons; a tap on the locked Library opens Your journey with the right words and the skip (44 px, on screen); walk, sprint and jump tick and open the Library; Create is still locked and says why; “I’ve played before” opens it, at chapter 5, for no awe; no lock is left; a reload keeps it; another device starts locked and is at chapter 5 after signing in. **Passed at 390 × 844, 360 × 740, 844 × 390 and 1440 × 900.** The first landscape run failed (the skip was below the fold of a 390 px high screen); the lock's words and the skip were moved to the top of the panel and all four sizes were run again.

### Not checked

- **The start-again has only run on test databases**, never on a copy of production's.
- **No person has seen it, and not on a real phone.**
- **Walking with the stick.** The script walks with the keyboard at every size. The stick sets the same inputs, but that was not driven here.
- **The other rig scripts.** They now run as players who have "played before" (`browser.mjs` → `session`). Five were run after that change, the last two after `main` was merged in: `check-origin-inside.mjs` (phone), `check-card-link.mjs` and `check-first-minute.mjs` passed. `check-plan-sheet.mjs` opened the Plan sheet as before and failed two overlap checks (the sheet over JUMP and the use button on a phone, over the dock in landscape) that **fail the same way on `main` and on the code from before slice 1** on the operations server. `check-delete-player.mjs` passed every database check (Origin's chat and the progress copy among them) and failed three size checks (a 43 px target; the desktop delete panel measured 0 px tall); **the same three fail on unchanged `main`** there, which also failed four more on timing. The other thirty-odd were not run.
- **A level or chapter toast can sit over the top of Your journey for its five seconds** when both appear together, as before this slice.
- **Your journey takes a few seconds to give the controls back after it closes on the operations server** (the dialog's close event arrives late there). It did so before this slice too; on a real phone it has not been timed.

### For Alex

- Merging this resets every existing player's ladder (see "Existing players"). Reading 6 is the one to look at first.
- After the merge, `progress_before_village` holds the copy. Nothing removes it; say when it can go.

## Slice 3: the required tutorial (built 2026-12-28, live)

**Merged and live since 2026-12-29 (pull request #41, 2026-12-30 00:24 UTC).** Built by the engineering agent on top of slice 2, in its own pull request, labelled `needs-alex`: it changes one line of what a session's record holds, and it changes where every card lands for anyone who has not finished the required set.

### What a player meets

1. **Any card, any link, or no link at all: someone who has not finished the required set starts in Firstlight** (Q1), inside Origin, at the foot of a lane with a light ahead. The notice says "Firstlight · Where everyone starts". The card's world is remembered (slice 1's card portal).
2. **One card on screen says the one step in hand**, with its number out of seven, in a line for a thumb or a line that names the player's own keys. It has no "Next": doing the thing moves it on. It carries "I've played before" (Q2), the same as Your journey's.
3. **Walk to the light, sprint to the next light, jump**, alone: nobody else is drawn in the lane, and a player in the lane is drawn to nobody (Q4). On a phone only the move stick is on screen at first; JUMP joins at the jump, the look stick at the gate, the dock (with Make) at the plot, and the rest when leaving is the step (Q11).
4. **Through the gate into the shared village.** Other players fade in over the last six metres before the gate; there is no cut.
5. **A block on their own plot.** Six plots stand either side of the village street; each player always has the same one, lit. The Library opens inside Origin for this step only. The block appears for that player alone, is held only in that page and is gone on a reload; **Origin's record is never written** (Q4).
6. **Out through Origin's door** (slice 1's door; a beam marks it), then **fly**. In space the pointer locks onto the world their card was for, however far it is (Q1b). Holding THRUST finishes the required set: the tools unlock (slice 2), **the card portal inside Origin unseals** (Q1b; it says "Sealed until you have flown" until then), and the card says goodbye once: "You can fly", with **Take me to *the card's world*** and "I'll fly".
7. **Next time, their cards open their own worlds**, and Origin's card lands at the well (Q10).

Someone who leaves Firstlight early (the "hold to leave" chip is still there) keeps the same step; the card then says "Your next step is in Firstlight" with a button that takes them back.

### Where it stands

All of it is on Origin's own ground, which is 40 m across like every world's. The lane runs up the east side (x = 16, from z = −17 to the gate at z = 6.5); the street and its plots are in the north-east corner, beside the door (0, 15). The way from the first step to the door stays more than 12 m from the Mana Well and the Wellkeeper (Q8), and a test holds that. The numbers are in [`shared/firstlight.ts`](../shared/firstlight.ts): steps are data pinned to places (Q9).

**The first layout did not fit.** It put Firstlight beyond the door, out to z = 72; the game holds a player inside ±19.5 m, so the first-timer in the first rig run stood at the edge of the world with the first light out of reach. The walkthrough caught it; a test now holds every place inside the ground.

### How it is made

- [`shared/firstlight.ts`](../shared/firstlight.ts): the places, the steps and their order (the ladder's required set plus the walk through the gate), which step a player is on (read from the ladder's `learned`, so the village and Your journey cannot disagree), where each step lands a player, who is drawn to whom, each player's plot, which touch controls a step shows, and the words. Pure, with tests.
- `src/systems/firstlight.ts`: keeps the step current; lands a player (`landInFirstlight`); points at the card's world. A browser remembers, per player, that the required set is done, so a returning player's card opens without waiting for the ladder to be read.
- `src/systems/TeleportSystem.ts`: a card or link, and a start with no link, ask `landInFirstlight` first. With no progress to read (no session, an outage, six seconds without an answer) the start does not wait: the card opens its world as before. If the ladder answers later, within two minutes of the page opening, the player is put in Firstlight then, once. After that, or if they left on purpose, the card on screen offers the way back and nothing moves them.
- `src/components/Firstlight.tsx`: the lane's stones, two lights, the gate, the plots, the practice blocks. Plain shapes, no models or textures (Q9). `TutorialCard.tsx`: the card. `OnboardingHint.tsx` is removed.
- `src/stores/heldItemStore.ts`: in Origin, at the block step, PLACE sets a practice block on the player's plot instead of refusing; `sheetStore.ts` lets the Library open there for that step.
- `src/index.css`: the card (in the old guide's place), and the touch controls hidden by step.
- **The session record** has one new number, `tut_step`: the furthest step reached, 0 to 8 ([telemetry notes](../docs/telemetry/README.md)). Privacy's "How a session went" says "how far through the first steps, the tutorial in Firstlight, you got" where it said "the controls guide", and "On your device" names the new browser mark. Same pull request (Q13).
- `scripts/verify/rig/browser.mjs`: rig players have "played before" before the app starts, because where a player lands is now decided at start ([rig README](../scripts/verify/rig/README.md#rig-players-have-played-before)).

### Readings by engineering (not Alex's words; say if any is wrong)

1. **"A first-timer" is read as "anyone who has not finished the required set"**, not "a browser's first visit". So an existing player, whose ladder slice 2 starts again (Q5), also lands in Firstlight on their next visit, wherever they left off, with "I've played before" on the card. That is Q5's "moved to the tutorial village".
2. **A visit with no card lands in Firstlight too.** Q1 speaks of cards; a first-timer who types the address would otherwise be in space with "Walk to the light" on screen.
3. **Firstlight is drawn by code from data, not built as blocks in Origin's world record** (the same reading as slice 1's fixtures). Q9 wants the interior built with the game's own tools by Alex and staff; what is here is the least the tutorial needs to exist before anyone has built anything. Builders can raise a village around it; the lights, gate and plots stand on whatever ground is there.
4. **The village is small because Origin is 40 m across.** A larger village needs Origin's ground made larger, which is a change to the world record and to the server's edge for every world or for this one. Not done; say if it is wanted.
5. **The Wellkeeper and the well can be seen from the lane on a wide screen**, some 14 m off to one side (on an upright phone they are out of view at the start). They are not on the way and nothing points at them. On 40 m of ground there is nowhere they could not be seen from; a wall or trees built there would hide them.
6. **The lane's privacy is in the app only.** A learner's position still reaches the server and other players' apps as everyone's does; it is not drawn. Nothing about who is where is new.
7. **A practice block counts when it lands on the plot or when the player stands on it** (a block lands two metres ahead; asking a first-timer to aim it would be a step of its own).
8. **With flying left and a card tapped, the player starts in space where a plain visit starts**, and the pointer leads to the card's world. The card does not teleport them into it: flying is the step. Origin's own card is the exception: it puts them out at the portal, facing it, as a first visit with that card always did.
   **"Take me to …" at the end is engineering's addition.** Q1b says the pointer leads to the card's world and the portal opens from the next visit. A card's world can be thousands of units away, past the Frontier a new player is held inside (Q7), so a pointer alone would lead some people nowhere they can reach. The button appears once, after they have flown, and does what tapping the card again would do.
9. **`worlds` and `t_world` in the session record no longer count Origin.** Slice 1 made Origin enterable and these began counting it; with every first-timer landing inside, "went into a world" would be true for everyone at once and the measure Q13 asks for would be lost.
10. **The old guide's numbers (`ob_step`, `ob_state`) stop moving.** They are kept in the record so old rows read the same. **For whoever reads the numbers:** `t_move` is still the star's first movement in space, which a first-timer now reaches only after the door; movement in the first minute is `tut_step` ≥ 2 from this build on. Old build against new should be read with that in mind.
11. **Privacy's change is read as small** (one measure of the first minute replaced by another of the same kind), so the in-game "this page changed" notice is not raised for it. Alex or Counsel may read it otherwise.

### Checked

- Typecheck (site and sync-service), lint (no errors), the production build, every shared test (392), the sync-service tests (305).
- New tests (`shared/firstlight.test.ts`, 8): the steps in order and out of order; which step a place gives; where each step lands; all of Firstlight stands on Origin's own ground, and its path stays more than 12 m from the well and the Wellkeeper; the lane is private and the green is not; plots are spread and a player's plot is always the same one; which controls each step shows; the step number the session record keeps. `play-sessions.test.ts`: `tut_step` is kept and only ever rises.
- `scripts/verify/rig/check-firstlight.mjs` (new), against the real server and app, as a first-timer with a card for somebody's world: lands inside Origin at the foot of the lane, not in the card's world; the card says step 1 of 7 in the right words for a thumb or for keys; only the move stick is on screen, then one control more per step; walking, sprinting and jumping tick; through the gate the others' company appears; the Library opens for the block, the block lands on the player's own plot, and Origin's record is not touched; the door leads out; in space the pointer is on the card's world; flying ends the tutorial with the goodbye card and "Take me to Card World"; the tools are open; the session's record says step 8 and counts one world, not Origin; the next card opens its own world. A second first-timer taps "I've played before": no awe for it. At every step the card is on screen, its second button is 44 px or more, its words 14 px or more, it covers no control and takes under a quarter of the screen. **Passed at 390 × 844 (75 checks), 360 × 740 (75), 844 × 390 (75) and 1440 × 900 (66).** Earlier runs failed and were fixed: the village was first laid out beyond Origin's 40 m ground; the card covered the radar and the target chip in space (landscape and desktop); a chapter toast and the held-item chip covered the card.
- The older walkthroughs, run on the operations server after this slice (phone size unless said): `check-card-link.mjs` 7 of 7; `check-ladder-locks.mjs` 25 of 25; `check-origin-inside.mjs` 49 of 49; `check-first-minute.mjs` 20 of 20 (phone and small); `check-session-telemetry.mjs` 19 of 19. Four of them were changed to follow what this slice changes on purpose: a rig player's Origin card now lands inside (so `check-origin-inside` opens no card first); landing in Firstlight is an entering, so "enter" may be learned at the start (`check-ladder-locks`); the first minute of flying belongs to the player with flying left (`check-first-minute`); `check-card-link` waits for sign-in as the others do.
- **One real fault found by them and fixed:** a player with only flying left who opened Origin's own card was left at the far start point. They now arrive out at the portal, facing it.
- `check-privacy-notice.mjs`: 30 of 32 on a clean rig. The two that failed moved between runs (the notice over the speed line's unit by a pixel, at one phone size in one run and the other size in the next; the first-visit mark read before it was written) and the notice's own placement is unchanged from `main`. Read as this machine's timing, not confirmed on `main`.
- `check-world-pointer.mjs`: 91 of 105 on a clean rig, at all four sizes; its players are now the one with flying left, and it reads the tutorial's card where it read the old guide. The 14 that failed: 12 are "flying at a steady speed", which wants 8 drawn frames in 4 seconds and got 5 to 7 on this machine; 2 are "world right → the arrow is on the right edge" at landscape and desktop, where the arrow was read where the turn before had left it. **Unchanged `main` was run on the same machine for comparison (stopped by hand in the last part of its last size): 73 passed and 24 failed by then**, the same steady-speed checks and the same desktop arrow check among them, and more besides (on `main` the script's newcomer is locked on Origin, since slice 1 made Origin enterable; this slice's player change mends that). So these are read as the machine and not this slice, and no check was loosened.

### Not checked

- **No person has walked it, and not on a real phone.** Every size above is headless Chrome on the operations server, which has no web fonts (text is wider than on a phone) and draws one or two frames a second at desktop size.
- **Walking with the stick.** The script walks with the keyboard at every size and makes the longer walks by moving the player. The stick sets the same inputs; that was not driven.
- **Two learners at once.** That a learner in the lane neither sees nor is seen is held by a unit test of `inPrivateLane` and `companyShown`, and the script checks the others appear after the gate with one browser; two browsers side by side were not run.
- **A slow sign-in.** When sign-in takes longer than the app's 5 seconds the player is a guest for that visit: no tutorial, no locks, the game as it was (slice 2's reading 3, and "How it is made" above). On the operations server that happens on most loads, so the scripts load the page again. How often it happens on a real phone on a weak signal is not known; it decides how many first-timers miss the tutorial.
- **The other thirty-odd rig scripts** were not run. They run as players who have played before, so the tutorial should not reach them.
- **Load.** Nothing was added to the server's hot path (the tutorial's step rides in the session report that was already sent), and no load test was run.
- **Narrow desktop windows** (under 1100 px wide) in space: the card sits under the top bar there; not looked at.

### For Alex

- This merges after slice 2: its branch contains slice 2. Slice 2 can go first by itself (the old controls guide is still there until this one lands), or both together by merging this one.
- Readings 1, 4 and 9 are the ones to look at first.
- Not a person has walked it. The first real phone should be yours.

## Slice 4: the optional tutorials (built 2026-12-29, live)

**Status:** merged and live (pull request #42, merged by Alex 2026-12-30 00:27 UTC; the deploy ended without error). It was built on top of slice 3, in its own pull request labelled `needs-alex` (it adds one stored fact about a player, with the Privacy sentence in the same pull request).

### What a player meets

1. **Four teachers stand in Firstlight**, robed figures like the Wellkeeper, each in their own colour, with a name and one line over their head: **the World teacher** ("A world of your own") and **the Terrain teacher** ("Shape the land") either side of Origin's door, so they are the last two things passed on the way out (Q3); **the Making teacher** ("Make things from a thought") and **the Games teacher** ("Turn a world into a game") where the lane meets the village street. A small light over a teacher is bright while they still have their tool to show this player.
2. **A teacher never speaks first.** Within two steps the use button says TALK (a tap on the teacher works too). Their sheet has two fixed lines, what the tool is and what it needs, and one button, **Show me**. That opens the tool for good, and the sheet then says only where to go to use it ("Go out through the door, fly to a spot you like and open Plant."). A guest is told there that the tool needs a saved player, with the Save button.
3. **Before the first flight** a teacher says "Finish your first flight, then come back and I will show you …" and offers nothing. The required tutorial is not interrupted: no teacher stands on its way.
4. **A locked making tool names its teacher**: "Create unlocks when the Making teacher in Firstlight shows it to you." Your journey, which a locked tool's tap opens, has a button, **Take me to the Making teacher**, that puts the player inside Origin in front of that teacher, from anywhere. The talking is theirs to start.
5. **The ladder is unchanged.** Being shown a tool opens it; using it once is still chapter 5's step, and pays what it paid. Being shown pays no awe.

### Where they stand

In Origin's coordinates (`shared/teachers.ts`): World (−4.6, 18) and Terrain (−4.6, 12), 5.5 m from the door at (0, 15), outside its reach; Making (18, 11.5) and Games (18, 16.5), east of the plots. Reach 2.2 m. Tests hold that each stands on the ground, off the plots, outside the private lane, clear of every fixture's reach and of each other, more than 8 m from the Wellkeeper, and that the required tutorial's way passes within reach of none.

### How it is made

| Part | Where |
| --- | --- |
| The teachers: places, names, fixed lines, who is in reach, what a sheet offers | `shared/teachers.ts` (pure; `shared/teachers.test.ts`) |
| The lock: a making tool is open when its teacher has shown it (`stats.taught`), or it was already used on this ladder, or the player is past Maker | `shared/progress.ts` → `toolLock`, `TAUGHT_TOOLS`, `TOOL_TEACHER`, `TOOL_STEP` |
| Stored with the ladder: `taught` inside the progress row's stats; shared across one player's characters | `server/sync-service/src/progress.ts` → `teach`, `inheritTaught` |
| `POST /api/player/progress/taught { tool }`: 400 for a tool no teacher shows, 409 before the required set is done | `server/sync-service/src/index.ts` |
| The figures and their labels | `src/components/Firstlight.tsx` → `TeacherFigure` |
| Who is in reach, TALK, the sheet | `Scene.tsx` (interior loop), `originStore.ts`, `src/components/TeacherSheet.tsx` (the Wellkeeper's sheet slot, in the village's colour, not the well's gold). A locked tool is asked for its lock before Origin's "closed to building" notice (`sheetStore.ts`) |
| "Take me to the teacher" | `Journey.tsx`, `src/systems/firstlight.ts` → `goToTeacher` |

No model, no texture and no new download: plain shapes (Q9). No new table: `taught` rides in the stats the ladder already keeps, and is erased with them.

### Readings by engineering (not Alex's words; say if any is wrong)

1. **A teacher shows; the doing happens outside.** None of the four tools can be used inside Origin (it is closed to building, and a world is planted out in space), so a teacher's tutorial is two lines and "Show me", then where to go. A guided first use of each tool in a world of the player's own is a larger piece and is not built. **Built 2026-12-31** (Alex: *"just build it"*): [a guided first use of each making tool](#a-guided-first-use-of-each-making-tool-built-2026-12-31).
2. **Each making tool is now behind its own teacher**, which slice 2 left to this slice (its reading 2). After the first flight the four tools stay locked until their teachers are seen; the two beside the door are passed on the way out.
3. **"I've played before" opens all four making tools** (Alex, 2026-12-29, at the review of this pull request: yes to "make 'I've played before' count all four tools as shown"). Wherever it is tapped, the tutorial's card or Your journey, the required set counts as learned and Create, Plan, Plant a world and Games count as shown: someone who has played before has used them. Only a player who does the required steps meets the teachers. As first built it opened the required set and at most the one tool it was tapped from.
4. **Nobody who has used a tool on this ladder is locked out of it**: a tool whose chapter 5 step is already ticked, and every tool for a player past Maker, is open whatever the teachers have shown. Players restored to their old chapter (slice 2's way back) are past Maker and meet no lock.
5. **An existing player, after the start-again (Q5), taps "I've played before" once and has every tool back** (reading 3). And **a character that was already past the required set when this slice arrives keeps its four tools** without doing anything: slice 2 was live for some hours before this slice, and whoever skipped or walked the steps then had the tools open. The server marks them as shown on its first start with this code (`progress.ts` → `keepOpenWhatWasOpen`; it tells such a row by its stats having no `taught` at all, so it does nothing on a later start). This writes to stored progress rows: it adds the four "shown" marks and changes nothing else.
6. **Games has a teacher but no step on the ladder** (chapter 5 is object, terrain, world, as decided). The Games teacher only opens the tool.
7. **"Sign-in where the tool needs a saved player"** is read as: the teacher says so and offers the Save button after showing the tool; a guest may still be shown it. The server's rules on who may make are unchanged.
8. **The teachers' names** are the plain ones Q14 gave ("teachers"): the World teacher, the Terrain teacher, the Making teacher, the Games teacher. Their lines are engineering's draft.
9. **Teachers' lines are fixed text, not a model**, like the Wellkeeper's, and none mentions giving. A tested rule.

### Checked

- Typecheck (site and sync-service), lint (no errors), the production build, every shared test (398), the sync-service tests (306; 308 after the review's change below).
- **After Alex's review (2026-12-29), by a Claude session:** `main` (with slice 2 squashed in) merged into both branches; "I've played before" counts the four tools as shown, and characters already past the required set keep theirs (readings 3 and 5). Two new server tests hold both, and that walking the steps leaves the tools to the teachers. Run again in a cloud container's rig at phone size, all passed: `check-ladder-locks.mjs` (26; it now expects no making tool to wait after the skip), `check-teachers.mjs` (its player now does the steps where it used to skip), `check-firstlight.mjs`. The other three sizes were not run again for this change, which moves no layout.
- New tests. `shared/teachers.test.ts` (6): every taught tool has exactly one teacher, named as the lock names them; the teachers stand on Origin's ground, off the plots, outside the private lane, clear of every fixture and of each other, away from the Wellkeeper, and say nothing of money; World and Terrain are beside the door; the required tutorial's way passes within reach of none; who is in reach, and where "Take me to the teacher" stands a player; what a sheet offers by the ladder, and the lock's words (before the first flight, after it, once shown, a tool already used, past Maker, an older server). `progress.test.ts`: a showing is refused before the required set, pays no awe, moves no chapter, changes nothing the second time.
- `scripts/verify/rig/check-teachers.mjs` (new), against the real server and app: after "I've played before" each of the four tools is locked and names its teacher, and the Library is open; beside the Terrain teacher the button says TALK and names them for a screen reader; no sheet until asked; the sheet has the two fixed lines and "Shall I show you Plan?", nothing about money, fits the screen without scrolling, covers no control, with 44 px buttons and 14 px words, and no other notice over it; "Show me" opens Plan for no awe and no chapter; the sheet then says where to use it and tells a guest it needs a saved player, with the Save button; walking away closes it; out in space a locked Create opens Your journey with "Take me to the Making teacher" (44 px), which puts the player inside Origin in front of that teacher, facing them, with no sheet until asked; the Games and World teachers open theirs; a reload keeps all four; a first-timer at the leaving step is told to finish the first flight, the tutorial's card steps aside and comes back, and the server answers 409 (and 400 for a tool no teacher shows). **Passed at 390 × 844 (63 checks), 360 × 740 (63), 844 × 390 (63) and 1440 × 900 (59).**
- What the first runs found, fixed here: on a small phone and on a phone on its side the sheet's lines needed scrolling (its two buttons now share a row, and once a tool is open the sheet no longer repeats the teacher's lines); the "Privacy page changed" notice sat on top of the sheet (it now waits while a teacher's or the Wellkeeper's sheet is open); a locked tool tapped inside Origin said "Origin is closed to building" instead of naming its teacher (the lock is asked first now).
- Older walkthroughs on this branch, phone size: `check-ladder-locks.mjs` 26 of 26 (it now expects Plan to name its teacher after the skip), `check-firstlight.mjs` 75 of 75, `check-origin-inside.mjs` 49 of 49 on its second run (the first lost six checks after a world's card had not loaded in 40 seconds; nothing was changed between the two runs).

### Not checked

- **No person has seen it, and not on a real phone.** Headless Chrome on the operations server, with no web fonts.
- **Using the tools after being shown them.** The walkthrough stops at the lock being open; Plant, Plan, Create and Games themselves are unchanged and were not driven here.
- **A saved player's second character** being shown what the first was (`inheritTaught`): written like the required set's sharing, which is tested; this one has no test of its own.
- **A tap on the teacher's figure** (the walkthrough uses the button and the key).
- **Up close a teacher's name is drawn very large** on a phone, as the Wellkeeper's is; it is the same label.
- **The other rig scripts.** Rig players are now shown all four tools before the app starts, so no tool is locked for them; only the three above were run on this branch. `check-world-pointer.mjs` and `check-privacy-notice.mjs` were not run again (their results on slice 3 stand as written there).
- **Load.** One small request per "Show me", at most four per player ever; no load test.
- **In the rig, a first-timer whose first page load was cut short saw the "Privacy page changed" notice on the next load.** That is the notice's own rule (a browser that has storage but no mark is taken as having been here before), not this slice's; whether it matters on a real phone is not known.

### For Alex

- Readings 1 and 2 first: is "show and send" enough for a first version of the optional tutorials? (Reading 3 is decided: "I've played before" opens the four tools.)
- The teachers' lines and where they stand (`shared/teachers.ts`), on a phone.
- This pull request stands on slices 2 and 3; it merges after them.

## Warp is removed; chapter 7 is Voyager (built 2026-12-31)

Task AWE-151, from the Decisions rows of 2026-12-31 (Alex: *"Let's remove warp. We want it to feel vast!"*). Built by the engineering agent in pieces: **the first took the feature out of the game** (pull request #56, merged and deployed 2026-12-31); **the second renamed what was still called warp in the code and brought the older documents up to date**; **the third is where a returning player with no card starts** ([below](#the-third-piece-with-no-card-a-player-starts-where-they-left-off-built-2026-12-31)).

### What a player meets

- **No warp anywhere.** Holding Shift (or the gamepad's X, or a WARP button on a phone: the button is gone) no longer charges and leaps to the locked world. The charge ring, the streaks, the leap flash, the rising sound and the music's swell on a leap are gone with it. In space Shift now does nothing; inside a world it is still sprint.
- **Locking on stays.** V, a click or a tap on a world or its radar dot still locks it: the name and distance at the top, the marker on the world, the arrow at the edge of the screen when it is out of view. That is how a player finds their way, and it never moved them.
- **The World Index: "Show the way" where "Warp here" was.** It locks that world from any distance, so the arrow and the distance lead there; the player flies. It is open at every chapter (warp was shut until chapter 7). "Copy link" stays.
- **Cards and links still teleport**, with the same flash and burst of sparks on arrival.
- **Chapter 7 is "Voyager".** Reached as before, by finishing Explorer. It opens: no leash at all, and a mana cap that grows by 50 a day with each level, up to 2,500. Your journey says "Fly without limits · more mana every level".
- **Privacy** no longer lists "a warp" among the ways a world was found (it never was one: the record has only flying and links).

### How it is made

- `src/systems/TargetLock.ts` (it was `WarpSystem.ts`; the object is `targetLock`) keeps the lock and loses the charge, the leap, the chapter gate and the "not yet" notice.
- `src/components/ArrivalEffect.tsx` (it was `WarpEffect.tsx`) keeps the arrival flash that `TeleportSystem` asks for; the charge streaks and the leap flash are gone.
- Nothing in `src/`, `shared/` or `server/` is named after warp any more, except the two stored columns below, the old binding name that is still read, and comments that say what a thing used to be. `scripts/video/warp.mjs` is not about this: it bends the page's clock for the video recorder.
- The input action `warp` is `sprint` (`src/systems/InputManager.ts`, `shared/keybindings.ts`), live inside a world only. A key a player chose for it is stored under the old name on their device; it is read as their sprint key, so nobody loses a binding.
- `shared/progress.ts`: chapter 7's name and what it opens; `WARP_CHAPTER` is `VOYAGER_CHAPTER`; the view's `warpUnlocked` is `voyager`. `shared/crdt-schema.ts`: `levelsSinceWarp` is `levelsSinceVoyager`; the mana cap's rule is unchanged.
- **Stored fields keep their names: no migration.** The `progress` table's columns `warp_at` and `level_at_warp` (and the same two in `progress_before_village`) still hold when chapter 7 was reached and the level then. A comment on the table says so.
- `shared/actions.ts` loses its planned `sim.warp` action (49 actions now, not 50).

### Readings by engineering (not Alex's words; say if any is wrong)

1. **"Show the way" in the World Index.** The decision says "Warp here" goes. What is built is that button without the leap: it locks the world and the HUD points to it. Without it a found world far away can only be reached by reading its coordinates. Taking the button out altogether is a few lines.
2. **"Show the way" is open at every chapter.** A player on the leash can be shown a world the leash will not let them reach yet (one they came to by card); the leash's own notice then says why.
3. **Shift does nothing in space.** It is free for something else; nothing was put on it.
4. **Chapter 7's line in Your journey** is "Fly without limits · more mana every level", the old line without "Warp anywhere".
5. **The leash's notice at chapter 6** said "This is as far as you go before warp"; it says "…for now. Finish chapter 6 (Explorer) to fly without limits."

### Checked

- Typecheck, lint (only warnings that were there before), 399 shared tests, the sync-service's tests. A new test: a sprint key stored under the old name carries over.
- A new walkthrough, `scripts/verify/rig/check-no-warp.mjs`, in the rig's browser (software drawing) at **390 × 844, 360 × 740, 844 × 390 and 1440 × 900**, as a saved player at chapter 5: no WARP button; no Shift key cap on desktop; holding Shift for 3.5 s moves nothing; the World Index's detail has "Show the way" (44 px high, on screen once scrolled to), enabled; tapping it closes the index, names the far world (413 u away, out of lock range) on the target chip, leaves the star where it was and keeps the lock; Your journey says Voyager; no text on those screens says "warp". Screenshots looked at for the phone and desktop sizes.
- `check-world-pointer.mjs` (the pointer to the locked world, four sizes): 99 checks pass. **6 fail, all in one step and all on the count of frames**: "flying at a steady speed with THRUST held" wants at least 8 drawn frames in its window and got 3 at the phone size and 6 at desktop (it passed at the small and landscape sizes in the same run). No frame was out of step and the speed held. That is a check that measures time on a machine that was drawing about a frame a second with two other runs on it; a faster machine is the judge of it. Neither the game nor the check was changed for it.
- `check-card-link.mjs` (a card for a new player and for a returning one): 7 of 7 pass. The arrival by card is untouched.
- `check-firstlight.mjs` at the phone size (the tutorial from the first tap to flying, with the pointer to the card's world, which is a lock with no range): 75 of 75 pass.

### Not checked

- **Production's `progress_before_village`** (item 3 of the task: that nobody had reached chapter 7). The engineering agent cannot read production's database, and the insights service does not hold the ladder. The count comes from `SELECT COUNT(*) FROM progress_before_village WHERE chapter >= 7;` and, for today, `SELECT COUNT(*) FROM progress WHERE chapter >= 7;` on the game server. If either is not 0, those characters keep chapter 7 and its rewards; they lose only the leap.
  - **2027-01-01, answered on the task (AWE-151) by Alex's Claude session, which can read production:** both counts were 0. `progress_before_village` was read on 2026-12-29: no row at chapter 7. `progress` was read the same evening, after the reset: no row at chapter 7. Neither was read again on 2026-12-31, the day Warp was removed, so the second count was two days old that day. The first is a copy that does not change. The engineering agent did not read either itself.
- A real phone, and a machine with a graphics card (the rig here draws about a frame a second: it shows what is on the screen, not how it feels).
- A gamepad. Its X button in space is now unmapped; the change is two lines and was read, not played.
- The music by ear: the swell on a charge and the bloom on a leap were removed with their inputs; nothing else in the music changed.
- A browser tab that was open before the deploy keeps the old code, warp included, until it is loaded again.

### The second piece: names and documents (2026-12-31)

- The renames above, by search and replace; the walkthrough scripts that reach into the lock follow the new file name. Checked: typecheck, lint, the build, the shared and sync-service tests, and `check-no-warp.mjs` and `check-card-link.mjs` again after the rename: 61 of 61 at four sizes and 7 of 7.
- Dated notes, not rewrites, where an older document states warp as a rule: [Phase 04](./04-navigation-controls.md) (status, the controls table, the Warp Mechanic section, the exit criterion that was never signed off), [Phase 05](./05-mana-economy.md) (the ladder, the gate), [Phase 08](./08-nfc-trading-cards.md) (World Index Warp), [Phase 09](./09-authoritative-flight.md) (warp as a sim action), [Phase 07](./07-genai-creation.md) (the music's live shaping), [ROUGH_DRAFT.md](./ROUGH_DRAFT.md), the README's tables, `HANDOFF.md`, `PLAN.md`, `MASTER_PLAN.md`, `MANA_COSTS.md`, `docs/BUSINESS_PLAN.md` and `docs/mobile-ui/SPEC.md`. Session logs are left as they were written.
- Not touched: `public/proto/mobile-ui.html` (an old design mock-up with a WARP button drawn on it; it is a record of the 2026-10-21 grill, not a page players are sent to) and `docs/research/2026-11-adult-models/reconciliation-inventory.md` (an inventory dated 2026-11).

### For Alex: `ROADMAP.md`

The engineering agent does not edit the design bible. It still describes warp in these places (line numbers as of 2026-12-31): the table of contents entry and the section "Warp Mechanic (K Key)" (39, 496 to 505); the key tables (461, 520, 539, 550); "Teleport vs. Warp" under the cards (596); the World Index ("can be warped to", "World Index Warp", "can now be warped to from anywhere", 624, 625, 638); "by flying or … by warp" (663); "Warp comes last" in the ladder (797); the music ("a warp pulls everything into the charge", 858); and the two decided questions on the World Index's warp rules (954, 955).

### The third piece: with no card, a player starts where they left off (built 2026-12-31)

Alex, on slice 3's readings: *"agree with last one from 4, where they left off"*. Firstlight is for Origin's card and for someone with nowhere to return to.

**What a player meets.** Before, a player who had not finished the required set was put in Firstlight every time they opened the game without a card, at the place of their next step, wherever they had been. Now the game puts them back where they were: at their spot in the village, inside another world, or out in space. The tutorial's card still names their step, and away from Firstlight it offers "Take me there". A player who has finished the required set already started where they left off; nothing changes for them. A first visit still starts in Firstlight.

**How it is made.** `TeleportSystem.handleBootLink`, the branch with no card: it asks `locationStore` for the saved place (`teleportSystem.savedPlace`), and when there is one that counts it calls `firstlight.stayPut()` and leaves the rest to `locationStore`'s `restore()`, as for any returning player. `stayPut()` also stops the late landing (a ladder that answers after the start has decided). The saved place is read once per page now, not twice.

**A start that could only be decided late.** The app gives its sign-in 5 s and then starts the page as a guest; on a slow phone or a crowded network the player is known only after that. The start has then found no saved place (a guest has none), and the late landing in `firstlight.ts` used to put the returning player in Firstlight after all. It now asks first (`setReturnHook`): with no card, the player still in space and a saved place that counts, `locationStore` puts them back there; otherwise the landing goes on as before. This was found by the walkthrough on the operations server, where sign-in often runs past its 5 s.

**Readings by engineering (not Alex's words; say if any is wrong)**

1. **A place saved before the player had been anywhere does not count** (`shared/startPlace.ts`). The game saves a place a second or two after the first page load, so a first-timer who closes the tab while the village is still loading has one: the point every new star is made at, in space. Coming back, they would have started out there, never having seen Firstlight. That one point is treated as nowhere to return to. Anywhere else, in a world or in space, counts.
2. **"Where they left off" inside Firstlight is their own spot**, not the starting place of their step. A room of people who come back together stand where each of them stood.
3. **A world that is gone**: the player starts in space where their star was parked beside it (the rule the saved place always had).
4. **Guests** (no session at all) are as before: no tutorial is read for them, and their place is kept for the tab's life only.
5. **The late start moves the player after a few seconds in space**, as the late landing in Firstlight already did. If in those seconds they have gone into a world, or a card has arrived, they are left alone (a world other than Origin: the late landing takes them to Firstlight, as before).

**Checked.** Typecheck, lint, the shared tests (four new, for the rule in reading 1). A new walkthrough, `scripts/verify/rig/check-left-off.mjs`, phone size, three first-timers: one walks to another spot in the village and comes back to it; one left off far out in space and comes back there, and the card's "Take me there" takes them to Firstlight; one had only the fresh starting point saved and starts in Firstlight. 10 of 10, at normal speed and again with the page's CPU divided by 4 (`SLOW=4`), which is how a start that is decided late was tried on purpose. Which of the two starts a given run took is not recorded; the late one was certainly taken in the run that found the fault. The same script run against the old start fails the first two cases, so it does test the change. `check-card-link.mjs` and `check-firstlight.mjs` (phone) again: 7 of 7 and 75 of 75.

**Not checked.** A real phone. A second device (the place is read from the server there; the walkthrough's browser also had its own copy). The other screen sizes: nothing new is drawn. With task AWE-150 (a first-timer's card lands in its world), which was not merged when this was built: the two change different branches of the same function, and the case "left off inside a card's world" is what case B stands in for.

### Still to do

- **Production's count** of characters who had reached chapter 7 (above, under "Not checked"): for someone who can read production's database.

## A guided first use of each making tool (built 2026-12-31)

**Status:** built by the engineering agent (task AWE-149) in one pull request. Alex, 2026-12-31, on reading 1 of slice 4 ("a teacher shows; the doing happens outside"), asked whether show-and-send is enough: *"I mean, we do technically need the guided first use anyway, right? I'd say just build it."* The session record's count of how far each guide got was a second, smaller pull request (#59): Alex, 2027-01-01, *"Merge 59, 62, and 50"*; live since that day.

### What a player meets

1. **A teacher's "Show me" now begins a guide.** The teacher's sheet says where to go, as before; when it closes, the tutorial's card is back in its place with the first step of that tool's guide, and it goes out of the door with the player.
2. **One step in hand, and no "Next".** Doing the thing moves the card on, as in the required tutorial. The steps:

   | Guide (teacher) | Steps | Ends when |
   | --- | --- | --- |
   | Plant a world (World) | go out to the stars · fly to a spot and open Plant · name your world · step inside it | the player stands in the world they planted |
   | Plan (Terrain) | step inside your world · open Plan · describe the land · shape the land | the ladder ticks "shape a world's terrain" |
   | Create (Making) | step inside your world · open Create · describe one thing · it is being made | the ladder ticks "make an object" |
   | Games (Games) | step inside your world · open Game · set up a game and save it | their world has a saved game |

3. **An unsaved player is asked to save first**, with the Save button on the card (making needs a saved player). Saving loads the page again; the guide carries on where it was.
4. **"In a world of the player's own."** Plan, Create and Games send the player into the newest world they planted, with a button on the card: **Take me to *its name***. With no world yet, the World teacher's guide comes first (it begins by itself if Plant is open to them; otherwise the card offers **Take me to the World teacher**).
5. **While a tool's sheet is open, the sheet says the step**, in one strip at its top, and the card stands aside: a card over a sheet would cover the field the step is about. On a phone Make opens the Library first, so the Library carries "Tap Plan in the row above."
6. **It says goodbye once** when the tool has been used ("This world is yours", "The land is shaped", "You made something", "Your world holds a game"), with Close.
7. **"I know this"** on the card puts a guide away without a word (someone who has played before). A player who taps "I've played before" never meets a guide: no teacher shows them anything. The teacher can begin a guide again: once a tool is shown and not yet used, their sheet has **Guide me**.

### How it is made

| Part | Where |
| --- | --- |
| The guides as data: each tool's steps, which step is in hand from where the player is and what is open, the words for a thumb and for keys, the goodbye, the numbers | `shared/guides.ts` (pure; `shared/guides.test.ts`) |
| Which guides this browser has begun and ended; the step in hand | `src/stores/guideStore.ts`. Kept in the browser's local storage (`aweborn.guides`), sent nowhere. Privacy's "On your device" says so, in the same pull request |
| Keeping the step current (the ladder, where the player is, the open sheet, Plan's plan, Create's making, the world's game) | `src/systems/guides.ts`, on the pattern of `src/systems/firstlight.ts` |
| The card | `src/components/GuideCard.tsx`: the tutorial's own card and place (`.tutorial-card`), loaded with the late interface |
| The strip inside a sheet | `src/components/GuideLine.tsx`, in the Plant sheet, Plan, Create, the Game tab and the Library |
| Beginning a guide | `src/components/TeacherSheet.tsx`: "Show me", and "Guide me" for a tool shown earlier |

A guide is finished by **the ladder's own step** (`shared/progress.ts` → `TOOL_STEP`), so the guide, Your journey and chapter 5 cannot disagree. Nothing new is stored about a player and the server is unchanged.

### Readings by engineering (not Alex's words; say if any is wrong)

1. **A guide begins only from a teacher** ("following on from its teacher in Firstlight"). Someone who used "I've played before" has every tool open and no guide; they can still ask a teacher for one.
2. **"A world of the player's own" is the newest world they planted.** A world they only help to build counts as a place to do the steps if they are standing in it, but the card never sends them to one.
3. **The World teacher's guide plants out in space**, not a portal inside another world (Plant does both). A player inside some other world is told to leave it first.
4. **One guide in hand at a time, the world first**, then Plan, Create, Games, whatever order the teachers were visited in.
5. **Which guides are begun and ended is kept in the browser, not with the player.** On another device a guide does not follow; the tool is open there all the same, and the teacher's "Guide me" begins it again. Keeping it with the player would be one more stored fact about them.
6. **Games has no step on the ladder** (slice 4, reading 6), so its guide ends when the world the player stands in has a saved game, any game. It does not walk them through marking places or playing a match; the Game tab's own "to do" count does that.
7. **Create's guide is finished by a made object** (the ladder's step), not by a picture or a sound. Someone who makes a picture first is brought back to "Open Create".
8. **The wait while a thing is made is one plain line** ("This takes a minute or two…"). The awe-gathering mini game is where that line would give way (below).
9. **The words are engineering's draft**, fixed text like the teachers', and say nothing of giving (a tested rule).

### Planned, not built

- **A guided first use of making a model from scratch, including the awe-gathering wait, and of making an NPC** (Alex, 2026-12-31: *"Eventually the 'collect the awe' minigame might be represented as that is a difficult piece to understand the first time someone creates something. There needs to be a guided first use on creating models from scratch or NPCs for that matter."*). They wait for those features to be in the game: [the creative studio's note](../docs/research/2026-11-creative-studio/README.md#a-guided-first-use-for-making-a-model-and-making-an-npc-alex-2026-12-31). They are two more entries in `shared/guides.ts`; Create's "it is being made" step is the one the mini game replaces.

### The session record counts each guide (pull request #59, live 2027-01-01)

It changes what a session record holds, so it waited for Alex and Privacy moved with it. Alex, 2027-01-01: *"Merge 59, 62, and 50"*. Its own deploy failed and was rolled back, and so did the next (the game server was down about 3 minutes each time): pull request #50, merged minutes after it, asked for host port 1241, which another pod already holds. Nothing in #59 was at fault. Both went live with the deploy of 0c3d5e3 the same afternoon, which moved that port to 1242.

- **What is kept:** four small numbers on the session's one record, `g_plant`, `g_plan`, `g_create`, `g_game`: the furthest step of each guide that this session had in hand. 0 is "not in hand this session"; then the step's place in its guide from 1; one more than the last step once the tool has been used. It is the same kind of number as `tut_step` for the required tutorial, and it holds no words, no world and no name. "I know this" leaves a guide's number where it was.
- **Where:** `shared/session-report.ts` (the report and its cleaning: anything out of range is cut to the guide's length), `src/lib/sessionTelemetry.ts` and `src/systems/guides.ts` (the page notes the step), `server/sync-service/src/play-sessions.ts` (four columns that default to 0, added to an older table in place; a later report of the same session keeps the larger number), `server/sync-service/src/insights-db.ts` (copied to the insights database with the rest of the session), `docs/telemetry/README.md` (the dictionary row).
- **Privacy:** "How a session went" names it: "how far through the guide to each making tool".
- **The number it is meant to move:** the share of sessions that begin a guide and reach its end, per tool.
- **Checked:** typecheck (site and sync-service), lint, the shared tests, the sync-service's tests (316 pass; new ones: the four numbers are stored, a later report keeps the larger, an out-of-range number is cut, an older table gains the columns, the insights copy carries them). `check-session-telemetry.mjs`: 20 of 20, each guide reads 0 for a player no teacher has shown anything. `check-guides.mjs` at 390 × 844 with one check added: after the four guides the database holds plant 6, plan 6, create 6, game 5 (finished is one past the last step); 185 of 185.
- **Not checked:** that the four numbers arrive in production's table: the deploy succeeded, the server answers and Privacy's new sentence is on the live page, but the engineering agent cannot read that database or the insights numbers. Before the merge, also not checked: production's table gaining the four columns (the same `ALTER TABLE … ADD COLUMN` path as the columns before them, tested on a table made the old way; it cannot be undone by a deploy, but an unused column with a default harms nothing); the insights service reading them on its real schedule; a session from a page loaded before the deploy (it sends no guides: tested to read as 0).

### Checked

- Typecheck (the site and the sync-service), lint (only warnings that were there before), the production build, the shared tests (368, seven of them new in `shared/guides.test.ts`: every guide's steps in order from any state, the words for a thumb and for keys, no word of giving). The sync-service's own tests ran before the rebase onto the warp removal (313 pass); this change does not touch the server.
- A new walkthrough, `scripts/verify/rig/check-guides.mjs`, in the rig's browser (software drawing) at **390 × 844, 360 × 740, 844 × 390 and 1440 × 900**: 184 checks at each phone size and 175 at desktop, all pass. It was run again at 390 × 844 after the rebase: 184 of 184. It walks a first-timer from the World teacher's "Show me" through saving (the guide is still there after the page loads again), out to the stars, the Plant sheet, a named world and the goodbye; "I know this" and the teacher's "Guide me"; then Plan, Create and Games in that world, and a reload at the end. At each step it measures that the card or the strip is on screen, does not cover the joystick, the action buttons, the dock or the field the step is about, that buttons are at least 44 px, and that nothing scrolls sideways.
- The older walks at 390 × 844 with the guides in: `check-teachers.mjs` 63 of 63, `check-firstlight.mjs` 75 of 75, `check-make-on-ground.mjs` and `check-creator-path.mjs` pass. `check-plan-sheet.mjs`: 32 pass and 2 fail, the same two that fail on `main` without this change (the Plan sheet over the brake and enter buttons on a phone, and over the dock in landscape).
- What the checks changed in the build: the Game tab's strip sits inside the tab's body (beside Save it broke the phone's grid); the Library says "Tap Plan in the row above" (it said "Tap Make" with Make open); the card moves under a running match's bar, and under Create's row of makings in landscape; it hides while a level toast is up; the Games step's words were shortened for 360 px.

### Not checked

- **A person.** Nobody has walked a guide; whether the steps are the right ones, and the words, is Alex's to say (nine readings above).
- **A real phone**, and a machine with a graphics card. The rig draws about a frame a second here, and another run of the engineering agent was using the same machine all day.
- **The real planner and the real maker.** The walkthrough answers Plan's and Create's requests itself (a fixed plan; a small model after a few polls), and it sets the ladder's "make an object" step in the app's view by hand, because in the rig no worker turns a made model into that step. The step itself is slice 2's and is tested there.
- **One thing seen and not explained.** In two of three landscape runs before the last, the page did not show the game it had just saved within about 40 seconds, though the server had saved it, so the Games guide did not end in that run. The next landscape run passed on the same code, and so did a script doing only that step. Read as the rig's slow sync under load, not shown to be. If a player saves a game and the card still says "set up a game", this is where to look (`src/systems/guides.ts` reads the world's game from the app's copy of the world).
- **The Plant sheet in landscape scrolls**, as it did before; the strip adds about 50 px to it. The checks scroll to what they measure there.
- **Another device.** Which guides are begun is in the browser (reading 5); nothing was run with two browsers.
- **Insights.** Whether guides are finished can be read from the numbers only once the count below is in.

## Change of 2026-12-31: a card opens its own world; a way back to Origin; Origin counts as a world

**Status:** built by the engineering agent (task AWE-150) on Alex's three decisions of 2026-12-31 ([Decisions](#decisions)). Where this section and a slice above differ, this section is how the game works now: slice 3's points 1, 6 and its readings 8 and 9, and slice 1's reading 4, are replaced.

### What a player meets

1. **A card for a world opens that world, for a first-timer too, on the first tap.** Only Origin's card, and a visit with no card by someone with nowhere to return to ([they start where they left off](#the-third-piece-with-no-card-a-player-starts-where-they-left-off-built-2026-12-31) otherwise, so a first-timer who comes back without the card is in the card's world again), lead someone who has not finished the required set to Firstlight. The tap does not wait for the ladder to be read, and nothing moves the player to Firstlight afterwards.
2. **In that world the first three steps are prompted** (walk, sprint, jump), on the same card as in Firstlight's lane, in words that need no light to walk to ("Walk around", "Now sprint", "Jump"), with "I've played before". Every control is on screen there; the one-control-at-a-time start is Firstlight's.
3. **Then the card says "Firstlight teaches the rest"**, with **Take me to Origin** and **Stay here**. "Stay here" puts the card away for that world until the page is loaded again. Nothing forces them out.
4. **A locked tool says where the rest is taught.** Your journey, which a locked tool's tap opens, says "Firstlight, the village inside Origin, teaches the first steps. You can go there from anywhere." with **Take me to Origin**, above "I've played before".
5. **The leash holds them around that world.** Out of the world's door they can fly 150 u around it. Before, Origin's leash grew to take in wherever a card landed, which left a new pilot loose in everything between.
6. **Go to Origin is always there, for everyone**: at the top of the World Index (guests have it too), in ••• More on a phone, in Your journey until the required set is done, and on the tutorial's card. It does what Origin's card does: Firstlight at their step for someone with first steps left (out at the portal when flying is what is left), the Mana Well otherwise. It is not offered while the player is inside Origin.
7. **The card portal inside Origin is open to everyone who has tapped a card.** The seal ("Sealed until you have flown") is gone: a card opens its world on the first tap, so it held nothing back. For a first-timer who went to Origin it is the way back to the world they tapped.
8. **The goodbye after the first flight** says "You can fly. Follow the arrow to a world." "Take me to …" is gone, and the pointer is no longer locked onto the last card's world on the way out of Origin's door.
9. **Going inside Origin is a visit like any other.** It pays the awe of a first visit (twice with someone else there, as everywhere), counts toward chapter 6's visits, and counts in a session's "worlds gone into".

### How it is made

| Piece | Where |
| --- | --- |
| Where a card lands; `goToOrigin()` | `src/systems/TeleportSystem.ts` → `teleportToId`; `src/systems/firstlight.ts` → `stayPut` (a card's page is not moved to Firstlight later) |
| The card's cases: a step in a card's world, "Firstlight teaches the rest", away in space, the goodbye | `src/components/TutorialCard.tsx`; the words in `shared/firstlight.ts` → `ELSEWHERE_TITLES` |
| Go to Origin | `WorldIndex.tsx` (`#wi-origin`), `MoreSheet.tsx` (`#more-origin`), `Journey.tsx` (`#journey-to-origin`), the card (`#tutorial-origin`) |
| The leash has a centre | The rule: `shared/leash.ts` → `leashAt` (tests beside it). The app: `src/systems/leash.ts` → `leashNow`. The flight step: `shared/sim/flight.ts` → `applyLeash`, `SimWorld.leashCenter` |
| The centre reaches the server | `shared/sim/wire.ts`: the input bundle may end with three numbers, the centre, sent only when it is not Origin. A bundle without them is read as before, so pages opened before the deploy keep flying. `sim-host.ts` replays with it |
| Origin's visit | `server/sync-service/src/rooms.ts` → `joinWorld` (the special case is removed); `src/lib/sessionTelemetry.ts` (`worlds`, `t_world`) |
| The arrow to a newcomer's first world | `progress.ts` → `view().newcomer`; `Scene.tsx` → `setNewcomer`; `shared/targetPointer.ts` → `newcomerCanGo` now measures from the leash's centre |
| The seal removed | `OriginInterior.tsx` → `CardPortal`, `Scene.tsx` (interior loop) |

### What item 4 does to the pointer and to Q13's measure (asked in the task)

- **The pointer to a newcomer's first world** hung on "has visited no world" (`stats.visits === 0`). With Origin counted, everyone who starts in Firstlight has one visit before they have seen any other world, so the arrow would have locked onto Origin, the place they had just left, and "Follow the arrow to a world" would have pointed back at the door. **Kept working:** the server now answers "has been inside no world but Origin" (`newcomer`, from the log of what earned awe; one indexed lookup, and only for a character with exactly one visit), and the arrow hangs on that. This is the pointer's own question, not a rule about counting: Origin's visit is counted everywhere.
- **Q13's "entered a world" is no longer a measure of finding a world.** Insights count an entry as the player's own when the first world comes after their first touch. Someone who starts in Firstlight is inside a world the moment they land, before or after their first touch by chance; someone with a card is inside one at once. So from this build "entered a world themselves" is near to "touched the screen before landing" for first visits, and old build against new cannot be compared on it. `tut_step` (how far through the first steps) and time stayed still compare. Alex chose this knowingly (*"we can keep it inside the 'went into a world' number"*); it is written in [the telemetry notes](../docs/telemetry/README.md) for whoever reads the numbers. **If the old measure is wanted back**, the session record would need a second count that leaves Origin out; that is one more number in the record and a line in Privacy, so it is Alex's to ask for.

### Privacy

Not changed. Read against this change: "how many worlds you went into" and "before you first went inside a world" (How a session went), "whether you've seen or visited each one" (Your World Index) and "which world you sighted or visited" (Your progress) all hold with Origin counted. Nothing new is kept on the device: where the leash is centred lives in the page's memory and goes with the tab.

### Readings by engineering (not Alex's words; say if any is wrong)

1. **The room around a card's world is 150 u** in chapters 1 to 5. It is the margin a card's arrival was already given. In chapter 6 it is as wide as Origin's own leash for that chapter, so the Explorer flight is not cut short by a card.
2. **"Leashed to that world" is done as: the leash moves only when the world is outside Origin's.** A card for a world inside the Frontier changes nothing: the player is inside Origin's leash and stays on it. Outside Origin's leash, the player is held by whichever of the two (Origin's, the room around the place) they are in or nearest. So a slip past Origin's edge is eased back to Origin, never across the universe to a card's world.
3. **The same holds for a saved place the game puts a player back at**, which used to widen Origin's leash the same way. Where a player who has moved on starts with no card was open when this was built and was decided the same day (where they left off; task AWE-151): the leash holds them around that place.
4. **Go to Origin costs nothing and has no cooldown.** Alex: *"We'll figure out how to settle that when it becomes a real problem."*
5. **With no ladder to read (a guest, an outage), Go to Origin goes inside**, to the well. A card's first visit with no ladder still stops at the portal, as before.
6. **The steps after the first three are not prompted in a card's world** (Claude's reading in the task: Firstlight teaches the rest). They still count there, as they always did anywhere: placing something, leaving the world and flying tick the ladder wherever they are done. So a first-timer can finish the required set without ever seeing Firstlight, and then meets the four teachers' locks.
7. **In a card's world every control is on screen from the start.** Hiding all but the move stick, as the lane does, would hide the world's own things to do from someone who tapped a card to see it.
8. **The awe for going inside Origin is paid on the first entry after this build, to existing players too**, once each. Nobody is paid for an entry made before it.
9. **Origin's card still comes onto a device when the portal is first seen**, with its reveal, not when the player first stands inside. A full-screen card reveal over the first step in Firstlight would be in the way. The server has the visit either way.
10. **The newcomer's arrow needs a world inside the leash.** With none in reach it rests on Origin, as before this change.
11. **A late ladder also moves a first-timer who is already inside Origin.** Found while checking: Origin's card, opened by a browser that has been here before while the ladder took more than six seconds, put a first-timer at the well with "Walk to the light" on screen and no light near; the late landing only fired for players outside Origin. It now fires inside Origin too, once, within the same two minutes.
12. **Beside the card portal the use button is on screen at every step of the tutorial.** The tutorial hid it on a phone until the door step, which was right while the portal was sealed for a first-timer; the walkthrough found the portal said ENTER with no button to press.

### Checked

All on the operations server, in headless Chrome with software drawing, on the code as rebased onto `main` after pull requests #56, #57, #58 and #60. After #60 was merged in, these were run again: typecheck, lint, the tests, the build, and at phone size `check-firstlight`, `check-card-link`, `check-origin-inside` and `check-left-off`. The other three sizes of `check-firstlight`, `check-ladder-locks` and `check-teachers` were last run before #57, #58 and #60 were merged in.

- Typecheck (site and sync-service), lint (no errors), every shared test (419; `shared/leash.test.ts` is new, 7), the sync-service tests (315; one new: Origin pays a first visit once, counts, and the newcomer answer).
- `scripts/verify/rig/check-firstlight.mjs`, rewritten to the new behaviour, against the real server and app: **passed at 390 × 844 (113 checks), 360 × 740 (113), 844 × 390 (113) and 1440 × 900 (101).** What it walks:
  - A first-timer with Origin's card: Firstlight as before, step by step, to the first flight; nothing says "sealed"; being inside Origin shows as one visit and the server still calls them a newcomer; the goodbye has no "Take me to …"; the session's record says step 8 and one world gone into (Origin).
  - That player's next tap on a world's card opens it; ••• More has "Go to Origin" (44 px); the World Index has it on screen, 44 px, clear of the close button; it lands them inside Origin at the well; inside Origin it is not offered.
  - **A first-timer with a world's card lands inside that world**; the card says "1 / 7 Walk around" with every control on screen, covers no control, takes under a quarter of the screen; walking, sprinting and jumping tick there; then "Firstlight teaches the rest" with "Take me to Origin" (44 px) and "Stay here"; nothing has moved them; the leash is centred on that world with radius 150 and a slip past Origin's edge would still be eased to Origin; "Stay here" puts the card away; a locked Create opens Your journey with what unlocks it, where it is taught and "Take me to Origin" (on screen, 44 px), which lands them inside Firstlight's gate at the block step; the card portal names their world, shows ENTER on a phone at that step, and leads back into it; their session counts three worlds gone into.
  - A first-timer with no card still starts in Firstlight, and "I've played before" ends it for no awe.
- `check-card-link.mjs` (updated): 10 of 10. New in it: a first-timer's card for a world far beyond the Frontier (over 1,000 u out) lands inside it on the first tap, the leash is centred on that world (radius 150), and eight seconds later nothing has moved them.
- `check-origin-inside.mjs`: 49 of 49. `check-ladder-locks.mjs`: 26 of 26. `check-teachers.mjs`: 63 of 63. All three at phone size.
- The production build (`vite build`) completes.
- `check-left-off.mjs` (the walkthrough of "starts where they left off", from pull request #60), phone size: 12 of 12, after its case B was rewritten here. It used to move a first-timer's star by hand to an empty point 384 u out. The server refuses a jump like that and puts the star back (it accepts an arrival beside a world, or a distance the star could have flown), so the case depended on timing: on unchanged `main` it failed once on this machine, on the restore; on this branch it failed every time, because the leash now eased the star back to Origin's edge before the place was saved. No real player gets to a place that way. The case now does what a real first-timer does: taps the card of a world 2,500 u out, lands inside, leaves by the door, closes the tab; with no card they are back beside that world, the leash is centred there (radius 150), and the tutorial's card takes them to Firstlight.
- What the runs found, fixed here: readings 11 and 12 above; the World Index button measured 42.7 px while the panel was still scaling open (it is laid out at 44; the check now reads the laid-out size).
- **Runs that do not count:** the first run was lost when another engineering run restarted this rig copy under it by mistake; three more stopped on faults in the script itself (a tap before the dock was drawn; a ten-minute limit; the rig loading the page a second time without the card after a slow sign-in, which rightly starts a first-timer in Firstlight). Each was fixed in the script and the whole walkthrough run again.

### Not checked

- **No person has seen it, and not on a real phone.** Every size is headless Chrome on a server that draws a frame or two a second. A faster machine is the better judge of anything drawn or timed.
- **The pull itself at the edge of a card's world's leash, flown in a browser.** That the leash is centred on the world is read from the running app; that the flight step eases a player back to a centre that is not Origin, and that the centre survives the trip to the server, are unit tests. Nobody flew to the edge, and a correction from the server at that edge was not provoked.
- **A page opened before the deploy against the new server, and the other way round.** Servers deploy first. An old page sends bundles without a centre and is read as before (tested). A new page never meets an old server unless a deploy is rolled back; an old server would drop the bundles that carry a centre, and a player held around a card's world would then see their flight corrected back.
- **The arrow to a first world after leaving Origin's door, on a world in reach.** The rig's Frontier is 100 u and its planted world lay further out, so the lock rested on Origin, as the rule says. That the app still calls them a newcomer after Origin's visit is checked; the pick itself is the unit test in `shared/targetPointer.test.ts`.
- **`check-world-pointer.mjs`, `check-session-telemetry.mjs`, `check-guides.mjs`, `check-no-warp.mjs` and the other rig scripts** were not run on this branch. The first two touch what changed here (the newcomer answer, `worlds`).
- **Awe for Origin's first visit on production's data.** Read from the code: an account that has only sighted Origin is paid once on its next entry.
- **Chapter 6's leash around a card's world** (as wide as Origin's own): by the rule's tests only.
- **Load.** One indexed lookup was added to reading a character's progress, and only for a character with exactly one visit; the input bundle grows by 24 bytes only while a player is held around a place that is not Origin. No load test was run.

### For Alex

- Readings 1, 2 and 6 first: how much room around a card's world, and that a first-timer can finish the required set without seeing Firstlight.
- Q13: "entered a world" no longer measures finding one (above). Say if a count that leaves Origin out is wanted back.
- Where a player with no card starts was decided and built the same day (where they left off; task AWE-151, pull request #60). This change was rebased onto it; the two were checked together with `check-left-off.mjs` (under Checked).


## Decisions

| Date | Decision |
| --- | --- |
| 2026-12-31 | **Warp is removed.** Alex, minutes after raising it as an idea (row below): *"Let's remove warp. We want it to feel vast!"* The way to Origin that is always there stays (his exception), and cards and links still teleport. **Claude's recommendations, built unless Alex says otherwise (all easy to change later):** chapter 7 keeps its place and its other rewards under a new name, **Voyager**: no leash at all and the mana cap that grows with each level; it is reached as before, by finishing Explorer. Nobody had reached chapter 7 when the ladder was started again (the highest was 6), so no player loses a warp they had. The K-warp, "Warp here" and the World Index's "can warp there" go; warp effects on arrival by card or link stay. Sent to engineering (task AWE-151). |
| 2026-12-31 | **The readings are closed.** (4) A player who has moved on and opens the game with no card starts **where they left off**, not in Firstlight (Alex: *"agree with last one from 4, where they left off"*). **The other readings of slices 1 to 4 are accepted as built**, as a batch (Alex agreed to that at the start: build details, accepted once the nine that needed his word were answered). What changed is in the rows of this date; everything else in the four "Readings by engineering" lists stands. |
| 2026-12-31 | **Q1 taken back: a first-timer's card lands them in that card's world, not in the village.** Alex, on slice 3's reading 8 (the card's world reached only by leaving Origin and flying; "Take me to …"): *"I reallllly dislike how the card isn't taking them to the place unless they leave Origin and learn to fly... something needs to change here"*, then: *"Let me take back that earlier decision that a first-timer's card should land them in the village. If they use the origin card they should go, but a first-timer's card should land them in that world and they'll be leashed to that world."* So: **only the Origin card (and a visit with no card) leads a first-timer to Firstlight**; any other card puts them inside its world on the first tap, and the leash holds them around that world. **Getting back to Origin** (his lean, not yet a rule for everyone far out): *"Origin might be an exception, where you can always teleport back to the Origin... We'll figure out how to settle that when it becomes a real problem."* Built as: a way to Origin that is always there. Sent to engineering (task AWE-150). |
| 2026-12-31 | **(Decided the same day: row above.) An idea first: no Warp at all.** Alex: *"I have been considering getting rid of Warp entirely because I think it defeats some of the 3d virtual space that players will create across the cosmos"*, with Origin as the exception and cards as the way to teleport (*"I guess they'll need some cards to teleport!!!"*). Nothing is removed. What it would touch: chapter 7 ("Warp") and its unlock line in `shared/progress.ts`, the K-warp and "Warp here" (`WarpSystem`), the mana cap that grows per level since warp (`shared/crdt-schema.ts`), the World Index's "can warp there", and what the top of the ladder is for once the wider leash is its only reward. |
| 2026-12-31 | **Alex's answers on engineering's readings (slices 1 to 4).** (1) Slice 2, reading 6, the reset: keep it; *"we can get rid of that backup if we want. We're not going back."* (the copy table may go; it stays until he says drop it; with "I've played before" a player is back at chapter 5, so only the 3 characters that had reached chapter 6 lost anything). (2) Slice 4, reading 1, teachers only show: **build the guided first use now**: *"we do technically need the guided first use anyway, right? I'd say just build it... There needs to be a guided first use on creating models from scratch or NPCs for that matter."* The four making tools now (task AWE-149); models from scratch (with the awe-gathering wait) and NPCs when those are in the game. (3) Slice 3, reading 4, the size: Origin stays 40 m: *"It was plenty big enough in my playthrough"*. (4) Slice 3, readings 1 and 2, who lands in Firstlight: yes for the Origin card and no card; **open:** where a player who has moved on to another world starts when they open the game with no card (*"they still land there"* can be read both ways; asked). (6) Slice 1, reading 4 and slice 3, reading 9 **changed**: going inside Origin is entering a world like any other: *"we can keep it inside the 'went into a world' number, and it can give awe. It doesn't need those special rules."* (7) Slice 2, reading 4: "I've played before" pays no awe and guests may tap it: *"perfect, and that enables them to hit the 'teleport to last tapped card' without having to do the tutorial over again"* (so in the code: the card portal is sealed only while the required set is not done). (8) Slice 1, reading 6, the well's level in words: *"agreed"*. (9) Slice 1, reading 5, building in Origin by the admin token: yes. The other readings are build details, to be accepted as a batch once (4) is answered. |
| 2026-12-31 | **Two readings confirmed by Alex** (in the project chat, *"1 yes"*, *"2 yes"*). **1. The reset (Q5) wiped only the tutorial ladder**, not worlds or creations. **2. "Private first" (Q4)** means the first steps alone, then a path into the shared village. The same day he began going through engineering's readings of slices 1 to 4, which he had postponed until every slice was in; all four are live. |
| 2026-12-29 | **"I've played before" opens the four making tools as well as the required set.** At the review of slice 4, Claude: the start-again left every existing player at chapter 1, so the rule that keeps a used tool open protected almost nobody, and a veteran would have to visit four teachers; recommended counting all four as shown. Alex: *"Yes, please make those updates."* New players who do the steps still meet the teachers. Characters already past the required set when slice 4 arrives keep their tools ([slice 4, readings 3 and 5](#slice-4-the-optional-tutorials-built-2026-12-29-live)). |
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
| 2026-12-31 | **A card opens its own world; a way back to Origin; Origin counts as a world** (task AWE-150, built by the engineering agent on Alex's decisions of that day). A first-timer's card for a world lands them inside it on the first tap, with the first three steps prompted there and the leash holding them around that world; only Origin's card and a visit with no card lead to Firstlight. "Go to Origin" is in the World Index, ••• More, Your journey and on the tutorial's card. The seal on the card portal and "Take me to …" are gone. Going inside Origin is a visit like any other: awe, the count of visits, the session's worlds. The arrow to a newcomer's first world was kept working by asking for a world other than Origin; Q13's "entered a world" no longer measures finding one. Privacy is unchanged. Walked in a scripted browser at four sizes; no person, no real phone. [The section](#change-of-2026-12-31-a-card-opens-its-own-world-a-way-back-to-origin-origin-counts-as-a-world). |
| 2026-12-31 | **With no card, a player starts where they left off** (task AWE-151, third piece): also with the required set not done; Firstlight is for a first visit and for Origin's card. [What a player meets, five readings, what was checked](#the-third-piece-with-no-card-a-player-starts-where-they-left-off-built-2026-12-31). |
| 2026-12-31 | **A guided first use of each making tool, built by the engineering agent** (task AWE-149): a teacher's "Show me" begins a guide, one step in hand on the tutorial's card (inside the tool's sheet while it is open), into a world of the player's own, ended by the ladder's own step; "I know this" puts it away and the teacher's "Guide me" begins it again. Nothing new is stored about a player; which guides are begun is kept in the browser. Nine readings to confirm. Walked in a scripted browser at four sizes; no person, no real phone. The session record's count of each guide was a second pull request (#59), live 2027-01-01. |
| 2026-12-31 | **The names and the older documents follow** (task AWE-151, second piece, pull request #57, merged the same day): `WarpSystem` is `TargetLock`, `WarpEffect` is `ArrivalEffect`; dated notes in phases 04, 05, 07, 08, 09, the rough draft, the README's tables and the plans; what `ROADMAP.md` still says about warp is listed for Alex. [The second piece](#the-second-piece-names-and-documents-2026-12-31). |
| 2026-12-31 | **Warp taken out of the game by the engineering agent** (task AWE-151, first piece, pull request #56, merged and deployed the same day): no charge, no leap, no WARP button, no chapter gate; locking on stays; the World Index shows the way instead of warping; chapter 7 is Voyager; stored column names kept. [What a player meets, five readings, what was checked and what was not](#warp-is-removed-chapter-7-is-voyager-built-2026-12-31). |
| 2026-12-30 | **All four slices are live.** Alex merged slices 2, 3 and 4 (pull requests #40, #41, #42; the last two on 2026-12-30 at 00:24 and 00:27 UTC) and each deploy ended without error. Checked by the engineering agent on 2026-12-30 from GitHub only: the three pull requests show as merged and the three deploy runs as successful. Not checked: the live game itself, the ladder reset on production's data, a real phone, a person. The readings under each slice stand until Alex corrects one. |
| 2026-12-29 | **Slice 4 built by the engineering agent** (task AWE-116), in a pull request on top of slice 3 that waits for Alex (`needs-alex`): four teachers stand in Firstlight (World and Terrain beside the door, Making and Games by the street); each making tool is locked until its teacher has shown it; a locked tool names its teacher and Your journey can take the player there; being shown pays no awe. Nine readings to confirm. Walked in a scripted browser at four sizes; no person, no real phone. |
| 2026-12-28 | **Slice 3 built by the engineering agent** (task AWE-116), in a pull request on top of slice 2 that waits for Alex (`needs-alex`): anyone who has not finished the required set starts in Firstlight, inside Origin, whatever card they tapped; one card on screen says the step in hand; walk, sprint and jump alone in a lane with one control at a time on a phone; through a gate into the shared village; a block on the player's own plot that only they see; out by the door and fly, with the pointer on their card's world; then the card portal unseals. The old controls guide is removed; the session record gains the furthest step reached and Privacy says so. The first layout stood outside Origin's 40 m of ground and the first rig run caught it. [Slice 3](#slice-3-the-required-tutorial-built-2026-12-28-live). |
| 2026-12-28 | **Slice 2 built by the engineering agent** (task AWE-116), in a pull request that waits for Alex (`needs-alex`): the first four chapters are now the required set (walk, sprint, jump; place something; leave; fly); a new player's tools are locked and say what unlocks them; “I’ve played before”; signing in restores the unlocks; existing players start the ladder again, with a copy kept and a way back. Details, seven readings to confirm, what was checked and what was not: [Slice 2](#slice-2-one-ladder-and-the-locks-built-2026-12-28-live). |
| 2026-12-28 | **Slice 1 built by the engineering agent** (task AWE-116): Origin has an inside, with the Mana Well, the Wellkeeper, the card portal and a door; the portal in space is its door; a returning player's Origin card lands at the well; Origin is closed to building except for builders named with the admin token. Privacy gained one sentence (the last card, kept on the device). Details, seven readings to confirm, and what was and was not checked: [Slice 1](#slice-1-origin-has-an-inside-built-2026-12-28). Next: slice 2. |
| 2026-12-27 | Q13, Q14 and the build order decided; Q5 reversed (existing players restart in the village). **Grill closed; released to engineering.** Alex then confirmed the Q5 reset covers the ladder only. Still unconfirmed: the reading of Q4. |
| 2026-12-27 | Q8 to Q12 decided. Open: Q13 (measuring), Q14 (names), and Alex has not confirmed the reading of Q4. |
| 2026-12-27 | Q1b, Q4, Q5, Q6, Q7 decided. |
| 2026-12-27 | Q1 to Q3 decided (see Decisions); Q1b added. |
| 2026-12-27 | Alex opened the idea. Phase file written with his words, what exists, and a 14-question grill queue with recommended answers. No code. |

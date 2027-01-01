# Playtest log

Alex's notes from playing on a phone, kept here so any session can pick them up.
Newest first. Each item: what happened, where, what the code says about why, and a fix
idea. Status: ⬜ open · 🟡 in progress · ✅ fixed (with commit).

Earlier playtest rounds are in the Phase 07 session log (2026-11-02, 2026-11-06).

## 2027-01-01 · A friend play-testing on a phone (iPhone Safari, upright, aweborn.org)

Four e-mails to hello@ on the morning of 2027-01-01 from one tester, with five screenshots (not in the repository; Alex has them). Alex, 2027-01-01: *"two of my friends working through play tests this morning ... sent a bunch of feedback to hello@aweborn.org that you should route to engineering to address the feedback."* Task AWE-173 (item 5: the same tester at a keyboard that afternoon, task AWE-180). Ordered by what hurts a new player most; one pull request per item. What the code says was read on `main` that day, not seen on a phone.

1. ✅ *(2027-01-01, the round's second pull request. Checked in the rig at 390 × 844, 360 × 740, 844 × 390 and 1440 × 900 with `scripts/verify/rig/check-continue-planning.mjs`, software rendering; not seen on a real phone, and no planner turn was sent: the rig has no gen AI.)* **A world's plan can't be continued after reopening it (a dead end).** A friend play-testing: *"after i send an initial world prompt, if i re-open the world planner conversation, im unable to continue the conversation and further terraform and shape the world, tapping the suggested prompts also does not work."* The screenshot shows the sheet "How … was made / Maker 1 with the world planner": the first prompt, the planner's reply, three suggestions in dashed outlines, and no input box.
   **What the code says:** that sheet is the record (`MakingOfPanel`, opened from the story stone), read-only by design (Alex, 2026-11-02); its suggestions are list items, not buttons. The live planner is `PlannerPanel` (Make ▸ Plan), which loads the player's last conversation in that world again. So the tester reopened the record, not the planner, and nothing told them so.
   **Fix:** the record stays read-only, and says so to the people who can do more.
   - **"Continue planning"** is pinned at the bottom of the record for the world's creator and builders, with the line *"This is the record. To add to it, go on in the planner."* It closes the record and opens Make ▸ Plan, which has their conversation. A planner that is locked (the ladder) or sealed (not saved) says so itself, as it does from the Make tab.
   - **The planner's latest suggestions in the reader's own conversation are buttons** ("Answer in the planner:"). A tap opens Make ▸ Plan with that answer in the input. It is **not sent** (Engineering's choice: a turn costs mana, and a tap in a record should not spend it); the player presses send. "Latest" means nothing was said after them; hand edits and manifests after them don't count, which is the tester's case.
   - **Every other suggestion** (older ones, other makers', everything a visitor sees) is plain words: *It suggested: “…” · “…”*. No dashed pills.
   - **Does Make ▸ Plan bring the conversation back?** Yes, checked against the real server with a conversation written into the rig's database: on entering the world, after leaving it and coming back, and after a reload, the Plan tab shows what was said, the reply and its live suggestions, with the input and send button on screen. An answer that was put in the input and not sent is still there after leaving and coming back.
   **Where:** `MakingOfPanel.tsx` / `.css`, `plannerStore.ts` (`sessionId`, `draft`), `PlannerPanel.tsx`.
   **Not done:** a visitor who is not a builder gets no way on from the record (they can open Make ▸ Plan themselves; only makers shape the ground). The record opens at its top, so on a long history the live suggestions are a scroll away; the button is always in view.

2. 🟡 *(2027-01-01, the round's fourth pull request: built and deployed, **not tried with a real model**. The server's side is checked by 6 tests with the makers stubbed; the Life sheet by `scripts/verify/rig/check-animate-pose.mjs` at 390 × 844, 360 × 740, 844 × 390 and 1440 × 900 with the server's two routes faked. The rig has no gen AI, so no picture was looked at, no model was remade and no rig was made. It stays open until someone animates a posed model on the live site.)* **Animating a finished static model mangles it.** A friend play-testing: *"attaching animations and rigging to a static model make the animation and model really messed up ... the model should be animated from a T pose."* Three screenshots: a character the planner made (a maid holding a tray of cakes on one raised hand, the other hand at her cheek) after "animate" in the Life panel: limbs stretched and smeared, an arm through the torso, the head folded into the body in one frame.
   **What the code says:** models "meant to come alive" are made in an A-pose (`genai-service` `providers.ts`, `pose_mode: a-pose`), but a model the planner made posed and rigged later (`LifePanel` → the rig job) is rigged as it stands. "Undo animation" exists.
   **Engineering's choice: say so before the rig, and offer to make it again standing ready.** Not chosen: having the planner make every character in an A-pose from the start. A character standing with its arms out is a poorer thing to look at, and most planned characters are never animated; the maid was asked for holding her tray.
   - **Said before anything is spent.** The look the server already takes at a model before a rig (one picture to a vision model, to keep four-legged things from a two-legged skeleton) now also says how a two-legged model stands: at rest (arms away from the body, hands empty) or in a pose. In a pose, nothing is rigged and the Life sheet says: *"This one was made in a pose. A skeleton is fitted to the shape as it stands, so its arms and legs would stretch and fold when it moves. It can be made again from the same words, standing with its arms out, and animated from there. The new one won’t look exactly the same; Undo brings this one back."*
   - **Two ways on, each with its mana on the button.** *"Make it again, then animate · holds up to 110 mana"* (a model, 60, and its rig, 50): the same words go to the maker with `pose: a-pose`, as Make does for a creature meant to come alive; when the new model lands the server puts it in the old one's place and starts its rig. *"Animate it as it is · holds up to 50 mana"*: the rig as before, at the player's word.
   - **The first model is kept.** It stays as the object's still model, so "Undo animation" brings back what the player had, not the remade one. If the remake is in place and its rig did not start, the sheet offers "Put the first one back".
   - **When things fail:** a failed remake changes nothing and draws nothing; if the rig can't start after the remake (no mana left today, the maker down), the new model stays, the sheet says the skeleton didn't start, and Animate can be pressed again.
   **Where:** `minds.ts` (`bodyCheck` → `pose`, `startRemake`, `applyRemake`, the table `animation_remakes`), `LifePanel.tsx`, `erase-player.ts` (a deleted player's remakes in flight go with them).
   **Not certain, and only a real try will tell:** how well the vision model tells a pose from a rest pose (if it can't tell, the model is rigged as before; if it calls a rest pose a pose, the player gets one extra screen and "Animate it as it is"); how much a model made again from the same words differs from the first; and whether a planner-made model's words, which are sent without the plan's art direction, come back in the plan's style.
   **Not done:** the mangled model the tester already has is not changed (Undo animation is there for it). A model animated before today is not looked at again.

3. ✅ *(2027-01-01, this round's first pull request. Checked in the rig at 390 × 844, 360 × 740, 844 × 390 and 1440 × 900 with `scripts/verify/rig/check-age-notice.mjs`, software rendering; not seen on a real phone.)* **"18+ world … it isn't open where you are yet" reads as a bug.** A friend play-testing: *"i just created a new account and turned on the 18+ toggle. however i'm unable to enter an 18+ world."* The screenshot: in the Universe beside an 18+ world, the notice "18+ world. This world holds 18+ content, and it isn't open where you are yet."
   **What the code says:** working as decided. That world holds 18+ content, so the gate decides (`adult-gate.ts`), and today it allows only accounts an operator marked age-checked ([Phase 07, "Who is allowed today"](./07-genai-creation.md#built-2026-12-23-the-rater-the-adult-gate-and-adult-text)). The switch alone is not enough. **Who is allowed is Alex's and is not changed.**
   **Fix (the words only):** "where you are" pointed at a place; the player's real state is "the switch is on, your age isn't confirmed yet". The notice now says: *"Your 18+ switch is on, but this world holds 18+ content and your age isn’t confirmed yet."* with a link under it, *"Write to hello@aweborn.org"* (a `mailto:`). The routes' refusal (`AGE_CHECK_NEEDED`, `sync-service` `index.ts`) says: *"This world holds 18+ content, and your age isn’t confirmed yet. To ask, write to hello@aweborn.org."* It does not say the switch is on, because one of its routes also answers a guest.
   **The notice on a phone:** the old one was a pill across the top that lay over the radar once its text ran to two lines. A notice with something to do is now a card (`teleport-toast--card`): on an upright phone it sits under the radar and the speed, on a phone on its side beside them; its link and its close button are 44 px; it stays 20 seconds instead of 8. Other notices ("arrived at …") are unchanged.
   **To know:** Terms and Privacy are unchanged; the Terms already say it in these words ("for now only people Aweborn has itself confirmed are adults can … enter a world that holds it"). The notice sends people to hello@ to ask for an age check; how such a request is answered is not written down anywhere yet. In the rig a one-time research card sits where this notice does (rig players count as "in research through the 18+ switch"); a player who gets both on the live site sees the research card on top until it is answered.

4. ✅ *(2027-01-01, the round's third pull request. Checked in the rig at 390 × 844 and 1440 × 900 with `scripts/verify/rig/check-aim-blocks.mjs` and by 10 tests of the rule; software rendering, not tried on a real phone.)* **Blocks should go on the block I'm looking at.** A friend play-testing: *"blocks should snap to whatever block i'm looking at, rather than snapping to the bottom of whatever column i'm looking at. like in minecraft if i look at a block that is three blocks off the ground, the block i place should snap to that block rather than being placed on the ground. its less realistic from a physics perspective but it will make building and placing blocks a lot easier."*
   **What the code says:** `computePlacementTarget` (`heldItemStore.ts`) puts a block in the grid cell 2 m ahead of the player's feet, on the ground and on top of blocks already in that column; where the camera looks plays no part. Alex's Snap switch (2026-12-31) stays as it is.
   **Built (Claude's recommendation, told to Alex):** with Snap on, the new block goes against the face of the block or the ground the player looks at, within 4.5 m of their eye, so walls, overhangs and bridges can be built; the see-through preview shows the spot. Looking at nothing near enough, today's rule. Snap off, shapes, models, carried blocks and the server's checks are unchanged. The rule, the reach and what was left out: [Phase 07 → Blocks go on what you look at](./07-genai-creation.md#blocks-go-on-what-you-look-at-built-2027-01-01-play-test-of-that-day-item-4).
   **To know:** "looking" is the middle of the screen, which in this camera is the line from the player's head along the view. Pressing PLACE again and again without moving no longer makes a straight tower after the second block: look up at the top block to go on up. A tap as a way to aim was not built.
   **Not built, an idea:** *"some materials could be affected by gravity, like gravel in minecraft."* It is noted with the questions to grill in the same Phase 07 section.

5. ✅ *(2027-01-01, the round's fifth pull request, task AWE-180: the same tester later that day, at a keyboard. Checked in the rig at 1440 × 900, and at 390 × 844 and 360 × 740 that nothing new shows, with `scripts/verify/rig/check-first-minute.mjs`, software rendering. Not seen at 1728 × 998 or 844 × 390, and not on a real screen.)* **Nothing says "press F" when a world is in reach.** A friend play-testing at a desk: *"it is hard to know that i should press F to enter a world when i am flying through the universe. there should be a hint when i get close to the world that i can press F to enter"*
   **What the code did:** no hint existed. `Scene.tsx` worked out every frame whether the key would enter (`sceneHints.canEnter`: at a world or at the portal), and only touch used it, for the ENTER button. At a desk the one sign was the F cap in the HUD's key map, which never changed.
   **Built:** at a desk, while the key would do something, a prompt at the bottom centre: the key as a `<kbd>` and what it does, "F  Enter *the world's name*" (at the portal, "Enter Origin"), and the F cap in the key map lights up with a slow pulse. The key is read from the player's bindings, so a remap shows the new key in both places. Inside a world the same prompt carries the world's own key (C): "Enter *a portal's world*", "Return to *the world outside*", "Talk to the Wellkeeper" or a teacher, "Leave for space" at Origin's door; it is away while the Wellkeeper's or a teacher's sheet is open and while ghost flying. Touch is unchanged: CSS hides the prompt under `html.touch-ui`, where the ENTER / TALK / LEAVE button is.
   **To know:** inside a world the labels over a portal, the Wellkeeper, the door and the teachers already said "Press C" when in reach; they stay, so at a desk the key is named twice there. The prompt sits 22% up from the bottom at every desktop size. It does not say when a world would refuse the player (an 18+ world with the switch off): the key is pressed and the notice explains, as before.
   **The check:** `check-first-minute.mjs` gained a desktop pass (out of reach nothing shows; flying up to the portal with W brings "F  Enter Origin" and lights only the F cap; the prompt is centred and touches no other part of the HUD; a remap to J changes both; the key goes in; beside the Wellkeeper and at the door it says C and what it does; beside a planted world it names that world) and one step at each phone size (at the portal the ENTER button shows, no prompt, no lit cap). In the first run the step "the key enters Origin" failed with the key remapped to Y, which is Plant's key, and tapped rather than held; with a free key held down it passes. Which of the two it was is not known, and a tap of the default F was not tried.

## 2026-12-29 · Alex play-testing the tutorial village on his phone (aweborn.org, after Phase 11 slices 1 to 4)

Checklist: the Google Sheet "Aweborn play test 2026-12-29" (aweborn Drive folder). Findings arrive by voice and are fixed one at a time.

1. ✅ *(2026-12-29. Checked by lint and build; not seen on a phone.)* **The "Our Privacy page changed" pop-up.** Alex: *"the privacy page changes pop-ups. Man, that was a lot. I've never seen a website, even when I've clicked Google sponsored ads, I've never seen a fucking pop-up like this. This is so unnecessary. Like rip that out and put it in just the privacy page."*
   **Why it felt like many:** it was one card (`PrivacyNotice`, built 2026-12-28 for the ad click code and the 2026-12-22 fee line), shown to any browser that had opened Aweborn before until OK was pressed. It hid whenever the tutorial's card, a teacher's sheet or the Wellkeeper's sheet was up and came back each time one closed, so in Firstlight it kept returning. Slices 3 and 4 did not change it or its date.
   **Fix:** the card, its code, styles and rig check are deleted. Its two lines are listed under "Changes" on the Privacy page. The promises of an in-game notice (Privacy "Changes" and "Before we record more", the Terms, RESEARCH.md rule 1) now say significant changes are listed on the Privacy page.
   **To know:** the in-game notice was Alex's own decision of 2026-12-28 on the Counsel Agent's card (AWE-99), because Privacy and the Terms promised one. The Counsel Agent has not reviewed the new wording. Record: [the ad click code notes](../docs/research/2026-12-ad-grants-click-code/README.md#the-notice-in-the-game-decided-and-built-2026-12-28-removed-2026-12-29).

2. ✅ *(2026-12-29. Checked by typecheck and build; the rig was not run and it was not seen on a phone.)* **Walking forward then backward ticked the walk step.** Alex: *"I moved forward and then I moved backward, and it seemed to trigger the level unlock of walking... is that supposed to happen if you walk backwards or just if you walk forward?"* Told it counted three metres of ground covered in any direction, he chose: *"change to maybe distance from where you started."*
   **Fix:** walk and sprint now count the straight-line distance from where the player started, three metres (`InteriorController.noteSteps`). Walk starts where the stick was first held. **Sprint follows the same rule** (Claude's choice, so the two steps teach the same way): it starts where sprinting began and starts again if sprint is let go. Jump is unchanged.

3. 🟡 *(2026-12-29: a first fix is deployed. Checked by lint and build only. **The cause was read from the code, not measured on a phone**, so this stays open until Alex flies it again.)* **Frames drop to a few a second at the edge of the universe.** Alex, in space in neutral: *"I'm getting 1 FPS. I'm flying way out at the edge of the universe... Flying really fast on the outskirts and then looking toward the center. Drops it to just a few FPS and then back to 60 and then back to a few and back to 60."*
   **What the code did (`UniverseWorlds.tsx`):** six times a second the level-of-detail pass handed React three new lists, so every close orb, every billboard and every name label re-rendered and the far points' buffers were rebuilt and uploaded again, whether or not anything had changed. Every world within 100 u also carried a name label, a DOM node that is moved each frame it is in view and the camera moves; past about 30 u it is under 3 px tall. Looking at the centre from the edge puts the most worlds in view, and speed makes every label move every frame.
   **Fix:** the pass tells React only when a world changes bucket; orbs and billboards are memoised; labels are drawn only within 30 u.
   **Not ruled out if it still happens:** the Auto quality tier stepping down and up, corrections from the server at the leash (he is at chapter 1 after the reset, so the Frontier holds him), and the cost of full orbs for every world within 100 u. Session telemetry has his frame times for this session (`ops/tools/staff-insights report`).

## 2026-12-23 · Alex play-testing the game layer on his phone (aweborn.org, the world "Beware")

Alex: *"It's really good by the way, nice!"*

1. ✅ *(2026-12-23, deployed in pull request #12. Checked by the test suites on the pull request, not on a phone.)* **Blocks placed during a match showed up in the live arena afterwards.** Alex, playing a match in his own world, opened Make, chose a block (stone) and placed it: *"nothing seemed to place. Then I left the match, and when I appeared back in the lobby, the blocks were there!! That's not intended."*
   **Why:** placing writes to the live world, wherever the player is. While playing, the screen shows the match's own copy of the stage (`src/lib/arenaCopy.ts`), so the new block was hidden. Alex is the world's creator, so the stage rule let him place there; and only the *ground* under a match was locked (`terrainLock`), not objects.
   **Fix:** a player in a match changes nothing in the live world. The server's world authority reverts every object, ground and settings change sent by a player who is seated in a running match, owners included (`world-authority.ts` `playing`, `MatchHost.playing`, wired in `rooms.ts`), and tells them why at most once every few seconds. On the phone, placing from Make during a match now says *"You're in a match. Building is off until it ends."* and places nothing (`placeEquippedItem`).
   **Left for later:** the Make, KICK and GRAB buttons still show during a match (kick and grab are refused by the server); hiding or repurposing them is a design choice. The blocks from this test are still on the stage in Beware; Alex can remove them from the lobby.

2. 🟡 *(2026-12-23: first pass written the same day. Checked by the test suites on its pull request; **not seen on any screen**.)* **Building inside a match, for build together.** Alex: *"Please address building inside a match, that's required for build together."*
   **Built:** in a build-together match, placing a block or a shape from Make asks the server to add it to the match's own copy of the arena. The server checks it (a block or shape, inside the arena, near the player, not too many too fast), gives it an id, records it on that tick and tells everyone playing and watching. Nothing reaches the live world, and the piece is gone with the match. A replay shows the build grow. The other templates have it off until the world's makers turn on "Players can build" in the Game tab's rules (added the same day at Alex's word: *"just make it a switch for the other modes"*). Where: `shared/arena.ts` (the "Building inside a match" section), the `build` intent and `built` message in `shared/match-protocol.ts`, `matches.ts`, `placeEquippedItem` → `buildInMatch`, `lib/arenaCopy.ts`.
   **Not built, on purpose or for lack of a screen to check on:** taking a piece away or moving it from the phone (the server accepts "remove"; GRAB still works on the live world only); models, sounds and signs; NPCs don't build and walk through built pieces.
   **Added the same day (Alex: *"make the Build together, a height and a number of pieces placed within the arena"*):** build together is now won by the build: a team needs "Pieces to place" pieces standing and a structure "Height to reach" metres tall (defaults 12 and 4 m; both in the Game tab's rules). Pieces must touch to count as one structure, so height has to be built. The strip at the top shows what your team still needs. See the assumptions in [Phase 10](./10-game-layer.md), Decisions, 2026-12-23.

## 2026-12-21 · Alex watching 20+ first-time players open the game from a card (holidays, in person)

Alex has handed out over 20 of the first batch of cards and watched people open the game.
People do open it and play. **Non-gamers are confused in the first minute**: they don't
know how to control the star, and many get worried the moment it starts moving and stop
trying things (being watched by the maker may add to that). Alex, 2026-12-21: *"I just hate
to watch people flounder so much upon opening."* He keeps handing out cards in small groups;
each round is a check on these fixes. **These items come before new features.**

What the code says is from a read of the files on 2026-12-21, not from a phone.

**Decided by Alex (build these):**

1. ✅ *(2026-12-21, deployed: the camera starts at distance 10, between Medium 7 and Far 14, and returns there on entering or leaving a world; keys 1–4 and pinch are unchanged. `START_DISTANCE` in `CameraController.ts`. Not yet seen on a phone: Alex picks the number.)* **Start further out.** *"Players are zoomed in too much to start."* Zoom out a little
   by default. The camera starts on the Medium preset (distance 7, height 2.5) in
   `src/systems/CameraController.ts` (`DISTANCES`, `_targetDistance`). The next preset,
   Far, is 14, which is double; the ask is "a little", so try a start between the two
   (pinch-zoom already takes any distance from 3.5 to 25) and let Alex pick on a phone.
2. ✅ *(2026-12-21, deployed: `PORTAL_ARRIVAL_DISTANCE` 6 → 14. In the rig at 390 × 844 the portal's ring takes about 43% of the screen's width, from about 80%; screenshot checked by eye. Software rendering, not a phone.)* **The Origin card lands too close: the centre Aweborn object covers most of the screen.**
   *"Players are 'blinded' or 'obscured' or don't understand the center aweborn object as it
   covers most of the screen when they enter the world."* Back up when the **Origin** card is
   what brought the player in. Origin is the special case: other cards land inside their
   world. `src/systems/TeleportSystem.ts`: `PORTAL_ARRIVAL_DISTANCE = 6` ("arrive just
   outside it"; the halo is r≈2.5, the ring r=3) and the arrival ring that scatters a crowd.
   Arrive far enough that the whole object and some sky around it fit a 375 px wide portrait
   screen with the new default zoom from item 1, facing it. Check both together.
3. ✅ *(2026-12-21, deployed: the slide-to-brake is gone from the touch button; the thumb can drift anywhere while it is down. How a touch player stops: beginners start in DRIVE, where letting go of THRUST stops the star at once (checked: speed 12 → 0). In NEUTRAL the star coasts and slows slowly; a touch player there switches back to DRIVE to stop. **Side effect handled:** the "Pilot" chapter needs the brake skill, which a phone player could no longer earn, so letting go of THRUST while flying in DRIVE now counts, and the skill reads "Stop". Guide and hint text updated.)* **THRUST is on or off. No brake on the button.** *"I don't think the thrust button
   should have a brake if pulled back. The thrust should just be on/off."* Today, sliding
   the thumb down on THRUST switches to brake (`BRAKE_PULL_PX = 36`, `BRAKE_RELEASE_PX`,
   `BRAKE_TINT_START_PX` in `src/systems/TouchInputAdapter.ts`). A thumb that drifts while
   holding the button brakes without the player meaning to. Remove the slide-to-brake from
   the touch button. Keyboard (Space) and gamepad (LT / A) braking are separate and were
   not part of the feedback; leave them. **Open for the builder:** with no brake on touch,
   how a touch player stops. Letting go of THRUST should be enough for a first-time
   player; say what the star does when thrust is released and whether that is enough, and
   ask Alex only if it is not. Also update the controls guide and `OnboardingHint.tsx`,
   which mention braking.
4. ✅ *(2026-12-21, deployed, **values are a first setting by arithmetic, not by feel**: both are tuned in one file, `shared/touchSteer.ts`, with the rule written at its top: the thumb moved N px and held half a second on the stick turns the star about as much as dragging N px, within a factor of 1.7, meeting at half deflection. To get there the drag is twice as strong (0.009 rad per px on a phone, now scaled to the stick's size), and in space the stick tops out at 70% of the full turn rate with a gentler curve. `shared/touchSteer.test.ts` holds the rule; `check-first-minute.mjs` measured 1.08 on a 390 px phone and 1.80 on a 360 px one, where the browser's timing is rough. Experienced players lose some top turn speed on the stick alone; stick plus drag still reaches full rate.)* **Dragging the screen and using the stick must feel the same.** *"The sensitivity of
   dragging the screen to steer versus the joystick needs to be very similar so the player
   doesn't need to recalibrate once they learn the screen and the joystick do the same
   thing."* The two are tuned separately today: the drag is a fixed
   `SPACE_LOOK_RAD_PER_PX = 0.0045` (marked a guess on 2026-12-10), the stick is a rate
   with a deadzone, an exponent of 1.8 and smoothing (`STICK_*`). They are different kinds
   of control (the drag sets an angle per pixel, the stick sets a turn speed), so "the
   same" has to be defined: a thumb moved the same distance, at an ordinary speed, should
   turn the star about the same amount with either. Write the rule down, tune to it, and
   add a check to the rig.
5. ✅ *(decision, nothing to build)* **The stick stays.** Some players said to remove it.
   Alex: *"I think it's a nice visual indicator that something is movable about this star
   thing."*

**Ideas, not decided (design first, then ask Alex; do not build from this):**

6. 🟡 *(2026-12-23: decided by Alex, option A below, the arrow for everyone; built in pull request #11, reviewed by his session in three rounds and merged at 14:55 (`f296547`, deployed 14:58; the arrow seen on the live site in a desktop browser). Not yet seen on a phone.)* **People can't find a world without being told to keep looking.** *"Maybe the radar or
   some pointer indicator could help guide them toward the closest world?"* A pointer to
   the nearest world on the radar (`src/components/RadarMinimap.tsx`) or at the screen
   edge. Small, and it does not change the rules of the universe, so it can be proposed
   with a build behind a branch.

   **Proposal (Engineering, 2026-12-23). Answered by Alex the same day, below.**

   *What the code said before the build* (read on 2026-12-23, not seen on a phone):
   - The game already picks a target by itself: auto-lock takes the nearest thing within
     200 u (`WarpSystem.ts`, `LOCK_ON_RANGE`, `_autoLock`). On a first visit, and after an
     Origin card (which lands 14 u from Origin), that nearest thing is **Origin itself**.
     So the one marker a new player gets sits on the object they are already next to, and
     nothing marks any other world.
   - The lock is shown two ways: a 10 px pulsing diamond over the target, drawn only while
     the target is on screen (`Scene.tsx` → `setTargetScreenPos`, `HUD.tsx`
     `.hud-lock-diamond`), and a chip with the name and distance at the top. When the
     target is off screen or behind the player, nothing says which way to turn.
   - The radar does show worlds: a dot per world within 160 u, pinned to the rim past 80 u,
     on a stalk for height, and a tap on a dot locks on. On a phone it is 96 px wide in the
     top-left corner, the dots are 2.5 to 5 px, and the nearest world looks like every
     other dot. A person who has never used a radar has no reason to read it.
   - The guide's third step says "Tap any world to lock on, then fly close and tap ENTER"
     (`OnboardingHint.tsx`). It assumes a world is in view.
   - The Frontier reaches 101 u from Origin today (`/mana` on the live site,
     2026-12-23), and a new player is held inside it (see item 7), so every world they can
     reach is inside lock range of where they start.

   *Options:*

   | | What the player sees | Cost | Weak point |
   | --- | --- | --- | --- |
   | **A. An arrow at the screen edge** | When the locked world is off screen, an arrow on the edge of the screen on the side to turn toward, with the world's name and distance. It slides into the diamond when the world comes into view. For a player who has not entered a world yet, the auto-lock picks the nearest world that is not Origin | Small: `HUD.tsx`, `Scene.tsx` (the position is already worked out each frame, it only needs clamping to the edge instead of being dropped), a rule in `WarpSystem.ts` for what a newcomer's lock picks, CSS, and a check in `check-first-minute.mjs`. No new work per frame, nothing on the server | One more thing on a phone screen. It has to stay clear of the stick, THRUST, the radar and the top chips at 360 × 740 |
   | **B. Mark the nearest world on the radar** | The nearest world's dot pulses, with a line from the centre to it | Smallest: `RadarMinimap.tsx` only | It helps only people who read a radar. The radar is there today and did not get this round's players to a world |
   | **C. A beacon in space** | A column or ring of light on the nearest world the player has not entered, visible from far | Medium: a new effect in the 3D scene, on the path that item 8 (choppy frames) is about; it also changes how the universe looks, which is more than a HUD hint | Still out of sight when the world is behind the player, so it needs A anyway |

   *Pick: A, and a larger, brighter diamond on the locked world while the guide is still
   open.* It answers the exact gap (the game knows where the nearest world is and does not
   say), it works without the player knowing what a radar is, it reuses the lock that
   tap-to-lock, the chip and ENTER already hang on, and it is the "marked world" that the
   tutorial proposed as item 10 in pull request #4 would fly toward. B can be added to it
   later for almost nothing; C waits for what item 8 finds.

   *Not checked:* how many worlds sit inside the Frontier on the live site today, and how
   far the nearest is from Origin (the positions were not read). If there is none within
   reach, the arrow has nothing to point at and the gap is the universe, not the HUD.

   **Question for Alex:** should the arrow stay for everyone, whenever the locked world is
   off screen, or show only until a player has entered their first world? (Engineering
   would keep it for everyone: it is small, and finding a locked world is the same problem
   on day 30. The "skip Origin" rule would apply to newcomers only, either way.)

   **Decided (Alex, 2026-12-23, 12:47, through his Claude session):** *"yeah, keep the
   arrow for everyone"*. So: option A, the arrow for everyone, the skip-Origin rule for
   newcomers only.

   **Built (2026-12-23, pull request #11; merged and deployed that afternoon, after
   Alex's session had looked at it three times in the rig).**
   - Until a player has visited a world, auto-lock takes the nearest world that is not
     Origin **and that they can enter and reach**: not an 18+ world behind a closed door,
     not a world outside the beginner cradle (item 7). When there is none, Origin, as
     before. A lock the player chose (tap, radar, World Index, cycling) is never changed.
   - When the locked world is out of view, an arrow with the world's name and distance
     sits on the side to turn toward, in the band of sky the HUD leaves free. It steps
     aside while a first card is being revealed.
   - Facing the world, a newcomer's lock marker is larger and brighter. The small marker
     no longer floats in the middle of the screen when the world is behind the player.
   - The arrow and the lock marker follow the camera every frame, also while the star is
     stopped and turning. Before, the HUD redrew only when the speed, the keys or the FPS
     number changed, so both lagged by up to seconds; for the marker that was older than
     this build. Their positions are now written straight to the elements, without a
     React redraw per frame.
   - **Fixed 2026-12-23, evening** (Alex, from a desktop browser: *"the arrow guide's unit
     value doesn't update unless I hit a new key"*). The distance under the arrow, and the
     one on the target chip, were still drawn only when React redrew the HUD. In DRIVE the
     speed under THRUST is one fixed number (12 u/s), so with a control held nothing in a
     store changes and the number stood still until the next key press. Both distances are
     now written from the HUD's frame loop, like the arrow's position, and only when the
     text changes. The walkthrough has a step for it: THRUST held for 4 s, the distance on
     the page against the real one on every frame. It fails against the code before the fix
     (184 frames in a row out of step) and passes at all four sizes. Checked in the rig
     only (software Chrome in a Claude session's sandbox), not on a phone.
   - The rules are in `shared/targetPointer.ts` with `shared/targetPointer.test.ts`; the
     walkthrough is `scripts/verify/rig/check-world-pointer.mjs`.
   - **Checked in the rig** (software Chrome on the operations server, not a phone) at
     390 × 844, 360 × 740, 844 × 390 and 1440 × 900: with an 18+ world planted nearer to
     Origin than an ordinary one, a first-time visitor's lock goes to the ordinary one;
     the arrow is on the correct side with the world behind, right and left, inside the
     screen and clear of the radar, speed bar, target chip, guide, stick, THRUST, DRIVE,
     WARP and the desktop key panel, and the same for every direction worked out against
     the HUD as it stands on the page; no arrow when facing the world; and with the star
     stopped and turning by a drag, the arrow and the marker on the page match the lock
     on every frame, allowing one. That last step fails against the first version of
     this build, as it should. Screenshots looked at by eye.
   - **Found by the review of pull request #11** (Alex's Claude session, on a machine with
     a steady frame rate) and fixed on the branch: the lag above, which this server's
     uneven frame rate hid; the lock going to an 18+ world a visitor cannot enter, or to
     one outside the cradle (tried there: a newcomer locked on a world 130 u out never
     got nearer than 26 u); the arrow touching the controls guide at 844 × 390 on some
     runs, depending on where the server put the world; the arrow's label across the
     first-card reveal.
   - `check-first-minute.mjs` on this server: every step passed except "letting go stops
     the star", which failed on some runs and passed on others with the same code. It
     measures time, and this server draws 4 to 10 frames a second. The review ran it and
     `check-card-link.mjs` on a faster machine with this branch: 18 of 18 and 6 of 6.
   - **Not checked:** a real phone; 1728 × 998; safe-area insets (notch, home bar); how it
     feels while flying; a universe with many worlds close together; the frame cost on a
     phone (per frame: one matrix multiply and a few style writes); the world outside
     the cradle in the rig (it is a case in the test, from the code).
   - **Seen while checking, not changed:** on a phone the controls guide covers the radar,
     part of the target chip, and the place where a world dead ahead shows, so the marker
     on the locked world is behind the guide until it is dismissed. That belongs with
     item 10's tutorial.
7. ✅ *(2026-12-23, answered, nothing to build: the hold already exists, and Alex leaves it as it is. His words are at the end of this item.)* **Keep new players inside the Living Frontier until a certain level?** Alex's question,
   not a decision. It touches a recorded design (Phase 05 → Living Frontier, and awe → XP /
   levels, which are deferred). Write the options and what each costs; Alex decides.

   **Proposal (Engineering, 2026-12-23). Answered by Alex the same day, at the end.**

   *What the code says today* (read on 2026-12-23, not seen on a phone): **this hold is
   already in the game.** It shipped on 2026-10-27 as the "beginner cradle"
   (`src/systems/leash.ts`; decided by Alex on 2026-10-14, "option b", in the
   [Phase 05 log](./05-mana-economy.md#session-log)). Two corrections to the item above
   follow from that: awe → XP and levels are not deferred, they shipped the same day
   (`shared/progress.ts`); and the hold is released by **chapter** (what the player has
   done), not by level (how much awe they have).
   - **Chapters 1 to 5** (First light, Pilot, Visitor, Builder, Maker): held inside the
     Frontier, never less than 100 u from Origin. The Frontier reaches 101 u today
     (`/mana` on the live site, 2026-12-23).
   - **Chapter 6** (Explorer): the hold widens to 1,500 u, or the Frontier plus 500 u if
     that is more. **Chapter 7** (Warp): no hold.
   - It is soft: past the edge the outward speed is bled off and the star eases back, with
     the notice "The Frontier holds you for now. Chapter 6 (Explorer) lets you fly beyond
     it." at most every 20 seconds.
   - A card, a `/w/` link or a restored spot is never pulled back: the hold widens to
     where the game put the player, plus 150 u, for that session. A card to a world
     outside the Frontier therefore starts the player outside it.
   - Every visitor gets an anonymous player, so the hold applies to a first-time visitor
     as soon as their progress has loaded. Until it has loaded, or if the server cannot be
     reached, there is no hold.
   - An unsaved player cannot finish chapter 5 (making an object, shaping terrain and
     planting a world all need a saved player), so an unsaved player stays held in the
     Frontier for good. That was asked on 2026-10-27 and is still open:
     [ROUGH_DRAFT.md](./ROUGH_DRAFT.md) → Waiting on Alex, "Unsaved players can't reach warp".

   *Options:*

   | | What changes | Cost | Weak point |
   | --- | --- | --- | --- |
   | **A. Leave the hold as it is** | Nothing in the rule. The answer to the question is "yes, until chapter 6" | None. If the notice is the problem, its wording is a one-line change | If players in this round did get lost inside 101 u, this does not help them; item 6's arrow is what would |
   | **B. A smaller hold for the first three chapters** | Until a player has entered and left one world (chapter 3), the hold is just wide enough for the nearest few worlds, then it opens to the Frontier as today | Small in code (`leash.ts` picks the radius; the pull itself is in the shared flight step and takes any radius). But it changes the 2026-10-14 decision "chapters 1 to 5: the hold is the Frontier", and the Frontier is so small today that the difference is a few tens of units | A tighter hold means a newcomer meets the edge and its notice sooner, in the minute where they are already unsure. It only starts to matter when gifts have pushed the Frontier far out |
   | **C. Release by level instead of by chapter** | The hold ends at a level number, as the question words it | Medium, and it re-opens three recorded decisions: the chapter ladder with warp last, the chapter 6 gates (10 worlds visited, 30 sighted, 5,000 u flown), and what a level measures (mana channeled into creations plus breadth of skills) | A level can be reached by making things without ever learning to fly; a chapter cannot. The chapters were built to be the measure of "ready" |

   *Pick: A.* The hold Alex asks for exists, it is measured by the thing that shows a
   player is ready, and at 101 u it is already tight: a star at full speed in DRIVE
   crosses it in a few seconds. What this round's players lacked was a way to see where
   the worlds are inside it, which is item 6. B is worth another look when the Frontier
   has grown to several hundred units, with numbers from the first-minute measurements
   proposed in pull request #4. The one part of the hold that does look unfinished is the
   unsaved player held for good, and that is the open ROUGH_DRAFT question, not a new one.

   *Not checked:* whether anyone in this round reached the edge or saw the notice; how
   many worlds sit inside the Frontier on the live site; the hold was read in the code,
   not flown into.

   **Question for Alex:** when you asked this, had you seen players fly out past the
   worlds and get lost, or were you asking whether such a hold should exist? If it is the
   second, it exists and Engineering would leave it (A). If it is the first, say roughly
   where they ended up, because the hold should have turned them back at about 100 u and
   that would be a fault to find, not a rule to add.

   **Answered (Alex, 2026-12-23, through his Claude session):** he asked how long the
   cradle lasts (answered from the list above) and said *"I don't know if I saw someone
   fly past or not."* So option A stands: the hold stays as it is, nothing is built. The
   unsaved player held for good is still the open question in ROUGH_DRAFT.md.
8. ⬜ **Choppy frames on some people's devices (Thanksgiving break).** One device is known
   (Alex, 2026-12-21): an iPhone a few generations old, *"probably like 4 years old or more"*,
   handed down. Where in the game was not recorded. That is iOS Safari on an older Apple
   chip, which the Android-focused target below does not cover. Ties to the open in-world frame-drop item and the "steady
   30 fps on a ~3-year-old mid-range Android" target in [README.md](./README.md). Next
   step is finding out which devices and where, not a rewrite.
   *(2026-12-23: every session now records its frame times, freezes and kind of device, and
   the insights report groups them (`ops/tools/staff-insights report` → "How it ran on their device"; private, see [docs/telemetry](../docs/telemetry/README.md)).
   It says which kinds of device, not where in the game.)*
9. ⬜ **A 2D mode.** Alex has been toying with it: the player stays on the xy plane, moves
   in 2D, sees only worlds made on that plane, and the radar shows only those; switching
   to 3D animates into the space people fly in today. It would lower what a device needs
   and may be easier for non-gamers. Alex, same message: *"the 2d mode idea is like a whole
   thing and perhaps it's unnecessary to get the performance better."* So: **not started,
   not approved.** Earlier notes on 2D are about arenas inside a world
   ([docs/research/2026-11-game-layer-next/](../docs/research/2026-11-game-layer-next/)),
   which is a different thing. If items 1 to 4, 6 and 8 fix the first minute and the frame
   rate, this may not be needed; revisit after the next rounds of cards.

10. ⬜ **A directed tutorial for the first seconds** (Alex, 2026-12-23: *"the engineering team
   might need to improve the first few seconds of play like introducing a tutorial mode they
   need to move through in a very directed and gentle manner"*). Today's guide is a card of
   text in a corner with the whole HUD live (`OnboardingHint.tsx`). The proposal: one
   control on screen at a time (look, then fly toward a marked world, then enter), always
   skippable, first visit only; it would use item 6's pointer. Shape and how it will be
   judged: [the telemetry-feedback note → The tutorial](../docs/research/2026-12-telemetry-feedback/README.md#the-tutorial-proposal-not-built).
   **Proposed, not built: waiting for Alex's yes.** The agent's recommendation is to build
   it now and judge it by the numbers after.
   *(2026-12-27: Alex opened a larger idea that would replace this: a tutorial village inside
   Origin, [Phase 11](./11-tutorial-village.md). Its grill closed the same day and Alex approved the build, so this item is replaced by Phase 11, slice 3.)*
   *(2026-12-28: slice 3 is built and waits for Alex in a pull request: [Phase 11 → Slice 3](./11-tutorial-village.md#slice-3-the-required-tutorial-built-2026-12-28-live). The old guide, `OnboardingHint.tsx`, is removed in it. This item closes when that pull request merges.)*

**Measured from 2026-12-23:** the first minute no longer depends on Alex being in the room.
Each first visit records how long until the first touch, the first real movement and the
first world entered, how far the guide got, and how long the person stayed
([docs/telemetry](../docs/telemetry/README.md)); the insights report shows it as a funnel.
Items 1 to 4 above get their real check there as cards go out.

**Also from the same conversation:** being watched changes how people play. A first session
that can be looked at afterwards (the game already records matches for replay) would let
Alex hand over a card and walk away. An idea from the session's assistant, not asked for
by Alex; anything recorded about a player moves the Privacy page in the same change.

## 2026-12-10 · first-time-player pass by an agent (live site at 375 × 812 in a desktop browser; fixes checked in the rig)

Alex asked an agent to play as a first-time player and fix what stands between a stranger
and a good first session. Everything below was **deployed 2026-12-10** (merged to `main` on Alex's word). Record: [docs/sessions](../docs/sessions/2026-12-10-first-session-polish.md).

1. ✅ **A card tap put a returning player back at their saved spot.** The arrival notice
   named the card's world; the player stood where they had been. `handleBootLink()` puts
   the address bar back to `/` at once, and the saved-spot restore then read the path and
   moved the player again. A first-time player was fine, so it shows on the *second* card
   someone taps. Fixed in `src/stores/locationStore.ts` + `TeleportSystem.arrivals`.
   Check: `scripts/verify/rig/check-card-link.mjs`. **Only tried with Origin's card;**
   a card of a world with an interior has the same code path but wasn't run.
2. ✅ **Dragging on open space did nothing** (playtest feedback passed on by Alex: *"They
   want the whole screen touchable and make the whole screen also facilitate looking
   around alongside the joystick"*). In space a drag on the open screen now steers the
   star, added to the stick; a quick tap still locks on. Worlds already had drag-to-look.
   `TouchInputAdapter.ts`; check: `check-space-look.mjs`. Feel (sensitivity
   `SPACE_LOOK_RAD_PER_PX`) is a guess until a person tries it on a phone.
3. ⬜ **Seen on the live site, not fixed:** the first load showed the loading bar for
   10–18 s on a desktop connection (measured through a background browser pane, so the
   number is rough); the controls guide covers the target pill's distance line at
   375 px wide; a new player's World Index badge says 5 before they have gone anywhere.

## 2026-11-08 · Android Chrome, 360 × 808 (portrait), world *Lost*, planning *The Drift*

1. ✅ *(2026-12-10: the middle of the sheet is one scroll area; buttons and input stay inside. `check-plan-sheet.mjs` at 390 × 844, 360 × 740, 844 × 390, 1440 × 900 with faked planner routes. Not yet seen on a real phone.)* **The Plan sheet spills over the thumb controls.** With the blueprint closed,
   the sheet holds the title row, 4 reply chips on 2 rows, the blueprint summary,
   3 making rows (2 lines each), Terrain + Make models, and the *Say more…* input.
   That's about 550 px of content in a sheet about 400 px tall (touch: top 60 px,
   bottom 296 px). Every row is `flex: none` and `.planner` doesn't scroll, so the
   making rows, both buttons and the input render below the sheet's background,
   on top of KICK, JUMP and both sticks. The input sits under the MOVE stick and
   can't be read. This breaks AGENTS.md portrait rule 5. The 2026-11-06 fix made
   Create scroll above the thumbs, but not Plan.
   *Fix idea:* make the middle (chips, card, makings) the sheet's one scroll area
   (`flex: 1 1 auto; min-height: 0; overflow-y: auto`), with the actions and the
   input pinned at the sheet's bottom. Check at 360 × 740, 390 × 844 and
   844 × 390 with 3+ makings and the card both open and closed.
   (`src/index.css`, `html.touch-ui .planner` and `.planner-*`.)
   *Second screenshot (21:08):* with the reply chips gone it's still too tall. The
   *Say more…* input sits below the sheet, under KICK and JUMP.

2. 🟡 *(2026-12-10: a failed row now shows a short reason (took too long / forge busy / refused / kept failing) and a **Retry** button that asks for that row only. Still open: nobody looked up the two failed jobs in the prod genai-service logs, so the real cause is unknown, and the reasons are matched from error text by pattern, not from known cases.)* **2 of 3 models failed with no reason:** "The making didn't take. Nothing
   was drawn." for *sky shrine* and *drifting stones* (*hanging roots* was made).
   That text is a catch-all: `failureMessage()` in
   `server/sync-service/src/creations.ts` only special-cases rigging errors and
   drops the real error from genai-service (`j.error`). So neither the player nor
   we know if it was Meshy, a timeout, a safety refusal or retries running out.
   There's no way to retry a failed row either; it's just text.
   *Next:* look these jobs up in the prod genai-service logs to find the actual
   cause. Then show a short reason and a **Retry** button on each failed row, and
   keep the full error with the job.

3. ✅ *(2026-12-10: the row says "didn't take" + Retry; the reason sits under the item name.)* **Failure text is too long for a phone row.** It wraps to two lines (the
   state is capped at 60% of the row), which makes each row taller and feeds #1.
   *Fix idea:* on touch, "Didn't take · Retry"; put the reason under the item name.

4. ⬜ **The world pill overlaps the sheet's top edge.** The "Lost · ✦368 · 60 in
   flight · hold to leave" pill hangs a few px over the Plan sheet's border. Minor.

5. ✅ **"Terrain: creator only" isn't quite right.** *(2026-11-08: now "Terrain: creator & builders".)* Builders can shape terrain too
   (`useOwnsCurrentWorld` counts them). With the builders branch
   (`builders-ask-to-build`), it should read "creator & builders", and could offer
   *Ask to build*. (`src/components/PlannerPanel.tsx`.)

6. 🟡 **Couldn't find how to ask for builder access.** Expected: the builders
   feature was only on the `builders-ask-to-build` branch. Merged and deployed
   2026-11-08 at Alex's request so he can test it live (first real-game check).
   *Retest 21:16:* no *Ask to build* on **Lost**, as designed: its creator is
   `system` ("by Aweborn"), so nobody can approve. *Decided (Alex):* rather than a
   new rule, Alex takes Lost over: `/admin-worlds.html` (admin token + world link,
   signed in to the game in that browser) makes his character Lost's creator. Only
   `system` worlds, never Origin (`POST /api/player/world/claim`).
   Once it's live: World Index → tap the world → *Build here → Ask to build* (worlds
   you've been inside), or Make → 🌱 Portal. Retest after it ships.

**Question for Alex:** with two items failed, what did *Make models ≈320 mana* do
when you tapped it? Did it try the failed ones again?

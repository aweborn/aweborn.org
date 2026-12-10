# Playtest log

Alex's notes from playing on a phone, kept here so any session can pick them up.
Newest first. Each item: what happened, where, what the code says about why, and a fix
idea. Status: ⬜ open · 🟡 in progress · ✅ fixed (with commit).

Earlier playtest rounds are in the Phase 07 session log (2026-11-02, 2026-11-06).

## 2026-12-10 · first-time-player pass by an agent (live site at 375 × 812 in a desktop browser; fixes checked in the rig)

Alex asked an agent to play as a first-time player and fix what stands between a stranger
and a good first session. Everything below is on the branch `first-session-polish`,
**not deployed** (Alex to say when). Record: [docs/sessions](../docs/sessions/2026-12-10-first-session-polish.md).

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

1. ✅ *(2026-12-10, branch `first-session-polish`: the middle of the sheet is one scroll area; buttons and input stay inside. `check-plan-sheet.mjs` at 390 × 844, 360 × 740, 844 × 390, 1440 × 900 with faked planner routes. Not yet seen on a real phone.)* **The Plan sheet spills over the thumb controls.** With the blueprint closed,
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

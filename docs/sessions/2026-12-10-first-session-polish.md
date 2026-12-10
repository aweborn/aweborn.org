# 2026-12-10 · First-session polish (deployed 2026-12-10)

**Asked (Alex):** *"Please play it as a first time player and refine the project until it's ready. This is a goal."* Plus playtest feedback: *"They want the whole screen touchable and make the whole screen also facilitate looking around alongside the 'joystick'."*

**Deployed 2026-12-10**, merged to `main` on Alex's word: *"Just merge so I can play test later on the real site. Always merge your stuff. I don't want to worry about missing threads like this if I were to go away for a week."* The agent had first pushed it as the branch `first-session-polish` and asked. **Standing rule from that reply: agents merge their finished, checked work to `main` themselves** (as AGENTS.md → Ship it already says); no branch is left waiting for Alex.

## What changed

| Change | Files | Check |
|---|---|---|
| Space: drag anywhere on the open screen steers the star, added to the stick; a tap still locks on | `src/systems/TouchInputAdapter.ts`, `shared/sim/flight.ts` (exports the turn rate), `OnboardingHint.tsx` (guide text) | `scripts/verify/rig/check-space-look.mjs` |
| A card tap decides where a returning player arrives (the saved spot no longer overrides it) | `src/stores/locationStore.ts`, `src/systems/TeleportSystem.ts` | `check-card-link.mjs` |
| Plan sheet on a phone: one scroll area; buttons and input stay in the sheet | `PlannerPanel.tsx`, `src/index.css` | `check-plan-sheet.mjs` |
| Failed makings: a short reason + Retry for that row | `PlannerPanel.tsx`, `server/sync-service/src/creations.ts` (`failureMessage`) | `check-plan-sheet.mjs` |

Open items and what was seen on the live site: [phases/PLAYTEST.md](../../phases/PLAYTEST.md) (2026-12-10).

## What was and wasn't checked

- Typecheck, oxlint, `npm run build`, shared tests (305) and sync-service tests (243) pass.
- The three new rig scripts pass at 390 × 844, 360 × 740 and 844 × 390 (the Plan sheet also at 1440 × 900), in software Chrome with touch emulation, against the real sync-service and `vite` on a Linux sandbox.
- **Not checked:** a real phone; a card of a world with an interior; real gen AI (the planner's routes were faked, so the failure reasons have never met a real error); the genai-service; load.
- The live site was played once at 375 × 812 through a desktop browser pane with mouse clicks, which can't hold THRUST or use two fingers. That pass found the dead drag and the card bug; it is not a substitute for a person on a phone.

## Decisions waiting on Alex

- **Drag-to-steer feel:** the drag turns the star (the camera follows). The mobile UI spec had "drag = look / orbit camera" for space; steering was chosen because it is what the stick does and needs no second camera mode. Say if it should orbit instead.

## Later the same day: the creator's path to a mini game

**Asked (Alex):** *"can you continue iterating on the prototype? If I had all the things listed in phases I think we would be ready for a beta launch and card events. But until we have the game studio implemented and merged so I can build a world with a mini game, I don't want to beta release for actual people."*

**What "game studio" was taken to mean:** the game layer's 🎯 Game tab (Phase 10), which builds a mini game in a world and was deployed 2026-11-24. The agent could not open the earlier chat (it is in the Aweborn project; this chat is outside it) and worked from its record in this repo. The separate **creative studio** idea (fine editing of music, sounds, models; importing pictures and audio; 2026-11-24) has no design in the repo and was not touched. If that is what gates the beta, it needs its grill first.

**Done and deployed:** four fixes on the creator's path, listed in [Phase 10 → The creator's path, walked by tapping](../../phases/10-game-layer.md#the-creators-path-walked-by-tapping-2026-12-10), and the script `scripts/verify/rig/check-creator-path.mjs`.

**Checked:** typecheck, oxlint, build, shared tests (307), sync-service tests (243); `check-creator-path.mjs` at three phone sizes; `check-play-live.mjs`, `check-templates-live.mjs` and `check-game-setup.mjs` (updated for the starter NPCs). **Not checked:** a real phone; a second human in a match; a walk around an arena with a thumb. `check-match-e2e.mjs` (three people in three browsers, phone size) also passed: 97 checks.

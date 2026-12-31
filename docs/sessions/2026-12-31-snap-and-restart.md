# 2026-12-31: snapping, a server restart, and what it showed

**Asked:** Alex, building in Origin: *"Grabbing and placing objects back down, need to snap to the grid as they do when placing initially."* Then *"we can have shapes, models, and sounds also snap. But actually as I think about it, Halo 3 forge, I don't think had snaps, and that was one of my favorite level builders of all time!"*, and, as they came up: *"I think the server might have gone down somehow?"*, *"player and account button not working?"*, *"why does the chat not save in the universe? I put a chat in the universe like every week and it always goes away"*.

**Decided (Alex, on a card): a Snap switch.** One button in the held-item bar (key T), on to begin with and kept on the device.

- **On:** everything placed from the hand or set down after a carry rests on the grid. A block: in a cell, on the ground, on top of the blocks in that column, a side to the grid. Anything else: its sides on the cell lines (x and z), turned in the steps of the turn buttons; its height is left alone.
- **Off:** everything, blocks too, stays where it is let go.
- Dig and fill are cells either way.

Code: `shared/library.ts` (`snapBlockToGrid`, `snapSpanToGrid`), `useSnapStore` and `computePlacementTarget` in `src/stores/heldItemStore.ts`, `carryPosition` in `src/components/Scene.tsx`, the button in `HeldItemBar.tsx`. On a phone the carrying bar now wraps to a second row instead of cutting its last button off. Check: `scripts/verify/rig/check-carry-snap.mjs`, run at all four sizes.

**The restart (18:56 UTC).** The sync server was restarted by its own liveness probe, not by a crash or a deploy. Its CPU limit was 250m: with one player it was held back in one scheduling period of six, a world took over two minutes to load, `/health` went past the probe's one second three times in a row. Memory was fine (92 of 256 Mi); the box was at 5 % CPU. Read over SSH from Alex's Mac; nothing was changed on the box. Fixed in `infra/k3s/sync-service-deployment.yaml`: limit one core, liveness timeout 5 s, readiness 3 s. **Not found:** why a world load cost so much more CPU after the restart than in the hour before it.

**What the restart showed, both fixed:**

- **The player panel could not open on a page loaded while the server was away**, and the button said nothing. The page kept "no sign-in methods" (or a guest player) for its whole life. Now a failed methods call is asked again, the button says the server isn't answering and opens the panel when it does, and a guest is told to reload (`src/lib/player.ts`, `PlayerAccount.tsx`). Checked in the rig with the methods route answering 502, then working.
- **Space chat began empty after every restart and deploy.** The visible lines were a list in memory; the permanent copy (`chat_messages`) was written and never read back. The server now reads the last 200 space lines from it when it starts, through the display filter (`recentChat` in `moderation.ts`). Nothing new is kept. Privacy's "Space chat" line changed in the same push.

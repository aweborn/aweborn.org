# The sandbox rig

Runs the real sync-service and the real frontend on a machine that can't install the
native packages (tsx's esbuild, better-sqlite3, Vite's bundler): for example a Linux
sandbox that holds only a Mac's `node_modules`. Written 2026-11-23 to check Phase 10.
On a normal machine you don't need it: `npm run dev` plus `npm run dev` in
`server/sync-service` is the real thing, and the walkthrough scripts work against that
too (set `CHROME` if Chrome isn't found).

| File | What it does |
|------|--------------|
| `hooks.mjs` | Node resolve hooks: `./x.js` → `./x.ts` (what tsx does) and `better-sqlite3` → `sqlite-shim.mjs` |
| `sqlite-shim.mjs` | A stand-in for better-sqlite3 over Node's own `node:sqlite` (only what the service uses) |
| `web.mjs` | Serves the frontend without a bundler: transpiles each `src/` and `shared/` file on request with the TypeScript compiler and points bare imports at Vite's pre-bundled dependencies in `node_modules/.vite/deps` (left by any earlier `npm run dev`). No hot reload: reload the page |
| `up.sh` | Starts both with a fresh database. `RIG_N=<0-9>` runs separate copies side by side (frontend 5173+10N, sync 1234+10N, files in `/tmp/rig<N>`). `up.sh stop` stops that copy |
| `browser.mjs` | Headless Chrome with software WebGL, plus helpers: a saved player, plant a world, enter it, stand somewhere, read a store. `session()` loads a page again when the app's 5 s sign-in wait ran out and it came up as a guest. `SLOW=<n>` divides every page's CPU by n, to try a walkthrough as a slow machine would run it (`SLOW=40` is about two frames a second) |

Tests without tsx:
```
T="node --no-warnings --experimental-transform-types --import $PWD/scripts/verify/rig/hooks.mjs --test"
$T shared/*.test.ts shared/sim/*.test.ts
(cd server/sync-service && $T src/*.test.ts)
```

Walkthroughs (each prints what it checked and writes screenshots to `/tmp/rig<N>/`):

| Script | Covers |
|--------|--------|
| `check-game-tab.mjs` | Slice 1: mark arena, zones, lobby; save; outlines |
| `check-game-setup.mjs` | The Game tab's sections, NPC roster, rule cards, Library (faked routes), four screen sizes |
| `check-match-server.mjs` | Three players over raw sockets: queue, ready check, host start, instance partition, watcher, race, awe, record verifies, lists, Library. Run with the `--import hooks.mjs` flags above |
| `check-play.mjs` / `check-view.mjs` | The play and view layers against a faked server, four screen sizes |
| `check-play-live.mjs` | One player and NPCs through a whole race against the real server |
| `check-view-live.mjs` | Tune in, fly in, result, replay against the real server |
| `check-match-e2e.mjs` | **Three people in three browser contexts** (owner, a saved player, a guest): set-up, arrival, ring, ready check, spawns, each sees the other, the lobby doesn't, the owner tunes in (bodies, hologram), out of bounds and back, the goal, results, record verifies, play again together, a decline, the NPC vote, replays from Finished and Mine, the mini-map from another world. Passed at all four sizes |
| `check-match-more.mjs` | Play against from the chat name sheet; Hold / Release / Start now; a closed tab → an NPC takes the slot → Rejoin; Leave. Phone size |
| `check-templates-live.mjs` | One match each of collect, capture the flag, king of the hill, survive, build together and a two-card rules game with NPCs; every record verifies. Phone size |
| `check-library-live.mjs` | The Library against the real routes: save, list, bring into a second world, bring again, another creator brings it, credits. Phone size |
| `check-lobby-floor.mjs` | **A lobby that floats** (2026-12-23), as a visitor against the real server: the saved ring and arrival point come down to the floor, an arrival stays up there, the ring counts, past the edge they fall, and the Play sheet's "Take me to the lobby" brings them back (and is absent while in the lobby). `VP=phone\|small\|landscape\|desktop` |
| `check-first-minute.mjs` | The 2026-12-21 playtest fixes at two phone sizes: camera start distance, Origin card arrival and how much of the screen the portal takes, THRUST with no brake when the thumb slides, letting go stops the star, stick and drag turn about the same. Flight is counted in the game's own 60 Hz ticks, not in wall time (since 2026-12-28), so it holds on a machine that draws a frame or two a second |
| `check-world-pointer.mjs` | The pointer to the locked world (playtest 2026-12-21, item 6; a build on a branch): a first-time visitor's lock skips Origin, the arrow sits on the side to turn toward and clear of the HUD, the larger marker when facing the world, the arrow and marker keep up while stopped and turning, and the distance under the arrow and on the target chip keeps counting while flying at a steady speed with THRUST held. Four screen sizes, or `VP=phone` for one. Start from a fresh database (`up.sh`): on one that an earlier run had planted its worlds in, the two "arrow is on the edge" steps failed at 360 × 740 (2026-12-23) |
| `check-door.mjs` | The 18+ switch in the player panel against the real server: a guest is refused, the research note at the switch, on / off / on with one tap each, no date of birth or other entry. Four screen sizes. Run it against the real frontend (`npm run dev`) or the rig |
| `check-research.mjs` | "Take part in research" in the player panel against the real server (2026-12-31): a guest is refused; off by default; one tap shows the text and turns nothing on; "I agree" needs the 18-or-older tick, and the server holds the same line; the 18+ switch is not needed; off with one tap; then a player who was in research through the 18+ switch is asked once. Four screen sizes |
| `check-adult-worlds.mjs` | 18+ worlds against the real server and app, with two saved players (switch on, switch off) and a guest: who can make one, the veil (no name, colour or music in anyone else's universe), every way in shut (the app, a raw socket, ten routes), tiers flowing down, no cards, the plant sheet at four sizes, and the switch turned off while inside |
| `check-adult-files.mjs` | 18+ files with the two real services and no browser: starts the genai service itself (stand-in 18+ maker on, no keys), runs the sync service's own making, rating, placing and serving code against it. A pretend 18+ picture and sound are made, kept only in the private home, refused in a world for everyone, served only with a pass, and gone when blocked. Needs no `up.sh`; run with the `--import hooks.mjs` flags above |
| `check-arena-copy.mjs` | A running match keeps its own arena: the owner changes the stage and digs mid-match, the player's view doesn't change, the next match gets the new arena, the first record keeps the old one |
| `check-delete-player.mjs` | Delete my player: a saved player with two characters, a world, chat (in the world, in space and inside Origin), a match and the 18+ switch deletes; checks the promises through the API, the other player's screen and the database |
| `check-creator-path.mjs` | **A creator alone, by tapping, against the real server:** Make ▸ 🎯 Game is on screen, the default race, every place marked at default sizes (the lobby marked while standing on the stage goes beside it), save, ready, the ring, Play now with the starter NPCs, walk to the goal, results, back. `VP=phone\|small\|landscape` |
| `check-space-look.mjs` | Space on a touch phone: a drag on the open screen steers the star, a tap doesn't, the turn stops with the finger. Three phone sizes |
| `check-card-link.mjs` | A teleport link for a new player and for one this browser knows (the saved spot must not win); Origin's card: at the portal on a first visit, inside Origin for a returning player |
| `check-ladder-locks.mjs` | **The one ladder and the locks** (Phase 11, slice 2), against the real server and app: a first-timer has every tool locked; a tap on a locked tool opens Your journey with what unlocks it; walking, sprinting and jumping open the Library; “I’ve played before” opens the rest for no awe; a reload keeps it; signing in on another device restores it. `VP=phone\|small\|landscape\|desktop`; screenshots `ladder-<size>-<step>.png` |
| `check-firstlight.mjs` | **Firstlight, the required tutorial** (Phase 11, slice 3), against the real server and app: a first-timer taps a card for someone's world and lands in Firstlight instead, alone, with one control on screen; walks, sprints, jumps, goes through the gate, places a block on their own plot (Origin's record untouched), leaves by the door and flies with the pointer on the card's world; then the card is gone, the session's record says 8, and the next tap on the card opens its world. A second first-timer taps "I've played before". At each step the tutorial's card is measured against the controls on screen. `VP=phone\|small\|landscape\|desktop`; screenshots in `/tmp/rig<N>/firstlight-<size>-<step>.png` |
| `check-teachers.mjs` | **Firstlight's teachers, the optional tutorials** (Phase 11, slice 4), against the real server and app: after the required set each making tool is locked and names its teacher; beside the Terrain teacher the button says TALK, the sheet shows the fixed lines and "Show me", which opens Plan for no awe; a locked Create opens Your journey with "Take me to the Making teacher", which puts the player in front of that teacher; a reload keeps what was shown; before the first flight a teacher says to come back and the server answers 409. `VP=phone\|small\|landscape\|desktop`. |
| `check-origin-inside.mjs` | **Origin's inside** (Phase 11, slice 1), against the real server and app: a first visit's Origin card stays in space, the portal is the door in, an arrival faces the Mana Well with nothing in reach, the Wellkeeper (TALK, his fixed lines, the sheet's size and touch targets, Give to the well opens the giving sheet), the card portal sealed and then leading to the last card's world, the door out, a returning player's Origin card landing inside, and Origin closed to building except for a builder named through the admin route. `VP=phone\|small\|landscape\|desktop`. On this slow server the app sometimes gives up on its session after 5 s and carries on as a guest (on `main` too); the script loads the page again when that happens |
| `check-plan-sheet.mjs` | The Plan sheet with chips, a blueprint and failed makings (faked planner routes): nothing leaves the sheet or covers the thumbs; reason + Retry. Four screen sizes |
| `check-session-telemetry.mjs` | Session telemetry against the real server: one opening leaves one row (time visible, load milestones in order, first touch and first movement, frame percentiles, the guide's step), a second opening is visit 2 for the same player, junk and other sites are refused, insights leave scripted browsers out and carry no ids. Needs the real frontend (`npm run dev`), since it imports `node:sqlite` to read the database |
| `check-ad-click.mjs` | **Ads that lead to Aweborn** (2026-12-27), against the real server and app: a visit with Google's click code hands it to our server once and cleans the address; the code is in no cookie, storage or other request and no request goes to Google; the file Google Ads fetches needs its password (`dev-ads` in the rig), is empty until that player is saved with the real e-mail sign-in, then holds the code, the name and the time and nothing else; the Save panel tells that visitor what saving reports, and nobody else; a saved player's tap, Global Privacy Control, a European time zone and a plain visit keep nothing; the session record says `ad` and holds no code; the Privacy page's section at four sizes. Start from a fresh database (`up.sh`) |
| `check-make-on-ground.mjs` | Make ▸ Object with the maker's routes faked: on ground well above 0.5 m a made model (and a creature made to come alive) stands on the ground in front of its maker, none of it under it; a world with no terrain is unchanged. `VP=phone\|small\|landscape\|desktop` |
| `check-carry-snap.mjs` | **The Snap switch** (2026-12-31), against the real server and app: with Snap on, a block carried to a spot between cells facing a slant is in a cell in the hands and set down, on the ground, a side to the grid, and on top of a block already there; a shape placed or set down is in a cell too. The switch in the held-item bar is big enough to tap and nothing in the bar is cut off; a tap turns it off, and then a shape and a block (carried or from the hand) stay where they are let go; the choice is kept; on again, the next block is in a cell. `VP=phone\|small\|landscape\|desktop` |
| `check-peer-files.mjs` | **Files from a nearby phone** (Phase 06), two browser contexts in one world, linked by the server's introduction. The second browser's "internet" is a small server in the script that delivers a model at 300 bytes a second: the model comes from the first browser instead, checked, and the slow request is dropped; an older web copy is refused; a model the server gives no hash for is never asked for; a request that fails outright is still filled. The asset and hash routes are played by that small server (the rig has no genai-service), and the first browser's cache is filled by hand (the rig has no service worker). Phone size |
| `time-nearby.mjs` | **A measurement, not a check** (Phase 06): how long a newcomer waits for a world's models on a weak, slow and good connection, alone and with a browser in the world that has them. Prints a table; about 6 minutes. `MODELS=12 PROFILES=3g` for a bigger world on one connection |
| `check-stripe-load.mjs` | **Stripe's script stays off first load** (2026-12-23): a player who starts at Origin gets no Stripe script while the game loads and one request for it once the loading screen is gone; a player who arrives by a link to a far world gets none until the donation sheet asks. js.stripe.com is answered with a stand-in (no network here), so the real card form is a check for the live site. Start the rig with `VITE_STRIPE_PUBLISHABLE_KEY=pk_test_rig`. Phone size |
| `check-card-art.mjs` | Card paintings against the real server and app: a shaped world's look reaches its teleport lookup, every client's universe and the World Index; its card paints the interior, an unshaped world's paints its core, Ghosts' cards are veiled, Origin shows its printed painting; cards are wallet size and nothing pokes past the edge; the print page paints at 1100 × 900; a maker is offered the image model's painting, a finished one reaches the card and the print page, and the built-in painting comes back when it is cleared or can't load. Needs the real frontend (`npm run dev`). `VP=phone\|small\|landscape\|desktop` |
| `check-world-rename.mjs` | Renaming a world, no browser: the creator renames it and the teleport lookup, another player's universe and the world's own doc carry the new name under the same id; a guest, another player, Origin, a bad name and a second rename straight away are refused; an 18+ world keeps its stand-in name in the universe and its maker gets the new one behind the door. Start from a fresh database (`up.sh`) |
| `match-kit.mjs` | Shared helpers for the live scripts |

`check-match-server.mjs` assumes a fresh database (run `up.sh` first). The e2e has the
owner hold the queue around its decline step, because software Chrome at desktop size
can't act inside a ready check in time.

Limits: Chrome renders in software here (5 to 10 frames a second), so the scripts wait
on store state, not on time (flight: on the sim's ticks, as `check-first-minute.mjs` does); fonts, Stripe and Google sign-in can't load (no network).

Filming: [scripts/video](../../video/README.md) draws a video of the game frame by frame against the rig
(2026-12-28), for a machine that is too slow to record it live.

## Rig players have "played before"

Since Phase 11 a new player starts with every tool locked, and (slice 3) lands in Firstlight, the tutorial, whatever link they opened. Where a player lands is decided while the app starts, so `open()` in `browser.mjs` gives each rig browser its guest session and makes the app's own "I've played before" call **before** the app loads (from the site's Privacy page, which has no app on it). Scripts about other things then find the tools open and start where they always did. `session()` and `savedPlayer()` make the same call again; it changes nothing the second time.

Since slice 4 that call also counts the four making tools as shown ("I've played before" opens them; Alex, 2026-12-29), so a rig player has no tool locked. `check-teachers.mjs` is the player who did the required steps instead and meets the teachers.

Two other players can be asked for, in `open()`'s and `session()`'s last argument:

- `{ firstTimer: true }`: nothing is done for them. They land in Firstlight with every tool locked (`check-firstlight.mjs`, `check-ladder-locks.mjs`).
- `{ flyLeft: true }`: the tutorial's steps on the ground are behind them and flying is left, so the app starts them in space at the portal with the tutorial's card up. This is the player who used to be "new, in space, with the controls guide on screen" (`check-world-pointer.mjs`).

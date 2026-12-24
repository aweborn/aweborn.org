# What first load is made of (2026-12-23)

Why: Alex's idea that a nearby phone could hand over part of the game ([Phase 06 → Assets from a nearby device](../../../phases/06-offline-mesh.md#assets-from-a-nearby-device-alex-2026-12-23)). It only pays off where the wait is made of bytes a peer can supply, so this measures the bytes.

**None of this is player telemetry.** It is the size of the public build and of public files, measured in a lab. How long first load takes on real phones is in the insights service (`t_ttfb`, `t_app`, `t_scene`; [docs/telemetry](../../telemetry/README.md)) and stays there.

## Answer

Measured in seconds on held-down connections the same evening ([In seconds](#in-seconds-on-three-connections), below):

- **The wait is the game's code.** Nothing can happen until about 600 KB of it has arrived: 14 seconds on a weak signal, under 4 on slow mobile data, 1 on good.
- **For that whole wait the page was blank.** The loading screen was drawn by the code it was waiting for. Fixed 2026-12-23: a splash in the page itself is on screen in half a second.
- **After the code, space stayed black behind the HUD** until a 92 KB sprite for the nebula arrived from another site: 6 more seconds on a weak signal. If that site couldn't be reached, the game fell over to its "no 3D graphics" page. Fixed 2026-12-23: the sprite is our own, 15 KB, and the sky no longer waits for it.
- **Stripe's script (a third of the download) did not delay the scene.** It started after the code was in. It did compete with everything that loads next. Fixed 2026-12-23 ([pull request #16](https://github.com/aweborn/aweborn.org/pull/16)): it loads when the player sights Origin, or when the donation sheet needs it.
- **A card for a world with no models (Origin): nothing else heavy is downloaded.**
- **A world with models: the models outweigh the code from the first one.** One web copy of a model is about 1.2 MB. Models from a nearby phone are built ([Phase 06 → Build](../../../phases/06-offline-mesh.md#build)).

**What was left was the 600 KB.** Every 50 KB less is a second less on a weak signal. A fifth of it now loads behind the scene: [Less code before the scene](#less-code-before-the-scene). The deploy now compresses the rest harder, an eighth less again: [For the deploy](#for-the-deploy).

## In seconds, on three connections

`scripts/perf/first-load.mjs` serves a built copy the way the CDN does and opens it in a fresh headless Chrome with the connection held down by Chrome's own network emulation. Fonts, Stripe and the nebula sprite come from other hosts on the live site; they are answered with stand-ins of the same size through the same held-down connection. Median of 2 runs. **It is not a phone:** Chrome draws in software here, so everything after "code in" is slower than on a real device, by the same amount for every build. Compare the rows with each other.

This morning's build (before any of today's changes):

| Connection | First paint | Code in | Loading screen gone | Space drawn |
|---|---|---|---|---|
| Weak signal (400 kbit/s, 400 ms) | 13.4 s | 13.8 s | 13.9 s | 20.4 s |
| Slow mobile (1.6 Mbit/s, 150 ms) | 3.6 s | 3.7 s | 4.1 s | 5.8 s |
| Good mobile (9 Mbit/s, 60 ms) | 0.9 s | 0.9 s | 1.7 s | 1.9 s |

After the boot splash, our own fonts and our own nebula sprite:

| Connection | First paint | Code in | Loading screen gone | Space drawn |
|---|---|---|---|---|
| Weak signal | **0.5 s** | 13.9 s | 15.0 s | **14.2 s** |
| Slow mobile | **0.2 s** | 3.7 s | 5.7 s | **4.4 s** |
| Good mobile | **0.1 s** | 1.0 s | 2.9 s | 1.9 s |

- **First paint** is the first thing drawn that isn't background. It used to be React's loading screen, which needed all the code. Now it is the splash in `index.html`.
- **Loading screen gone** is later than before, and that is right: it used to go the moment the canvas existed, with nothing in it. Now the first frame it waits for has the sky in it, and drawing that frame in software takes about a second here. This is also what telemetry's `t_scene` marks, so `t_scene` from before 2026-12-23 could be seconds earlier than the moment a player saw space.
- **Space drawn** is when the canvas shows something other than black.
- Bytes before the scene: 606 KB of code and 80 KB of fonts in both; 312 KB of Stripe and 92 KB of sprite this morning, none and 15 KB now.

What changed, all in one pull request:

| Change | Where |
|---|---|
| A splash in the page itself, replaced by React's loading screen when the code arrives. After 8 seconds it says the connection is slow; after 40, to check it and reload | `index.html` |
| The game's stylesheet no longer blocks drawing; React waits for it before its first render | `vite.config.ts` (`stylesheetAfterSplash`), `src/main.tsx` (`appStylesReady`) |
| Inter, Outfit and Jost from our own site instead of Google's (the same font files). No page of the site asks Google for fonts any more | `src/fonts.css`, `public/legal.css`, `public/fonts/`, `public/proto/mobile-ui.html` |
| The nebula's sprite is our own (made by `scripts/dev/make-cloud-sprite.py`), and the clouds have their own Suspense and error boundary, so they can neither hold the sky back nor take the canvas down | `src/components/Environment.tsx`, `src/assets/cloud.webp` |

The old sprite was drei's default, fetched from `rawcdn.githack.com`. Its repository has no licence file, so it was not copied; ours is generated from noise. In the space scene the two are indistinguishable (the nebula is drawn at 8 to 15% opacity).

## Less code before the scene

Built 2026-12-23 (a second pull request, on top of the first). The game's code was one chunk; now the first chunk holds what it takes to show space and its HUD, and the rest follows:

| Piece | When it is fetched | Compressed |
|---|---|---|
| The sheets, toasts and banners (`LateUi`: Make, Library, Game, World Index, donation sheet, match bar…) | As the scene appears | 56 KB |
| Bloom and vignette (`SceneEffects`) | As the scene appears, on quality tiers that have them | 22 KB |
| Everything drawn inside a world, with the model loader (`Interior`) | On stepping into a world; fetched ahead a few seconds after the scene | 40 KB + 14 KB shared |
| The model simplifier (`meshoptimizer`) | With the first model; fetched ahead | 38 KB |
| Play nearby (`MeshPanel`, already separate) | On opening it; now fetched ahead, so it is there with no connection | 51 KB |

Anything visible the moment the scene is (the HUD, the dock, the mana pill, the chat and Plant buttons) stays in the first chunk, so nothing pops in late.

All three builds, same lab, median of 2 runs:

| Connection | | This morning | Splash, fonts, sprite | + code split |
|---|---|---|---|---|
| Weak signal (400 kbit/s, 400 ms) | First paint | 13.4 s | 0.5 s | 0.5 s |
| | Game starts | 13.4 s | 13.5 s | **11.0 s** |
| | Space drawn | 20.3 s | 14.2 s | **11.6 s** |
| Slow mobile (1.6 Mbit/s, 150 ms) | First paint | 3.6 s | 0.2 s | 0.2 s |
| | Game starts | 3.6 s | 3.6 s | **3.0 s** |
| | Space drawn | 5.8 s | 4.3 s | **3.6 s** |
| Good mobile (9 Mbit/s, 60 ms) | First paint | 0.9 s | 0.1 s | 0.1 s |
| | Game starts | 0.9 s | 0.9 s | **0.7 s** |
| | Space drawn | 1.9 s | 1.6 s | **1.4 s** |

Code a player waits for: 606 KB → **483 KB**. Another 166 KB of code arrives behind the scene.

**What keeps late code from costing anything later** (`src/lib/lateCode.ts`):

- The pieces nobody has asked for yet are fetched a few seconds after the scene is up, so stepping into a world or opening Play nearby never waits on the network.
- Every file the page loaded is then handed to the service worker's cache (`public/sw.js`), fonts and sprite included, so the next visit has all of it with no connection. Before this, Play nearby was only there offline if it had been opened online first.
- A piece that can't be fetched is tried three times. The parts of the page that wait on one sit behind `Quiet` (`src/components/Quiet.tsx`): a failure costs that part and is logged, where an error used to climb to the top and take the canvas or the whole page down.
- If code can't be fetched in the first 30 seconds of a visit, the page reloads once. That is the case of a deploy landing between the page and its code.

**Checked:** `scripts/perf/smoke.mjs` (new) opens the *built* game: the late pieces arrive, the World Index and the donation sheet open, a link into a world draws its inside, the service worker ends up holding every piece, and a second visit with the network cut still starts and opens a sheet. The rig's walkthroughs on the same code: first-minute, card-link, space-look, creator-path, plan-sheet, game-tab, game-setup, make-on-ground, library-live, play, view, door, world-pointer, play-live, view-live, templates-live, match-more, stripe-load, peer-files, none failing. `check-arena-copy` fails 3 of its 52 checks here, the same 3 as on `main` in this sandbox (waits of 8 to 20 seconds that software rendering misses).

**What is still in the first chunk, and why:** React and React Three Fiber (about a third), three.js, Yjs (the universe is a shared document from the first frame), and the game's own code for space, flight, the HUD and sync. The account panel (sign-in, passkeys, the device-link QR) could go next, about 15 KB; it needs its always-visible chip separated from the rest.

## For the deploy

Two things the measurements turned up that no code change can reach.

**1. The CDN compresses lightly. Built 2026-12-23, night** (Alex: *"please build the code compression. I approve a github workflow PR and merge"*). CloudFront compresses on the fly at about brotli level 5. The deploy now compresses the code and styles itself at level 11 (`scripts/deploy/precompress.mjs`, each file checked by decompressing it again) and uploads those copies over the plain ones with `Content-Encoding: br` and a year's `immutable` caching (Vite names them by content). If that step fails the deploy still succeeds, with CloudFront's compression as before.

- The gain is an eighth, not the fifth first written here: the 2,645 KB of code and styles are 707 KB at level 5 and 625 KB at 11. (The fifth came from one earlier reading of the main chunk that matched level 4.)
- A browser that doesn't accept brotli would get it anyway. Every browser that can run the game accepts it.
- To undo: revert the workflow step; the next deploy uploads the plain copies again.
- **On the live site after its first deploy (2026-12-23, night):** the main chunk comes with `Content-Encoding: br` and `Cache-Control: public, max-age=31536000, immutable`, 213 KB → 189 KB. All code and styles a visit to Origin loads: 709 KB → 624 KB (before the scene 596 → 529 KB). The game starts.

**2. Each deploy deletes the last build's files at once** (`aws s3 sync --delete`). A player whose page loaded just before a deploy can ask for a file that is gone. The code recovers (it reloads once, early in a visit; later pieces are fetched ahead and kept by the service worker). Keeping old builds' files for a while needs a prune step too. Not built.

## Code

Production build of `main`, sizes as the live site serves them (compressed), opening `/w/<Origin>` in a desktop browser. Timings from that run are not used (warm cache, fast line).

| What | Over the wire | To parse |
|---|---|---|
| `index-*.js` (the game) | 470 KB | 1,562 KB |
| `cardArt-*.js` (three.js, shared with the card-art page) | 173 KB | 735 KB |
| `index-*.css` | 39 KB | 224 KB |
| Fonts (Inter, Outfit from Google, 2 files + 1 stylesheet) | 81 KB | |
| **Stripe.js** (`js.stripe.com`, plus its iframe) | **319 KB** | **1,280 KB** |
| **Total before** | **1,084 KB** | 3,582 KB of script |
| **Total with pull request #16** (Stripe only when the donation sheet opens) | **765 KB** (−29%) | 2,302 KB of script (−36%) |

Why Stripe loaded: `DonationModal.tsx` imported `loadStripe` from `@stripe/stripe-js`, whose plain entry adds the script tag as soon as the module is imported. `@stripe/stripe-js/pure` adds it only when `loadStripe()` is called (`src/lib/stripe.ts`).

What `index-*.js` is made of (share of source text): the game's own code 34%, @react-three/fiber 13%, postprocessing + n8ao 17%, react-dom 11%, yjs + lib0 9%, three extras 6%, meshoptimizer 3%, qrcode 1%. It is one chunk; only the Play nearby panel is split off.

## Assets

- **Origin, opened from its link:** no model, picture or sound was requested in the first 12 seconds. The world itself arrives over the room socket (not sized here).
- **Models:** the Library lists 56. The web copies of 25 of them (what phones download) are 0.99 to 1.99 MB, median 1.22 MB. The originals are 5 MB to 313 MB and are never sent to phones.
- **A web copy is not named by its own hash.** `<sha256>.glb` is the hash of the *original*; the web copy under the same name has different bytes (`server/genai-service/src/optimize.ts`). A phone that gets a model from a peer therefore can't check it against its name, and needs the server to say what the web copy's hash is. Pictures and sounds are stored once, so their name is their hash.

## Could a very small loader fetch the rest from a peer? (Alex, 2026-12-23)

> *"It should also try to measure if it can just load a really small portion of the app which would provide the peer connection for the rest of the assets and other stuff. Even scripts could technically be sent over that channel if the only thing that loads first is that channel."*

**Yes, by size.** A throwaway prototype of the loader (open a signalling socket, answer a WebRTC offer, take files in chunks, check each against a SHA-256 published by aweborn.org, store them where the service worker serves from, then start the game) is **1.3 KB** compressed. With the page (3 KB) and the service worker (3.6 KB) the first trip to the internet would be **under 10 KB instead of 765 KB**.

**The link itself is fast enough.** Two peers in one desktop Chrome: the data channel opened in 15 to 70 ms and carried 28 to 30 MB a second in 16 KB chunks. That is the browser's ceiling, not a phone on Wi-Fi; nothing was measured on phones.

**What it needs that doesn't exist:**
1. A way to meet a peer before the game is loaded. Today the server introduces two phones only once both are in the same world's room, which needs the whole game. The loader needs a small signalling endpoint of its own.
2. A list of the build's files with their hashes, published by the deploy. Code from a peer is run only if it matches. Without that, a peer could hand over any script.
3. A peer on the same Wi-Fi or hotspot that holds the *same build*. After a deploy, phones that haven't reloaded hold the old one.
4. The service worker in control on the very first visit, so the files the loader stored are the ones the page runs.

**When it would be faster:** only when the internet is slow. The loader spends about a second finding a peer; 765 KB takes about a second at 6 Mbit/s and about 15 seconds at 400 kbit/s. Below roughly 2 Mbit/s the peer wins; above it the CDN does. The network copy should start at once and whichever finishes first wins, so a missing peer costs nothing.

**The native app makes it unnecessary there:** the code ships inside the app (Phase 06, step C).

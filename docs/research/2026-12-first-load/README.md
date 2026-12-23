# What first load is made of (2026-12-23)

Why: Alex's idea that a nearby phone could hand over part of the game ([Phase 06 → Assets from a nearby device](../../../phases/06-offline-mesh.md#assets-from-a-nearby-device-alex-2026-12-23)). It only pays off where the wait is made of bytes a peer can supply, so this measures the bytes.

**None of this is player telemetry.** It is the size of the public build and of public files, measured in a lab. How long first load takes on real phones is in the insights service (`t_ttfb`, `t_app`, `t_scene`; [docs/telemetry](../../telemetry/README.md)) and stays there.

## Answer

- **A card for a world with no models (Origin): first load is all code.** Nothing else heavy is downloaded.
- **A world with models: the models outweigh the code from the first one.** One web copy of a model is about 1.2 MB; all the code is about 0.77 MB.
- **A third of the code download was Stripe's payment script**, loaded on every opening though it is only needed in the donation sheet. Fixed the same day ([pull request #16](https://github.com/aweborn/aweborn.org/pull/16)): it loads when the player sights Origin, after the scene is up, or when the donation sheet needs it.

So both halves of the idea are real: models from a nearby phone help in any built-up world, and only code from a nearby phone (the small loader below) would help the Origin card.

The first half is built (2026-12-23, the same day): [Phase 06 → Build](../../../phases/06-offline-mesh.md#build). It added 3.6 KB compressed to the game's chunk, which the table below does not include.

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

## Cheaper wins on the code side, not done

Each needs a look on a phone, so they are listed for engineering, not built:

- **Fonts from our own site.** The stylesheet is an `@import` to Google inside `index.css`, so first paint waits on two more hosts. 81 KB and two connections.
- **Split the game's chunk.** The post-processing effects (17% of the chunk) and the panels nobody opens in the first minute (Make, Library, Game, planner, sign-in) can load after the scene is up.

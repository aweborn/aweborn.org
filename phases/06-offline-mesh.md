# Phase 06: Offline & Mesh Networking

**Status:** `[~]` PWA + cold-start offline shipped (2026-10-22); connectivity chip + IndexedDB shipped (Rough Draft M7a, 2026-10-28); mesh next (M7b)
**Depends on:** [Phase 02: Multiplayer Core](./02-multiplayer-core.md)
**ROADMAP reference:** [Offline & Off-Grid Networking](../ROADMAP.md#offline--off-grid-networking)
**Estimated sessions:** 3-4

## Goal

Make Aweborn work **without internet**. Two phones in the same room (or in the woods) can join each other's world with zero connectivity. Offline creations sync when reconnecting and are placed by the server like any other world (solid inside the Frontier, a Ghost on the universe map outside it; see [Phase 05](./05-mana-economy.md#architecture-decisions)). The app is a PWA with Service Worker caching — it loads and runs even without a network.

## Architecture Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Offline storage | Service Worker + IndexedDB | PWA standard, works everywhere |
| P2P transport | WebRTC DataChannels via y-webrtc | Browser-native, Yjs integration built in |
| QR signaling | QWBP (55-100 bytes) | Reliable scanning, fits small QR codes |
| NFC | NDEF URL records (OS-handled, not Web NFC API) | Works on both iOS and Android natively |
| Reconnect strategy | Yjs auto-merge + server spatial resolution | CRDT guarantees no conflicts |
| Dual-mode | Online (custom WebSocket room protocol to VPS) + Offline (y-webrtc P2P) simultaneously | Seamless transition. *Note: the online path is not y-websocket (see phases/README Technical Notes), so reconnect/state-vector sync must go through the `universe-sync` / `world-sync` messages.* |
| Player movement offline / in a mesh | **[Phase 09](./09-authoritative-flight.md)** shared sim: peers exchange *inputs* and simulate each other; each player's input log is replayed by the server on reconnect | Same code online, offline and in a mesh; offline cheating capped at what a perfect honest flier could do (2026-10-12) |

## Tasks

### Service Worker & PWA
- `[x]` Create `public/sw.js` — Service Worker for offline caching *(2026-10-22, registered + warmed in `src/main.tsx`)*
- `[x]` Cache strategy: cache-first for static assets, network-first for API calls *(network-first navigation → cached `/index.html`; cache-first hashed bundles + `<sha256>.glb`)*
- `[x]` Add `manifest.json` for PWA (installable on mobile) — *shipped as `public/site.webmanifest`*
- `[x]` Offline detection: `navigator.onLine` + `online`/`offline` events *(M7a: `src/hooks/useConnectivity.ts`; `useCRDT` now drops the socket on `offline` so edits queue instead of going into a dead socket)*
- `[x]` IndexedDB: persist Yjs Y.Doc state locally for offline access *(M7a: `src/lib/offlineCache.ts` on IndexedDB `aweborn-offline`, raw bytes, in-memory mirror so reads stay sync; one-time move from localStorage; localStorage fallback)*
- `[x]` Test: load aweborn.org → go offline → app still works *(2026-10-22)*

### WebRTC P2P (y-webrtc)
- `[~]` Install `y-webrtc` and configure alongside the existing WebSocket room protocol (`useCRDT.ts`) *(M7b deviation: no y-webrtc (it needs a signaling server, which defeats offline). `src/lib/mesh.ts` runs its own `RTCPeerConnection` + negotiated DataChannel next to the room socket)*
- `[x]` Dual provider setup: Yjs doc syncs over both WebSocket AND WebRTC *(M7b: the active world doc; peer updates carry a `mesh` origin and are never forwarded to the server: each phone uploads only its own queue)*
- `[~]` P2P connection management (discover peers on same LAN via signaling) *(M7b: QR signaling instead of discovery; star with the host relaying, up to 6 links)*
- `[ ]` Ephemeral data over DataChannels (avatar positions, voice) — *replaces/augments the current WebSocket presence relay (msg `0x09`) for scale*. **Phase 09:** movement goes over DataChannels as *inputs*, not positions (milestone 9E)
- `[x]` Graceful fallback: WebRTC fails → WebSocket only, and vice versa *(M7b: each runs on its own; a failed link shows a retry, the socket keeps going)*

### QR Code Signaling (QWBP)
- `[~]` Install/integrate QWBP library *(M7b deviation: own compact codec `shared/mesh-signal.ts` (ufrag, pwd, fingerprint, ≤4 candidates, worldId), a real Chrome offer packs to 119 bytes; tests in `mesh-signal.test.ts`)*
- `[x]` Create `src/components/QRHostPanel.tsx` — Host World flow *(M7b: one panel for both sides, `src/components/MeshPanel.tsx`, lazy)*:
  1. Create RTCPeerConnection
  2. Wait for ICE gathering complete
  3. Binary-pack offer via QWBP
  4. Display as QR code on screen
  5. After scanning answer QR → connection established
- `[x]` Create `src/components/QRJoinPanel.tsx` — Join World flow *(M7b: same `MeshPanel.tsx`; camera via BarcodeDetector, else jsQR; paste fallback)*:
  1. Scan host's QR code (camera API)
  2. Create RTCPeerConnection
  3. Set remote description from scanned offer
  4. Create answer, wait for ICE complete
  5. Display answer as QR code
  6. Host scans → DataChannel opens
- `[x]` Two-scan handshake: host displays QR → joiner scans → joiner displays QR → host scans → connected *(M7b, tested between two browser contexts with the paste path; not yet on two real phones)*
- `[x]` Pipe Yjs CRDT updates through the DataChannel *(M7b: state vectors on open / world change, then updates; >16 KB split into chunks; presence too)*

### NFC URL Support (Tap-to-Join)

> **Scope note:** This section covers *session* join links (`/join/…`, `/j#<sdp>`). World teleport links on NFC **trading cards** (`/w/<uuidv4>`) plus the World Index live in [Phase 08](./08-nfc-trading-cards.md). Phase 08 depends on this phase's Service Worker for offline card taps. Share the URL-parsing boot code between `Join.tsx` and Phase 08's `TeleportSystem`.

- `[ ]` Online mode: `aweborn.org/join/<worldId>` — deep link route
- `[ ]` Create `src/pages/Join.tsx` — handles join URL, connects to world
- `[x]` Offline mode: `aweborn.org/j#<base64-QWBP-offer>` — SDP in URL hash *(M7b: the host's QR is `/j#<b64url>`, so a phone camera opens the game and joins)*
- `[x]` Join page reads `window.location.hash`, extracts SDP, generates answer *(M7b: `takeJoinLink()` in `main.tsx`, no separate page)*
- `[ ]` Documentation: how to write join URLs to NFC stickers
- `[~]` *(M7c: a tap on a world this phone has never seen, while offline, is saved (`aweborn.waiting-tap`, 6 h) and opens by itself on `online` or the next boot; known worlds already open offline from the cache. The World Index entry is recorded on arrival, not queued blind (we don't know the world's name offline))* Offline card tap (Phase 08): if `/w/<uuid>` is opened offline, serve cached app and queue a *pending* World Index entry

### Offline Reconnect
- `[x]` *(M7c: after a full `world-sync`, the client sends what its own Yjs client wrote beyond the server's state vector (`ownUnsentEdits` in `universeStore.ts`): edits that went into a dying socket now arrive. Own client only, so mesh peers' edits are never uploaded for them)* On reconnect: re-run `universe-sync` / `world-sync` state-vector exchange over the room protocol to push local state to the VPS
- `[ ]` On reconnect: upload the offline input log for server replay ([Phase 09](./09-authoritative-flight.md) 9C); the IndexedDB store here hosts it
- `[x]` Server validates structural changes, resolves collisions *(M1 world authority validates; M7c adds the collision nudge below)*
- `[ ]` Offline creations sync and are placed by the same rule as any world (born solid inside the Frontier, else a Ghost on the map until its meter fills; Phase 05); show the "settling" shimmer meanwhile
- `[x]` If offline creation collides with online creation → server nudges it to nearest open space *(M7c: `shared/nudge.ts` + `WorldAuthority.apply`: a new object on the same spot (every axis < 0.3) as another player's moves to the first free spot on rings of 8 around it; own objects and neighbours never move; skipped in worlds with > 5,000 objects)*
- `[x]` Client sees object smoothly slide into resolved position *(M7c: the server writes `nudge {fx, fz, t}`; `PlacedObjectMesh` glides it over 0.9 s, only if fresh)*

### Tiered Connectivity UI
- `[~]` Status indicator in HUD showing connectivity tier *(M7a: `SyncBridge` chip shows solo + reconnecting; online shows nothing. M7b: yellow "No internet: playing with N nearby players")*:
  - 🟢 Online (WebSocket to VPS)
  - 🟡 Local mesh (WebRTC P2P only)
  - 🔴 Solo offline (local only)
- `[x]` Seamless transitions — no user action needed when connectivity changes *(M7a: offline → queue in IndexedDB → `online` reconnects and drains it)*

### Network-less play (Alex, 2026-10-31: a defining feature)
> *"If two people are playing on the metro and the signals cut out for seconds or minutes at a time, we NEED that local pairing. We absolutely need something for very flaky networking."* A web page can't find a nearby phone without a shared network (no Bluetooth / peer-to-peer Wi-Fi in browsers; metro Wi-Fi usually blocks phone-to-phone), so true local pairing needs a native app. Alex wants the app (C) and is OK with the store fees ($99/yr Apple, $25 Google).
- `[x]` **A1 (2026-10-31):** flaky-network presence: a player we stop hearing from glides along their last velocity (eases out, ≤ 1.5 s worth), dims, and is kept while *our* link is down (no socket + no mesh: 2 min; nobody heard for 1.5 s: 30 s; else 3 s) (`usePresence.ts`, `PlayerStars.tsx`; interiors glide but don't dim yet)
- `[x]` **A3 (2026-10-31):** Play nearby tip: different networks or a train → Personal Hotspot on one phone
- `[x]` **A2 (2026-10-31):** auto-pair (no QR) when online: the server introduces players in the same world from the same public IP; WebRTC host candidates only (same network), so the link survives the internet dropping. Signaling over the room socket (new message type); cap peers (`MAX_MESH_PEERS`). → `server/sync-service/src/mesh-intro.ts` (groups by world + IP, newcomer offers to the group's hub, SDP relayed only inside the group, 30 signals / 10 s, 8 KB cap; `/stats` → `meshIntro`), `0x12 mesh-signal`, `mesh.ts` auto links (silent on failure; hub passes peers' presence on once as `T_PRESENCE_RELAYED`; `T_HELLO` page id drops a duplicate link after a socket reconnect)
- `[x]` **A4 (2026-10-31):** faster resume after a drop: reconnect backoff capped at 5 s (was 10 s), heartbeat every 5 s with a 12 s silence limit (was 15 s / 40 s), so a dead socket on flaky cellular is replaced in ~12 s instead of ~55 s. *Not done:* dimming players inside worlds (they glide but don't dim)
- `[ ]` **B:** real-device spike, iPhone ↔ Android, no network: Google Nearby Connections on both (iOS package), fallback Bluetooth LE peripheral/central. Go/no-go for D
- `[ ]` **C:** app shell: Capacitor build of aweborn.org (one codebase), universal links (card taps open the app if installed), TestFlight + Play internal testing, store listings. **Bundle the game in the app** (not a webview of the live site), so it opens with no network at all. **Blocked on tools (2026-10-31):** this Mac has no Xcode, CocoaPods, Android SDK or Java; B and C need them (see ROUGH_DRAFT → Waiting on Alex)
- `[ ]` **D:** native nearby link as a mesh transport (mesh.ts already exchanges bytes per link); automatic discovery while the app is open. **Decided (Alex, 2026-10-31):** players you've linked with before link automatically; strangers are asked first
- **Getting a web player into the app** (2026-12-23, a brainstorm with questions to grill, nothing decided): [From the web game to the app](../docs/research/2026-12-web-to-app/README.md). The store can't be skipped; one address for web and app, a one-time code through Play, and what an iPhone App Clip can and can't do.

## Assets from a nearby device (Alex, 2026-12-23)

> *"There is a lot of latency on first load - would it improve if the offline mesh … could act as an extra node to get assets from? … I could show an example of swiping a card on my device, then they do it, then they actually get some of the assets from my device to speed everything up … this would help a lot in places with really spotty connections where I already have everything."*

**The idea:** a phone that already holds a world hands its heavy files to a nearby phone over the mesh link, so a newcomer on a weak signal downloads far less from the internet.

**Status (2026-12-23):** decided, measured, and the browser version is built: models and sounds pass between phones that share a mesh link, checked, raced against the CDN. Tried with two headless browsers and with the previous build on one end; **not tried on phones or real Wi-Fi.** What it is and what it leaves out: [Build](#build) below. Measurements: [docs/research/2026-12-first-load](../docs/research/2026-12-first-load/README.md). Session record: [docs/sessions](../docs/sessions/2026-12-23-files-from-a-nearby-phone.md).

### Decisions (Alex, 2026-12-23)

| Question | Decision | Alex's words |
|---|---|---|
| Does a phone ask before serving its files to a nearby player? | **No, automatic** (like A2) | *"automatic"* |
| Which files? | **The world both are in, and the outer world** | *"everything that would matter, not everything. Current world and the outer world probably."* |
| Is "join my hotspot" acceptable in the card demo? | **No. The spotty-place demo waits for the native app** (C, D). The browser version covers phones already on one Wi-Fi | *"no, I guess that waits for native."* |
| A very small first load that fetches the rest, scripts included, from a peer | **Measure whether it can** (done, see the research note: yes by size, under 10 KB, but it needs three things that don't exist) | *"Even scripts could technically be sent over that channel if the only thing that loads first is that channel."* |
| When is this looked at again? | **When phones can link to each other directly** (two phones with the same service, no cell or Wi-Fi network between them). Until then it stays as built: phones on one network | *"We will eventually revisit this if there is ever a change in the ability for a phone to connect to another phone if they both have the same service (like a direct link) as opposed to always going over the cell or wifi network."* (2026-12-23, night) |

### What a nearby phone can and can't supply (in a browser)

| Part of first load | From a peer? | Why |
|---|---|---|
| The page and the game code | Not today | A browser loads aweborn.org's code only from aweborn.org. A small loader could change that: [research note](../docs/research/2026-12-first-load/README.md#could-a-very-small-loader-fetch-the-rest-from-a-peer-alex-2026-12-23) |
| The world doc | Already does | M7b |
| Models (`<sha256>.glb`) | **Yes (built)**, with the web copy's hash from the server | The name is the hash of the original, not of the web copy a phone downloads |
| Sounds (`.mp3`, `.wav`) | **Yes (built)** | Stored once, so the name is the hash. The server is still asked first, so a blocked sound isn't traded |
| Pictures (`.webp`) | Not yet | They load through `<img>`, which the loader can't stand in front of, and they are small |

**Catches:**
- The link needs one shared Wi-Fi or hotspot (A2 auto-pair, or the QR).
- The first tap still needs some internet: the game code, A2's introduction through the server, and the hash of each model.
- 18+: nothing passes between phones in an 18+ world until the mesh has its door check ([Age grill impact](#age-grill-impact-2026-11-07-not-built)).
- In space the server introduces nobody (A2 groups by world), so "the outer world" has no peers yet. It also has nothing heavy to fetch: opening Origin downloads no model, picture or sound.

### Build

**How it works (2026-12-23).** `shared/peer-files.ts` is the protocol, `src/lib/peerAssets.ts` the browser side, `src/lib/mesh.ts` the link.

- Every mesh link gets a second data channel for files, so a 2 MB model never holds up presence or edits. Both ends first say they speak it (a new `T_CAPS` frame); a phone on an older build never does, and is asked for nothing.
- A load of `<sync>/assets/<sha256>.glb|mp3|wav` goes to the network at once, as before. If a peer is linked (or being linked) and the load is still running after 150 ms, the phone asks the server what the file must hash to (`?digest=1`), then asks the peer. Whichever source finishes the file first is used; the other is dropped. With nobody nearby a load is untouched.
- If the network request fails outright, a linked peer gets 10 seconds to hand the file over before the load fails.
- For the first 10 seconds after stepping into a world, a load is held open the same way even with no peer yet: that is when the server introduces phones on one network, and on a quick connection a load's answer from the network can be here before the introduction is.
- A phone sends two files at a time. One asked for more says so for the rest (`wait`), and the asker waits up to two minutes for a queued file (4 seconds for a phone that says nothing). A phone whose queue is full says `busy` and is asked again 2 seconds later.
- A file from a peer is kept in the service worker's cache, so this phone can pass it on. On a first visit (no service worker in charge yet) the network's copy is kept too while a peer is around.

**The rules it keeps** (each has a test in `shared/peer-files.test.ts`):

| Rule | Why |
|---|---|
| Nothing from a peer is used unless its SHA-256 is the one the server just named | A peer could send anything. And a file the server has blocked gets no hash (410), so it isn't traded by phones that still hold it |
| A phone gives only files it loaded itself, in the world both are in | Otherwise a peer could probe its cache and learn which other worlds it has visited |
| A phone gives a file only to a peer that names its hash | The hash comes from the server, so whatever gates the server's answer later gates the peer copy too |
| Nothing passes in an 18+ world, either way | Until the mesh has its door check ([Age grill impact](#age-grill-impact-2026-11-07-not-built)) |
| At most 2 transfers out at once, 24 waiting and 200 MB per peer; files up to 24 MB | A room full of phones can't drain one (AGENTS → viral growth) |

**Server:** `GET /assets/<file>?digest=1` on the sync service passes to `GET /assets/<file>/digest` on the genai service (`web-digest.ts`): the SHA-256 and size of the copy the asset route serves at that moment, kept in memory for an hour. 410 for a blocked file. **When 18+ assets get gated delivery ([Phase 07](./07-genai-creation.md)), this route is gated the same way.**

**Checked:** 21 protocol tests, 3 server tests; `scripts/verify/rig/check-peer-files.mjs` (two browsers in one world, the second on a network that delivers 300 bytes a second: the model arrives from the first in under a second after they link, the slow request is dropped; an older web copy is refused; a model with no hash is never asked for; a request that fails outright is still filled); the two server routes against a local genai service with real files; a browser on this build with one on the build before it, both ways round, still link and share edits.

**On the live site (2026-12-23, after the merge):** for nine Library models the hash the server names is the SHA-256 of the bytes the CDN serves (all nine are web copies, 1 to 2 MB); a sound answers with its own name; a missing file gets 404; the game opens on the new build with the loader in place. Phones trading a file on the live site: not tried.

**How much it saves (2026-12-23, evening; a lab, not phones):** `scripts/verify/rig/time-nearby.mjs` steps a fresh browser into a world with 5 models of 1.5 MB, with its internet held to a speed, once alone and once with a browser in the world that has the models. Time until every model is ready to draw:

| The newcomer's internet | Alone | With a phone nearby | Models from the phone |
|---|---|---|---|
| Weak signal (400 kbit/s) | 154 s | **6.2 s** | 5 of 5 |
| Slow mobile (1.6 Mbit/s) | 41 s | **6.0 s** | 5 of 5 |
| Good mobile (9 Mbit/s) | 9.8 s | **6.6 s** | 5 of 5 |
| Slow mobile, 12 models (18 MB) | 94 s | **9.0 s** | 12 of 12 |

With a phone nearby the wait no longer depends on the internet: about 3.5 seconds go to linking (the server's introduction a second after stepping in, then the two browsers finding each other), the rest to passing the files. The link between the two browsers is one machine's loopback, so read "nearby" as "a good local Wi-Fi", and the lab draws in software on two shared cores, so a phone's own numbers will differ.

**Three faults the timing found, fixed the same evening:**

1. **Linking took 4.5 seconds, 2.5 of them a wait for nothing.** The browser making the offer waited for Chrome to call its address gathering "complete", which Chrome doesn't do until the link is up; the wait ran into its 2.5-second cap every time. The automatic link now sends its offer 300 ms after its last local address (`gather` in `mesh.ts`). Linked in about 3 seconds. The QR path still waits for "complete": its code is scanned by hand, so a missing address costs more there.
2. **On a good connection the phone nearby was often never asked** (1 run in 3 got its models from it): the network had answered before the introduction arrived, and the load went on alone. Fixed by the 10 seconds above. 8 runs of 8 since.
3. **A world's third model and on could be given up.** The asker allowed 4 seconds for a file to start; the giver sends two at a time and said nothing about the rest. When the first two took longer than 4 seconds, the others fell back to the network. Fixed by `wait` and `busy` above. A phone on the build before them ignores both words and behaves as it did (tried both ways round).

**Not checked, and limits:**
- **No phone, no real Wi-Fi.** Chrome and Safari hide local addresses behind mDNS names and some Wi-Fi blocks phone-to-phone traffic (the same open question as A2).
- **It only helps once the game code is loaded and both are in the world,** because that is when the server introduces them. Origin's card downloads no models, so the card demo is not faster for this.
- **It needs the internet for the hash.** With none at all, no file passes. A list of hashes signed by the server, carried with the world, would fix that (and is what the native app needs).
- In a star, a joiner asks only the hub. If the hub doesn't have the file and another joiner does, the network supplies it.
- The first bundle grew by 3.6 KB compressed.

**Tasks:**
- `[x]` **Measure first** *(2026-12-23, in a lab, not from players: [research note](../docs/research/2026-12-first-load/README.md). Origin's card: all code. A world with models: about 1.2 MB a model against 0.77 MB of code)*
- `[x]` **Stripe's script off first load** *(2026-12-23, pull request #16: it loaded on every opening, 319 KB of the 1,084 KB. Now it loads when the player is in sight of Origin, where giving happens, once the loading screen is gone and the browser has a quiet moment; or when the donation sheet reaches its payment step. Alex: "I definitely want it separated from the initial load. Can it load when the player sights the origin?" `src/lib/stripe.ts`; check: `scripts/verify/rig/check-stripe-load.mjs`. First load is 765 KB. A player who starts at Origin is in sight of it at once, so for them it loads a few seconds after the scene is up, not never)*
- `[x]` Models and sounds from a nearby phone over the link, checked against a hash, raced against the CDN *(2026-12-23, above)*
- `[x]` Budget for a crowd *(2026-12-23: the caps in the table above; not load-tested)*
- `[x]` A world with models, with and without the peer, on held-down connections *(2026-12-23, in the rig: the table above)*
- `[ ]` The same on two real phones on one Wi-Fi with the internet throttled
- `[ ]` A load already running when a phone links later than 10 seconds after stepping in is not handed over (it would need the response to be finished from the peer's copy mid-stream). The QR path could take the quicker address wait too.
- `[ ]` Asset bytes and wait in session telemetry, and how many files came from a peer, so the insights show whether it helps on real phones (new fields: Privacy in the same push)
- `[ ]` The small loader (code from a peer): not started; what it needs is in the research note
- `[ ]` Pictures; asking other joiners through the hub; hashes signed by the server for use with no internet

## Acceptance Criteria

- [ ] App loads and runs fully offline (Service Worker cached)
- [ ] Two phones on the same hotspot can connect via QR code with zero internet
- [ ] CRDT changes sync over WebRTC DataChannel
- [ ] Offline creations persist in IndexedDB and sync on reconnect, placed by the server (solid inside the Frontier, else Ghost)
- [ ] NFC URL deep-links work (online: join room, offline: SDP in hash)
- [ ] Connectivity status displayed in HUD
- [ ] No data loss on reconnect — CRDT merge handles all cases

## Files Changed

| File | Action | Notes |
|------|--------|-------|
| `public/sw.js` | NEW | Service Worker |
| `public/manifest.json` | NEW | PWA manifest |
| `src/components/QRHostPanel.tsx` | NEW | QR code hosting flow |
| `src/components/QRJoinPanel.tsx` | NEW | QR code joining flow |
| `src/components/SneakernetSync.tsx` | NEW | Async QR CRDT sync |
| `src/pages/Join.tsx` | NEW | NFC/URL join handler |
| `src/hooks/useCRDT.ts` | MODIFY | Dual provider (WebSocket + WebRTC) |
| `src/hooks/useOfflineStorage.ts` | NEW | IndexedDB persistence for Y.Docs |
| `src/components/HUD.tsx` | MODIFY | Connectivity status indicator |
| `package.json` | MODIFY | Add y-webrtc, qwbp, qrcode deps |
| `index.html` | MODIFY | Link manifest, register SW |

## Session Log

| Date | What was done | Next step |
|------|--------------|-----------|
| 2026-12-23 | **Files from a nearby phone** (Alex's idea and decisions of the same day): lab measurements of first load, then models and sounds over the mesh link in the browser. See [Assets from a nearby device](#assets-from-a-nearby-device-alex-2026-12-23) and the [session record](../docs/sessions/2026-12-23-files-from-a-nearby-phone.md). Privacy updated (*Playing nearby*, *On your device*). | Two real phones on one Wi-Fi; telemetry for the split |
| 2026-12-23 (evening) | **Files from a nearby phone, timed.** `time-nearby.mjs`: a world's 5 models are ready in about 6 seconds with a phone nearby, against 154 s alone on a weak signal and 10 s on a good one. Three faults found and fixed: the automatic link waited 2.5 s for nothing; on a quick connection the nearby phone was often never asked; a world's third model and on could be given up. 21 protocol tests (3 new, each fails without its fix), the new protocol tried against the live one both ways round, `check-peer-files` 13 of 13. Not on phones. |
| 2026-10-28 | **Rough Draft M7a.** (1) `offlineCache.ts` moved from localStorage (base64) to IndexedDB (`aweborn-offline` / `kv`, raw `Uint8Array`), keeping the same synchronous API via an in-memory mirror that `initOfflineCache()` loads before the first render (`main.tsx`, open capped at 1.5 s, then `universeStore.hydrateFromOfflineCache()`). Docs are marked dirty and encoded once per 400 ms (before: a full `encodeStateAsUpdate` + base64 into localStorage on every edit) and flushed on pagehide / tab hidden / before a world doc is destroyed; the offline edit queue is written at once. Old localStorage copies move over once and are removed only after IndexedDB commits; if IndexedDB can't open, the same data stays in localStorage. (2) Connectivity tier: `useConnectivity.ts` (online / reconnecting / solo) feeds the `SyncBridge` chip, now an always-mounted polite live region: *Offline: playing solo…* (at once, with “changes in N worlds will sync”) or *Reconnecting…* (after 4 s). **Deviation:** the online tier shows nothing rather than a green dot (the phone HUD is full; silence = fine). (3) **Found + fixed:** Chrome keeps a WebSocket “open” after the network drops, so edits were sent into it and lost instead of queued; `useCRDT` now closes the socket on `offline` and skips reconnect attempts until `online`. Verified locally (puppeteer): migration (legacy key → IndexedDB, localStorage cleared), offline edit → `pending:<id>` in IndexedDB → back online → drained and present on the server for a fresh client; reconnecting chip on a real server stop; chip at 390×844, 360×740, 844×390, 1440×900 with no overlap (moved to 80 px under the world pill). **Known gap:** a socket whose server vanishes without closing TCP (`docker pause`) stays “connected”: there's no heartbeat yet. Privacy updated (cached worlds + offline changes on the device). | M7b: WebRTC peers + QR two-scan host/join (mesh tier in the chip) |
| 2026-10-28 | **Rough Draft M7b: Play nearby.** ••• More → *Play nearby* (desktop: gear panel). Host shows a QR (`/j#…`), the other phone scans it (camera, or paste) and shows one back, the host scans that: WebRTC DataChannel, no STUN/TURN, so both phones must share a Wi-Fi or hotspot. Over the link: the active world's Y.Doc (state vectors, then updates; host relays between joiners; max 6) and presence. Peer edits are cached locally but never sent to the server or queued; each phone uploads only its own edits, so the server still checks every edit against its author. Deviations: own compact SDP codec (`shared/mesh-signal.ts`) instead of QWBP; no y-webrtc. Privacy: *Playing nearby* paragraph (codes contain local network addresses). Checked: two browser contexts paired via paste, both offline, edits both ways + presence over the link, chip at 390/360/844, panel at 390/360/844/1440 (landscape two-column, no scroll), Esc/backdrop close, Disconnect closes both sides. **Not tested on real phones / a hotspot.** Known gap: a joiner's edit that builds on the host's not-yet-uploaded edits stays pending on the server until the host reconnects. | M7c: reconnect state-vector push, collision nudge + settling shimmer, offline card-tap pending entry, socket heartbeat; two real phones on a hotspot |
| 2026-10-28 | **Rough Draft M7c.** (1) **Heartbeat:** new message `0x0c ping` (client every 15 s while visible; server echoes, max one per 2 s per socket, not counted as activity). Once a socket has answered, 40 s of silence recycles it, so a server that vanished without closing TCP shows *Reconnecting…* (checked with `docker pause`: noticed after 52 s). (2) **Reconnect push:** after a full world-sync the client sends its own client's edits the server lacks (checked: an object placed into the frozen socket reached the server after reconnect). (3) **Collision nudge** (`shared/nudge.ts`, 4 tests + 1 authority test) with a client glide. Checked between two players in Builders Test. (4) **Offline card tap** for unknown worlds: saved, opens when back online (checked: offline → *Saved for when you’re online*; online → lookup ran, the fake id got *This world has faded*, key cleared). Privacy: the saved tap is mentioned under *On your device*. Not done: the "settling" shimmer (worlds can't be created offline, so there's nothing to settle yet) and the offline input log (Phase 09 9C). | M7 rough draft done. Next: M8 (Phase 09 authority) |
| 2026-10-31 | **Network-less play: decision + A1/A3.** Alex: network-less play is a defining feature (metro drops of seconds to minutes); wants the native app (C) eventually, fees OK. Plan A–D added under Tasks. Built A1 (remote players glide on their last velocity with an ease-out, dim and are held while our link is down: 2 min with no socket and no mesh, 30 s if nobody is heard for 1.5 s, else 3 s; `setPresenceSocketUp` from `useCRDT`) and A3 (Personal Hotspot tip in Play nearby). Checks: tsc, oxlint (11 baseline), vite build. **Not tested on phones or with a real drop**; interior players glide but don't dim. | A2 auto-pair on the same network; A4; then B spike (needs an iPhone + an Android phone) |
| 2026-10-31 | **A2: mesh auto-pairing while online.** The server introduces screens in the same world from the same public IP; the newcomer offers to the group's hub over `0x12 mesh-signal`; SDP relayed only within the group (budget 30 / 10 s). Host candidates only, so a link forms only on one local network and survives the internet dropping. Star: the hub passes each peer's presence on once (`T_PRESENCE_RELAYED`); `T_HELLO` drops a second link between the same two pages (a reconnect gets a new token while the old link still works). Privacy: *Playing nearby* explains automatic connections and that local addresses pass through the server, not stored. Checks: tsc (app + server), oxlint 11 baseline, sync 134 (new `mesh-intro.test.ts`) + shared 120 tests; local: two separate players in one world → 1 intro, 2 relayed, a connected WebRTC link on both (survived a server restart mid-test). **Not tried on phones / real Wi-Fi** (Chrome and Safari use mDNS `.local` candidates; some Wi-Fi blocks peer traffic). D decision: players linked before link automatically, strangers asked. | A4 faster resume + interior dim; then B (needs an iPhone + Android) and C |
| 2026-10-31 | **A4: faster resume.** Reconnect backoff max 5 s; heartbeat 5 s with a 12 s silence limit (server echoes at most one ping per 2 s, so 5 s is within it). A1–A4 done except dimming inside worlds. **B and C blocked on native tools**: no Xcode / CocoaPods / Android SDK / Java on this Mac; queued for Alex (Apple Developer + Google Play accounts, Xcode, Android Studio, an Android phone). | Alex installs the tools → B spike → C app shell |

## Age grill impact (2026-11-07, not built)
- The host phone relays its whole world doc to mesh peers with no checks, and IndexedDB and service-worker caches are per device, never wiped on sign-out. For 18+ worlds: joining over the mesh needs a **door token**, and 18+ content goes in a **separate device store, wiped on sign-out or when *Show 18+* is turned off** ([containment](./07-genai-creation.md#containment-18-never-leaks-into-everyone-worlds-alex-2026-11-07), [inventory §9](../docs/research/2026-11-adult-models/reconciliation-inventory.md#9-offline--mesh--infra)).
- **2026-12-23:** the file channel ([Assets from a nearby device](#assets-from-a-nearby-device-alex-2026-12-23)) passes nothing in an 18+ world, in either direction, and so needs nothing from this list yet. When the door token exists, it is what lets files pass there.
- **Decided (Alex, 2026-11-10):** physical rooms work the same as everywhere. There is no event mode: each device, a TV included, follows the door of the player signed in on it, and a mesh host never relays 18+ content to a peer without its own door token.

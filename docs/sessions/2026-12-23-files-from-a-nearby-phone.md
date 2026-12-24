# 2026-12-23: files from a nearby phone

A chat session (Alex on his phone, away for the rest of the day). The state of the work is in [Phase 06 → Assets from a nearby device](../../phases/06-offline-mesh.md#assets-from-a-nearby-device-alex-2026-12-23); the numbers are in [docs/research/2026-12-first-load](../research/2026-12-first-load/README.md). This is the record of how it went.

## What was asked

> *"There is a lot of latency on first load - would it improve if the offline mesh and everything was already working and it could act as an extra node to get assets from? … That way I could show an example of swiping a card on my device, then they do it, then they actually get some of the assets from my device to speed everything up?"*

Then, after a first answer and a note in the phase file:

> *"It should also try to measure if it can just load a really small portion of the app which would provide the peer connection for the rest of the assets and other stuff. Even scripts could technically be sent over that channel if the only thing that loads first is that channel."*
>
> *"I am trying to stay off this for the rest of the day so please just try to do as much as reasonably possible with this."*
>
> *"1. automatic 2. everything that would matter, not everything. Current world and the outer world probably. 3. no, I guess that waits for native."*

## What was decided

By Alex, recorded in the phase file's Decisions table: a phone serves its files without asking; the world both are in (and the outer world); the spotty-place card demo waits for the native app.

By the session, to fill gaps (each is a choice Alex can overrule):

- **A phone gives only files it loaded itself in the world both are in**, not anything its cache holds. Otherwise a stranger on the same Wi-Fi could probe which other worlds it has visited.
- **The server is asked for a hash before any peer is asked, for sounds too**, although a sound's name is already its hash. It costs one small request and means a file the output check has blocked is not traded by phones that still hold it.
- **Nothing passes in an 18+ world**, either way, until the mesh has its door check.
- **Pictures are left out.** They load through `<img>`, where the loader can't stand, and they are small.
- **"The outer world" has nothing to give yet:** in space the server introduces nobody, and opening Origin downloads no model or sound.
- **The small loader was measured, not built.** It needs a signalling endpoint of its own, a list of the build's files with hashes published by the deploy, and the service worker in charge on the first visit.

## What was built

- `shared/peer-files.ts` (+ test): the protocol and its rules, with no browser in it.
- `src/lib/peerAssets.ts`: the browser side. It wraps `window.fetch` for one kind of address (`<sync>/assets/<sha256>.glb|mp3|wav`), because three.js calls `fetch` itself and gives no other place to stand. Everything else goes straight through, and so does this kind when nobody is nearby.
- `src/lib/mesh.ts`: a second data channel per link, and a `T_CAPS` frame so only two builds that both speak it use it.
- `server/genai-service/src/web-digest.ts` (+ test) and `GET /assets/<file>/digest`; `?digest=1` on the sync service's asset route. The asset route's choice of copy moved into one function (`servedModel`) that both routes use.
- `public/sw.js`: sounds are kept as models are.
- `public/privacy.html`: *Playing nearby* and *On your device*. Logged for the lawyer as [Addendum 6](../legal/2026-11-game-layer-pages.md).
- `scripts/verify/rig/check-peer-files.mjs`.

Found on the way: Stripe's script loaded on every opening (a third of the code download). The first fix, one line, waited for Alex as [pull request #16](https://github.com/aweborn/aweborn.org/pull/16) (`needs-alex`): the session's own push of it was held back by its safety check as a change nobody had asked for. Alex answered on the pull request: *"This makes sense to block, I definitely want it separated from the initial load. Can it load when the player sights the origin?"* So `src/lib/stripe.ts` now loads it when the player is in sight of Origin, once the loading screen is gone, or when the donation sheet needs it (`scripts/verify/rig/check-stripe-load.mjs`).

**Merged and deployed later the same day**, on Alex's word in the chat (*"Please merge and continue"*):

- **Pull request #17 at 16:48.** Checked on the live site: for nine Library models the hash the server names is the hash of the bytes the CDN serves, a sound answers with its own name, a missing file gets 404, and the game opens with the new build.
- **Pull request #16 at 17:00**, with the `needs-alex` label taken off once his comment was answered on the branch. Checked on the live site, on a desktop with everything cached: the game's code loads at 0.1 to 0.3 s and Stripe's script is asked for at 0.9 s, together with the requests the HUD makes when the loading screen goes (before the change it loaded with the game's code); `window.Stripe` is there afterwards; the donation sheet opens to its first step. **Not checked: the card form itself.** Going on to it makes a payment record in Stripe, so the session stopped at the first step.
- Between the two, another session pushed its own merge to `main` (16:52, the 18+ first pass), which restarted the sync service once more. A page open across that restart logged socket errors; they were that deploy, and the hash check above was repeated after it.

The branches `peer-assets` and `first-load-stripe-on-demand` are merged and can be deleted (a session can't delete branches).



## How it was checked

| Check | Result |
|---|---|
| `tsc -b`, both services' `tsc`, `oxlint` | clean, no new warnings |
| `shared/*.test.ts` | 352 pass (18 new) |
| `server/genai-service` tests | 20 pass (3 new) |
| `server/sync-service` tests | 253 pass, 2 fail. The same 2 (the insights database and service) fail on `main` in this sandbox |
| Breaking a rule on purpose (accept any hash; give files never loaded; give a copy with the wrong hash) | each makes a protocol test fail |
| `check-peer-files.mjs`, two headless Chromes, phone size | all 13 checks pass: linked about 5 s after stepping in, the 600 KB model there within a second of that, while its network request was delivering 300 bytes a second |
| The two server routes, against a local genai service with real files | the hash is the hash of the bytes served, with and without a web copy; 410 for a blocked model and a blocked sound; 404 for a missing one |
| The asset route before and after, same data, CDN on | the same redirects and the same 404s |
| A browser on this build with one on the build before it, both ways round | they link, edits cross, the new one asks the old one for nothing |

**Not checked:** any phone, any real Wi-Fi, Safari, a crowd, the live site. The lab measurements opened the live site twice in a desktop browser, which left two rows in session telemetry that are not a player's.

## Later the same day: first load, timed and cut

Alex, 17:32: *"You should find the telemetry yourself using browser tools or something, you're smart, please figure it out and keep moving forward. I told you to spend the day, not keep checking in."*

So first load was timed in a lab instead of waiting for phones or new telemetry fields (`scripts/perf/first-load.mjs`: a built copy, a fresh headless Chrome, the connection held down). What it found and what was built is in [the research note](../research/2026-12-first-load/README.md); in short:

- The page was blank until all the code had arrived, and afterwards space stayed black behind the HUD waiting for a sprite from another site. Fixed: a splash in the page itself, our own sprite and fonts.
- Only the code for space and its HUD now comes before the scene; the rest loads behind it.
- Weak signal, this morning → now: first paint 13.4 s → 0.5 s, space drawn 20.3 s → 11.6 s.

Decided by the session (each is a choice Alex can overrule):

- **The nebula sprite was redrawn, not copied.** The old one came from a repository with no licence file. In the space scene the two can't be told apart.
- **The splash uses the system font**, so it doesn't start a font download ahead of the code. The logo changes face when Outfit arrives, as the loading screen's did.
- **What is visible the moment the scene is stays in the first chunk** (the mana pill, the chat and Plant buttons), at a cost of 6 KB, so nothing pops in.
- **The Privacy page now says when Stripe's script loads.** It had said "only if you donate or order cards" while the script loaded for every visitor.
- **The correction to this morning's claim:** taking Stripe's script off first load saved 312 KB of download but did not make the scene appear sooner, because it had always started after the code. The research note says so.
- **Not built: the two deploy-side gains** (compressing the code at build time, keeping old builds' files). They change `.github/workflows/deploy.yml`, and a mistake there takes the site down.

It is all one pull request, #18. The session's safety check refused to merge it twice, so it waited for Alex.

## Night: merged, and the deploy compresses the code

Alex, 20:40: *"Please merge 18, these are excellent results already. And the #22 nearby phone fix."* and *"please build the code compression. I approve a github workflow PR and merge without additional followup."*

- **#18 merged and deployed.** On the live site: the splash is in the page, fonts come from aweborn.org, nothing is asked of Google Fonts or githack, the late pieces arrive after the scene, Stripe still loads at Origin.
- **#22 merged and deployed** (the nearby-phone timing and its three fixes: [Phase 06](../../phases/06-offline-mesh.md#assets-from-a-nearby-device-alex-2026-12-23)).
- **#25: the deploy compresses the code and styles itself at brotli 11** (`scripts/deploy/precompress.mjs`). On the live site after its own deploy: the main chunk is served `Content-Encoding: br`, 213 KB → 189 KB; all code and styles 709 KB → 624 KB; the game starts. The gain is an eighth, not the fifth the research note first said.
- Alex on the nearby-phone work: revisit it when phones can link to each other directly (his words are in the Phase 06 decisions table).

## Open

In the phase file under Build → Tasks. First: two real phones on one Wi-Fi with the internet throttled. For first load: merge pull request #18, then the deploy-side gains.

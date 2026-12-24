# 2026-12-23: wallet-size cards and painted card art

An afternoon session (from 14:14 Eastern) in the Aweborn project in Claude, on Alex's card thread. The decisions, how the painting is made and what is open are in [Phase 08 → Changed 2026-12-23](../../phases/08-nfc-trading-cards.md#changed-2026-12-23-wallet-size-cards-and-painted-card-art); this is the record of the session.

## What Alex asked for

He sent a screenshot of the World Index's Origin card (a CSS ring and core on black) and wrote:

- *"the screenshot shows a weird card art. I want the card art to be an artistic rendition of the world interior instead of this weird wireframe planet thing."*
- *"We're not changing the game very much here, just how the card art is."*
- *"I don't want players taking these weird screenshots of the world and having a card art of that. I want the game to create an artistic rendition matching the style of the already printed origin card."*
- *"we also are about ready for the next batch of cards, but I need to record my feedback for you because you create the output images through the card scripts in the repo. I want you to adjust the cards dimensions to fit the exact dimensions of an ID card that fits into a wallet, same size as a regular credit card. That will make it more easily givable as almost a business card that customers will keep in their wallet and talk to people about. That means pushing some things in closer because the card will be narrower."*
- *"We can keep the ghost world versus solid world distinction by just adding a ghosty whispy filter or something to the original artistic rendition of the world."*
- *"I am unsure how to 'artistically render' empty worlds... but maybe the world name and color helps generate?"*

## What the session chose where he left it open

- **A painter in code, not an image model.** It is free, instant, the same on every device and in print, works offline, and could be looked at and corrected in the session. An image model would show what a world actually holds, but costs mana per world and its style could not be seen without spending; it is written up as the open question.
- **"The world interior"** became the world's *look*: sky, sun, ground colours, terrain features and a count of what has been made, read by the server from the world's doc.
- **Wallet size held upright**, since he said the card gets narrower. Art window kept at 11 : 9 so paintings need no second shape.
- **Photo mode stays** as a way to save a picture; only its road onto a card is closed.
- **Origin's in-game card** shows the printed card's own painting.

## What was built

| Part | Where |
|------|-------|
| The painter | `src/lib/cardPainting.ts`; queue and sizes in `src/lib/cardArt.ts` (the WebGL orb renderer is gone); `src/components/WorldCard.tsx` |
| The look | `shared/world-look.ts` (+ test); `server/sync-service/src/universe.ts` (`lookOfDoc`, `copyWorldLook`), `rooms.ts` (`mirrorWorldLook`: on terrain change, on placing or removing, when a saved world is edited, and once per boot beside the sound sweep), `index.ts` (`GET /worlds/:id`, World Index details) |
| Origin's painting for the game | `public/cards/origin-art.webp` (1095 × 896, from `cards/samples/origin-tunnel.jpg`) |
| Wallet size, print | `scripts/cards/lib/format.mjs` (new, the one place for sizes), `lib/front.mjs`, `lib/back.mjs`, `build-back.mjs`, `render-preview.mjs`, `build-batch.mjs`; rebuilt `cards/templates/back.svg`, `public/cards/back.svg`, `cards/previews/*` |
| Wallet size, game | `.wc` and the card's millimetre layout in `src/index.css`; `public/order.html` |
| Photos off cards | `CardCheckout.tsx`, `WorldIndex.tsx`, `PhotoMode.tsx`, `photoStore.ts`, `lib/photo.ts`, `lib/cardCheckout.ts`; `server/sync-service/src/cards.ts` (a sent photo is ignored; rows from older orders still clear as before); `build-batch.mjs`; `public/privacy.html`, `public/terms.html`, `public/admin-cards.html` |
| The check | `scripts/verify/rig/check-card-art.mjs` |

## How it was checked

- **The painting, by eye**: nine sample worlds (shaped, empty, Ghost) rendered in headless Chrome at full size and at grid size, compared with the Origin art, and the cloud edges and colours reworked twice.
- **In the app against the real server** (`check-card-art.mjs`, sync-service on the rig, the frontend on `npm run dev`): all 14 checks at 390 × 844, 360 × 740, 844 × 390 and 1440 × 900.
- **Print**: `render-preview.mjs` (front and back self-contained, QR decodes at 300 and 150 dpi), looked at `cards/previews/side-by-side.png`.
- **Tests**: shared 321 pass (with the sim tests); sync-service 253 of 255, the two failures being `insights-db.test.ts` under the sandbox's SQLite stand-in, the same with and without this change. Typecheck, lint and a production build are clean.

## Not checked

- A real phone, and Safari (the mist uses the canvas `saturation` blend; if a browser lacks it the Ghost card is only paler and misted, not drained of colour).
- A printed proof at the new size, and the vendor's CR80 terms.
- `build-batch.mjs` end to end (it needs Chrome at its Mac path and a deployed site); its parts were run: the print page, the front template, the QR scan.
- The boot sweep over production's worlds (it runs five worlds every 150 ms, 5 s after start, with the sound sweep that already runs).

## The evening (17:59): the image model, and print notes

Alex: *"Try the model based approach, I want to see the results. Keep the procedural as a fallback in case it doesn't come out the way we want. The other notes were to make the lines on the back art slightly thicker and slightly more contrast. Other feedback was the text is too dim on the printed card. Please merge when you're ready."*

- **Built:** the makers' **Paint this card** (`src/components/CardPaintingControl.tsx`, `server/sync-service/src/card-art.ts`, `shared/card-painting.ts`), `WorldEntry.cardArt` through the universe, the lookup and the World Index, the picture in the card and the print page with the painter as fallback, an admin route to set or clear one. Details and the decisions are in the phase file.
- **Print:** brighter, heavier front text; thicker, stronger back lines; previews and the back rebuilt.
- **Checked:** `check-card-art.mjs`, now 25 checks, at all four sizes; the brief and its facts in unit tests; typecheck, lint, build.
- **Not checked:** the model itself. The rig has no gen AI and a new player can't make yet, so the ask is checked as far as admission, and everything from a finished file onward is driven through the admin route with a stand-in picture.
- **Earlier the same afternoon** the first push to `main` was stopped by the session's own safety check, so the work waited on a branch `card-paintings` until Alex said to merge.

## Left for Alex

In the phase file: the vendor question, the rest of his next-batch feedback, whether to try image-model paintings, the event guide's picture, ROADMAP.

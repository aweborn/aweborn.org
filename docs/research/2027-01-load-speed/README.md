# Is the first load fast? (2027-01-01)

Why: Google declined Ad Grants with "Change the website to load quickly and have clear navigation. Include substantial, up-to-date content and calls-to-action." Alex, the same day: *"I thought we had pretty fast loading? how should we address it? I REALLY dislike not landing directly in the game from aweborn.org"*. **Decided: aweborn.org keeps landing directly in the game. No separate home page, no extra tap.**

Earlier work on the same subject, still true: [what first load is made of](../2026-12-first-load/README.md) (the splash in the page, the code split, our own fonts, compression).

## Answer

**It is fast for people, and slow for a machine with no graphics chip. Google's speed test is such a machine.**

- **Real visitors:** what their devices reported is in the insights service (`t_app`, `t_scene`; [docs/telemetry](../../telemetry/README.md)) and stays there: no figure from it is written here. Read there on 2027-01-01 and reported to Alex in the project thread.
- **The page itself** (lab, a fresh visit on slow mobile data, 1.6 Mbit/s and 150 ms): the splash with the mission line and the four page links is on screen in 0.4 s; the game's own screen at 3.3 s; playable at 8.5 s **in this lab, which draws in software** (see the next point). Before the scene: 34 requests, 560 KB.
- **Where the lab's seconds go.** A trace of the start shows the page's main thread waiting on the graphics process, not running the game's code: of 6.5 s busy, 5.2 s was waiting for drawing to finish and about 1.2 s was code. With no graphics chip the processor draws every pixel; at the size and smoothing a phone gets, one frame took about 430 ms at 1440 × 900. The loading screen goes after the first frames are shown, so it waited on several of those.
- **PageSpeed Insights, mobile, live home page, 2027-01-01 13:17 UTC:** performance 65; first paint 0.8 s, largest paint 0.8 s, layout shift 0.001, **total blocking time 26,630 ms**, speed index 5.7 s. The page appears fast; the loss is the 3D scene drawn frame after frame without a graphics chip, each frame a long task.

## What changed

**A device with no graphics chip starts the scene small and plain** (`src/lib/gpu.ts`, read once before the canvas exists):

| | With a graphics chip (unchanged) | Without |
| --- | --- | --- |
| Resolution | The quality tier's, up to the screen's | Half the page's pixels each way |
| Edge smoothing | On | Off |
| Quality in Auto, first visit | Medium | Low (Auto can still climb if frames are fast) |

The interface is drawn by the page and stays sharp. The Display settings show the resolution in use.

Lab, same machine, software drawing, a local game server, first visit (lands in Firstlight):

| | Before | After |
| --- | --- | --- |
| Desktop 1440 × 900: playable | 3.5 to 3.8 s | **1.5 to 1.6 s** |
| Desktop: frames a second once playable | 7 to 9 | **43** |
| Desktop: main thread blocked in the first 20 s | 7.5 to 11 s | **0.6 to 0.7 s** |
| Phone 412 × 823, processor held to a quarter: playable | 4.6 s | 3.3 to 4.2 s |
| Phone: frames a second once playable | 20 | **44 to 48** |
| Lighthouse (mobile, local, 2 runs): total blocking time | 106 s, 108 s | **12 s, 23 s** |
| Lighthouse: performance score | 60 | 60, 61 |

**The score does not move, and the reason matters.** Lighthouse multiplies every task by four to stand for a slow phone and counts whatever is left over 50 ms. A frame here now takes about 22 ms, which it counts as 88. While the scene animates there is no quiet moment, so blocking time adds up for the whole test. Blocking time and speed index are 40% of the score, and both stay at zero until the scene is nearly free to draw on a machine with no graphics chip.

## The welcome: a still first draw with the navigation on top (2027-01-01, evening)

Alex, on the first item of "Not done" as it stood: *"oof speed score of 65?! I liked the idea in the note on this in github. We could freeze the first draw and have the navigation sit on top of the page or something in the same style as the game, but a way to present 'clear navigation' and calls to actions and updates."*

**Built (`src/lib/welcome.ts`, `LoadingScreen.tsx`):** the loading screen no longer fades by itself for these visitors. When the scene is drawn it turns see-through over it and shows the four page links, the wordmark, **Play** and **Give**, the three newest lines of "What's new", and the mission line. **Any touch, click or key is Play**, so nobody takes a step they would not have taken: the first thing a player does is touch the screen.

| Who | What they get |
| --- | --- |
| A first visit on this browser, with a graphics chip | The welcome over the live, moving scene |
| Any visit on a device with no graphics chip | As first built: the welcome over the scene's first frame, which rested until the first input. See below for what replaced it |
| A card or any link into the game (`/w/…`, `/j`, `/link`) | No welcome: straight in, as before |
| A returning player with a graphics chip; a tab that has answered it once | No welcome: straight in |

**"What's new" has one home: `src/lib/updates.json`** (newest first; date and one sentence a visitor would understand). The build writes its three newest lines into the page's own splash (`vite.config.ts` → `whatsNewInSplash`), so they are on screen with the first paint and in what is served without JavaScript; React's loading screen draws the same block from the same file. **Add a line when something a player would notice goes live.** There was no maintained public list before this; the three first lines were taken from `phases/README.md`.

Lighthouse, mobile, local, software drawing, 2 runs each (the "before" is `main` with the change above already in):

| | Before | With the welcome |
| --- | --- | --- |
| Performance score | 60, 60 | **68, 70** |
| Total blocking time | 8.2 s, 11.1 s | **1.9 s, 1.4 s** |
| Speed index | 12.8 s, 11.8 s | **5.5 s, 5.2 s** |
| First and largest paint | 0.6 s | 0.6 to 0.7 s |
| Layout shift | 0 | 0 to 0.023 |

**What is left in the score** is the start itself on a machine with no graphics chip: running the game's code once (about 330 ms as Lighthouse counts it) and drawing the first frame with its shaders (about 1.1 s as it counts it). A score in the green (90) would need a blocking time near 0.2 s, which a 3D game that draws at all on such a machine will not reach. The numbers above are this lab's.

**PageSpeed Insights on the live site, after it went live (mobile, 2027-01-01 21:50 UTC): performance 64** (65 that morning). First and largest paint 0.8 s, layout shift 0.023, **total blocking time 4,530 ms (26,630 that morning)**, speed index 6.3 s (5.7). Accessibility 100, best practices 96, SEO 100. **The score did not move.** Google's machine is about three times slower than this lab: its report shows two long tasks of 3.0 s and 1.2 s while the first frame is drawn, against 0.5 s for running the game's code. Blocking time scores zero until it is under about two seconds, so drawing even one frame there costs the whole 30%.

**What moved it (live 2027-01-01, main `4591bba`; Alex chose "Draw after first touch" on a card):** on a device with no graphics chip the scene is not started until the welcome is answered (`App.tsx` → `sceneHeld`). Such a visitor sees the welcome over the dark backdrop; the first touch or key brings the bar back while the scene starts, then the game. Devices with a graphics chip are unchanged: the welcome over the live scene.

| Lighthouse, mobile, local, software drawing, 2 runs | Welcome over a still first frame | Nothing drawn until the first input |
| --- | --- | --- |
| Performance score | 68, 70 | **95, 92** |
| Total blocking time | 1.9 s, 1.4 s | **0.22 s, 0.33 s** |
| Speed index | 5.5 s, 5.2 s | 3.7 s, 3.0 s |

**PageSpeed Insights on the live site after this (mobile, 2027-01-01 22:03 UTC): performance 100** (64 an hour before, 65 that morning). First and largest paint 0.8 s, total blocking time 60 ms, layout shift 0.001, speed index 1.8 s. Accessibility 100, best practices 96, SEO 100. One run; [the report](https://pagespeed.web.dev/analysis/https-aweborn-org/278y0m380omwea3rv9ncuf?form_factor=mobile).

Checked: `scripts/verify/rig/check-about.mjs` at phone size, all passing (the rig's pages start past the welcome, as a tab that has answered it does; `WELCOME=1` keeps it). Screens looked at with the welcome up and after a tap, at 390 × 844, 360 × 740, 844 × 390 and 1440 × 900: nothing clipped, no sideways scroll, Play and Give 48 px high; on a phone on its side "What's new" is left out for room. A card link goes straight in. **Not checked:** a device with a graphics chip (the welcome over a moving scene), a real phone, Safari, a returning player's visit.

## Not done, with what each would take

- **The first-timer's start on a phone's processor.** About 1.2 s of the lab phone's start is the game's own code at a quarter speed. Candidates: the teachers' code (51 KB) is fetched with the first chunk for everyone and is used in Firstlight only.
- **What Google's reviewer measured is not known.** The sentence quoted at the top is the whole of what Google said.

## How to run it again

```
scripts/verify/rig/up.sh                                   # the local game server
VITE_SYNC_URL=ws://localhost:1234 npx vite build --outDir /tmp/lab
PLAY=1 node scripts/perf/software-gpu.mjs /tmp/lab desktop # or: phone [cpu divisor, default 4]. PLAY=1: past the welcome
```

It serves the build, opens it in a fresh headless Chrome (software drawing) and prints when the game's screen and the playable game appeared, the blocked time, and frames a second after. `TRACE=1` adds what the main thread was doing; `SHOT=<file>` a screenshot.

## Checked, and not

- Typecheck and build clean. Lab runs above at 1440 × 900 and 412 × 823; screenshots looked at for both (blocky, readable, the interface sharp).
- **Not checked: a device with a graphics chip.** The change is gated on the renderer's name, and the lab has no such device. A real phone and a real desktop should look exactly as before.
- Not checked: Firefox and Safari without a graphics chip (they name their software renderers differently; an unknown name is treated as a real chip, so nothing changes there).

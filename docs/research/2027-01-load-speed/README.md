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

## Not done, with what each would take

- **Hold the scene still until the first touch, key or pointer move, on devices with no graphics chip only.** The first frame is drawn and the world waits; any input starts it. This is the one change that could lift the PageSpeed score while keeping the game as the home page. Not measured. It changes what such a visitor sees (a still world), so it is Alex's call.
- **The first-timer's start on a phone's processor.** After this change about 1.2 s of the lab phone's start is the game's own code at a quarter speed. Candidates: the teachers' code (51 KB) is fetched with the first chunk for everyone and is used in Firstlight only.
- **What Google's reviewer measured is not known.** The sentence quoted above is the whole of what Google said.

## How to run it again

```
scripts/verify/rig/up.sh                                   # the local game server
VITE_SYNC_URL=ws://localhost:1234 npx vite build --outDir /tmp/lab
node scripts/perf/software-gpu.mjs /tmp/lab desktop        # or: phone [cpu divisor, default 4]
```

It serves the build, opens it in a fresh headless Chrome (software drawing) and prints when the game's screen and the playable game appeared, the blocked time, and frames a second after. `TRACE=1` adds what the main thread was doing; `SHOT=<file>` a screenshot.

## Checked, and not

- Typecheck and build clean. Lab runs above at 1440 × 900 and 412 × 823; screenshots looked at for both (blocky, readable, the interface sharp).
- **Not checked: a device with a graphics chip.** The change is gated on the renderer's name, and the lab has no such device. A real phone and a real desktop should look exactly as before.
- Not checked: Firefox and Safari without a graphics chip (they name their software renderers differently; an unknown name is treated as a real chip, so nothing changes there).

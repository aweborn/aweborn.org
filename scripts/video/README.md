# Recording the game on a machine with no graphics card

Written 2026-12-28 for Aweborn's first gameplay video (task AWE-108). The operations server
draws the 3D scene in software at 2 to 10 frames a second, so a live screen recording there
stutters. These scripts make a smooth video anyway, by drawing it **frame by frame**.

## How it works

- `warp.mjs` takes over the page's clock before the game's code loads: `performance.now`,
  `Date.now`, timers, `requestAnimationFrame` and CSS animations. The clock stands still until
  the recorder moves it on by one frame's worth (1/24 s); the game draws that frame, however
  long that takes, and a screenshot is saved. Played back at 24 frames a second the pictures
  show the game at its real speed.
- `launch.mjs` starts Chrome as a phone-sized window at a real device scale factor of 2, so a
  390 × 844 page is saved as 780 × 1688 pictures. It says there why the usual way (an emulated
  scale factor) cannot be used.
- The game is the local copy from [the rig](../verify/rig/README.md) (the real frontend and the
  real sync-service with a fresh database), not production. Nothing in the page is faked: the
  script plays by touch (the sticks, THRUST, ENTER, the dock, the Library, PLACE, the Plant
  sheet), and the game's own code answers.
- `encode.sh` turns the pictures into an MP4 with ffmpeg and fades in the address at the end
  (`endcard.mjs` makes that picture in the game's display font).

## What the clock does not cover

- **The server runs in real time.** One second of video takes about 80 seconds to draw, so
  anything the server times looks instant or is over before it shows: a match's countdown, an
  NPC's run. Flying and walking are fine (the server replays the player's inputs, at any pace).
  A live match cannot be filmed this way. A replay can, because the page plays it.
- **No sound.** Headless Chrome is muted and nothing records audio.
- **A draft below 15 frames a second is slower than life.** The game's fixed 60 Hz step catches
  up at most four steps a frame, so `DRAFT=1` alone (6 fps) moves at about a third of the real
  speed. `DRAFT=1 FPS=15` is true to speed.
- A `new Date()` (not `Date.now()`) still reads the real clock.

## Running it

```sh
RIG_N=7 scripts/verify/rig/up.sh                              # the local copy, on its own ports
RIG_N=7 DRAFT=1 FPS=15 node scripts/video/first-video.mjs     # 390 × 844, quick: check the flow (about 10 minutes)
RIG_N=7 TIER=3 FPS=24 node scripts/video/first-video.mjs      # 780 × 1688 (80 minutes on the operations server, shared with other work)
RIG_N=7 node scripts/video/endcard.mjs /tmp/rig7/endcard.png 2
FFMPEG=/path/to/ffmpeg scripts/video/encode.sh /tmp/rig7/video-final 24 /tmp/rig7/endcard.png /tmp/rig7/aweborn.mp4 5 2
```

The last two numbers: the address shows for the last 5 seconds, and the last picture is held for 2.

`SCENES=space,world,make,replay,plant` picks scenes; `OUT=<dir>` says where the pictures go;
`TIER` is the game's quality tier (3 is Ultra). Start from a fresh database (`up.sh` makes one):
a player plants three worlds a day, and the server moves a world that is closer than 50 units
to another.

Look at the pictures before trusting a run: the script stops if the star does not turn to the
world, and it leaves the replay scene out (with a line starting `!!`) if the race it needs
could not be played, but it does not judge what it filmed.

## What the machine needs

- Chrome, and the project's `node_modules` as `npm ci` leaves them (`puppeteer-core`, and the
  game's fonts in `@fontsource-variable`; without the fonts the HUD falls back to a system font).
- **ffmpeg.** Not on the operations server. A static build for one user:
  `npm install ffmpeg-static` in a folder of your own, then
  `FFMPEG=<that folder>/node_modules/ffmpeg-static/ffmpeg`.
- **An emoji font and a symbols font**, or the HUD's icons draw as empty boxes. For one user:
  Noto Color Emoji and Noto Sans Symbols 2 in `~/.local/share/fonts`, then `fc-cache -f`.
- A quiet machine helps. The stage is set in real time (a race against NPCs), and with other
  work running on the server that part failed more than once.

## The first video's scenes (`first-video.mjs`, `stage.mjs`)

1. Space near Origin: steer by the stick and by dragging, turn to a world, THRUST, arrive.
2. ENTER the world; look around, walk, jetpack.
3. Make: the Library, a brick block, PLACE four times.
4. Watch: the finished race (played off camera against NPCs while setting the stage) and its replay strip.
5. Hold the world chip to leave; Plant a world; the cosmos, with the address faded in.

Set up off camera, in real time: two local players (the second plants the worlds in the
background), the first player's world with ground, a sky and a race, and one race against NPCs.
The star is put at a new visitor's starting point by the script, and steered from there by the
stick. Two things are cut on purpose: the sheet after planting, which shows the new world's link
(a `localhost` address on the rig), and the replay's fly-in camera, where the racers showed as
name tags with no bodies on the rig (not looked into).

## Found on the way (2026-12-28)

- A screenshot taken at an **emulated** device scale factor (`page.setViewport`) makes Chrome
  change the page's emulation and put it back, every time. A finger held on a stick is dropped
  and frames take several times as long. A screenshot from a second DevTools session leaves the
  page alone but comes out at 1x. Hence `launch.mjs`.
- A page opened within seconds of `up.sh` sometimes never gets its session (four times that
  day). The script reloads the page and tries again; why it happens was not looked into.

# Phase 04: Navigation & Controls

**Status:** `[x]` Complete† (on-device touch and physical gamepad verification deferred). **Warp was removed on 2026-12-31** (Alex: *"Let's remove warp. We want it to feel vast!"*): locking on stays, the charge and the leap are gone, and the sign-off that was open for warp is closed with it. What changed: [Phase 11 → Warp is removed](./11-tutorial-village.md#warp-is-removed-chapter-7-is-voyager-built-2026-12-31). Below, everything about warp is the record of what was built in 2026-08 and is no longer in the game.
**Depends on:** [Phase 03: Universe Rendering & LOD](./03-universe-rendering.md)
**ROADMAP reference:** [Navigation & Interaction](../ROADMAP.md#navigation--interaction)
**Estimated sessions:** 3-4

## Goal

Implement the keyboard-first cockpit control scheme where **left hand navigates, right hand acts**. The player flies through the universe as a glowing orb, can lock onto worlds, ~~warp across distances,~~ *(removed 2026-12-31)* and enter/exit worlds. Touch and gamepad inputs translate to the same keyboard layout. Movement should feel fluid and satisfying — doing nothing should be beautiful (passive drift).

## Default PC controls (2026-12-22)

Alex, 2026-12-22: *"I need you to change the default controls on PC/keyboard layout. Nobody can use it. It needs to be wasd based and use something akin to games like fortnite or minecraft."* A first version that day (A / D strafe in a world, arrows to look, E enter) he called "CRAZY AWFUL" and gave the layout himself: *"w forward s backward a turn left d turn right q strafe left e strafe right c turn down space turn up"*. That list is the default now. Later that evening, on jumping: *"space for jump is so universal it has to be that way though, so do the swap and let some keys to the right, like r/f do the up down turn"*, *"only for interior of course"*. So inside a world Space jumps and R / F look up / down; in space Space / C still turn up / down. The single list is `shared/keybindings.ts`; players remap in Keys & controls (H).

| Input | In space | Inside a world |
|-------|----------|----------------|
| **W / S** | Fly forward / backward | Walk forward / back |
| **A / D** | Turn left / right | Turn left / right |
| **Q / E** | Strafe left / right | Strafe left / right |
| **Space** | Turn up | **Jump** (hold in the air = jetpack) |
| **C** | Turn down | Kick / go through a portal |
| **R** | Brake | Look up |
| **F** | Enter a world | Look down |
| **Mouse drag** (either button, on the scene) | Steer | Turn and look |
| **Mouse click** on a world | Lock on | n/a |
| **Mouse wheel** | Zoom | Zoom |
| **Shift** | Nothing *(was warp: hold to charge, when locked on; removed 2026-12-31)* | Sprint |
| **V** | Lock on (tap again to cycle) | Place item in hand (unchanged) |
| **B** | Scan | Library (unchanged) |
| **L** | Look behind | n/a |
| **N** | n/a | Create |
| **← / →** | Roll | n/a |

Unchanged: G drive/neutral (world: pick up), T auto-orient, 1–5 camera and photo, Z/X camera (world: rotate held), U/I/O/P mods, M World Index, P Plan, Y plant, H keys, Enter chat, Esc leave.

Alex gave the eight movement keys. These were chosen without asking, because his keys took theirs (change them if they feel wrong):
- In space: **brake on R**, enter a world on **F**, lock on **V**, scan **B**, look behind **L**. In a world: **kick / portal on C** (F became look down), Create on **N**.
- A key can now differ by place: a binding may name the action it drives (`action` in `shared/keybindings.ts`: `jump` → brake, `lookUp` / `lookDown` → pitch, `kick` → interact), so each shows up as its own row in Keys & controls.
- **The mouse is a drag, not a captured pointer.** Minecraft and Fortnite hide the cursor and Esc gives it back, but here Esc already leaves a world and closes panels, and the HUD is full of things to click. Code: `src/systems/MouseInputAdapter.ts`. Sensitivity is `MOUSE_RAD_PER_PX` (0.004 rad per px), a first setting nobody has felt yet.
- **Strafing left in space is new in the sim** (`IN.strafeLeft`, bit 14 of the input frame; `strafe` was right only and had no key).
- **Remaps made on the old layout are dropped** (storage key `aweborn.keybindings.v3`). The first two deploys kept them, and Alex's own old remaps (pitch up on D, pitch down on E, roll on Q, enter on K) sat on top of the new defaults: D turned the star up and Space and C did nothing. Bump the version in `src/stores/keybindingStore.ts` whenever the default movement keys change.
- Touch and gamepad are untouched.

## Architecture Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Input source of truth | Keyboard layout | All other inputs translate to keyboard actions |
| Default PC layout (2026-12-22) | Alex's list: W/S move, A/D turn, Q/E strafe, Space/C turn up/down; plus mouse drag | Alex: "Nobody can use it"; what PC players already know. See Default PC controls above |
| Flight model | 6DOF with inertia/drift | Space feels like space — no instant stop |
| Physics approach | Client-side (no server physics for movement) | Latency-free, server validates at low freq |
| Camera | Third-person follow with adjustable distance | 4 zoom levels (1-4 keys) |
| Gravity wells | Inverse-square attraction: `G * worldMass / d²` | Social gravity = physical gravity |

## Tasks

### Input System
- `[x]` Create `src/systems/InputManager.ts` — unified input handler
- `[x]` Keyboard event capture (keydown/keyup → action map)
- `[x]` Define action map matching ROADMAP spec:
  - Left hand: V=thrust, Space=brake, W/E=pitch, Q/R=yaw, A/F=roll, S=reverse, etc.
  - Right hand: N=interact, U/I/O/P=mod slots, J=lock-on, K=warp, L=scan, etc.
- `[x]` Action state object (pressed/released/held) updated each frame
- `[x]` Context switching: universe controls ↔ world interior controls (same keys, different actions)

### Flight Model
- `[x]` Create `src/systems/FlightController.ts`
- `[x]` 6DOF movement: thrust, pitch, yaw, roll with acceleration/deceleration curves
- `[x]` Inertia: releasing thrust → gradual slowdown (drift state)
- `[x]` Brake: active deceleration
- `[x]` Reverse thrust: for fine positioning
- `[x]` Lateral strafe (D key)
- `[x]` Speed cap with smooth clamping
- `[x]` Integrate with R3F render loop (useFrame)

### Camera System
- `[x]` Create `src/systems/CameraController.ts`
- `[x]` Third-person follow camera with spring damping
- `[x]` 4 distance presets (keys 1-4): close, medium, far, cinematic
- `[x]` Lock camera behind (Z key) — snap to velocity vector
- `[x]` Free-look toggle (X key) — decouple camera from movement
- `[x]` Look behind (C key, hold)
- `[x]` Auto-orient (T key) — snap to galactic "up"

### Gravity Wells & Passive Drift
- `[x]` Create `src/systems/GravitySystem.ts`
- `[x]` Calculate attraction for each world: `G * worldMass / distance²`
- `[x]` `worldMass = f(playerCount, objectCount, age)`
- `[x]` Aweborn Portal has strongest pull (fixed high mass)
- `[x]` Visual: faint curved field lines near worlds (GravityFieldLines.tsx)
- `[x]` Captured orbit: auto-settle into gentle orbit when velocity is low enough
- `[x]` Gravitational slingshot: high-velocity pass → speed boost + dramatic path curve

### Warp Mechanic

> **Removed 2026-12-31.** The lock-on system and the target indicator (the first two lines) stay, in `src/systems/TargetLock.ts`. The charge, the release and the arrival with momentum are gone. A card or link still teleports, with the arrival flash (`src/components/ArrivalEffect.tsx`).

- `[x]` Lock-on system (J key): target nearest world/player, cycle with repeated taps
- `[x]` Target indicator UI (arrow/dot showing locked target direction + distance)
- `[x]` Warp charge (K key hold):
  - Visual: star compresses, light bends inward, stars streak
  - Audio: rising pitch
  - Charge meter (1-3 seconds)
- `[x]` Warp release (K key release):
  - Visual: light-speed blur, stars become lines → bright flash at destination
  - Audio: satisfying crack
- `[x]` Arrive near target in gravity well with residual velocity

### Context Switching (Universe → World Interior)
- `[x]` Press N while orbiting → enter world
- `[x]` Remap controls per ROADMAP spec (action map only):
  - V=jump, W/E=look, Q/R=move, A/F=strafe, S=backward, Space=crouch, K=sprint
  - ⚠️ *The InputManager context switch exists, but **player movement inside world interiors is not implemented** (Alex, Aug 24: "we haven't even setup movement in the inner worlds"). Moved to [Phase 07 → Interior Movement & Physics](./07-genai-creation.md#interior-movement--physics).*
- `[x]` Press Escape or fly to world boundary → exit world
- `[x]` Transition animation (zoom in → dissolve → world interior)
- `[x]` Broadcast presence change (`inWorld: worldId`) — *via custom presence messages, not Yjs awareness*

### Touch Input (Mobile)
- `[x]` Create `src/systems/TouchInputAdapter.ts`
- `[x]` Left thumb virtual joystick → yaw/pitch (analog since 2026-10-16)
- `[x]` Right thumb zone hold → V (thrust)
- `[~]` ~~Two-finger tap → Space (brake)~~ → replaced by a BRAKE button (2026-10-16; it blocked steer + thrust)
- `[~]` Tap on world → N (interact): *never built*; ENTER button instead (2026-10-16)
- `[~]` Long-press on locked target → K (warp): *never built*; LOCK + hold-WARP buttons instead (2026-10-16)
- `[ ]` Swipe gestures right side → U/I/O/P (mod slots): *never built*

### Gamepad Support
- `[x]` Create `src/systems/GamepadInputAdapter.ts`
- `[x]` Gamepad API (`navigator.getGamepads()`) auto-detection
- `[x]` Mapping per ROADMAP spec (left stick=steer, RT=thrust, LT=brake, etc.)
- `[x]` Analog pressure for thrust/brake

### Star Mod Slots (Cosmetic)
- `[x]` U=Trail (comet, sparkle, ribbon, helix, none) — cycle on tap
- `[x]` I=Aura (glow, pulse, rings, flame, none)
- `[x]` O=Shape (sphere, crystal, spiral, spike, jellyfish)
- `[x]` P=Emote/Signal (wave, SOS, beacon, celebration burst)
- `[ ]` Hold = quick-select radial (rendered in-game, not UI menu) — deferred

### Polish (Aug 22–24, 2026 — added after initial completion)
- `[x]` FPS monitor on HUD
- `[x]` HUD keymap mirrors physical keyboard layout; keys light up on press
- `[x]` Flight feel retuned for control: more immediate response, ~100ms settle at end of key press, gravity wells kept
- `[x]` "Where is home" indicator (`PortalBeacon.tsx`)
- `[x]` 3D-aware radar minimap (`RadarMinimap.tsx`), real-time updates. *Camera-synchronized radar was attempted and reverted (dropped 120 → 30–70 fps); radar must never cost frame rate.*
- `[x]` LOD Close threshold raised; landmark islands removed (see Phase 03)
- `[x]` Cross-browser player presence via sync-service WebSocket relay (msg `0x09`)
- `[x]` CRDT dev panel shown in production as a temporary world list (until the World Index, Phase 08)
- `[x]` Stripe donation flow switched back from sandbox to live

### Mobile Play Optimization (side item, opened 2026-10-16; not the priority)

First real on-device playtest (Alex, 2026-10-16). It felt "reeeeally clunky". What he reported, and what the code shows:

| # | Symptom (Alex) | Root cause in `src/systems/TouchInputAdapter.ts` |
|---|----------------|--------------------------------------------------|
| 1 | Tapping almost never works | A window-level `touchstart` listener (`passive: false`) calls `preventDefault()` on every touch in the left 40% and right 40% of the screen. That cancels the browser's synthesized `click`, so buttons in those zones (incl. the DRIVE/NEUTRAL toggle at top-left, HUD chips) never fire. It doesn't check whether the touch started on UI. |
| 2 | Only one finger at a time, so you can't steer and thrust together | When a 2nd finger lands, `e.touches.length >= 2` sets **brake** and `continue`s, so the thrust finger is never registered. "Two-finger tap = brake" collides with "left steers + right thrusts". |
| 3 | No way to toggle Drive/Neutral (no G key, tap broken) | Follows from #1: the toggle button sits inside the left zone. |
| 4 | Left stick too small and jittery; small moves don't turn the camera slowly | 60 px max travel and 80 px base, and the stick is **digital**: it sets `yawLeft/Right`, `pitchUp/Down` booleans past a 15% deadzone, so any deflection = full turn rate. `FlightController` only reads booleans (`actions.yawLeft` → `+= turnRate`). There's no analog axis in `InputManager` (the gamepad adapter's "analog" sticks have the same limit). |

Also: the Touch Input checklist above marks tap-on-world → N, long-press → K and swipe → U/I/O/P as done, but none of them exist in the adapter. Treat them as **not built**.

**Plan** (each step testable on a phone over the LAN dev server):
- `[x]` **M1. Stop eating taps.** Pointer Events; only touches whose target is inside `.canvas-container` drive flight, and the adapter never calls `preventDefault` on them (`touch-action: none` on the canvas already blocks scroll/zoom). Buttons and HUD chips get their own touches.
- `[x]` **M2. True multi-touch.** Each finger tracked by `pointerId`: stick, thrust and any button at once. "Two-finger = brake" dropped; BRAKE is a hold button.
- `[x]` **M3. Analog steering.** `InputManager.setAxis/getAxis` (`yaw`, `pitch`, per source `touch`/`gamepad`, cleared with the action state) + exported `shapeAxis(value, deadzone, exponent)`. `FlightController` turn rate = (keys ±1 + axis), clamped. Gamepad left stick now feeds it too. Thrust stays digital (hold).
- `[x]` **M4. Bigger, steadier stick.** Radius = 16% of the short screen side (56–80 px, so 112–160 px across), deadzone 10%, curve exponent 1.8, floating origin that follows the thumb past the rim, exponential smoothing (τ 50 ms) in a rAF loop, no CSS transition. Released = instant stop, like a key.
- `[x]` **M5. On-screen action buttons.** Right-thumb cluster: DRIVE/NEUTRAL pill on top, then ENTER (N), LOCK (J), WARP (hold K), BRAKE (hold Space). EXIT (Escape) appears inside worlds; the flight controls hide there and behind modals. Taps hold the action ≥ 90 ms so edge-triggered actions never miss a frame. World Index uses its existing HUD chip (now tappable).
- `[x]` **M5b. Pull back to brake** (Alex's request, 2026-10-16). The thrust thumb anchors where it lands; dragging it ≥ 36 px down swaps thrust for brake, and coming back above 24 px resumes thrust (hysteresis). The ring blends orange → deep red as you pull (`--pull` 0–1), then glows steady dark red while braking. It works alongside the BRAKE button: neither one releases a brake the other is still holding.
- `[x]` **M6. Phone basics.** `html.touch-ui`: no overscroll, text selection (except inputs), long-press callout, tap flash or double-tap zoom; iOS `gesturestart` blocked; safe-area insets on the overlay. Keyboard map, HUD G-label and key-letter mod slots hidden on touch. Activation is now `(pointer: coarse)`, so touchscreen laptops keep the desktop UI.
- `[ ]` **M7. On-device sign-off** (iOS Safari + Android Chrome). Clears the deferred "touch controls work on mobile" criterion below.

**How it was tested (2026-10-16):** headless Chrome in phone emulation (844×390, `hasTouch`, `isMobile`) driven by Playwright, with simultaneous touch points sent over CDP `Input.dispatchTouchEvent` and the live `inputManager` / `flightController` singletons read via `import('/src/systems/…')` from the Vite dev server. Results: a small stick move gives yaw 0.036 (slow turn), a large one 0.83 / pitch 0.55; steer + thrust together gives 12 u/s; pressing DRIVE with both thumbs down flips to NEUTRAL without dropping either; BRAKE + thrust together both register; lifting all fingers zeroes everything; tapping the World Index chip in the left zone opens it (it was swallowed before). No page errors. Gotchas: the dev-only Multiplayer Dev panel covers the right half in dev builds (toggle with `` ` ``); CDP `touchEnd` lifts every finger. Script: `brain/11ca687c-…/scratch/touchtest/touch-test.mjs` (not in the repo).

## Acceptance Criteria

- [x] Player can fly smoothly through the universe with keyboard (WASD+QR+V) *(verified in-browser by Alex, Aug 22–24)*
- [x] Drift feels natural — releasing thrust coasts, brake decelerates *(retuned Aug 22 per Alex's feedback)*
- [x] Gravity wells pull the player toward active worlds *(verified; remote players' positions update under gravity after Aug 24 fix)*
- [x] ~~Warp mechanic works: lock → charge → leap with visual/audio feedback~~ *(built Aug 21; never signed off; **removed 2026-12-31**, so nothing is left to verify. Lock-on is checked by `scripts/verify/rig/check-world-pointer.mjs` and `check-no-warp.mjs`)*
- [x] Can enter/exit worlds with N key — *universe-side entry/exit verified; interior movement not implemented (→ Phase 07)*
- [ ] Touch controls work on mobile (virtual joystick + gestures) *(built; on-device verification deferred)*
- [ ] Gamepad auto-detected and functional *(built; physical controller verification deferred)*
- [x] Camera follows smoothly with adjustable distance

## Files Changed

| File | Action | Notes |
|------|--------|-------|
| `src/systems/InputManager.ts` | NEW | Unified input → action mapping |
| `src/systems/FlightController.ts` | NEW | 6DOF flight physics |
| `src/systems/CameraController.ts` | NEW | Third-person camera with presets |
| `src/systems/GravitySystem.ts` | NEW | Gravity wells, drift, slingshot |
| `src/systems/WarpSystem.ts` | NEW | Lock-on + warp charge/leap *(since 2026-12-31: `TargetLock.ts`, lock-on only)* |
| `src/systems/TouchInputAdapter.ts` | NEW | Mobile touch → keyboard translation |
| `src/systems/GamepadInputAdapter.ts` | NEW | Gamepad → keyboard translation |
| `src/components/HUD.tsx` | MODIFY | Add target indicator, warp charge UI *(the charge UI went 2026-12-31)* |
| `src/components/Scene.tsx` | MODIFY | Integrate flight controller, camera |
| `src/components/RadarMinimap.tsx` | NEW | 3D radar (polish) |
| `src/components/PortalBeacon.tsx` | NEW | Home indicator (polish) |
| `src/hooks/usePresence.ts` | MODIFY | WebSocket relay presence (polish) |
| `server/sync-service/src/rooms.ts` | MODIFY | `relayPresence` (polish) |
| `src/App.tsx` | MODIFY | CRDT overlay in production (polish) |

## Session Log

| Date | What was done | Next step |
|------|--------------|-----------|
| 2026-08-21 | Session 1: Built InputManager (keyboard→action map with context switching), FlightController (6DOF with inertia/drift/brake/speed cap), CameraController (spring-damped 3rd-person with 4 presets + lock/free/look-behind), GravitySystem (inverse-square from CRDT worlds + Portal + orbit capture + slingshot), PlayerOrb (local player with comet trail). Replaced OrbitControls in Scene.tsx with full flight pipeline. Added HUD speed bar, mode indicator, controls hints, crosshair. TS + Vite build clean. | Session 2: Warp mechanic (lock-on + charge + leap), gravity field lines visual, transition animation for world entry |
| 2026-08-21 | Sessions 2-3: Built WarpSystem (lock-on targeting, charge/leap with cubic ease, residual velocity arrival), WarpEffect (charge streaks, leap flash, arrival particles), WorldTransition (CSS-based white flash overlay on enter/exit), GravityFieldLines (CatmullRom splines near worlds), TouchInputAdapter (left joystick + right thrust + two-finger brake), GamepadInputAdapter (full Gamepad API with analog sticks/triggers), StarModSlots (trail/aura/shape/emote with sessionStorage persistence), updated PlayerOrb with mod-driven shape/trail/aura switching, updated HUD with lock indicator + warp charge ring + mod slot display. TS + Vite build clean. | Phase 04 complete → Phase 05 (Mana Economy) |
| 2026-08-22 | Polish: FPS monitor; diagnosed CI deploy (Node 20 vs `camera-controls` requiring Node 22); HUD keymap in keyboard layout with live key highlighting; flight retuned for control (~100ms settle); home indicator. | Continue polish |
| 2026-08-23 | Polish: raised LOD Close threshold so worlds render in full when in view; removed landmark islands. | — |
| 2026-08-24 | Polish: CRDT dev panel in prod (temporary world list); Stripe back to live; radar rebuilt for 3D + real-time (camera-sync attempt reverted for perf); cross-browser presence via WebSocket relay; remote positions under gravity fixed; CI unused-var fixes. Deployed. | Phase 05 |
| 2026-10-03 | Plan reconciliation: acceptance criteria checked per verified sessions; interior movement gap moved to Phase 07. | Touch/gamepad device verification still deferred |
| 2026-10-10 | Landed Alex's unfinished slingshot work (approach drag, slingshot exit impulse + `SlingshotArc` visual, orb pulse, touch DRIVE/NEUTRAL toggle, fixed 60Hz physics substeps). Fixed the "can't escape the well" bug: the slingshot boost was multiplying the *inward* pull up to ~21×, and with `G=10` near-body gravity (~62 u/s² at the Portal) beat max thrust (10 u/s²). Gravity is now capped at `MAX_GRAVITY_ACCEL = 8` (below thrust), per body and in total. Added `scripts/sim/gravity-escape.ts` (headless escape + flyby checks; all pass). | Playtest slingshot feel in NEUTRAL; tune `SLINGSHOT_IMPULSE_MULTIPLIER` / `G`; wire `slingshotEvent` to mana (Phase 05) |
| 2026-10-16 | Alex's first on-device touch playtest: taps rarely work, one finger only (can't steer + thrust), no way to toggle Drive/Neutral, left stick small and jittery. Diagnosed in `TouchInputAdapter.ts` (window-level `preventDefault` eats clicks; 2nd finger becomes brake; digital stick with no analog path). Found tap/long-press/swipe gestures marked done but never built. Wrote the **Mobile Play Optimization** plan (M1–M7). No code yet. | Side item, not the priority: start at M1 when Alex picks it up |
| 2026-10-16 | **Built M1–M6** (same evening, Alex: "please implement"). `TouchInputAdapter.ts` rewritten on Pointer Events (canvas-only claiming, per-finger tracking, floating analog stick with smoothing, thrust ring, button cluster, world EXIT, hide behind modals). `InputManager` analog axes + `shapeAxis`; `FlightController` scales turn rate; gamepad stick analog too. `index.css` touch overlay + phone basics. Verified with Playwright multi-touch emulation (numbers in the plan above). `tsc -b` + oxlint clean. | **M7:** Alex plays on his phone (LAN dev server `http://<mac-ip>:5174` or after deploy). Tune stick radius / curve / smoothing by feel. Portrait layout not yet checked. |
| 2026-10-16 | Alex tried it on his phone over LAN: "holy cow! That was so cool!" Asked for full screen. Added a **fullscreen button** (top-right, under FPS): Fullscreen API + landscape lock where supported (Android Chrome, iPad). **iPhone Safari has no page fullscreen**, so there the button explains *Share → Add to Home Screen*; launching from the home screen opens with no browser UI (`apple-mobile-web-app-capable`, status bar `black-translucent`, manifest `display: fullscreen` + `display_override`). Button hidden when already installed. `viewport-fit=cover` so the game fills notched screens; `.hud-overlay` now insets by `env(safe-area-inset-*)`. Tested: tap enters fullscreen, label flips to "Exit full screen"; earlier multi-touch checks unchanged. | Alex: try the fullscreen button / Add to Home Screen on his phone; check notch + portrait |
| 2026-10-16 | Committed + deployed M1–M6 + fullscreen (`5ea9152`). Alex: "the donate menu just doesn't fit in landscape". The **donation modal** now caps at the screen height and scrolls inside it; on short landscape screens the amount step goes two columns (title + blurb left, amounts + Continue right) and fits in about 285 px. **Pull back to brake** on the thrust thumb (M5b) with an orange → dark-red ring. Tested with Playwright: thrust → brake at 40 px, still braking at 30 px, thrust again at 20 px, all clear on lift; no page errors. `tsc` clean. | Commit + deploy; Alex tries brake-by-pull on his phone (tune `BRAKE_PULL_PX` by feel); M7 sign-off |
| 2026-10-16 | **Portrait fix** (portrait-only rules under `html.touch-ui`). Fixed overlaps: the lock-on target pill now sits below the top row (it was covering World Index / UNIVERSE); the radar shrinks to 112 px; STEER hint sits above the radar; THRUST hint moved to the right, above the button cluster (it was on the left, over STEER). **Removed the gold "Support Our Mission — Donate Now" banner** (Alex: tacky). Page, Open Graph and Twitter titles changed from "Aweborn — Support Our Mission" to "Aweborn — Explore the Cosmos" (descriptions trimmed to match; the Terms wording is unchanged). The desktop "Click the glowing portal" hint is hidden on touch. The Portal still opens donations. Checked at 390×844 and 360×740: no overlaps, no page errors; `tsc -b` clean. | Commit + deploy; Alex checks portrait on his phone; M7 sign-off |
| 2026-10-17 | Alex + partner on two phones last night **couldn't see each other**. Prod happy path is fine (two phone-emulated players on aweborn.org relay presence both ways, ~20 Hz). Cause: `useSyncConnection` (`src/hooks/useCRDT.ts`) **never reconnected**: a screen lock, app switch, Wi-Fi↔cell handoff or a sync-service restart (deploys at 21:02 and 21:18 that night) dropped the socket for good, so that phone vanished from everyone and saw no one until a reload. Fix (client only): reconnect with jittered backoff (0.5 s → 10 s); on back-in-view after >15 s hidden, `online`, or bfcache restore, open a fresh socket (iOS keeps dead sockets that still say OPEN); world room rejoin and presence resume via the existing `connected` effect. Tested through a killable proxy to prod sync: both players back within ~1 s after a forced drop and after a network change. `tsc -b` + oxlint clean. Server-side ping/zombie cleanup not done (the other session has `rooms.ts` open). | Deploy; Alex + partner retest on two phones (lock one phone for 30 s, unlock, you should reappear) |
| 2026-10-21 | **Mobile UI design grill** (Alex: "our UI is super jank"; walking felt impossible because jump and forward both sat on the right thumb). Decided: **one layout for space and worlds**: left floating stick = steer (space) / move (world, stick edge = sprint); right-side drag = look; right thumb **THRUST** (hold, slide down = brake) / **JUMP** (hold in air = jetpack); one **contextual button** above it (ENTER / KICK / PICK UP / SET DOWN, only when actionable); **WARP** hold button only while locked on; lock on by tapping a planet or radar blip (LOCK button goes); DRIVE/NEUTRAL pill beside THRUST; **dock** between the thumbs (World Index, Chat, Make in worlds, ••• More); one **Make** sheet (Blocks · Shapes · Made \| Create · Plan, seal for guests); More = Me (scan, mods), Settings (quality, FPS, fullscreen, controls), Give; top = radar (space only) + one place/mana pill (tap = account; **hold 0.6 s in a world = leave**; also **fly up past the sky** to leave); pinch = camera zoom, other camera actions drop on touch; held item: ⟲ ⟳ − + strip + twist/pinch; chat = 3 faded lines + input above the keyboard. Landscape = same pieces, sheets as right panels; desktop = same dock with kbd hints. Spec + full ability → control → panel inventory: [`docs/mobile-ui/SPEC.md`](../docs/mobile-ui/SPEC.md); clickable prototype [`public/proto/mobile-ui.html`](../public/proto/mobile-ui.html) (checked at 390 × 844 in the browser: every sheet opens, ENTER → world, PICK UP → SET DOWN + strip, no overlaps after moving the thumbs above the dock; landscape toggle only works in the desktop stage; real touch not tested). | Alex tries the prototype on his phone (aweborn.org/proto/mobile-ui.html) and marks what feels wrong; then build it in `TouchInputAdapter.ts` + `HUD.tsx` (world first: stick = move, JUMP button) |
| 2026-10-21 (late) | **Built from the grill.** (1) **World touch controls** (`368797f`, `TouchInputAdapter.ts`): left stick walks (past 92% of the rim = sprint, the ring glows), right-half drag looks (finger travel → the sim's turn/look rates, so Phase 09 replay is untouched), 88 px **JUMP** under the right thumb with **KICK** above it, WARP hidden. Library/Create/Plan moved under the top bar on touch (a bottom row blocked the stick's start position). Tested at 390×844 with CDP touch (`scripts/loadtest/world-touch.mjs`): walk, sprint, turn while walking, look up, stop on release, jump. (2) **Dev tools:** `scripts/dev/pull-prod-worlds.sh` copies prod's universe + world docs into the local DB (the rest stays local); local sync-service falls back to prod for missing creation assets (`ASSET_FALLBACK_URL`, unset in prod). The local DB's `session` table was found **corrupt** (every local browser had been a guest). It was rebuilt with `sqlite3 .recover`; users kept, sessions lost. Lesson: never write the bind-mounted DB from the host while the container is running. (3) **Dev panel audit → removed.** Its contents and where they live now: connection status → new "Reconnecting…" chip (shown after 4 s offline; **the only thing players never saw**); your colour → your orb; current world → the place pill; other players → their orbs; all-worlds list → World Index + the worlds in the sky + radar (dev: `/w/<id>` links); ghost/solid → the world's look; objects list + Place Random → Library; chat → ChatPanel; **Create World → built for real** (below). The sync wiring it owned moved to headless `SyncBridge.tsx`. (4) **Create World** (Alex's answers: signed-in only; free, a few per day; name + full colour picker; added to the World Index + share link): `PlantWorldPanel.tsx`, a "🌱 Plant a world" pill in space only (desktop: bottom centre + key **Y**; touch: right column under the gear/fullscreen buttons, since top centre is the target chip). Guests get the mana seal ("worlds are forever"). Sheet: name, colour, glowing preview orb → "A new world takes root", share link (Web Share / copy), **Enter**, "N more today". Server: `POST /api/player/world` (`world-create.ts`, 3 tests): fresh session each call, 403 for anonymous players, name cleaned + word-filtered like chat (≤ 40), `#rrggbb`, finite position, **3 per player per rolling 24 h** counted from the Universe doc, recorded in the World Index. The old socket `create-world` (guests, no limit) is **refused** now. Privacy/Terms already cover worlds being visible to others; no change. Checked: 390×844 touch e2e (`scripts/loadtest/plant-world.mjs`: no panel, backtick does nothing, seal, sheet, plant, in store, Enter, limit 200/200/429/429) and 1280×800 desktop (pill, Y opens the sheet); not yet 360×740 or landscape. (5) Alex's idea for a later grill: **worlds within worlds** (README Open Design Questions). Backup cadence gap logged there too. | Space touch controls (THRUST, contextual ENTER, tap-to-lock, WARP when locked), then the dock + sheets, then the top-bar pill (top-left is crowded) |
| 2026-10-22 | (1) **Faster splash + portrait panel fix** (`acf9f2c`): the splash fades out (300 ms) on the first rendered frame instead of waiting on the fake progress bar. Panels sat left of centre on real phones because the `fade-in-up` keyframes carry `translateX(-50%)` (fill `both` kept it); new `rise-in` keyframes for `.planner`, `.create-form`, `.mana-panel`. (2) **Dock + sheets** (Alex: "create the bottom action bar… get rid of that clunky plan, create, library across the top… make the joysticks take up a constant area"): `TouchDock.tsx` between the thumbs (World Index with count badge · Chat · Make in worlds / 🌱 Plant in space), touch only, hidden behind modals. The Library/Create/Plan/Plant/World Index/Chat pills are hidden on touch. One sheet open at a time (`stores/sheetStore.ts`, `useSheet`); `MakeTabs.tsx` (Library · Create · Plan) on top of each Make sheet; sheets close on world change. The card reveal flies to the dock's Index button on touch. (3) **Fixed stick** (deviates from SPEC's "floating stick", at Alex's request): the base is placed by CSS and never moves; a touch within 1.5× its radius grabs it, and the knob clamps to the rim. Label STEER/MOVE. (4) **Space THRUST button** (hold; slide down 36 px = brake, red). The BRAKE button and the canvas right-half thrust are gone; JUMP is worlds only. Buttons grid: mode / lock+enter / warp+thrust, aligned with the stick. Radar + speed moved top-left on touch; fullscreen sits left of the gear; chat and sheets sized to clear the thumbs (landscape: side panels between the thumbs). Test: `scripts/loadtest/dock-touch.mjs` (stick base stays put while dragging; THRUST → 12 u/s, brake → 0; dock opens Plant/Index/Make/tabs/Chat; no errors). Checked 390×844, 360×740, 844×390 touch and 1440×900 desktop (dock hidden, pills + B/P keys still work). `tsc -b` clean, no new oxlint warnings. | Alex tries the dock + fixed stick on his phone; then ••• More (gear, fullscreen, account move in), tap-to-lock + contextual ENTER + WARP only when locked, top place/mana pill with hold-to-leave (replaces the ✕ EXIT) |
| 2026-10-22 (late morning) | **••• More** (Alex: "continue" → the next slice). Fourth dock button opens `MoreSheet.tsx` in the Make sheet's slot (one sheet at a time; in space it stops above DRIVE): **Me**: save / sign in (opens the account dialog) + Trail / Aura / Shape cycle and Emote (new `starModSlots.cycle()` / `emote()`; labels moved to `MOD_LABELS`); **Settings**: the quality slider (extracted as `QualityControl`, desktop gear panel reuses it), Full screen (`touchInputAdapter.toggleFullscreen()`; the iPhone "Add to Home Screen" toast stays; the landscape orientation lock on fullscreen was dropped: portrait-first), **Show FPS** (`hudPrefsStore`, off by default on phones); **Controls**: a touch legend for space / worlds; **Give**: opens the gift modal (`openGive()` event → App). On touch the gear, the fullscreen button, the "Save · Sign in" chip and the FPS counter left the HUD. Scan (L) has no consumer in the code, so it isn't listed. Test: `scripts/loadtest/more-touch.mjs` (top right clear, dock fits, sheet clear of every thumb button + the dock in space and in a world, mod cycles, FPS pins, Give opens the modal, account dialog opens, Make replaces More; no errors). Checked 390×844, 360×740, 844×390 touch and 1440×900 desktop (gear + panel, chip, FPS unchanged; no dock). `tsc -b` clean, no new oxlint warnings. | Alex tries More on his phone; then tap-to-lock + contextual ENTER + WARP only when locked; then the top place/mana pill with hold-to-leave |
| 2026-10-22 (midday) | **Tap-to-lock + contextual ENTER / WARP** (`tapTargeting.ts`, `WarpSystem.lockOnto` / `cycleTarget`, `TouchInputAdapter`, `RadarMinimap`, `HUD`, `Scene`). The touch **LOCK** button is gone; tapping a planet on the canvas (within 56 px of its projected centre) or its radar blip locks onto it (`warpSystem.lockOnto(id)`), and tapping the top target chip (`#hud-target-chip`) cycles to the next world in range (with a `tap to switch` hint when >1 candidate). In space, **WARP** only shows while locked on (or charging) and **ENTER** (gold pill) only shows when within 3 u of a world (`sceneHints.canEnter`); both keep their grid cells when hidden (`touch-btn--off`) so nothing shifts. Fixed `.hud-top-center` overlapping `#mana-pill` on desktop and landscape. Test: `scripts/loadtest/lock-touch.mjs` (no LOCK button; tap planet locks; tap empty sky keeps lock; tap target chip switches; tap radar blip locks; far away hides WARP + ENTER; near world shows ENTER and tapping enters). Checked 390×844, 360×740, 844×390 touch and 1440×900 desktop. `tsc -b` clean, 39/39 server tests pass. | Build the top-right place/mana pill with hold-to-leave |
| 2026-10-22 (early afternoon) | **Top-right Place · Mana pill + 0.6 s hold-to-leave** (`ManaTracker.tsx`, `sheetStore.ts`, `TouchInputAdapter.ts`, `MoreSheet.tsx`, `index.css`; finishes the [`docs/mobile-ui/SPEC.md`](../docs/mobile-ui/SPEC.md) core touch layout). On touch (`html.touch-ui`), `.hud-mode` (`UNIVERSE` / world name) and `#mana-pill` merge into a single ≥44 px top-right pill (`✦ Universe · ✦ Sign in` / `✦ Universe · ✦ 240`, or `🌍 <World> · ✦ 240` + `hold to leave`); the top-centre `✕ EXIT` button is gone. Tapping opens the account dialog (guest) or the mana sheet (`useSheet('mana')`, with a `✕` close button and a `Player & account ›` row); holding for 0.6 s (`HOLD_LEAVE_MS = 600`) inside a world fills `--hold-p` across the pill and exits back to space (releasing after 220–600 ms aborts without opening a sheet). In portrait, `.hud-top-center` sits under the top-right pill to the right of the 96 px radar so even long target names (`Moss Garden Test`) never touch the radar at 360×740; in landscape it sits in the open top-centre. Test: `scripts/loadtest/place-pill-touch.mjs` (zero overlaps across brand/radar/target/pill, guest tap → account dialog, signed-in tap → mana panel, 320 ms hold aborts cleanly, 720 ms hold exits world). Checked 390×844, 360×740, 844×390 touch and 1440×900 desktop. `tsc -b` + oxlint clean, 39/39 server tests pass. | Alex playtests the finished touch layout on his phone; next Card Event priority: lower Meshy model triangle budget (~25–30k) + distance LOD, or cold-start offline (Step 4) / onboarding hints (Step 5) |
| 2026-10-22 (afternoon) | **Interior-only fixed right joystick (`LOOK`) + surrounding action arc + 2-finger pinch-to-zoom** (`InputManager.ts`, `CameraController.ts`, `InteriorController.ts`, `Scene.tsx`, `TouchInputAdapter.ts`, `MoreSheet.tsx`, `index.css`). Added `#touch-stick-right` (`.touch-joystick-base--right`, label `LOOK`) mirroring `#touch-stick-left` (`MOVE`) at bottom-right **inside world interiors only** (outer space keeps its single left `STEER` stick + right-thumb `THRUST` cluster). Added `lookYaw` / `lookPitch` axes to `InputManager`, fed into `InteriorController.readInput()` (`turn` / `look`). Inside worlds, `.touch-overlay--in-world .touch-actions` arranges `JUMP` (1 o'clock) and `KICK` (11 o'clock) in an arc above `#touch-stick-right` with zero overlap against either stick, the dock, or sheets (`#more-sheet`, `#library-panel`, `.planner`, `.chat-panel`). Added **two-finger pinch-to-zoom** on the open canvas (`_canvasTouches` in `TouchInputAdapter.ts`): spreading fingers zooms in and pinching zooms out smoothly across `[3.5, 25]` in space (`cameraController.zoomBy`, with height interpolated along the preset curve) and `[3, 20]` inside worlds (`interiorController.zoomBy`), cancelling any pending single-finger tap or drag-to-look. Test: `scripts/loadtest/right-stick-touch.mjs`, `more-touch.mjs`, `dock-touch.mjs` across 390×844, 360×740, 844×390 touch and 1440×900 desktop. `tsc -b` + oxlint clean, 39/39 server tests pass. | Alex playtests interior dual-stick + pinch-to-zoom on his phone; next Card Event priority: lower Meshy model triangle budget (~25–30k) + distance LOD, or cold-start offline (Step 4) / onboarding hints (Step 5) |
| 2026-12-22 | **Default PC controls changed to WASD + mouse** (Alex: "Nobody can use it. It needs to be wasd based and use something akin to games like fortnite or minecraft"). New defaults in `shared/keybindings.ts` (table: Default PC controls above); `InteriorController` / `GhostCamera` read the new slots (A/D strafe, arrows turn and look); new `MouseInputAdapter.ts` (drag to steer / look, click a world to lock on, wheel to zoom; new `mouse` axis source in `InputManager`); HUD key map redrawn around WASD; the first-minute hints and the warp / portal hints now name the player's real keys (the old hint said "Press T to lock", which was never true). Checked: `tsc -b`, oxlint, `keybindings.test.ts`; headless Chrome at 1440 × 900 against the Vite dev server: each new key sets its action, A/D turn the star, W/S move it, Shift charges a warp, a mouse drag turns it and stops on release, the wheel zooms. **Not checked:** inside a world (the sandbox had no server to enter one; the mapping there is typechecked only), a real mouse's feel, and phone sizes (touch code and layout were not changed). | Alex plays it on a PC: tune `MOUSE_RAD_PER_PX`; say whether a captured pointer (Minecraft-style) is wanted; the ROADMAP's old cockpit tables are marked as history, not rewritten |
| 2026-12-22 (evening) | **Second pass, to Alex's own list** (he called the first version "CRAZY AWFUL"): A / D turn everywhere, Q / E strafe, Space / C turn up / down; brake/jump → R, enter/kick → F, lock on → V, scan → B, look behind → L, Create → N; arrows ↑ / ↓ no longer bound. `IN.strafeLeft` added to the shared flight sim (append-only bit 14; the replay fixture's hash is unchanged). HUD key map redrawn; the Create button's key hint follows the binding. Checked: `tsc -b`, oxlint, keybindings + sim tests; headless Chrome at 1440 × 900: in space Q / E give ∓12 u/s sideways, W / S ∓12 forward, A / D yaw, Space / C pitch up / down; with the context forced to a world `readInput()` gives A / D turn, Q / E strafe, Space / C look, R jump, Shift sprint. **Not checked:** walking in a real world, a real mouse's feel, phone sizes (touch untouched). | Alex plays it; tune the mouse; decide whether jump on R and enter on F feel right |
| 2026-12-22 (18:25) | **Fix: old saved remaps broke the new layout** (Alex: "d is rotating up", "space bar isn't doing anything", "the c key isn't doing anything"). Cause, read from his browser's storage: remaps he had made on the original layout (`pitchUp: KeyD`, `pitchDown: KeyE`, `rollRight: KeyQ`, `interact: KeyK`) were kept, and the collision repair unbound the new defaults on those keys. The storage key is now versioned (`aweborn.keybindings.v2`) and the old one is deleted on load. Checked in headless Chrome with his exact stored remaps preloaded: D turns right, Space / C turn up / down, Q / E strafe. | Alex reloads and plays |
| 2026-12-22 (18:45) | **Inside a world: Space jumps, R / F look up / down** (Alex: "space for jump is so universal it has to be that way", "only for interior"). Kick / portal moved to C there. Bindings can name the action they drive, so one action has a different key in a world than in space. Storage key bumped to v3. Checked: `tsc -b`, keybindings tests, headless Chrome (context forced to a world: Space jump, R look up, F look down, C interact; in space Space / C still turn, R brakes, F interacts). **Not checked:** in a real world. | Alex plays it |
| 2026-12-23 | **Keys & controls hid the Building and Panels groups** (Alex: "where is grab?"). The list put CSS columns on the height-limited scroller, so groups that didn't fit went into extra columns off to the right; the three world rows added on 12-22 pushed Building and Panels out of sight. Columns now sit on an inner element and the list scrolls down. "Pick up / set down" is labelled "Grab / set down" (still G). Checked in headless Chrome at 1440 × 900, 390 × 844 and 844 × 390: all six groups inside the list, no sideways overflow. | none |
| 2026-12-23 (20:50) | **Open moving, and a long reach for picking up** (Alex: "I was trying to pick something up and I couldn't move it. Can you relax the constraint about moving objects? I want to be able to move anything and everything for now. It's too limiting while there is no one in."). He was in his own world, so the rule that stopped him was reach: picking up used the kick test (1.6 m from the thing's footprint). Now `carryTarget` (`shared/sim/interior.ts`): within a kick's reach as before, otherwise the thing closest to the line the player faces, up to 30 m, inside a 60° cone. And `OPEN_MOVING = true` in `shared/world-policy.ts`: any saved player may move, turn and resize any object in any world (server and client); deleting, recolouring and remaking stay with the placer and the owners, the stage stays its owners', guests still only kick. Terms say so in the same push. Checked: `tsc -b`, world-policy, interior and the server suite (283 pass). **Not checked:** in a browser, in a real world. | Alex tries it; set `OPEN_MOVING` to false when worlds fill up (Terms line goes with it); the lawyer pass should see the Terms sentence |
| 2026-12-23 (21:05) | **The in-world camera stops at what is in its way** (Alex: "can you make the camera clip the distance to the nearest object if it happens to be between the camera and the pill of the player? It's hard to look up sometimes because the camera goes into the floor."). `shared/cameraClip.ts`: a ray from the player's eye to where the camera wants to sit, tested against the same boxes the body collides with (terrain in the chunks around the player, placed things, generated models' real shapes); the camera stops 0.35 m short of the first hit, never closer than 0.5 m, and the glide toward the new spot is clipped too. Alex confirmed the long-reach grab from the entry above works in a real world. Checked: `tsc -b`, `cameraClip.test.ts`, the app loads clean in headless Chrome. **Not checked:** by eye in a world. | Alex looks up in a world; tune `CAMERA_CLIP_PAD` if the floor still shows through, and consider fading the pill when the camera is very close |

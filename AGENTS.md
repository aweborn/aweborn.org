# Aweborn agent rules

## Ship it: deploy working things (Alex, 2026-10-20)

**Almost always deploy a working thing or a doc update.** When a change
works (typecheck clean, tests pass, checked in the browser where it's UI),
commit it and push to `main`. Pushing *is* the deploy (`deploy.yml`: servers
first, then the frontend). Don't leave finished work sitting uncommitted.

- Group the commit by what it does and write an honest message. If another
  session's uncommitted work is in the tree, commit it separately (or ask).
- Public pages move in the **same** push as the change they describe
  (Terms, Privacy, giving: see `phases/README.md` → Session Protocol).
  Never let new data collection reach prod before Privacy says so.
- Exceptions: anything risky to prod data or infra (the `aweborn-vps` stack,
  migrations that can't be undone, secrets), or when Alex says to hold. Ask.
- After pushing, check the run (`gh run list --workflow deploy.yml -L 1`).
- **`main` is locked since 2026-12-23** ([HANDOFF.md](./HANDOFF.md#who-can-change-main)). Alex and the
  Claude sessions that push as him are exempt and keep pushing straight to `main`; GitHub prints
  "Bypassed rule violations" on such a push, which is the exemption at work. The engineering agent
  is not exempt: it ships through a pull request that the checks merge
  ([its role file](./ops/company/agents/engineering/AGENTS.md)).

## Card sales are settled (Alex, 2027-01-01)

**Aweborn sells cards, pay what you can, as part of the mission. Do not ask Alex whether to, do not recommend free cards, and defend the model with the museum precedent (Rev. Rul. 73-104).** Read [docs/legal/card-sales-settled.md](./docs/legal/card-sales-settled.md) before writing to him about cards and money. Receipt wording, a price floor and sales tax are settled between the treasurer and counsel agents and reach Alex only as a finished recommendation.

## Notes live in the repo, not in chats (Alex, 2026-11-24)

> *"Remember to keep notes in the repo; we can't just go off chats like this. Others will eventually work on this project and it needs to stay tidy for everyone."*

A chat with an agent is not a record. Before a session ends, everything someone else would need is in the repo:

- **Decisions** go in the phase file's Decisions table, with the date and Alex's words where they matter.
- **State and next steps** go in the phase file's "Start here" and the top of `phases/README.md`.
- **Ideas not yet decided** go in the phase file as a dated note with the questions to grill, or under `docs/research/`.
- **A session that changed a lot** gets a short record in [`docs/sessions/`](./docs/sessions/README.md).
- **Tidy:** one home per fact (link, don't copy); update or delete what a change made wrong; no scratch files, no stale branches left behind without a note saying what they are.

## Build for viral growth (Alex, 2026-10-20)

**Aweborn aims to go viral: plan for many hundreds of players arriving
within weeks, and rooms full of people tapping cards at once.** Every
design choice should hold up at that scale:

- **Never O(n²) per message.** Fan-out goes through batching, interest
  management (nearest K, same place) or rate caps. Presence is batched per
  tick to the nearest 30 (`rooms.ts`).
- **Many phones share one IP** (carrier-grade NAT, venue Wi-Fi). Per-IP
  limits must allow a crowd: sign-in is 300 / min per IP, other auth routes
  600 / min. Prefer per-player or per-account limits for abuse.
- **Measure before and after** anything on the hot path with
  `scripts/loadtest/bots.mjs`; use `scripts/loadtest/throwaway-vps.sh` for a
  prod-sized box (never load-test prod). The bar: 100 bots under ~50% of one
  core.
- Guests are welcome everywhere they cost little (flying, chat, Library);
  shared, expensive resources (gen AI) need a saved player.

## Design standard: portrait phone first, then desktop (Alex, 2026-10-20)

More and more people hold a phone upright. Aweborn has to win them first,
then win everyone at a desk. **Every UI change is designed for a portrait
phone first and checked there before it's called done.** Desktop is the
second pass, and it still has to look great: it's not an afterthought.

### Reference viewports

| Role | Size (CSS px) | Notes |
| --- | --- | --- |
| **Primary: portrait phone** | **390 × 844** | iPhone 14/15 class; design here first |
| Small phone (must not break) | 360 × 740 | Android baseline; nothing clipped or overlapping |
| Landscape phone (must work) | 844 × 390 | Short height: panels scroll, HUD doesn't cover the view |
| Desktop | 1440 × 900 and Alex's 1728 × 998 | Second pass: use the room, don't just stretch |

### Rules for portrait

1. **Thumb zone.** Primary actions sit in the bottom third, within reach of
   one thumb. Rarely used or destructive controls go up top or into a menu.
2. **Touch targets ≥ 44 × 44 px**, with ≥ 8 px between neighbours. No
   hover-only affordances: anything revealed on hover must also be reachable
   by tap.
3. **Safe areas.** Respect `env(safe-area-inset-*)` on every fixed element
   (notch, home bar). Use `dvh`/`svh`, not `100vh`, for full-height layouts.
4. **One column, no sideways scroll.** Width is `min(Npx, 100vw - 32px)`
   style; never a fixed width wider than 360 px. Long text wraps.
5. **Panels become sheets.** Side panels on desktop become bottom sheets or
   full-screen overlays on a phone; they never sit on top of the joystick or
   the action buttons (`html.touch-ui`), and they close with a visible button,
   not just Esc.
6. **The world stays visible.** HUD chrome on a phone covers at most ~25% of
   the screen while playing. Collapse secondary chips into one menu.
7. **Readable type.** Body ≥ 14 px, inputs ≥ 16 px (stops iOS zoom on focus),
   enough contrast over a moving 3D scene (glass + shadow, not bare text).
8. **Keyboard hints are desktop-only.** `<kbd>` labels hide on touch; touch
   gets the equivalent button or gesture.
9. **The on-screen keyboard.** When an input is focused, the field and its
   submit button stay visible above the keyboard (`visualViewport` / `dvh`).
10. **Performance is design.** A mid-range phone must hold a smooth frame rate
    at the default quality tier; heavy effects are opt-in.

### Then desktop

- Use the extra room: side panels instead of sheets, more of the world in
  view, keyboard shortcuts with visible `<kbd>` hints, hover states.
- Same features, same reach: nothing exists only on desktop or only on phone
  unless it's inherently device-specific (e.g. mouse look, gyro).

### Verify before calling UI work done

1. Open the page at **390 × 844** (browser subagent: resize the window, or
   DevTools device mode with touch). Screenshot it. Check rules 1–9.
2. Check **360 × 740** and **844 × 390** for clipping and overlaps.
3. Then **desktop** (1440 × 900 or 1728 × 998). Screenshot it.
4. Mention in the session log / summary which sizes were checked. If a check
   couldn't be run, say so plainly instead of implying it passed.

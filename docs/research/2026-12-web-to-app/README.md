# From the web game to the app: how a player crosses over

**2026-12-23. A brainstorm, nothing decided, nothing built.** Alex: *"how easy is it to transfer a user from the webapp to the native app? Is there a way to make it easy to transition or does it always go through the app store and stuff? Maybe worth a brainstorm."*

It follows from [files from a nearby phone](../../phases/06-offline-mesh.md#assets-from-a-nearby-device-alex-2026-12-23): two phones linking directly, with no Wi-Fi or cell network between them, is something only an app can do. The app itself is Phase 06's steps **B, C and D** (not started). This note is only about getting a web player into it.

## The short answer

The full app always comes through a store. Everything around that one step can be made small:

| | iPhone | Android |
|---|---|---|
| The full app | App Store | Google Play (a file from our own site also installs, behind a warning most people won't pass) |
| Try native with no store visit | **App Clip**, from an NFC tap, a QR code or a banner in Safari | **Nothing.** Google ended Instant Apps in December 2025 |
| One address for web and app | Universal links | App links |
| Carrying "who I am and where I was" through the install | No clean way (see below) | Play's install referrer |

## What a player has, and what crosses

- **Their player, worlds, cards and mana are on the server.** Signing in on the app brings all of it. There is nothing to migrate.
- **A guest has nothing to sign in with.** A guest who made things on the web loses them unless they save their player first (an e-mail code, as today). The moment to ask is before sending them to a store.
- **Models and sounds the browser downloaded don't cross.** A browser's storage is closed to apps. The app downloads them again, or takes them from a phone nearby.

## The pieces

**1. One address for both (universal links, app links).** `aweborn.org/w/<world>` opens the app when it is installed and the web game when it isn't. The NFC cards already carry these addresses, so every card printed so far keeps working and nobody is ever stopped by an install. Needs two small files on aweborn.org (`apple-app-site-association`, `assetlinks.json`). Already in step C.

**2. No second sign-in.**
- *Android:* the web page sends the player to Play with a one-time code in the link; Play hands it to the app on first open (install referrer). The app trades it for a session. Clean.
- *iPhone:* there is no such channel. The honest options: sign in once more with the e-mail code; or an App Clip the player has already used hands its data to the full app (below). Reading the clipboard works but shows a "pasted from Safari" prompt and feels like a trick.
- The code must be single-use, short-lived and good for one device, or a shared link signs a stranger in.

**3. App Clip (iPhone): native from a card tap, no store.** A small part of the app that iOS downloads and opens on the spot, then offers the full app. What Apple's page says today:
- **Size:** 15 MB when it can be opened by NFC or QR (Apple's table also lists 25 MB for the newest iOS); 100 MB only for clips opened from links alone. The game's whole web build is about 3 MB, so a clip that wraps it fits.
- **It can hand its data to the full app** (a shared container), so a player who started in the clip is signed in when the full app opens.
- **It can't work in the background or keep a Bluetooth link open while not in use.**
- **Bonjour is not available to a clip**, and Nearby Interaction does nothing in one. Apple's phone-to-phone link (Multipeer Connectivity) finds phones through Bonjour, so **a clip probably can't make the direct link**. This is the question that decides what a clip is for.
- The full app must do everything the clip does.

**4. A banner in Safari** (one line in the page) that offers the app, or opens it at the same world if it is installed. On Android, Chrome's "install" prompt does the same for an app listed on Play.

**5. A reason to cross.** The web game stays whole. The app is for what only it can do: linking to the phone beside you with no network, playing with no signal, a card tap that opens instantly. Ask at the moment that is felt: when a link to a nearby phone couldn't be made, when the signal dropped mid-game, on the second or third visit. Never before the first minute.

## A shape to argue with

1. **The web stays the front door.** Tap a card, playing in seconds, no install. As now.
2. **The app is offered, not required**, at the moments in 5, after the player is saved.
3. **Android:** Play, with the one-time code. One tap after install and they are back in the same world.
4. **iPhone:** App Store, sign in once with the e-mail code. An App Clip only if it earns its keep (questions below).
5. **Every card works for both, always.**

## Questions to grill

1. **Can an App Clip make the direct phone-to-phone link?** Apple's page says no Bonjour. To try on two iPhones: Multipeer Connectivity and the Network framework's peer-to-peer mode from inside a clip. If no, a clip is only "the web game in a native wrapper, without the address bar", and may not be worth a second thing to build and keep reviewed.
2. **Is the app the bundled web game** (Capacitor, step C: one codebase) for good, or a first step? It decides how much an App Clip costs: wrapping 3 MB is cheap.
3. **Guests:** save the player before the store, or let the app start a new guest and merge later? Merging two players is new work on the server.
4. **Does the one-time code open a new door?** It signs a device in without the e-mail code. Counsel and the security notes should see it before it is built (how long it lives, what it is bound to, what the Privacy page says).
5. **18+ and age:** the stores rate the app and have their own rules for adult content; the web game's door check doesn't carry over by itself. For Counsel, with the store listings in step C.
6. **Giving:** Apple and Google have rules about donations inside apps (a nonprofit may take them through the web; the terms differ by store). The donation sheet may have to open the website from the app. For the Treasurer and Counsel.
7. **What does a player on the web see when a friend is on the app?** They share worlds through the server either way; only the direct link is app-only.

## Sources (read 2026-12-23)

- Apple, [Choosing the right functionality for your App Clip](https://developer.apple.com/documentation/appclip/choosing-the-right-functionality-for-your-app-clip): sizes, unavailable frameworks, Bonjour, background limits, sharing data with the full app
- Android Developers, [Google Play Instant](https://developer.android.com/topic/instant-apps): "Starting December 2025, Instant Apps cannot be published through Google Play"
- On carrying context through an install: Android's Play Install Referrer is the platform's own channel; iOS has none ([link.boo's guide](https://link.boo/guides/deferred-deep-linking-explained), [Airbridge's](https://www.airbridge.io/en/blog/deferred-deeplink-implementation-guide-for-ios-android))

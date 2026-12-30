# Google Ad Grants: counting conversions by the click code, and what Privacy says

**Status (2026-12-28): built and checked on the branch `ad-click-code`; not merged, so nothing is collected.** Tasks AWE-93 (the wording), AWE-94 (the code) and AWE-95 (the Counsel Agent's reading, applied). The notice in the game for players who were here before is built too (Alex, 2026-12-28). It goes to Alex as one pull request labelled `needs-alex`: it changes what the product collects. After the merge the code keeps click codes, but nothing reaches Google until Alex has done [the steps in Google Ads](#what-alex-does-in-google-ads): until the password exists, the file Google would fetch does not.

## Decided (Alex, 2026-12-27)

- Aweborn will use Google Ad Grants. Aweborn itself shows no ads and that promise stays; ads elsewhere that link into Aweborn are a different thing.
- How conversions are counted: **the click code only, no Google code on aweborn.org** (his answer on the Grants role's card, way A of three). The thing counted: a visitor who came from an ad saves a player.
- Known risk, told to Alex by the Grants role: no Google page read says an imported conversion satisfies the Ad Grants rule. If Google refuses it, the fallback he was shown is Google's tag loaded only for visitors from an ad. Not built.

## What is built

The code is [`server/sync-service/src/ad-clicks.ts`](../../../server/sync-service/src/ad-clicks.ts) (the list, the file, the deleting) and [`src/lib/adClick.ts`](../../../src/lib/adClick.ts) (the page). The Privacy page describes exactly this; change them together.

1. **Capture.** On arrival the page's own code reads Google's click identifier from the address (`gclid`), replaces the address without it (replaced, not pushed, so it is not in the browser's history), and posts the code to the sync service in the body of the request, so it is not in that server's request log. No cookie, no storage on the device, no Google script.
2. **Not sent at all** when the browser has Global Privacy Control on, when the device is set to a European time zone, when the game could not give the visitor a player, or when the player is already saved.
3. **Keep.** A table of its own, `ad_clicks`: the code, the arrival time, the player ID and, later, when the player was saved. One row per player; a later tap replaces an earlier one until it has led to a saved player. The server refuses a code from another site's page, a code with no session, a code for a saved player, anything that is not letters, digits, `_` and `-`, and a request that carries `Sec-GPC: 1`. The session record ("How a session went") only gains the category `ad`; the insights copy never holds the code (a test builds the copy and looks).
4. **Saved.** Once a minute, and each time the file is fetched, the server looks in the sign-in tables for players on the list that have become saved. This covers every way of saving without a hook in each. The time recorded is when it was seen, so within a minute of the saving. A visitor who signs in to a player they already had is not counted.
5. **Report.** `GET https://sync.aweborn.org/api/ads/conversions.csv`, with a password: the file Google Ads fetches on a schedule. One line per tap that led to a saved player within 30 days: the code, the fixed name `Saved player`, the time in UTC. Three columns and no more. The whole list is served every time (Google skips a line it already has). Without the password set on the server the address answers 404.
6. **Delete.** 90 days after the tap; after 30 days if no player was saved; at once when the player is deleted (`erase-player.ts`). The table is inside the game's database, so a deleted code stays in backups for up to 90 days more; the Privacy page says so.
7. **Never:** Google's tag, Analytics, a Google cookie, "enhanced conversions" (sends a hashed email address).

### Changed from the setup first proposed here (2026-12-27, earlier the same day)

- **Only `gclid` is read, not `wbraid` or `gbraid`.** Google's page on importing conversions from clicks (support.google.com/google-ads/answer/7014069, read 2026-12-27) gives the file one column for the click, "Google Click ID", and names no column for the other two. A code that can't be reported is not worth collecting. The cost: taps from Google's own apps on iPhones, where Google sends `wbraid` instead, are not counted.
- **The file is served by the game server over HTTPS with a password, not put in S3.** The same Google page: for a schedule "you need to use Google Sheets or link to a file over HTTPS or SFTP", entering "the file URL and the username and password to access the file". The sync service has no access to S3 and would have needed a new AWS key and a bucket policy; this way needs one password and nothing in AWS. A Google Sheet would have put the list on Google's side, and "a list of its own on our server" would not be true.
- **A code for an already-saved player is dropped on arrival**, and signing in to an existing player is not a conversion (also the Counsel Agent's first gap).
- **Correction:** this note said the server could drop codes that arrive from Europe "with the place lookup already on the server". There is no place lookup on the server (the Counsel Agent looked; so did Engineering, after). What is built instead is the Counsel Agent's suggestion: the page drops the code when the device's time zone is a European one. It collects nothing new and is easy to take out, with its line in the Privacy page.

## What Alex does in Google Ads

Written from Google's help pages, not tried: no Google Ads account exists yet, so the menu names may differ from what the account shows.

After the pull request is merged and deployed:

1. **Make the password.** `infra/set-secret.sh generate GOOGLE_ADS_CONVERSIONS_TOKEN`. It writes `~/keys/AWEBORN_GOOGLE_ADS_CONVERSIONS_TOKEN.txt`, puts the value on the VPS and restarts the sync service. This is the one new secret, of the kind that can be reissued: it opens only that file (click codes and times). No agent needs it and none is given it. Its row is in [CONFIG.md](../../../CONFIG.md).
2. **Check the file answers.** `curl -u google-ads:"$(cat ~/keys/AWEBORN_GOOGLE_ADS_CONVERSIONS_TOKEN.txt)" https://sync.aweborn.org/api/ads/conversions.csv` prints two header lines and, so far, nothing else.

In the Google Ads account, once it exists:

3. **Auto-tagging on** (account settings): "Tag the URL that people click through from my ad". Without it no code is added to the link and nothing can be counted.
4. **Where the ads are shown:** the United States only, and the location option set to presence ("People in or regularly in your included locations"), not "presence or interest". This is the Counsel Agent's and Engineering's recommendation until the attorney says otherwise.
5. **A conversion action**: Goals, Conversions, New conversion action, Import, "Other data sources or CRMs", "Track conversions from clicks". **Name it exactly `Saved player`**: the file carries that name on every line and Google matches by it. Count: one. No value. Click-through window: 30 days (what the code and the Privacy page use).
6. **A schedule for the file**: Goals, Conversions, Uploads, Schedules, new. Source: HTTPS. Address: `https://sync.aweborn.org/api/ads/conversions.csv`. User name: `google-ads` (the server ignores it). Password: the contents of the file from step 1. Every day. Use "Preview" first: it says whether Google can read the file.
7. **Tell the Grants role** the rule "we don't aim these ads at children" (no keywords or ad text aimed at children), or take that clause out of the Privacy page's "Age" paragraph.

Then, to see it work: tap one of the ads on a browser with no saved player, save a player, and run step 2 again; a line appears within a minute. Google's side shows it after its next run. Google's page says a click's conversion can fail if it is uploaded within a few hours of the click; the line stays in the file, so the next day's run picks it up.

## For Alex to decide, with the pull request

1. **The ads are shown in the United States only**, presence only (step 4). His setting.
2. **"We don't aim those ads at children"** in the Privacy page: keep it as a rule for the Grants role, or drop the clause.
3. **The sentence added to RESEARCH.md data principle 3.** The principle is a recorded decision; the sentence adds to it and is dated.
4. **Global Privacy Control** is honoured (Engineering added it; the Counsel Agent recommends keeping it).
5. **European time zones** drop the code (the Counsel Agent's suggestion; built).
6. ~~The line for someone arriving from an ad~~ **Decided 2026-12-28: yes, in the Save panel** (below).

## The notice in the game (decided and built, 2026-12-28; removed 2026-12-29)

> **Removed 2026-12-29 (Alex, play-testing on his phone):** "I've never seen a website, even when I've clicked Google sponsored ads, I've never seen a fucking pop-up like this. This is so unnecessary. Like rip that out and put it in just the privacy page." The card, its code, styles and rig check are deleted. Its two lines now sit under "Changes" on the Privacy page, and the promises of an in-game notice are gone from Privacy ("Changes", "Before we record more"), the Terms and RESEARCH.md rule 1; they now say significant changes are listed on the Privacy page. During the tutorial village the card hid behind every tutorial card and teacher sheet and came back each time one closed, until OK was pressed. This reverses his 2026-12-28 decision on the Counsel Agent's card (AWE-99); the Counsel Agent has not reviewed the new wording. What follows is the record of what was built.

**Decided (Alex, 2026-12-28, on the Counsel Agent's card, task AWE-99):** players are told about the 2026-12-22 change (findings may be offered for a fee) with "one line in the ad click code notice", not in a notice of its own. So a notice for people who were here before exists, ships with this change and carries both.

**Built (since deleted):** `src/lib/privacyNotice.ts` and `src/components/PrivacyNotice.tsx`.

- **What it says.** "Our Privacy page changed", then two lines: "Aweborn now advertises on Google, never inside Aweborn. When an ad leads someone to save a player, we tell Google it worked." and, in the Counsel Agent's words as Alex accepted them, "We may share what we learn across many players, sometimes for a fee. Your information is never sold." A link to the Privacy page and an OK button.
- **Who sees it, once.** A browser that has opened Aweborn before. A browser on its very first visit (its storage for this site was empty when the page started) arrived under the page as it now is: it is marked as up to date and never shown the notice. The mark is one entry in the browser's own storage holding the notice's date; nothing is sent when the notice is shown or closed. The Privacy page's "On your device" line names it.
- **It does not wait for sign-in** (changed 2026-12-28, the same day it was built). The first version asked whether the browser already had a player. The game gives sign-in five seconds and then goes on as a guest; on the slow check machine that happened on first loads, and a brand-new visitor was then shown the notice on their next load. Empty storage is known at once and is not wrong in that case. It also means someone who was here before and has since signed out is still told.
- **Per browser, not per player.** A saved player sees it on each device they already used, and not on a browser they sign in on for the first time. Telling each account once would need a record on the server of who has seen it; not built.
- **Where.** A card under the top of the HUD, clear of the radar, the target chip, the stick, the buttons and the dock at all four sizes. It waits while the controls guide is on screen and stands aside for a teleport notice. On a 360 × 740 phone it can sit over the player's own star until it is closed.
- **It loads with the late part of the interface**, after the scene, so it adds nothing to the first load.
- **For the next significant change:** put its lines in `PRIVACY_NOTICE_LINES` and move `PRIVACY_NOTICE_DATE`.

### The line in the Save panel (Alex, 2026-12-28: "yes")

For a visitor whose click code our server holds, the Save panel's "New player" tab says, above the ways to save: "You came from one of our ads on Google. If you save a player, we tell Google the ad worked.", with a link "What we send" to the Privacy section.

- **The server decides whether to show it** (`GET /api/ads/click` answers `{ pending }` for the session's own player), so it is shown exactly when saving would be reported: also on a later visit, and not when the code was dropped (Global Privacy Control, a European time zone) or the 30 days have passed.
- It is not on the "Returning" tab: signing in to a player you already had is not counted.
- Nothing is shown over the first minute of flying.

Not checked: the card in the game's real fonts. The rig has no network, so it draws a wider stand-in font; there the card takes 25% of a 390 × 844 screen and 29% of 360 × 740 and of 844 × 390. With the real font it should be smaller. A real phone is the judge.

## What was checked, and how

- `server/sync-service/src/ad-clicks.test.ts` (10 tests): what is kept and refused, one code per player, nothing reported before saving, the file's exact text and that it holds no ID, name or email, signing in to an existing player, the 30 and 90 days, deleting a player, a flood, the insights copy.
- `erase-player.test.ts`: the new table is in the list of every table with a decision, and a deleted player's code goes while another player's stays.
- `scripts/verify/rig/check-ad-click.mjs` (39 checks, real server, real page, headless Chrome): the whole path with the real e-mail sign-in; no request to Google among about 280; the code in no cookie, storage or other request; the password; Global Privacy Control both ways; a European time zone; a saved player's tap; the session record; the line in the Save panel and the Privacy page's new section, each at 390 × 844, 360 × 740, 844 × 390 and 1440 × 900.
- `scripts/verify/rig/check-privacy-notice.mjs` (deleted with the notice, 2026-12-29; 33 checks, real server, real page): a first visit shows no notice and is not shown it later; a returning player is shown it once; the words; at 390 × 844, 360 × 740, 844 × 390 and 1440 × 900 the card is whole, at least 14 px, its button and link at least 44 px, and over none of the HUD or the controls; it waits for the controls guide; OK closes it for good and sends nothing.
- Typecheck, lint, build, and every test of the sync service and `shared/`.

## What it means for the rest of the page

- **Cookies and consent.** No cookie or device storage is added, so nothing changes for US visitors. For the EU and the UK it is not that simple: the EDPB's Guidelines 2/2023 (version 2.0, adopted 2024-10-07, section 3.1) treat an identifier in a link as within the cookie rule of the ePrivacy Directive, and the code is personal data that goes to Google for advertising. **Engineering's recommendation: the ads are shown in the United States only until the Counsel Agent or the attorney says otherwise.** That is a setting in the Google Ads account, so it is Alex's. Whether codes from the EEA, the UK or Switzerland should also be dropped was asked of the Counsel Agent: yes, in the browser, by time zone (built; the claim made here earlier that the server has a place lookup was wrong, see the correction above).
- **Age.** Aweborn asks nobody's age, so the count applies to whoever taps an ad, a child included. The FTC's COPPA FAQ (B.5, read 2026-12-27) says the Rule does not in general apply to non-profits, and (C.5) that a persistent identifier is personal information. The page says in "Age" that the count is not research, holds no play and applies to anyone, and "We don't aim those ads at children" (the Counsel Agent's wording; "written for adults" could not be checked). That is a promise about ads nobody has written yet: the Grants role and Alex have to keep it, or the clause goes.
- **Research.** Nothing research holds is sent. RESEARCH.md data principle 3 says "no ad use, ever"; the branch adds a sentence there saying what is sent and that it is separate from research. That principle is a recorded decision, so the sentence is Alex's to accept.
- **"We'll let you know in the game."** Privacy's "Changes" section promises an in-game notice for a significant change. This is the first time anything goes to an advertising service. The Counsel Agent's reading: yes. The notice is proposed, not built: see "For Alex to decide", point 6.

## Where Engineering changed the Grants role's draft, and why

- Dropped "nothing you do here is used to choose ads for you or anyone else". It would not be true: Google uses conversion counts to decide where and to whom the ad is shown, and saving a player is something done here. The page now says that plainly.
- "No third-party trackers" became "no other company's tracking code runs on our pages". No Google code runs, but the code in the link is Google's identifier for a person's tap, and a bare "no trackers" beside it reads as more than is true.
- Added that Google can connect the code to the person and Aweborn cannot; that Google handles it under its own policy; the Google line in "Who else handles it"; the retention line; the deletion line; the session-record category.

## The Counsel Agent's reading (AWE-95, 2026-12-27), applied

Not a licensed attorney's opinion; the Counsel Agent says so itself. Applied on the branch: "advertising or analytics code" in place of "tracking code" (Stripe's payment script runs on the page near Origin); "never sent to an advertising service" in place of "never used for advertising"; "We chose the way that gives Google the least"; "can go back"; the line about backups; "nothing else about you"; the bullet "What we count ourselves"; the saved-player sentence; the Age sentence; the dated opening of the RESEARCH.md sentence. It says it added its questions for the attorney to the attorney's list as Q15 (that list is private; Engineering did not look). One thing it asks of the chief of staff: Alex's two decisions of 2026-12-27 are not yet in the private decisions log.

## Not checked

- **Whether Google accepts this file, and whether an imported conversion satisfies the Ad Grants rule at all.** No account exists to try it in. The file follows the template on Google's help page; step 6's "Preview" is the first real test.
- The steps in Google Ads were written from help pages, not clicked through.
- Whether request logging is switched on for the site's files in the live AWS account (the first request for the page carries the code in its address, as any ad link does). The templates in `infra/` switch none on; the account itself was not looked at.
- The game's first minute on a phone after this change: the page gains one small request and no interface, and the browser check loads the game six times and gets a player each time, but frame rate and load time were not measured, and this server would be a poor judge of them.
- Google's Ad Grants policy text itself (the help page did not load for Engineering; the Grants role read it on 2026-12-27).
- Whether Google requires a consent signal with conversions uploaded for people in the EEA or the UK.
- The EDPB guideline: Engineering read summaries; the Counsel Agent read paragraphs 49 to 51 in an HTML copy, not the EDPB's PDF.
- State privacy laws in the US that cover non-profits: the Counsel Agent read Delaware's statute and took the other five states' thresholds from law-firm trackers. Engineering looked none up.
- Other wording: the whole repository was searched for "no ads", "ad-free" and "no third-party track" (2026-12-27); the only places are the ones this branch changes. Sentences that promise the same thing in other words would not have been found.

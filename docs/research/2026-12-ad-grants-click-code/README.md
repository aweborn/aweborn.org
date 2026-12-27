# Google Ad Grants: counting conversions by the click code, and what Privacy says

**Status (2026-12-27): wording drafted, not reviewed, nothing built.** Tasks AWE-93 (this note and the wording) and AWE-94 (the code). The Privacy text on this branch describes code that does not exist yet, so **this branch must not merge until AWE-94's code is on it** and the Counsel Agent has read the wording. Alex merges it; tracking is off until then.

## Decided (Alex, 2026-12-27)

- Aweborn will use Google Ad Grants. Aweborn itself shows no ads and that promise stays; ads elsewhere that link into Aweborn are a different thing.
- How conversions are counted: **the click code only, no Google code on aweborn.org** (his answer on the Grants role's card, way A of three). The thing counted: a visitor who came from an ad saves a player.
- Known risk, told to Alex by the Grants role: no Google page read says an imported conversion satisfies the Ad Grants rule. If Google refuses it, the fallback he was shown is Google's tag loaded only for visitors from an ad. Not built.

## The setup the wording describes (proposed by Engineering; AWE-94 builds exactly this or the wording changes)

1. **Capture.** On arrival our own code reads Google's click identifier from the address (`gclid`; also `wbraid` and `gbraid`, which Google uses in its place for some taps on iPhones), posts it to the sync service and removes it from the address bar. No cookie, no local storage, no Google script.
2. **Keep.** One table of its own: the code, the arrival time, the player ID. Not in the session record ("How a session went"), which only gains the category "arrived by an ad on Google"; so the insights copy and the agents never see the code.
3. **Report.** When that player is saved within 30 days of the tap: one line, the code and the time of saving (plus the fixed name of the conversion, which says nothing about the person). Delivery is a file Google Ads fetches on a schedule; which store is AWE-94's choice.
4. **Delete.** 90 days after the tap (Google's scheduled import re-reads 90 days on every run); after 30 days if no player was saved; at once when the player is deleted.
5. **Global Privacy Control.** A browser that sends `Sec-GPC: 1` has its code dropped on arrival. Proposed, not asked for: Alex can take it out, and the Privacy line with it.
6. **Never:** Google's tag, Analytics, a Google cookie, "enhanced conversions" (sends a hashed email address).

## What it means for the rest of the page

- **Cookies and consent.** No cookie or device storage is added, so nothing changes for US visitors. For the EU and the UK it is not that simple: the EDPB's Guidelines 2/2023 (version 2.0, adopted 2024-10-07, section 3.1) treat an identifier in a link as within the cookie rule of the ePrivacy Directive, and the code is personal data that goes to Google for advertising. **Engineering's recommendation: the ads are shown in the United States only until the Counsel Agent or the attorney says otherwise.** That is a setting in the Google Ads account, so it is Alex's. Whether the server should also drop codes that arrive from the EEA, the UK or Switzerland (it can, with the place lookup already on the server) is a question for the Counsel Agent.
- **Age.** Aweborn asks nobody's age, so the count applies to whoever taps an ad, a child included. The FTC's COPPA FAQ (B.5, read 2026-12-27) says the Rule does not in general apply to non-profits, and (C.5) that a persistent identifier is personal information. The draft says in "Age" that the count is not research, holds no play and applies to anyone, and that the ads are written for adults. That last part is a promise about ads nobody has written yet: the Grants role and Alex have to keep it.
- **Research.** Nothing research holds is sent. RESEARCH.md data principle 3 says "no ad use, ever"; the branch adds a sentence there saying what is sent and that it is separate from research. That principle is a recorded decision, so the sentence is Alex's to accept.
- **"We'll let you know in the game."** Privacy's "Changes" section promises an in-game notice for a significant change. This is the first time anything goes to an advertising service. Whether that is "significant" is asked of the Counsel Agent; if yes, the notice is part of AWE-94.

## Where Engineering changed the Grants role's draft, and why

- Dropped "nothing you do here is used to choose ads for you or anyone else". It would not be true: Google uses conversion counts to decide where and to whom the ad is shown, and saving a player is something done here. The page now says that plainly.
- "No third-party trackers" became "no other company's tracking code runs on our pages". No Google code runs, but the code in the link is Google's identifier for a person's tap, and a bare "no trackers" beside it reads as more than is true.
- Added that Google can connect the code to the person and Aweborn cannot; that Google handles it under its own policy; the Google line in "Who else handles it"; the retention line; the deletion line; the session-record category.

## Not checked

- Google's Ad Grants policy text itself (the help page did not load for Engineering; the Grants role read it on 2026-12-27).
- Whether Google requires a consent signal with conversions uploaded for people in the EEA or the UK.
- The EDPB guideline's paragraphs were read through summaries, not the PDF.
- State privacy laws in the US that cover non-profits (Colorado and others): Engineering believes Aweborn is far under their size thresholds; not looked up.
- Other documents in `docs/` that may say "no ads": only `public/`, `RESEARCH.md` and the top-level files were searched.

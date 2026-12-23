# Minors and the age check: settled before adult content is switched on (2026-12-23)

Alex, 2026-12-23, on the two items flagged before enabling adult models (minimum age; the age check by location): *"agreed - we want those items settled before the enablement, please settle them."* Claude first settled the minimum age at 18; Alex overturned that the same day: *"no, minimum age is not 18, that won't be possible to enforce… these are playing cards, people will have access to them… This game is for everyone and there is 18+ content."* What follows is the settlement as Alex approved it. **Nothing here is legal advice; items marked [Lawyer] still need the lawyer pass.**

Builds on [the Nov 2026 report](../2026-11-adult-models/reports/Adult%20capable%20models%20for%20Aweborn.md#age-checks-the-law-reaches-further-than-the-uk-and-the-one-third-states); read that first for the country detail and vendors.

## Settled

1. **Aweborn is for everyone. There is no minimum age and no age entry.** Terms, Privacy and RESEARCH.md say so since 2026-12-23. The model is a trading card game: Magic's packaging recommends 13+ and nobody checks; its digital game is rated Teen; children can hold accounts.
2. **The 18+ door carries the weight.** It stays a toggle (Alex, 2026-11-24): turning it on is the player's statement that they are 18 or older. Everything made for adults lives behind it, in veiled 18+ worlds.
3. **The age check by location:** adult content (the rater's 18+ tier, adult models, 18+ minds) is served only when `adultAccess()` in [`shared/age-check-places.ts`](../../../shared/age-check-places.ts) says yes: the door is on **and** the player is in a known place that is not on the list, **or** has passed a check. A place that can't be worked out counts as listed (fail closed). The door itself is unchanged: it still decides who may enter, make and see into an 18+ world.
4. **Until a vendor is wired in, listed places get no adult content** (the geoblock the Nov report named as the alternative). Players there can still enter 18+ worlds and see everything rated for everyone.
5. **Research uses only players behind the door.** Match traces already work this way (RESEARCH.md, Matches rule 3). From 2026-12-23 the same rule covers chat and AI-creation history: everyone's is kept, because a world's story and the safety checks need it, but only door players' is studied. Nothing reads chat or creation history for research yet; whatever does must filter by the door. This keeps children's play out of research without asking anyone's age.
6. **Where the player is** comes from the server looking up the connection's IP address in a database file kept on the server, at each entry to an 18+ world and each adult request. No third party sees the address and nothing about the place is stored beyond the yes or no. (DB-IP's City Lite file is free under CC BY 4.0 and names US states; measure its memory on the 4 GB box before choosing it over routing the check through CloudFront's viewer headers.) IP location is wrong for some players and a VPN defeats it; that is the industry's standard.
7. **What we keep from a check:** passed, the date, the method. Never the selfie, the ID or a birthdate.
8. **Vendor:** not chosen; no public prices. Ask k-ID and Yoti for nonprofit quotes (facial estimation, on-device or deleted at once). Budget $0.10 to $1.50 a check. k-ID also runs the parental-consent step for Wizards of the Coast's child accounts.

## For the lawyer (does not block the 18+ build)

- **Under 13.** US law (COPPA) asks for a parent's verifiable consent once a service knows a player is under 13, or is directed at children. Aweborn asks no ages, so it rarely knows; Privacy says we don't knowingly collect from under-13s without a parent's permission and delete on request. Whether cards handed out at all-ages events make the service "directed to children", and whether a parental-consent step like Magic's is needed, is a **[Lawyer]** question.
- **Under 18 and the Terms.** The Terms ask under-18s to have a parent or guardian agree for them. **[Lawyer]**
- **Minds in everyone worlds** already disclose they're AI and have no romance; check break reminders and the crisis protocol against California SB 243 and New York for players known to be minors. **[Lawyer]**

## The list (2026-12-23)

Kept as code in `shared/age-check-places.ts`. It is where Aweborn is careful, not a statement of what each law requires. **Re-check before every change to what 18+ worlds can hold, and each quarter.**

- **Countries:** UK, Australia, France, Italy, Brazil; Germany out of caution (unverified).
- **US states (27 adult-site laws, list checked 2026-11-23):** AL, AZ, AR, FL, GA, ID, IN, IA, KS, KY, LA, MS, MO, MT, NE, NC, ND, OH, OK, SC, SD, TN, TX, UT, VA, WV, WY. Most apply at about one third adult content, which Aweborn is far below; they are listed anyway because several reportedly have no threshold (TN, IN, SD, MO), Utah counts animated content, and how to count a world's share is a **[Lawyer]** question. Loosening this list is the lawyer's call.
- **New York:** added for minds. Trackers report S.9051B signed 2026-10-28, requiring age verification before romantic or sexual AI companion features. **[Unverified against the statute]**

DC, Maryland and California are not on the list today.

## What changed since the Nov report

- New York's companion law (above). Georgia SB 540 (no sexually explicit exchanges or simulated romance with minors; age assurance before sexually explicit modes) and California SB 1119 are reported signed with core duties from July 1, 2027. **[Unverified against the statutes]**
- Missouri's law is now a statute (in force 2026-08-28) and Iowa's took effect 2026-07-01; both were already counted.
- The federal GUARD Act (age verification for AI companions; no sexually explicit chatbots for minors) passed the Senate Judiciary Committee 22-0 in April 2026 and is not law.
- The amended COPPA Rule's compliance date passed on 2026-04-22; the FTC has said it is an enforcement priority.
- Research with under-18s needs parental permission and the child's assent under the federal rules for funded research (45 CFR 46 Subpart D). Aweborn isn't federally funded, but funders and review boards use the same standard, which is why research uses only players behind the door.

## Sources

- [State list, checked 2026-11-23](https://stateofsurveillance.org/guides/basic/age-verification-laws-by-state/); [ageonce state table](https://www.ageonce.com/blog/us-state-age-verification-laws-2026)
- [COPPA final rule, Federal Register](https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule); [Davis Polk on enforcement](https://www.davispolk.com/index%2Ephp/insights/client-update/ftc-prioritizes-coppa-enforcement-new-compliance-obligations-take-effect)
- [GUARD Act markup, Roll Call](https://rollcall.com/2026/04/30/ban-on-kids-companion-chatbots-advanced-by-senate-committee/); [ABA summary](https://www.americanbar.org/groups/antitrust_law/resources/newsletters/regulating-ai-chatbots/)
- Companion-law trackers (low confidence, used only for the items marked unverified): [crushella](https://crushella.com/blog/ai-companion-laws), [recordinglaw](https://www.recordinglaw.com/us-laws/ai-laws/ai-companion-chatbot-laws/)
- [Wizards parental consent via k-ID](https://mtgarena-support.wizards.com/hc/en-us/articles/360045180532-Parental-Consent-for-Creating-Wizards-Accounts); [ESRB on MTG Arena](https://www.esrb.org/blog/a-parents-guide-to-magic-the-gathering-arena/)
- [HHS, research with children](https://www.hhs.gov/ohrp/regulations-and-policy/guidance/faq/children-research/index.html)

## Not done

- The IP lookup, the check itself and the vendor: step 5 of the 18+ order in Phase 07. `adultAccess()` exists so steps 1 to 4 are built against it from the start.
- Nothing calls `adultAccess()` yet, because nothing adult can be made yet.
- The chat and creation-history research filter is a rule on paper: no research copy of either exists to filter yet.

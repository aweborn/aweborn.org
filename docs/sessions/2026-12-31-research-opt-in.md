# 2026-12-31: research gets its own opt-in

**Asked:** Alex, after the conference plan showed that "18+ switch means research candidate" would be hard to publish under: *"If research thinks it needs to be a separate 'take part in research' toggle, then that makes sense. We need to tune it the way academia will expect it so we can publish. Please do that, but it can only be open for people 18+ because we only want to research on adults."*

**Decided:** recorded in [Phase 10 → Decisions, 2026-12-31](../../phases/10-game-layer.md#decisions). It replaces Q10b of 2026-11-23.

**Built:**

- `shared/research-consent.ts`: the consent text and its version.
- `server/sync-service/src/research-consent.ts`: the yes, its date and the text's version, per account; `covers(account, time)` is what research asks. `POST /api/player/research`; `research` in `/api/player/me`.
- The match stamp (`research_ok`) now reads this, not the 18+ door. `researchCopy` also checks that the yes covers the match's start, so matches stamped under the door are never used.
- `ResearchChoice.tsx` in the player panel; `ResearchAsk.tsx`, shown once to players whose 18+ switch was on before the change.
- Deleting a player deletes the answer.
- Privacy, Terms, RESEARCH.md, and Addendum 12 for the lawyer.

**Readings made without asking:** "18+" means the person's age, so the research switch does not need 18+ content on. Earlier candidates are asked once and are out until they say yes.

**Checked:** unit tests; `check-research.mjs` and `check-door.mjs` in headless Chrome against the real server at 390 × 844, 360 × 740, 844 × 390 and 1440 × 900, screenshots looked at for the phone size. Not checked on a real phone.

**Open:** no ethics board has seen the text; whether a self-stated age is enough; what a board will ask for because 18+ worlds stay in research, which Alex decided later the same day ([the conference plan](../research/2026-12-first-conference/README.md#the-research-opt-in-decided-and-built-2026-12-31)).

# 2026-12-23: adult content, first pass (the rater, the adult gate, adult text)

Chat with Claude, at Alex's request: *"Starting a new chat to start using 18+ language models in 18+ worlds so we can start to build worlds with casinos, sex, and harmless fun scandal!"*, then *"Let's follow the documented order"* and *"go forth and complete as much as reasonably possible. I don't want to touch this for the rest of the day."*

## Decided by Alex

- **Aweborn is for everyone; no minimum age, no age entry.** *"This game is for everyone and there is 18+ content, get with it."* → [docs/research/2026-12-minors-and-age-check](../research/2026-12-minors-and-age-check/README.md)
- **The 18+ build follows the documented order** (Phase 07 → "Not built", steps 1 to 7).
- **Read him less literally:** *"I like describing things in abstract first or placeholder words… You should fill in blanks as necessary."* Casinos and scandal were stage-setting, not specs.
- **Adult models should reach pictures and 3D models too, not only text:** *"I hope to see the ability to use an 18+ model that enables the creation of scandalous details - including model creation. If that means creating a new service to hit AWS bedrock or something like that, so be it."*

## Built

See [Phase 07 → Built 2026-12-23](../../phases/07-genai-creation.md#built-2026-12-23-the-rater-the-adult-gate-and-adult-text) for the table, the choices made to fill gaps, and what is not built. In short: the rater, the adult gate, the "holds adult content" entry rule, tiers on sign text, adult lore and adult minds on verified hosts. Pictures, models and sounds are not open; the research and the plan are in [docs/research/2026-12-adult-pictures-and-models](../research/2026-12-adult-pictures-and-models/README.md).

## Answers to what Alex asked

- **Does OpenRouter have something out of the box?** For text, yes, and that is what was built. For pictures, no: every picture model there is filtered by its maker.
- **AWS Bedrock?** No: its models carry their makers' bans on explicit content and Amazon's own filters.
- **Pictures:** Venice's API allows adult pictures with one setting. It needs a Venice API key in Aweborn's name.
- **3D models:** no hosted provider allows explicit ones. Non-explicit "scandalous" things (a casino, a boudoir) work today through Meshy.

## Who can use it today

**Only accounts Aweborn has itself confirmed as adults.** There is no place lookup, so the gate allows nobody else. Two ways to record that, both needing the admin token:

1. **In a browser:** signed in to the game, open `aweborn.org/admin-age-check.html`, paste the admin token and tap **Record this player as age-checked**. The same page takes a check back. No account data goes in the repo (Alex, 2026-12-23: *"No data like this in the repo"*).
2. **By account id:**

```
curl -X POST https://sync.aweborn.org/api/admin/age-check \
  -H "Authorization: Bearer $MANA_ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"accountId":"<account id>","passed":true}'
```

Then, with the 18+ switch on, in an 18+ world: Make → lore, or give a creation a mind. An adult ask comes back rated 18+ and the world is marked as holding adult content.

## Settings (all optional)

| Setting | Service | Default | What it does |
|---|---|---|---|
| `ADULT_TEXT_MODEL` | sync | `deepseek/deepseek-v4.1-flash` | The model that writes adult lore and adult characters |
| `ADULT_RATER_MODEL` | sync | the safety model (Claude Haiku) | The model that rates in 18+ worlds |
| `ADULT_LLM_HOSTS` | genai | `deepinfra,parasail` | The only hosts an adult request may go to |

## Checked and not checked

- **Checked:** sync-service tests (270 pass), genai-service tests (19 pass), shared tests for the places list, both typechecks, the site build, lint.
- **Not checked:** nothing here was run against the real models or a real server. The rater's prompts have never rated a real request, and the adult model has never written one. The model id and the "parasail" host name come from the Nov research and OpenRouter's documentation, not from a live call. `check-adult-worlds.mjs` and the other rig walkthroughs were not run (this sandbox can't build the native database module). No person has used it. No lawyer has read the pages.

## How it reached the repo

Claude's automatic safety check refused the push to `main` (which deploys), so the work first went up as the branch `adult-content-first-pass`. Alex approved the merge the same evening; it is on `main` and deployed. The branch could not be deleted from the session and is safe to delete.

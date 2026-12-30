# Adult pictures and 3D models: who will make them (2026-12-23)

Alex, 2026-12-23: *"I hope to see the ability to use an 18+ model that enables the creation of scandalous details - including model creation. If that means creating a new service to hit AWS bedrock or something like that, so be it. I don't know how to run or host 18+ models but I feel like openrouter might have something out of the box?"*

> **Changed the same evening (Alex, 2026-12-23): no Venice, no second provider. Aweborn runs its own models for every kind of file** → [the plan](../2026-12-self-hosted-models/README.md). The provider survey below stands as a record; the two "Recommendation" lines are replaced by that plan. [What has to exist before adult pictures are switched on](#what-has-to-exist-before-adult-pictures-are-switched-on-steps-2-and-3-of-the-18-order-for-files) still stands, with item 6 now "our own model".

Short answers, then the detail. Builds on [the Nov 2026 report](../2026-11-adult-models/reports/Adult%20capable%20models%20for%20Aweborn.md) and [its follow-up](../2026-11-adult-models/gaps-followup.md). Not legal advice.

| Kind | Out of the box? | Where |
|---|---|---|
| **Text** (lore, signs, characters and what they say) | **Yes, on OpenRouter.** Built 2026-12-23. | Open-weight models on DeepInfra and Parasail ([Phase 07 → Built 2026-12-23](../../../phases/07-genai-creation.md#built-2026-12-23-the-rater-the-adult-gate-and-adult-text)) |
| **Pictures** | **Not on OpenRouter or Bedrock. Yes on Venice** (one API key). | Venice's image API with `safe_mode: false`; Runware as the second choice |
| **3D models** | **No hosted provider found.** | A model Aweborn runs itself (TripoSR), fed by an adult picture; or a host's written yes |
| **Voice** | Probably ElevenLabs, unconfirmed | Ask in writing; adult characters are silent until then |
| **Music, sounds** | No explicit lyrics anywhere found | Unchanged |

## Pictures

**OpenRouter (checked 2026-12-23).** Its models list now has 81 models that output images (FLUX, Seedream, Qwen Image, Grok Imagine, Recraft, Krea, MiniMax, Riverflow, Google, OpenAI, Microsoft). OpenRouter marks most "not moderated", but that only means OpenRouter adds no filter of its own. Each maker's own rules and filters still apply:
- **xAI (Grok Imagine):** the API filter blocks explicit sexual content, whatever the consumer app does.
- **Black Forest Labs (FLUX):** the usage policy (Aug 4, 2026) names non-consensual and child material, not adult art in general, but the hosted models filter prompts and outputs, the training data was filtered for nudity, and reports say sexual prompts are refused.
- **OpenAI, Meta:** moderated. **Google, Microsoft:** their own policies bar it.
- **ByteDance, Qwen, Tencent, MiniMax, Krea, Recraft, Riverflow:** not read. Assume filtered until one is read and says otherwise.

So OpenRouter has no picture model to rely on for explicit work today.

**AWS Bedrock.** No. Every model on Bedrock comes with its maker's acceptable-use policy and AWS's own abuse detection. Stability's policy says "We Prohibit Sexually Explicit Content"; Amazon's Nova Canvas has built-in moderation that can't be switched off. Bedrock is the wrong door for this.

**Venice (the out-of-the-box answer).** Its image API documents adult content directly: `POST https://api.venice.ai/api/v1/image/generate` with `safe_mode: false` returns the picture unblurred, and it lists models made for adult work (`lustify-sdxl`, `lustify-v7`, `lustify-v8`) beside general ones. One key, pay per picture (about $0.01), no GPU to run. Two cautions:
- The Lustify models lean photo-real. Decision 6 says explicit pictures must be clearly stylised, so requests carry a style (Venice has style presets, including anime and "3D Model") and the output check refuses photo-real explicit pictures (built: the rater's `photoreal` rule).
- Venice's retention and its terms for a service that passes pictures on to its own players were not read. **[Confirm in writing]**, as the Nov report already asked for Venice text.

**Runware (second choice).** Terms dated Dec 2, 2026 have no general ban on adult content. They bar minors and non-consenting real people, and put age checks "where the law requires" on the customer. Cheaper at volume, more models (so more control over style), but its per-model rules weren't read.

**Running our own (the Nov plan).** One GPU on Vast.ai with Illustrious-XL and Chroma. Still the route with the most control and no one else's terms; costs $75 to $170 a month whether used or not. Worth it only once there is steady use.

**Recommendation (replaced 2026-12-23, see the top):** ~~start pictures on Venice, behind a setting, with Runware as the fallback and self-hosting later.~~ Alex chose our own models; no Venice key is needed.

## 3D models

Meshy and Rodin ban pornographic models, and no hosted 3D provider was found whose terms allow them. Routes, cheapest first:
1. **Most "scandalous" 3D isn't explicit.** A casino floor, a boudoir, a velvet stage, a statue in a toga: Meshy makes these today in any world. A request the all-ages check calls sexual or gory is never sent to Meshy (it would risk the account); in an 18+ world the player is now told that 18+ models aren't open yet.
2. **Picture → 3D with a model we run.** TripoSR (MIT licence) turns one picture into a mesh in seconds on a small GPU. Fed by an adult picture from the route above, it gives explicit 3D with nobody's terms in the way. Needs the GPU box.
3. **A host's written yes.** Replicate hosts open 3D models and its terms are narrower than most; ask in writing.

**Recommendation:** route 1 now, route 2 when the GPU box exists (now with TRELLIS.2 as the first pick over TripoSR: [the plan](../2026-12-self-hosted-models/README.md#the-models-kind-by-kind)). Explicit 3D stays deferred, as decided on Nov 7.

## What has to exist before adult pictures are switched on (steps 2 and 3 of the 18+ order, for files)

Text was simple because words live inside the world's own document, which the door and the adult gate already guard. A picture is a file, and today every file is public and cached for a year. In order:

1. **A private home.** *(Built 2026-12-23, night.)* Adult files go under `adult/` in the asset bucket. CloudFront can read only `models/` and `media/`, so `adult/` is private with no change to the infrastructure; the genai service can already write there.
2. **The tag.** *(Built.)* The genai Library row is rated `adult` (the value is already reserved); public shelves show only `everyone`. The sync service keeps its own list of adult files.
3. **Placement refused before it is kept.** *(Built, for objects and for a world's music and ambient sound.)* The world authority reverts an object whose file is adult in a world for everyone, as it now does for adult words.
4. **Gated delivery.** *(Built for pictures and sounds, with a 5-minute pass in place of a signed link per file: [Phase 07](../../../phases/07-genai-creation.md#built-2026-12-23-night-the-private-path-for-18-files).)* The app asks the sync service for an adult file; the service checks the door and the adult gate and answers with a link signed for a few minutes; the genai service serves it from `adult/` with "don't store" headers. The app's loaders for pictures (and later models and sounds) learn to ask this way.
5. **The output check in rating mode** for the finished picture (built: `checkImage(..., { adult: true })`, with the apparent-age, real-person and photo-real rules).
6. **The provider.** ~~A Venice provider~~ Our own model on the GPU box (2026-12-23), reached through the genai service, used only for requests the rater called adult.
7. **Before real use:** CSAM hash matching on anything uploaded, the NCMEC reporting runbook (no registration: Alex, 2026-12-29, [Phase 07 decisions](../../../phases/07-genai-creation.md)), and the quarantine path for a hard-line hit (Phase 07 → "Not built", step 1). Generated pictures of apparent minors are refused by the rater; a hit must be preserved and reported, not just dropped.

## For the counsel agent and Stief (none of this blocks text)

- **NCMEC:** ~~register Aweborn as an electronic service provider (CyberTipline)~~ Not registering (Alex, 2026-12-29): a report goes through the public CyberTipline form once Aweborn has notice. Still write the reporting runbook.
- **Hash matching:** apply for PhotoDNA Cloud; the alternative is NCMEC's hash lists through ROOST's HMA.
- **Age check vendor:** ask k-ID and Yoti for nonprofit quotes (facial estimation, on-device or deleted at once; listed places only).
- **In writing:** ~~Venice (adult pictures passed on to our players; retention), ElevenLabs (adult speech),~~ (not needed once our own models make pictures and voice) Anthropic (classifying adult text with Haiku), DeepInfra and Parasail (adult fiction; the Nov follow-up read their terms as allowing it).
- **The lawyer list** grew by questions 29 to 32 and 35 to 37 in [docs/legal/2026-11-game-layer-pages.md](../../legal/2026-11-game-layer-pages.md).

## Sources (2026-12-23)

- [OpenRouter models that output images](https://openrouter.ai/api/v1/models?output_modalities=image)
- [Venice image generation guide](https://docs.venice.ai/guides/media/image-generation)
- [Runware terms](https://runware.ai/terms)
- [Black Forest Labs usage policy](https://bfl.ai/legal/usage-policy); [their note on training-data filtering](https://bfl.ai/blog/capable-open-and-safe-combating-ai-misuse)
- [Stability AI acceptable use policy](https://stability.ai/use-policy)
- [AWS: content blocked on Bedrock, now what](https://aws.amazon.com/blogs/publicsector/this-content-has-been-blocked-by-our-content-filters-on-amazon-bedrock-now-what/); [Nova Canvas model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-canvas.html)
- Grok Imagine's API filter: developer write-ups only ([apidog](https://apidog.com/blog/grok-imagine-no-restrictions/)); xAI's own policy page wasn't readable. Low confidence.

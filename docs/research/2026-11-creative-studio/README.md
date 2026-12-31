# The creative studio, imports, and publishing out of Aweborn

**Status:** an idea from Alex, 2026-11-24. Not grilled, not decided, not built. **Direction added 2026-12-30:** the operator's private generation page is to be ported into the game as part of this studio, as a one-panel NPC builder ([below](#the-npc-builder-the-private-page-ported-into-the-game-alex-2026-12-30)), and the wait while something is made becomes a mini game of gathering awe ([below](#the-mini-game-to-create-gather-awe-while-it-is-made-alex-2026-12-30)). Written into the repo 2026-12-22; until then it sat only in a chat and a Claude project note, which is why the 2026-12-10 notes say "no design in the repo yet".

Alex, 2026-11-24:

> *"I need to start a new chat for extending the AI creation. We will want a 'creative studio'. We will be able to finely edit music, sounds, voices, etc. We will be able to edit models. And we can import pictures, audio, etc to prompt instead of just text. We also want to be able to record audio input like the user singing something and it should enter as a prompt item to help guide music or sound creation. Imagine something like the hall of hums and it's a bunch of humming voices that start as you walk through the hall. For audio, I don't know a ton about audio editing, but I know there are layers, instruments, vocals, and other ways to modify like knobs for volume and reverb and other stuff. It needs to be tiered for level of skill of the player. But I want there to be ways for really good creators to enter the game and finely tune all aspects of the audio, models, skyboxes, images, etc."*
>
> *"We will need to research tools that pull this off such as adobe suite tools and other online variants."*
>
> *"The game needs to also be able to import models instead of just prompting to create. That gives offline players more freedom too."*
>
> *"It really will be a creation studio with ai prompting and stuff to accelerate the creators builds. With the creation studio, the world editing, and game engine, we will almost have a complete game."*
>
> *"Lastly, we need ways to 'publish' content from aweborn. Publishing will come as a few implementations. First, we'll want exporting. But then we want to be able to publish to the various social platforms like tiktok, instagram, twitter, reddit, etc."*

Everything below the next heading is the agent's suggestion for the grill. The tool names are from general knowledge; nothing was looked up, so the research Alex asked for is still to do.

## What Alex asked for, as a list

1. **Fine editing** of music, sounds, voices, models, skyboxes and images.
2. **Prompting with more than text:** imported pictures, audio and other files as prompt items.
3. **Recording as a prompt item:** the player sings or hums, and that guides the music or sound. Example: a "hall of hums", humming voices that start as you walk through the hall.
4. **Tiers by skill**, with a top tier where very good creators tune every aspect.
5. **Direct import of models** (not only prompting), which also gives offline players more freedom.
6. **Publishing:** exporting first, then posting to social platforms (TikTok, Instagram, Twitter/X, Reddit and others).
7. **Research** into tools that already do this (the Adobe suite and online equivalents).

## How it fits what exists

- **"Studio" already has a meaning here.** The M5 Studio in [ROUGH_DRAFT.md](../../../phases/ROUGH_DRAFT.md) (waiting on its `/grill-me`) is the planner as a harness for building a world: characters as blueprint entities, relational placement, planner tools. The music grill of 2026-11-03 already parked "layered music, prompted clips, real clips" under Studio ([Phase 07 → Universe & world music](../../../phases/07-genai-creation.md#universe--world-music-alex-2026-11-03-grill)). This idea is the other half: finishing one asset by hand. The grill should say whether they are one Studio or two things with different names.
- **Publishing overlaps "Social Publication"**, the future phase [Phase 10](../../../phases/10-game-layer.md) set aside for publishing replays. One export and publish path should serve replays and creations.
- **Phase 07 today generates and places.** It has no way to bring a file in, and editing is limited to placement, terrain and the planner's blueprint.

## Suggestions (the agent's, not decisions)

- **Two phase docs.** A studio phase next to Phase 07 (07 stays "generate"; the studio is "import, edit, refine"), and a publishing phase that is the Social Publication phase with creations added.
- **One asset pipeline.** Imported, generated and edited assets end as the same kind of thing, with the version and credit record that minds and games have. An edit makes a new version and never overwrites.
- **A build order, smallest first:**
  1. Import of models, images and audio.
  2. Files and recordings as prompt items.
  3. A simple audio tier: trim, volume, fade, reverb, layering.
  4. The advanced tiers.
  5. Export.
  6. Social publishing.
- **Where it sits against the playtests.** As of 2026-12-21 the first minute for non-gamers comes before new features ([PLAYTEST.md](../../../phases/PLAYTEST.md)). The research and the grill can run alongside; building should wait for that.

## The NPC builder: the private page, ported into the game (Alex, 2026-12-30)

**Status:** a direction from Alex, so build toward it. Not grilled and not scheduled; nothing is built in the game. The questions at the end of this section come before the first slice. **2026-12-30:** a first draft of the one panel (persona, a voice created from words, talking with the character, picture and 3D body) is on the operator's page, as a bench to learn from before the port: [server/gpu-worker/README.md → The operator's page](../../../server/gpu-worker/README.md#the-operators-page).

Alex, 2026-12-30, 11:20 AM Eastern:

> *"Y'know how I want to build the creative studio? I think our private page with the image and eventually 3d model and voice/animation revisions and refining will become part of the creative studio and it will allow people to create NPCs in a single panel and stuff"*

Asked whether to write it into this plan so Engineering builds toward it, 11:22 AM:

> *"Yes please, although, make sure they understand I'm talking about porting the feature over to the real game and it should match the existing style prefs etc."*

### What it means, as understood

- **"Our private page"** is the operator's page ([server/gpu-worker/README.md → The operator's page](../../../server/gpu-worker/README.md#the-operators-page), `server/genai-service/src/operator-server.ts`): Tailnet only, a prompt box, a model picker, **Tighten** (the prompt rewriter), a picture or an animated 3D model back, nothing stored.
- **It is a port into the real game, not a link to that page and not that page opened to players.** What the page does (prompt, tighten, make, look, try again) is rebuilt inside the game's client and goes through the game's own services. The operator's page stays what it is: Alex's bench for trying models.
- **It lands in the creative studio.** This is the studio's first concrete piece: making and refining one asset by hand, which is the half this note already describes.
- **One panel makes a whole NPC.** Look (a picture), body (a 3D model that always animates, per [Alex's rule of 2026-12-29](../../../server/gpu-worker/MODEL3D.md)), voice, movement, and the mind, made and revised in one place instead of across Make ▸ Create, the Life sheet and the mind panels. "And stuff": the same panel shape should later serve things that are not NPCs (a prop, a sound, a picture).
- **Revising and refining are the point.** Each part can be made again or adjusted without starting the NPC over. An edit makes a new version and never overwrites (the suggestion above, and how `mind_versions` already works).
- **It matches the existing style preferences.** Read here as both of these (the agent's reading; Alex said "style prefs etc."):
  1. **The game's own look and layout.** The panel is built from the game's panels and sheets (`MakeTabs`, `CreatePanel`, `LifePanel`, `MindPanels`) and follows [AGENTS.md → Design standard](../../../AGENTS.md): portrait phone first, a bottom sheet on a phone, a side panel on desktop, thumb-zone actions, the world still visible. The operator page's bare look does not come over.
  2. **The world's art direction.** What the panel makes carries the world's `style` (`artDirection`, palette, lighting in `shared/blueprint.ts`) into its prompts, as planned assets do today, so an NPC looks like it belongs in its world.

### What exists that this builds on

| Part of the NPC | In the game today | On the private page or the box |
|---|---|---|
| Look (picture) | Make ▸ Create pictures | Z-Image-Turbo and Chroma1-HD, with Tighten |
| Body (3D) | Meshy models; still / alive / animated tiers (`shared/life.ts`) | Our own animated models, built 2026-12-30, off ([MODEL3D.md](../../../server/gpu-worker/MODEL3D.md)) |
| Movement | Gaits and roaming; Meshy rig with idle / walk / talk / emote | An `idle` clip on every model |
| Voice | 21 premade ElevenLabs voices and the voice picker | Tested 2026-12-30; ElevenLabs stays ([adult voice](../2026-12-adult-voice/README.md)) |
| Mind | Persona from a description, versions kept (`minds.ts`, `MindPanels`) | not on the page |

Related notes this must not contradict: the open task "characters as blueprint entities (model + life + persona)" in [Phase 07 → Life & minds tasks](../../../phases/07-genai-creation.md#life--minds-tasks), and "objects get their own guided step on the Create side" in [Phase 07 → The planner becomes the terraformer](../../../phases/07-genai-creation.md#the-planner-becomes-the-terraformer-objects-get-their-own-flow-alex-2026-11-24-a-note-not-yet-grilled-or-built). The NPC panel is that guided step for characters.

### What the port must add that the private page does not have

The page is safe because only Alex reaches it and it keeps nothing. In the game none of that holds, so the port goes through what the game already enforces:

- **A saved player, and mana.** Guests do not generate (AGENTS.md); every request that costs money is counted (Phase 07 → Decided).
- **The world's tier.** Everyone worlds get the everyone checks. 18+ making happens only in 18+ worlds for accounts whose age Aweborn confirmed, with the frame, the judge and the hard lines ([Phase 07 → 18+ worlds](../../../phases/07-genai-creation.md#18-worlds-the-reddit-way-age-grill-alex-2026-11-07-no-code), `server/gpu-worker/src/adult.ts`). The page's 18+ Tighten does not come over as it is.
- **Storage and credit.** The page forgets in ten minutes; the game keeps creations, versions, credit and the research-id archive. Privacy and RESEARCH.md move in the same change as anything newly kept (the standing rule in [phases/README.md](../../../phases/README.md)).
- **A crowd.** One card serves one job at a time and sleeps when idle. The panel needs a queue, an honest wait, and limits per player (AGENTS.md → Build for viral growth).

### A build order, smallest first (the agent's suggestion)

1. **The panel, over what is already live.** One NPC panel in the game's style that walks description → body (today's model maker) → life tier and gait → voice → mind, with "make again" on each part. No new backend; it replaces hopping between three sheets.
2. **The look step.** A picture of the character first, with Tighten for everyone-tier prompts, refined until liked, then used as the brief for the body.
3. **Our own animated models** in the body step, once Alex switches them on for players.
4. **Voice refining:** audition lines in the panel; designed voices when a provider for them is chosen.
5. **Animation refining:** more clips than `idle`, picked and tuned in the panel.
6. **The same panel shape for things that are not NPCs.**

### Questions for the grill

1. Does the picture drive the body (picture to 3D), or is it only a portrait and a brief? The box's 3D recipe takes words today.
2. What is "refine" for each part: make again with changed words, pick among several, or direct edits (the fine editing in Alex's 2026-11-24 words)?
3. What does a retry cost in mana, and is there a cheap draft quality before the full one?
4. Where does it live: a new Make tab, or the Create tab rebuilt as the studio? Is this the "one Studio or two" answer (question 9 below)?
5. Does a finished NPC become a blueprint entity, so the planner and games (Phase 10's NPC players and hosts) can use it?
6. Which model serves players when both exist: Meshy, our own box, or the player's choice?
7. Does the 18+ panel differ from the everyone panel in anything but its checks?

## The mini game to create: gather awe while it is made (Alex, 2026-12-30)

**Status:** a direction from Alex, so build toward it. Not grilled, not scheduled, nothing built. It belongs with [the NPC builder](#the-npc-builder-the-private-page-ported-into-the-game-alex-2026-12-30): every "make" and "make again" in that panel has a wait, and this fills it.

Alex, 2026-12-30, 7:47 PM Eastern, on how long our own box takes to make a model:

> *"And we would need to host on h100s I guess to speed that up to a more reasonable time? Or maybe that \*is\* a reasonable time and we need to build something that makes it feel extremely powerful. Like, imagine waiting 5 minutes for a single iteration of the model, it would feel slow or something unless there was like a resource gathering thing during it like a mini game of sorts? Like collect the awe to fill the meter and then when the meter finishes the model completes?"*

Offered the awe meter written into this plan, 7:48 PM:

> *"Yeah! I really like this mini game to create idea to fill in the space"*

### What it means, as understood

- **The wait becomes play.** While a creation is being made, the player gathers awe in the world and a meter fills; when the meter is full the creation arrives. Waiting should feel like forging something powerful, not like a progress bar.
- **It works at any length.** It is wanted whether the wait is short or long, so it is not a patch to remove once the box is faster.
- **Speed is a separate lever, and still worth pulling.** The mini game does not replace making the box quicker (see the numbers below).

### How long the wait is (from [MODEL3D.md](../../../server/gpu-worker/MODEL3D.md), measured 2026-12-30)

| | Measured | If the models stayed loaded |
|---|---|---|
| A thing | 154 s | about 40 s (**an estimate, not built or measured**) |
| A rigged creature | 208 to 227 s | about 80 s (**an estimate, not built or measured**) |
| A box that was asleep | adds about 2.6 minutes of boot | |

Most of the measured time is loading, not making: each 3D job clears the card, so the picture model loads again every time. A faster card would not fix that; keeping the models loaded would, and that is not built: the picture model and the 3D model would have to share the card (MODEL3D.md), beside the judge, and whether they fit together in its 24 GB has not been measured. Models made through Meshy also have a wait and get the same treatment.

### What it must not contradict

- **Awe never mints spendable mana** ([Phase 05](../../../phases/05-mana-economy.md): awe is growth, experience and the Frontier; mana comes from giving). So the meter is not a way to pay for the creation: the mana hold is taken as today, and what is gathered is awe in the existing sense, or a meter of its own that is spent on nothing.
- **The meter is honest.** The job finishes when the box finishes it. The meter cannot make it faster, and a finished model must not be held back long because the player stopped playing. A player who gathers nothing still gets what they paid for.
- **Finished creations already give awe** (Phase 05 → awe events). The grill should say whether gathering during the wait is that same award made visible, or something new.
- **Portrait phone first, and the world stays visible** (AGENTS.md): the gathering happens in the world, not in a panel over it.
- **Research data.** If what a player does during the wait is recorded, Privacy and RESEARCH.md say so in the same change.

### Questions for the grill

1. What is gathered, and where: motes that appear around the player, something flown or walked to, or a rhythm with the thing taking shape in front of them?
2. How do the meter and the job stay in step when the wait is unknown in advance (a sleeping box, a queue)? Suggestion: the meter fills toward the box's own progress steps, and the last stretch waits on the job.
3. What happens when the job ends first, or fails? Suggestion: the creation arrives at once with a flourish; on failure the hold is released as today and the gathered awe stays.
4. Does gathering earn real awe (experience), and if so how is farming it by starting cheap jobs stopped?
5. Can other players nearby help fill the meter? It would make creating a shared act, which is what the research studies.
6. Does every kind of creation get it (pictures take seconds), or only waits over some length?
7. Can the player walk away and be told when it is done, as today?

## A guided first use for making a model and making an NPC (Alex, 2026-12-31)

**Status:** a direction from Alex for this plan. Nothing to build yet: it is built with the NPC builder and the mini game, not before them.

Alex, 2026-12-31, 12:23 PM Eastern, while answering a question about the tutorial village's guided first use of the making tools:

> *"I mean, we do technically need the guided first use anyway, right? I'd say just build it. Eventually the 'collect the awe' minigame might be represented as that is a difficult piece to understand the first time someone creates something. There needs to be a guided first use on creating models from scratch or NPCs for that matter."*

### What it means, as understood

- **Making a model from scratch gets a guided first use, and so does making an NPC.** The first time a player does either, the game leads them through it step by step. For the NPC that is the panel's own order: look, body, movement, voice, mind ([the NPC builder](#the-npc-builder-the-private-page-ported-into-the-game-alex-2026-12-30)).
- **The awe-gathering wait may be introduced there.** It is hard to understand the first time someone creates something (why there is a meter, what to gather, that the creation arrives when it fills), so the guided first use is where [the mini game to create](#the-mini-game-to-create-gather-awe-while-it-is-made-alex-2026-12-30) is explained. "Eventually" and "might": not a requirement of the first version.
- **"Just build it" was about the guided first use of the making tools that exist today**, which belongs to [Phase 11](../../../phases/11-tutorial-village.md) and is being built there. This section only records what the studio owes when its own pieces arrive.

### Questions for the grill

1. Are these two more tutorials on Phase 11's ladder (each unlocks what it teaches), or a guide inside the panel the first time it is opened?
2. Does the first guided creation cost the player mana, or is it covered so nobody is stopped at the first step?
3. Is the guide skippable, and can it be replayed?

## Research to do (nothing looked up yet)

| Area | Tools to study | What to learn |
|------|----------------|---------------|
| Audio | Adobe Audition and Podcast, BandLab, Soundtrap, GarageBand, Audacity, the editors inside Suno and Udio | How a beginner view and an expert view share one project; which few controls cover most needs; hum-to-music input |
| Models | Blender, Spline, Meshy's own editor; glTF/GLB as the import format | What can be edited in a browser on a phone; size and polygon limits |
| Images and skyboxes | Photoshop, Photopea, Canva, Blockade Labs | Layers and masks on a phone; image-as-prompt |
| In-game creation tiers | Roblox Studio, Fortnite Creative and UEFN, Dreams, Core | How they tier beginner and expert tools, and how they moderate uploads |
| Publishing | Each platform's posting API | What needs app review, and what can be done with a plain share sheet |

## Questions for the grill

1. **Imports skip the generator's content checks.** What checks an uploaded file? This meets the unbuilt 18+ list in [Phase 07](../../../phases/07-genai-creation.md) (output checks, CSAM hash matching, the 18+ tag on creations).
2. **Copyright.** Who may upload what; the takedown process; the licence wording in the Terms; what rights a player has in an exported AI-made asset under each provider's terms.
3. **Voice recordings.** Is the recording kept, or only what was made from it? Is it studied? Voice can be biometric data in some states. Privacy and RESEARCH.md must say before it ships (the standing rule in [phases/README.md](../../../phases/README.md)).
4. **Offline.** Which studio features work with no connection? Import and hand editing can; prompting can't.
5. **Tiers.** How many, and are they chosen by the player or earned (awe level)?
6. **Cost.** Do edits and imports cost mana? Storage limits per player?
7. **Formats and limits.** File types, size and polygon caps, and what a portrait phone can handle (AGENTS.md → design standard).
8. **What gets published.** A clip, a replay, a card picture, a link into the world? 18+ worlds are veiled: can anything from one be published? A replay shows other players (Phase 10 → Social Publication).
9. **One Studio or two?** See "How it fits what exists".

## Answered

- **The beta gate (Alex, 2026-12-22):** *"It just meant the game studio we have now."* The beta waits on the Game tab (Phase 10) only, not on this studio.

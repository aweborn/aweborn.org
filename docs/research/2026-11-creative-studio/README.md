# The creative studio, imports, and publishing out of Aweborn

**Status:** an idea from Alex, 2026-11-24. Not grilled, not decided, not built. Written into the repo 2026-12-22; until then it sat only in a chat and a Claude project note, which is why the 2026-12-10 notes say "no design in the repo yet".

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
10. **The beta gate.** Alex, 2026-12-10: no beta until he can build a world with a mini game. Is that the Game tab alone, or also this studio? (Open in [phases/README.md](../../../phases/README.md).)

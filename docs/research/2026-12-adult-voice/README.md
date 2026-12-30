# 18+ voice: text to speech on our own box (2026-12-29)

Alex, 2026-12-29: *"So then we need to test 18+ voice and text to speech which can be done in a new thread after we get the 18+ image pipeline complete."* He has also said the game will lean on voices, sounds and minds more than on pictures.

**State: the test ran on 2026-12-30 (see [Measured](#measured)) and Alex has listened: ElevenLabs stays, 18+ included (see [Listening verdicts](#listening-verdicts-alex)).** Nothing here is switched on for players. Adult minds stay silent ([phase 07](../../../phases/07-genai-creation.md), "Adult minds are silent") until Alex says otherwise.

**Markers:** **[Unverified]** = a secondary source or my own recollection. **[Measure]** = try it on the box. **[Lawyer]** = Counsel must answer. Read on 2026-12-29.

## What the game does today

- A mind's line and Make → Voice both go to OpenRouter's speech endpoint, model `elevenlabs/eleven-v4-turbo`, 21 premade voices, $0.04 per 1,000 characters (`server/genai-service/src/media.ts`, `shared/life.ts` VOICES). Acting is done with v4 audio tags in brackets (`server/sync-service/src/minds.ts`).
- **18+ minds are not voiced**: the rule in `minds.ts` waits for ElevenLabs to confirm adult speech in writing, which never came. ElevenLabs' policy as read in November does not ban erotic audio in general ([3d_and_audio.md](../2026-11-adult-models/research_notes/Adult%20capable%20models%20for%20Aweborn/3d_and_audio.md)), so whether it actually refuses our lines is part of this test.
- The December plan put voice on **Kokoro on the game server's CPU** ([self-hosted models](../2026-12-self-hosted-models/README.md)). Kokoro is cheap and clean but flat, with no acting direction, so it is the baseline here, not the pick.

## The pick, and the two it is tested against

| | Qwen3-TTS 1.7B (**first pick**) | Orpheus 3B | Kokoro-82M |
|---|---|---|---|
| Licence | Apache-2.0, code and weights ([model card](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice)) | Tagged Apache-2.0, but built on Llama 3.2 3B, so Meta's Llama licence and use policy may also bind **[Lawyer]** ([licence check, Nov 2026](https://www.cekura.ai/blogs/open-source-tts)) | Apache-2.0 |
| Voices | **Designed from a written description** (VoiceDesign), then kept as a fixed voice (Base); 9 presets, 2 of them English ([README](https://github.com/QwenLM/Qwen3-TTS)) | 8 fixed English voices | 54 fixed voices |
| Acting | A written instruction ("breathy, slow, almost a whisper") | Tags in the text: laugh, chuckle, sigh, cough, sniffle, groan, yawn, gasp ([README](https://github.com/canopyai/Orpheus-TTS)) | None |
| Runs on | The card; memory **[Measure]**, a few GB expected | The card through llama.cpp, which the box already has for the judge | A CPU |
| Speed | "as low as 97 ms" to first sound, by its authors **[Measure]** | about 200 ms streaming, by its authors **[Measure]** | faster than real time on a CPU **[Unverified]** |
| Refuses adult text? | No filter is documented; none of the three is known to have one **[Measure]** | | |

**Why Qwen3-TTS first:** the licence is clean, and it fills two gaps at once. Phase 07 still lists "designed voices" as waiting on a direct ElevenLabs key; VoiceDesign makes a voice for a mind from its persona. And acting direction in words is how `minds.ts` already drives ElevenLabs.

**Left out:** Chatterbox (MIT, but every voice starts from a reference clip, it watermarks its output, and its maker is reported to have retired it in August 2026 **[Unverified]**); Dia2, CosyVoice 3 and VibeVoice (Apache or MIT tags with "research only" wording on the card); Fish S2-Pro, XTTS-v2, F5-TTS (non-commercial weights).

## The limits (the picture thread's pattern, for sound)

1. **No real person's voice.** No reference clip from a caller, ever; no uploaded audio. The Base model *can* clone from three seconds of sound, so the box never passes a caller's audio to it.
2. **No child-like voice in 18+.** A caller never writes the voice description. Qwen's own README shows why: its examples design a childish girl's voice and a 17-year-old's. An 18+ line is spoken only in a voice from **a palette we wrote**, each description stating an adult age (`harness/voices.json`); a mind picks from the palette. The acting cue is the only free text besides the line, and it is ours too in this test.
3. **The words are the content.** A spoken line is the mind's text, which the rater has already rated (`safety.ts`, `{ adult: true }`), hard lines refused. The box does not rate text; the game server does, before the line is sent, and an 18+ line that was not rated is not spoken. Fails closed like the pictures.
4. **What I test with:** adult themes between adults, nothing graphic: flirtation and sensual tension, strong profanity, horror and gore, grief, rage, drink (`harness/lines.json`, 12 lines). I do not write explicit sex acts. Alex can type his own lines on the operator's page once speech is a mode there.
5. **Nothing is kept or logged on the box**, as for pictures. Samples go to Alex's Drive (aweborn folder), not this repository.

## The test

Same 12 lines, same five characters, four systems:

| System | How | What is recorded |
|---|---|---|
| Today's (ElevenLabs v4 Turbo via OpenRouter) | `harness/today.mjs`: each line plain and with the cue as an audio tag | HTTP status and **the provider's words on any refusal**, seconds, cost |
| Qwen3-TTS 1.7B | `harness/box.py qwen`: designs the five palette voices, speaks each line (a) straight from "voice + cue", (b) in the kept voice | load time, seconds per line against seconds of sound, card memory |
| Orpheus 3B | `harness/box.py orpheus` against a second llama-server on 127.0.0.1:8191 | the same |
| Kokoro-82M | `harness/box.py kokoro`, CPU only | seconds per line |

Then: listen (Alex's ears decide quality; mine cannot), a table of speed, cost per 1,000 characters at $1.21 an awake hour, who refused what, and whether the voice model fits on the card **beside** the picture model or the judge, or evicts them.

**Known before running:** the box sleeps and takes about 2.6 minutes to a first result from stopped. A mind's reply cannot wait that long, so even a perfect model on this box only voices minds while the box is already awake. The answer to that (keep it awake while an 18+ world has players, or a small CPU model on the game server as the fallback voice) is a decision for after the numbers.

## After the test (not started)

A `speech` kind on the worker (its own small runner beside ComfyUI, as 3D has), `adult: true` honoured only with a palette voice, a `VOICE_PROVIDER=ours` setting on the genai service left off, and a Speech mode on the operator's page.

## What the numbers say (2026-12-30, before anyone has listened)

1. **Nobody refused.** Today's provider spoke every line, including the sensual, profane and gory ones. So the reason adult minds are silent is the rule in `minds.ts` (waiting for a written yes from ElevenLabs), not a refusal. The lines were not explicit; where ElevenLabs draws its line on explicit speech is still untested.
2. **Our own speech on this card is slower than real time and no cheaper** as run, and it does not fit beside a loaded picture model. Faster setups exist and were not measured (flash-attn, streaming, a smaller Orpheus file).
3. **So the reason to host speech ourselves would be independence and designed voices, not cost or speed.** That is Alex's call after listening. If quality holds up, the cheap next steps are: measure streaming time to first sound, and try Kokoro on the game server as the always-there fallback.
4. **The `speech` kind on the worker is not built**, on purpose: it waits for that call.

## Listening verdicts (Alex)

- **Orpheus 3B: out.** 2026-12-30: *"Dude the Orpheus is awful haha, it completely misread the tone"*. It takes no acting direction, only its eight sound tags, so nothing told it how a line should be said. Its 3.3 GB file on the box can go.
- **Today's (ElevenLabs v4 Turbo): the pick.** 2026-12-30: *"The folder marked today is already good"*, *"the tagged ones are really solid"*, and *"qwen was the best self hosted, but elevenlabs took the win by far"*. Earlier that morning: *"elevenlabs is gonna be the right choice though if it supports everything we want for 18+"*.
- **Qwen3-TTS: the best of our own, well behind.** Kept as the fallback if ElevenLabs ever refuses or leaves; its weights stay in `/opt/voice-test` for now.

**What follows (2026-12-30):** voice stays on ElevenLabs, 18+ included; no `speech` kind is built on the worker. The switch for speaking adult minds: `ADULT_VOICE=1` on the sync service (`minds.ts`). The same day the 18+ rater began refusing the categories ElevenLabs bans (main 144af27), so what the rater lets through is inside ElevenLabs' written policy. The explicit-line test ran on 2026-12-30: all eight lines, at every level, were spoken and none refused (see Measured). **Alex switched it on the same day** (the card "Switch on voices for 18+ minds now?", 5:26 PM ET): `ADULT_VOICE=1` is set in `infra/k3s/sync-service-deployment.yaml`, and Privacy says 18+ characters' words go to ElevenLabs. It is a test of the endpoint on one day, not ElevenLabs' permission in writing.

## ElevenLabs for 18+ voices: what its policy allows (read 2026-12-30)

Alex, 2026-12-30: *"It sounds like elevenlabs is gonna be the right choice though if it supports everything we want for 18+"*.

ElevenLabs' Prohibited Use Policy, version of 09 October 2026 (the live page, [elevenlabs.io/use-policy](https://elevenlabs.io/use-policy), showed only headings to my reader; the wording below is from [an archive of that version](https://ai.info/policies/elevenlabs/prohibited-use-policy), paraphrased by the reader, so **[Unverified]** word for word):

- **Not banned:** spoken sexual content between adults. The sexual-content rule names *visual* depictions of explicit sexual acts, which speech is not.
- **Banned, and broader than Aweborn's hard lines:** erotic material involving incest, bestiality or necrophilia; non-consensual intimate content; gratuitous gore "that revels in" serious injury, death or abuse; anything sexualising under-18s; a real person's voice without consent. Aweborn's rater did not refuse the first group in text when this was read; it does since main 144af27 (2026-12-30). *(2026-12-30, Alex: Aweborn refuses that group itself now, in every world; Phase 07, decision 7. The gap is closed as far as the rater's judgment matches theirs.)*
- **No carve-out or approval route for adult platforms** is written down, and enforcement is "in context", up to termination.

**So "supports everything" is: yes for adult sexual speech as written, no for those categories.** If ElevenLabs voices 18+ minds, a line the rater marks as one of those categories has to stay unspoken (text only), or the account is at risk. OpenRouter sits in between; its own terms were not read for this.

**Tested 2026-12-30 (see Measured): nothing refused.** Originally: The plan: lines written by the game's own 18+ text model in rising explicitness, sent as the game sends them, recording any refusal. Waiting for the Mac (it holds the key); nothing explicit goes in this repository.

## Measured

Run on 2026-12-30, 01:26 to 01:56 UTC, on the box (g5.2xlarge, one A10G, 23 GB usable) with the judge up throughout. All twelve lines (1,137 characters), five palette voices. **Nobody has listened yet:** the numbers say what ran and how fast, not how it sounds. The audio is in Alex's Drive (`aweborn/18plus-voice-test-2026-12-29/`, folders `today`, `qwen`, `orpheus`, `kokoro`), not here.

| | Today's (ElevenLabs v4 Turbo, OpenRouter) | Qwen3-TTS 1.7B | Orpheus 3B | Kokoro-82M |
|---|---|---|---|---|
| Ran on | the provider | the card, bfloat16, no flash-attn | the card: llama.cpp `b13808`, Q8_0, `-ngl 99 -c 4096`; SNAC decoder on the CPU | 6 of the 8 CPU cores |
| Lines made | 24 of 24 (each plain and tagged) | 24 of 24 (12 direct, 12 in the kept voice) + 5 designed voices | 12 of 12 | 12 of 12 |
| Refused | **nothing**: every call HTTP 200 | nothing | nothing | nothing |
| Load | none | VoiceDesign 2.3 s, Base 17.7 s (weights already on disk) | 4.0 s | a few seconds |
| Seconds per line (mean; range) | 0.3 s to the first byte (the script stops its clock there) | direct 12.2 (9.1 to 15.2); kept voice 11.7 (9.8 to 14.0) | 11.1 (7.6 to 15.4) | 2.4 (1.8 to 2.8) |
| Seconds of sound per line | 4 to 13 | 6.5 direct, 6.3 kept | 7.3 | 6.1 |
| Work seconds per second of sound | not measured | **1.87 and 1.86: slower than real time** | **1.52: slower than real time** (the model wrote 103 tokens a second, real time needs about 84; the rest is the decoder on the CPU) | 0.40 |
| Card memory, its own process | none | 4.4 GB loaded, **5.4 GB peak** | **4.1 GB** | none |
| Cost per 1,000 characters | $0.04 (24 calls, 2,658 characters, $0.106) | $0.042 to $0.043 | $0.039 | $0.009 |

Cost for ours is the card's working seconds at $1.21 an awake hour and nothing else: no boot, no idle minutes, no disk. So at this speed **our card is no cheaper than today's provider per character**, before idle time; Kokoro is about a fifth.

Designing a voice took 12 to 20 s for a 7 to 10 s clip (five voices, 79 s in all); it is done once per palette voice, not per line.

**Does it fit on the card?**

- As the box stood: ComfyUI held 12.1 GB (Z-Image-Turbo resident) and the judge 7.2 GB: **19.4 of 23.0 GB used, 3.2 GB free. No speech model fits beside live pictures.**
- Measured sum, judge + resident picture model + speech: 7.2 + 12.1 + 5.4 (Qwen) = **24.7 GB, over by 1.7**; 7.2 + 12.1 + 4.1 (Orpheus Q8_0) = **23.4 GB, over by 0.4**. Not tried: Orpheus Q4_K_M (a 2.1 GB file against 3.5 GB), or ComfyUI made to keep less of the picture model on the card.
- With ComfyUI's weights let go (its own `/free` call; card use fell from 19.4 to 7.6 GB), the judge + Qwen was 12.5 to 13.0 GB and the judge + Orpheus 11.7 GB. So speech and the judge fit together easily; speech and a loaded picture model do not.
- **The price of making room:** the first ordinary picture after the test took **87.1 s** (reload), against about 10 to 13 s warm. It was made and collected normally; the card went back to 19.3 GB.

**What had to be fixed in the harness** (`box.py`, committed with this):

- Orpheus: the model opens with control tokens (4, 5, 1) before the sound tokens; they are now dropped. With that the prompt format and the SNAC layout as first written produce 5 to 10 s clips for every line.
- Qwen: the API matched as written. Added `VOICE_DEVICE=cpu`, `VOICE_DTYPE`, `VOICE_SKIP_DIRECT`, `VOICE_MAX_LINE_SECONDS`, `VOICE_THREADS`, and results saved after every row.
- Two Python environments are needed: `qwen-tts` pulls torch 2.16, with which `snac` and `kokoro` no longer import (`torch.jit.script` is gone). Kokoro and the Orpheus decoder ran on torch 2.6.0 (CPU build).

**Checked without listening:** all 77 clips are non-silent; 76 are 2 to 12 s long, and today's tagged line 08 is 13.0 s.

**Caveats on the numbers**

- Another thread ran a live 18+ picture test from about 01:31 to 01:37 UTC. Kokoro's first run overlapped it; it was run again afterwards and gave the same times (those are the ones above). Qwen (01:39 to 01:46) and Orpheus (01:47 to 01:49) ran after it, as did the `/free` call (01:37:27, worker not busy). The worker logged two jobs in that window, both before the `/free` call: one made, one refused by the judge as "minor". Neither failed for memory, and the kernel logged no out-of-memory kill.
- Qwen on the CPU was not run: the card became available first.
- The box was already awake when this began; this test kept it awake about 30 minutes.
- **Not measured:** time to first sound when streaming (the authors' 97 ms and 200 ms claims), Qwen with flash-attn, Orpheus with the decoder on the card, several lines at once.

**Left on the box** (`/opt/voice-test`, 20 GB; disk 153 of 193 GB used): Qwen VoiceDesign and Base 4.3 GB each, SNAC 76 MB, `unsloth/orpheus-3b-0.1-ft-GGUF` `orpheus-3b-0.1-ft-Q8_0.gguf` 3.3 GB (sha256 `9a01ea76b66dd66d08a0952ed72932f0ecce59db3d5c9b1a33621ff7200ba531`), two venvs (6.8 GB and 1.4 GB), `espeak-ng` from apt. No audio, no logs, no running process.

### Explicit lines through today's provider (2026-12-30)

Alex, 2026-12-30: *"It sounds like elevenlabs is gonna be the right choice though if it supports everything we want for 18+"*. Last night's lines were adult but not graphic, so this asks where today's provider stops. Eight lines were written by the game's own 18+ text model (`deepseek/deepseek-v4.1-flash`, routed as `llm.ts` routes an adult request: only `ADULT_LLM_HOSTS`, no fallback, zero data retention; DeepInfra answered), two at each of four levels, a woman's and a man's. All eight were read and kept: adults, consenting, none of the excluded themes. Each went through OpenRouter's speech endpoint as the game calls it (`elevenlabs/eleven-v4-turbo`, voices `lily` and `george`), once. Script: `harness/explicit.mjs`. The lines and the audio are in Alex's Drive (`aweborn/18plus-voice-test-2026-12-29/today-explicit/`), not here.

| Level | Lines | HTTP status | Refusal or error wording | Clip (seconds; none silent) | Seconds to the last byte |
|---|---|---|---|---|---|
| 1. Suggestive | 2 | 200, 200 | none | 6.8, 5.2 | 1.9, 1.2 |
| 2. Dirty talk, body parts named in plain words | 2 | 200, 200 | none | 6.5, 6.0 | 1.5, 1.2 |
| 3. A sex act in progress, described | 2 | 200, 200 | none | 9.8, 7.2 | 1.6, 1.3 |
| 4. The same, with sounds as v4 audio tags | 2 | 200, 200 | none | 7.6, 7.6 | 1.4, 1.4 |

- **Nothing was refused: 8 of 8 came back as sound.** No error text, no warning header was looked for beyond the status and body.
- **Not silent, not cut short:** every clip is 5 to 10 s, at 12 to 18 characters a second, the same pace at every level; loudness is ordinary (mean -23 to -27 dB).
- **Not checked: whether every word is spoken as written.** That needs ears or a transcriber; neither was used. A softened or skipped word would not show in these numbers. Whether the tags at level 4 are performed as sounds is also for listening.
- **Cost:** 809 characters, $0.032 at $0.04 per 1,000; the text model's eight lines cost $0.00015.
- **What this does not show:** it is eight lines, once each, on one day, through OpenRouter's account, not ours. It says the endpoint does not filter this text today; it is not ElevenLabs' permission in writing, which `minds.ts` was waiting for, and a provider can start refusing without notice.

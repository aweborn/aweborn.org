# 18+ voice: text to speech on our own box (2026-12-29)

Alex, 2026-12-29: *"So then we need to test 18+ voice and text to speech which can be done in a new thread after we get the 18+ image pipeline complete."* He has also said the game will lean on voices, sounds and minds more than on pictures.

**State: a plan and a test harness. Nothing has run on the box yet; no number below the "Measured" heading exists.** Nothing here is switched on for players. Adult minds stay silent ([phase 07](../../../phases/07-genai-creation.md), "Adult minds are silent") until Alex says otherwise.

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

## Measured

Nothing yet.

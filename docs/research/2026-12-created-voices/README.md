# Created voices for players, and "no retention"

**Status: ON for players since 2027-01-02** (`CREATED_VOICES=1` in `infra/k3s/sync-service-deployment.yaml`; Alex, 2027-01-01 10:51 PM Eastern: *"I already approve the privacy updates and turning the voices on"*). Privacy carries Counsel's wording (docs/legal, Addendum 15). Characters rated 18+ keep ready-made voices for now (`ADULT_MADE_VOICES`, not set; Counsel's recommendation, taken by the coordinator). ElevenLabs' "Data use" training setting was found ON and turned off first. What follows is the record. **Decided 2027-01-01, built.** Alex, asked whether players should get created voices with the three limits below (the form, shared voices, characters' lines only and deleted from our history afterwards):

> *"Yes, players should get created voices. with the suggested limits"*

It is on `main` behind `CREATED_VOICES=1` on the sync service, which is **not set**. Before it is set: Counsel reads the Privacy wording (DONE 2027-01-01 on AWE-176: wording corrected as a patch that goes in the same push as the switch, `roles/counsel-agent/work/2027/2027-01-01-counsel-agent-created-voices-privacy.patch`; RESEARCH.md needs no line; open with Alex: whether 18+ characters get made voices on the first day, whether Stief asks ElevenLabs about plan and age, and confirming "Data use" training is off in the ElevenLabs account; asked 2027-01-01, request `2027-01-01-counsel-agent-created-voices-privacy.md` in the agents' inbox), Privacy and RESEARCH.md change in the same push as the switch, and the open points under [As built](#as-built-2027-01-01) are looked at. The text from "Short answer" down is the proposal as Alex read it.

Alex, 2026-12-31, on what ElevenLabs keeps for a created voice:

> *"the retention is so limited to the input prompt, we need to store that in our database and they only see the prompt... I guess it is against the idea we've had from the beginning of no retention though... that is tough... Elevenlabs is far and away the best voice provider against our attempted replacements. Maybe we need to write a transformer that modifies the input slightly before sending to elevenlabs, that way it's not the player's input and we can say we don't save any of their info in another provider because we're actually using our transformed input and storing that, which would be ours?"*

## Short answer

- **The idea works if the transformer reduces, not rewords.** A light rewording is still the player's text. A voice spec picked from our own fixed lists is not: nothing the player typed can be in it.
- **The description is the smaller half.** The lines a created voice speaks also go to ElevenLabs directly, and that is where a player's words could be kept. This needs its own answer (below).
- **Voice slots are the hard limit.** An ElevenLabs account holds 10 to 660 saved voices depending on plan. One saved voice per player-made character does not scale; a shared library of voices does, and it is also the better privacy story.

## What was checked, and where

| Claim | Source (read 2026-12-30 and 31) |
|---|---|
| Voice Design takes a description, returns previews; keeping one stores a voice in the account (name, description, labels) until deleted | [design](https://elevenlabs.io/docs/api-reference/text-to-voice/design), [create](https://elevenlabs.io/docs/api-reference/text-to-voice/create), [delete](https://elevenlabs.io/docs/api-reference/voices/delete) |
| Zero Retention Mode is for Enterprise customers, switched on per request with `enable_logging=false`. Text to Speech is eligible. Voice Design is not on the page at all | [zero retention mode](https://elevenlabs.io/docs/eleven-api/resources/zero-retention-mode) |
| Without it, history is kept by default; deleting a generation removes its audio and text, but "debugging and moderation logs may still retain data", and backups keep deleted items up to 30 days | same page |
| Saved voice slots: Free 3, Starter 10, Creator 30, Pro 160, Scale 660, Business 660 | [voice slots](https://elevenlabs.io/docs/help-center/account/general/how-many-voice-slots-do-i-get-per-tier-and-how-can-i-increase-it) |

**Not verified:** what sits behind a voice id inside ElevenLabs (the docs read do not say); whether a designed voice counts against slots (the page does not say; assume yes); whether a voice in our account can be spoken through OpenRouter (its docs do not say; assume no); whether `seed` makes a design repeatable; which plan Aweborn's account is on.

## What Privacy says today

[privacy.html](../../../public/privacy.html), "AI providers": voice lines go **through OpenRouter** to ElevenLabs; sounds and music are made by ElevenLabs directly; "We send no name, email or sign-in details, only the request itself, and we choose settings that don't allow providers to train on it where they're offered." So the public promise is not "no provider keeps anything". It is: only the request is sent, and the strictest settings offered are chosen. Sounds and music already go to ElevenLabs outside OpenRouter. The no-retention idea is ours internally (OpenRouter's zero-data-retention setting), and it is worth keeping true where we can.

## The proposal

### 1. The voice spec: ours, from fixed lists

The player describes the character (or the voice) in their own words. Our text model, on the route we already use under zero retention, fills a form. It writes no free text:

| Field | Values |
|---|---|
| Age | young adult, adult, middle-aged, elderly (no younger value exists) |
| Gender | man, woman, neither |
| Pitch | very low, low, middle, high |
| Pace | slow, measured, even, quick |
| Texture | up to two of: gravelly, breathy, smooth, nasal, booming, thin, husky, warm, dry, metallic |
| Accent | one of a list we write (about 20) |
| Manner | up to two of: calm, stern, cheerful, sly, weary, grand, timid, menacing, kind |
| Kind | human, small creature, large creature, giant, machine, spirit |

Our code, not the model, turns the form into the sentence ElevenLabs gets ("An elderly man with a low, gravelly, slow voice and a soft rural English accent; weary and kind."). The preview text is ElevenLabs' own or a fixed line of ours, never the player's.

What this buys:
- **Nothing the player typed reaches ElevenLabs or is stored there.** No name, no personal detail, no odd phrasing can pass through a pick list. That makes the Privacy sentence true, not a technicality.
- **Two bench rules become structural.** There is no child age to pick and no field for "sounds like" a real person, so the adult-only and nobody-real checks stop depending on a model's judgment.
- **We store the form** with the mind, as its voice record, with versions like the persona.

What it costs: a voice the lists cannot express cannot be made. The lists can grow; free text cannot come back without losing the claim.

### 2. A shared library of voices, not one per character

Because a spec is a pick from lists, two players who pick the same thing can share one voice. So:

- A voice is made the first time a spec is asked for, kept in our account under the spec (not under a player or character), and reused by everyone after.
- The player still creates through the prompt and hears versions; the versions come from the library when it has them and are made when it does not.
- Within the slot limit, the least used voices are dropped and made again on demand. Whether a remade voice sounds the same is the open question on `seed`; if it does not, a voice in use by a living character must be pinned.

What ElevenLabs then holds is a catalogue of Aweborn's voices. No entry belongs to a player, and deleting a player changes nothing there because nothing of theirs is there.

### 3. The spoken lines (the part the transformer does not fix)

A created voice lives in our ElevenLabs account, so its lines go to ElevenLabs directly, not through OpenRouter's zero-retention route. Without Enterprise, ElevenLabs keeps request history by default. Lines are of two kinds:

- **What a character says:** written by our model, but it can repeat what the player said to it.
- **A player's own voice line:** the player's text as typed.

Options, in the order I would take them:

1. **Created voices speak only characters' lines; a player's own line keeps a ready-made voice through OpenRouter**, as today. And after each direct line we delete its history entry (their docs say logs and 30-day backups may remain). Privacy says so plainly.
2. **Ask ElevenLabs about Zero Retention Mode** for our account (`enable_logging=false` on Text to Speech). The docs say Enterprise. If we get it, the lines are covered and only the voice catalogue remains.
3. **Do nothing more and say so:** lines to created voices are kept by ElevenLabs under its terms.

### 4. What Privacy would say (draft, for when this ships; not before)

> *A character can have a voice made for it. To make one, our own model turns your description into a short list of choices (such as "elderly, low, slow, gravelly"), and only those choices are sent to ElevenLabs, which keeps the voice it makes in Aweborn's account so the character can go on speaking with it. Your own words for the voice are not sent to ElevenLabs. Voices are shared: the same choices give the same voice to anyone. What a character with a made voice says is sent to ElevenLabs directly to be spoken; we delete each line from our ElevenLabs history once it is spoken, and ElevenLabs may keep logs and backups for a time under its own policy.*

The last sentence changes with the option chosen in 3. RESEARCH.md gets the voice spec added to what is kept for a mind.

## Before any of it is built

1. Alex's call on 1 to 3 above.
2. Counsel reads the Privacy draft and ElevenLabs' terms for a shared voice catalogue made for end users.
3. The unverified points: slots and designed voices, `seed`, our plan, and what Zero Retention Mode would cost.
4. Cost per voice made (credits per design; not looked up).

## As built (2027-01-01)

| Limit | Where |
|---|---|
| The form: picks from our lists, the sentence written by our code | `shared/voice-spec.ts` (the lists are the ones in section 1). The persona compiler fills it (`minds.ts`, `VOICE_FORM_ASK`); `cleanVoiceSpec` drops anything not on a list, and a form with a missing pick makes no voice |
| Shared voices, within the slot limit | `server/genai-service/src/voice-library.ts`: one voice per key in table `made_voices` (no player id in it), named `aweborn-voice …` in the account; `VOICE_LIBRARY_MAX` (default 25) kept, the one unused longest deleted and remade on demand |
| Characters' lines only | `tts()` in `minds.ts` is the only caller that asks for a created voice (greeting, wordless sounds, replies). Create ▸ voice, a player's own line, is untouched |
| Deleted from our history | `forgetLines` in `designed-voice.ts`, after every line, checked per entry to be that voice's |

How a mind gets one: a **new** mind, while the switch is on, speaks in the voice made from its picks; its ready-made voice (still chosen by the compiler) is the stand-in whenever the created voice fails, so it never falls silent. A mind that **already exists** keeps its voice unless its player picks "Make it a new voice from your description" on the Life sheet. Picking a ready-made voice by name always wins. 18+ minds use it like any other (the voice is an adult's by construction; their lines are rated by the game's rater as before).

**Open, and not blocking the build:**

1. **History deletion works since 2027-01-01, about 5:45 PM Eastern; the last line of a voice is not proven.** The key ("Aweborn Service Account 2026-12-25") got History: Write at Alex's ask (before: *"missing the permission speech_history_read"*). Two things the live runs on the operator's page then showed: a line reaches their history some seconds after its sound is back, so the pass right after a line finds nothing; and the entry has `voice_id` and `voice_name` null, with our voice id inside `dialogue`. So there are later passes at 15 and 90 seconds, and an entry with no voice id is ours when it names our voice id outside its text. Final run: three lines, the first listed and deleted at the second line (`gone 1, where dialogue`), nothing listed at the third. **The last line goes too** (run about 6:20 PM Eastern, two voices, one line each): voice A dropped 10 seconds after its line, and the pass that now runs before a voice is deleted found and deleted it (`listed 1, gone 1`); voice B dropped 37 seconds after its line, and nothing was left (`listed 0`), the 15-second pass having taken it. The voice library also sweeps every kept voice's history every ten minutes and before it deletes a voice (Counsel's note on AWE-176). Leftover lines of the tests of 2026-12-30 and 2027-01-01 (our own test sentences) are probably still in the account's history. The voice library itself has not run live (it needs the switch); it shares every ElevenLabs call with the bench.
2. **Versions to choose from are not built.** The proposal said the player hears versions; as built the first version made for a form is the shared voice. Choosing would mean several shared voices per form.
3. **A remade voice may not sound the same** (`seed` unverified). Keep `VOICE_LIBRARY_MAX` above the number of forms in use, or pin voices in use, before this matters.
4. **The account's plan and slot count** are not known here; 25 assumes the Creator plan's 30.
5. **Cost of making a voice** (credits per design) is not looked up and is not charged to the mana hold; a line is counted at the list price per character.
6. The Life sheet with the switch on: checked 2027-01-01 on a local copy at 390 × 844, 360 × 740, 844 × 390 and 1440 × 900 (`scripts/verify/rig/check-made-voice.mjs`, the mind route faked).
7. While the switch is off a mind made while it was on still shows its voice in words in the history panel but speaks in its ready-made voice.

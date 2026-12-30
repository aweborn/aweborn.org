# Our own models: one GPU service for pictures, 3D, sound, music, voice and video (2026-12-23)

Alex, 2026-12-23: *"I want us to self host. and I want us to figure out the private path for 18+ content."* *"Instead of disparate solutions for this, I think it's time we make a plan to host our own models. I would like to limit the dependencies and I think renting and hosting our own models is the best way at this rate. So, let's lump that altogether - sound, music, video, voice, 3d models, pictures."* *"We might even want to move the text to self-hosted as well, lemme know."*

**A plan. Stage 1, the private path, was built the same night; nothing on the GPU side is built.** It replaces the "start pictures on Venice" recommendation in [the pictures note](../2026-12-adult-pictures-and-models/README.md) (no Venice key is needed) and builds on [the Nov follow-up](../2026-11-adult-models/gaps-followup.md). Not legal advice.

**Markers:** **[Unverified]** = a secondary source, a search snippet or an estimate. **[Measure]** = try it on our own box before relying on it. **[Lawyer]** = counsel must answer. Everything was read on 2026-12-23; models and prices move monthly.

## The short answer

1. **Yes to our own models for every kind of file** (pictures, 3D, music, sounds, voice, later video). Open models under permissive licences now exist for each one.
2. **Rent the GPU from AWS, in Aweborn's own account, switched off when idle.** AWS's Acceptable Use Policy is the cleanest GPU host policy read so far: it says nothing about adult, "obscene" or "indecent" content. It adds no new vendor, it is defined in `infra/` like every other stack, and the TechSoup credit, once it arrives, pays for it. An idle box costs only its disk.
   **Changed 2026-12-23 (night), Alex:** Vast.ai is out (*"a no go as it bans obscene content"*), and a long first wait is *"off the table"*. That pointed at Google Cloud Run. **Settled an hour later (Alex): AWS**, with the box woken when a player arrives so the first wait is hidden. See [The first wait decides](#the-first-wait-decides-alex-2026-12-23-night).
3. **One box, one worker, one model in memory at a time.** The genai service keeps its job table and gains one provider, "ours", per kind. Each kind switches over on its own setting after a side-by-side test against today's provider.
4. **The private path comes first and needs no GPU.** It can be built and proven now with a harmless stand-in file.
5. **Safety moves in-house with the models.** A hosted provider's filter was a second net. With our own models, our checks are the only net, so they run on the box before a file is kept anywhere. See [What moves in-house](#what-moves-in-house-with-the-models).
6. **Text: not yet.** It is the one kind where our own model costs more, answers worse and is riskier. It moves last, and only in part. See [Text](#text-should-it-move).

## What this removes, and what it doesn't

| | Today | After |
|---|---|---|
| Pictures | OpenRouter → Microsoft MAI Image (stops when the prepaid balance runs low, as on 2026-12-23) | ours |
| 3D, remesh, rig, animation | Meshy (subscription credits; bans adult models) | ours; rig and animation last |
| Music, sounds | ElevenLabs | ours |
| Voice | OpenRouter → ElevenLabs (adult speech unconfirmed) | ours, on the game server's CPU |
| 18+ pictures | Venice (planned) | ours |
| Text | OpenRouter (Anthropic, Google, DeepSeek on DeepInfra / Parasail) | unchanged for now |

**What is left:** AWS (which already holds everything), the model files (kept in our own bucket with their licence and hash, so a model withdrawn upstream can't break a rebuild), and open-source runtimes. **What is new:** a GPU stack to keep working, and the whole safety burden.

## Where the GPU lives

**AWS EC2, account 285037497167, us-east-1.** The AUP (last updated July 1, 2021) bars illegal or fraudulent activity, violating others' rights, inciting violence or serious harm, "any content or activity that promotes child sexual exploitation or abuse", attacks on systems, and spam. It has no clause on sexual, "obscene" or "indecent" content. Compare the Nov table: RunPod, Hetzner, Together and fal ban it in words; Modal and Lambda say "indecent"; Vast.ai says "obscene". AWS's separate Service Terms were not read **[Unverified]**; **[Lawyer]** to confirm.

| Instance | GPU | Memory on the card | On-demand, per hour | Use |
|---|---|---|---|---|
| `g6.2xlarge` | 1 × NVIDIA L4 | 24 GB | $0.98 | **Start here.** Pictures, 3D, music, sounds, short video |
| `g5.2xlarge` | 1 × A10G | 24 GB | $1.21 | Same, a little faster; the fallback when `g6` has no capacity |
| `g6e.xlarge` | 1 × L40S | 48 GB | $1.86 | When video with sound or a text model needs more than 24 GB |

Prices from third-party trackers **[Unverified]**; spot is roughly half. The type is one parameter in the template.

**Off when idle.** EC2 bills by the second and a stopped instance costs only its disk. The genai service starts the box when a job arrives and stops it after about 10 quiet minutes.

| | Per month |
|---|---|
| Disk for the models (200 GB) + our copy of the weights in S3 | ≈ $20, always |
| GPU time at today's traffic (awake 30 minutes to 2 hours a day) | ≈ $15 to $60 **[Unverified estimate]** |
| For comparison: the same box always on | ≈ $714 |

**Corrected 2026-12-23 (night).** The first version of this table set AWS switched off when idle against a Vast.ai card left on all month. That was unfair to Vast.ai: its machines can be stopped too, and it also has a scale-to-zero mode. Alex asked whether Vast.ai is more reasonable and whether a managed GPU service exists. Like for like, for a card with 24 GB:

| Host | Per awake hour | A month at today's traffic (15 to 60 awake hours) | Left on all month | Adult content in its terms | Paid with |
|---|---|---|---|---|---|
| **AWS EC2** `g6.2xlarge` (L4), stopped when idle | $0.98 | ≈ $35 to $80, of which ≈ $20 is the disk and the weights | ≈ $714 | No clause against it | The AWS credit |
| **Vast.ai**, a verified RTX 4090, stopped when idle | ≈ $0.31 to $0.50 | ≈ $5 to $30, plus the host's storage charge while stopped (each host sets it; not priced here) | ≈ $225 to $360 | Bans "obscene" content | A prepaid balance, no refunds |
| **Vast.ai**, an RTX 3090 | ≈ $0.14 to $0.22 | ≈ $2 to $13, plus storage | ≈ $100 to $160 | Same | Same |
| **Google Cloud Run** with an L4 (managed, scales to zero by itself) | ≈ $1.05: the GPU at $0.67 plus the 4 vCPU and 16 GiB it requires | ≈ $16 to $63, plus a few dollars for the weights in a bucket; no disk | not its use | No clause against legal adult content | Cash, in a second cloud |
| **AWS SageMaker Asynchronous Inference** (managed, scales to zero) | Above EC2's rate for the same card **[Unverified]** | A little above EC2's | not its use | AWS's policy, as for EC2 | The AWS credit |

Hourly prices from trackers and the hosts' own pages on 2026-12-23 **[Unverified]**; the monthly figures are estimates from them.

- **Per hour, Vast.ai is a third to a half of AWS**, and a 4090 is a faster card than an L4, so each file should also take fewer seconds **[Measure]**.
- **At today's traffic the gap is tens of dollars a month**, because every host here is paid only while awake. On AWS those dollars come out of the credit; on Vast.ai or Google they are cash.
- **What Vast.ai's price leaves out.** Its terms ban "obscene" content, the thing this plan exists for. Its machines belong to independent hosts, who can technically reach the files on them. A stopped machine keeps its disk but not its card: someone else may rent the card, and then it does not start when a player asks. Storage is billed while stopped. Credit is bought up front and not refunded.
- **Where each fits.** 18+ files go to a host whose terms don't bar them: AWS, or Cloud Run. Vast.ai fits batch work for everyone with nothing private in it: side-by-side tests, re-making the Library, card paintings by the hundred. It is also the cheapest always-on card once traffic is steady.
- **The worker is one container image.** The same image runs on EC2, Cloud Run, SageMaker or Vast.ai, so the host is a setting and this choice can be changed later without a rewrite.

### Managed GPU services (added 2026-12-23, night)

They exist. A managed service starts a GPU when a request arrives and removes it when none do, with no machine of ours to patch.

| Service | What it is | Terms on adult content |
|---|---|---|
| **Google Cloud Run with a GPU** | Our container on an L4 (24 GB) at $0.0001867 a second, or an RTX PRO 6000 (96 GB) at $0.00036522. Scales to zero. An instance with drivers starts in about 5 seconds; loading the model comes on top **[Measure]**. No limit request needed for an L4. | Google Cloud's policy (last changed 2026-10-12) names child sexual exploitation and non-consensual explicit imagery; no clause against legal adult content **[Lawyer]** |
| **AWS SageMaker Asynchronous Inference** | A queue and an endpoint that scales to zero, in our own AWS account. First answer after a quiet spell takes minutes **[Unverified]**. | AWS's policy, as for EC2 |
| **Vast.ai Serverless** | Vast.ai's own autoscaler, at the same hourly rates with no surcharge | Vast.ai's: bans "obscene" content |
| RunPod Serverless, fal, Together | Cheap and quick to start | Ban adult content in words |
| Modal, Baseten | Good tooling | Modal says "indecent"; Baseten's policy was not read. Either needs a written yes |
| Replicate | Allows it; outputs kept 1 hour | Allowed, at the highest price here |
| Cerebrium, Beam | L4 at about $0.80 an hour, 4090 at about $0.69 | Not read |

- **What a managed service saves:** the start-and-stop code, the operating system, the disk rent.
- **What it doesn't:** money per hour (an awake hour on Cloud Run costs about what EC2's does), or a dependency (it is a second cloud, bill and set of keys).
- ~~**Recommendation, unchanged:** AWS EC2, stopped when idle.~~ Replaced the same night; see below.

### The first wait decides (Alex, 2026-12-23, night)

Alex: Vast.ai is *"a no go as it bans obscene content"*. On the first wait after a quiet spell: *"that's off the table"* if it is long. He asked whether SageMaker is slow to start too. It is, and it is the slowest of the three.

| Host | From asleep to the first file | Why |
|---|---|---|
| **Google Cloud Run** | An instance with its GPU and drivers in about 5 seconds, then the model loads. Google's own example: about 19 seconds from zero to the first words of a small text model. Our picture models are several times larger, so expect tens of seconds, perhaps a minute **[Measure]** | The platform keeps the container image ready; only the weights have to move |
| **AWS EC2**, stopped | 2 to 3 minutes **[Measure]** | A whole machine boots, then the model loads from its disk |
| **AWS SageMaker Asynchronous Inference**, from zero | AWS's own words: "a cold start penalty of a few minutes" | Each start is a new instance that pulls the container and downloads the model again; nothing is kept between starts |

**Settled (Alex, 2026-12-23, 20:42 Eastern): AWS.** *"Yes, let's do AWS, we've settled on it."* His reasons: one cloud, and the TechSoup credit. What he weighed on the way: *"2-3 minutes is insane for something like a 3d model to come back"*, and *"it sounds like we'll need quite a few AI models running"*.

- **EC2, with the first wait hidden instead of removed.** The box wakes when a player arrives in the game, which the sync service knows, not at the first ask. It sleeps about 15 minutes after the last player leaves. By the time anyone opens Make it is warm. The 2 to 3 minutes is paid once per quiet spell, by nobody waiting on it **[Measure]**.
- **The credit does not cover always-on.** The box left on is about $714 a month against a $1,000 credit: about six weeks. Spread over a year, with the whole credit, it is about two awake hours a day.
- **Many models, one box.** They are files on one disk; the card holds one large model at a time. A change of kind (picture to music) is a reload, guessed at 10 to 40 seconds **[Measure]**. Small ones (voice, the checks) stay loaded beside it.
- **Cloud Run is the fallback** if the measured first wait still shows. The worker is the same container. Its notes: Google's guidance is to keep the weights in the image or copy them from a bucket in parallel at start; a mounted bucket is the slow way.
- **Filed the same evening:** the request to raise "Running On-Demand G and VT instances" in us-east-1 from 0 to 8 vCPUs, enough for one `g6.2xlarge`. Nothing is rented until a box is started.

- **The cost of off-when-idle is the first wait.** After a quiet spell the first file takes 2 to 3 minutes longer (start the box, load the model) **[Measure]**. Warm, a picture takes seconds. Meshy models already take minutes; pictures don't. Softened by waking the box when a player opens Make or the planner, before they finish typing.
- **When to change:** once the box is awake more than about 3 to 5 hours a day, an always-on RTX 3090 on Vast.ai (≈ $100 to $160 a month) costs less than AWS by the hour; for a 4090 (≈ $225 to $360) the line is about 8 to 12 hours a day. That is the moment to add an always-on card or commit to AWS for a year, not before.
- **First step:** a new AWS account's limit for G instances is 0. Ask for 8 vCPUs ("Running On-Demand G and VT instances", quota `L-DB2E81BA`). Low-usage accounts are sometimes refused at first, so ask early. If AWS won't grant it, Cloud Run is plan B for 18+ files (same container, no limit to ask for) and Vast.ai for everything else.
- **The box:** stack `aweborn-gpu`, on the Tailnet only, no public port, encrypted disk, a role that can hand files to the genai service and nothing else, no prompts in its logs. Built, rebuilt and tested by script like `aweborn-vps` and `aweborn-ops`.
- **The runtime:** ComfyUI without its screen (GPL-3.0, its own process, called over HTTP). It runs picture, video, music and 3D models natively, so one program covers most kinds and each recipe is a JSON file in this repo. Sounds and voice get small runners of their own.

## The models, kind by kind

First picks are permissively licensed (Apache 2.0 or MIT) with no revenue line, no territory carve-out and no rule against hosting. **Every one is a candidate until it has been tried beside today's provider [Measure].**

| Kind | First pick | Licence | Needs | Notes |
|---|---|---|---|---|
| **Pictures, everyone** | Z-Image-Turbo (Alibaba, 6B) | Apache 2.0 | 16 GB | 8 steps, fast. Runner-up: Qwen-Image-2512 (20B, Apache 2.0), the best open model at text inside pictures |
| **Pictures, 18+** | Chroma1-HD (8.9B) | Apache 2.0 | 24 GB | The Nov pick, still current: no built-in filter, takes style direction. Illustrious-XL v1.1 only after the check below has been measured on it |
| **3D** | a picture from our own model → TRELLIS.2-4B (Microsoft) | MIT | ~24 GB **[Unverified]** | One picture in, a mesh with PBR materials out, then the optimizer we already have. See the note below |
| **Rig and animation** | UniRig (skeleton and skinning) | MIT | 8 GB | Clips are the open part: UniMate (MIT, research, one source **[Unverified]**) or a fixed clip library. The least proven piece; Meshy keeps this job longest |
| **Music** | ACE-Step 1.5 | MIT | under 4 GB (XL: 12 to 20 GB) | Whole songs up to 10 minutes, instrumental or sung. Not ACE Music v1 Flash (music apps need a written licence) or MusicGen (non-commercial) |
| **Sounds** | MOSS-SoundEffect v2.0 (1.3B) | Apache 2.0 | small | 30 seconds at 48 kHz. Looping needs our own crossfade. Stable Audio 3 is free under $1M revenue, but Stability's policy bars explicit content, so worlds for everyone only |
| **Voice** | Kokoro-82M | Apache 2.0 | **a CPU** | 54 fixed voices, 8 languages. Runs on the game server with no GPU, and could later run in the player's browser. No voice cloning, so no real person's voice. Less expressive than ElevenLabs |
| **Video** (new) | Wan 2.2 TI2V-5B | Apache 2.0 | 24 GB | 720p, minutes per 5-second clip **[Measure]**. LTX-2.5 makes video with sound but needs 32 GB and its licence (free under $10M revenue) wasn't read |
| **Checks** | Llama Guard 4 (12B, words and pictures) + a vision model as judge | Meta's licence, not read | 12 to 24 GB | ShieldGemma 2 (4B, pictures) is the smaller option, under Google's Gemma terms |
| **Text** | Qwen4-35B-A3B or Gemma 4 31B | Apache 2.0 | 24 to 48 GB | Not now; see [Text](#text-should-it-move) |

**What changed since November for 3D.** TRELLIS was ruled out then because it needed NVIDIA libraries licensed for research only. ComfyUI has since rebuilt TRELLIS.2 natively, with nvdiffrast and nvdiffrec removed, which makes it the first pick over TripoSR. Two licences inside it still need reading **[Lawyer]**: the DINOv3 picture encoder has its own licence with acceptable-use terms, and the BiRefNet background remover's weights were trained on a non-commercial dataset. Fallbacks: TripoSG and TripoSR (MIT), Step1X-3D (Apache 2.0). **Not Hunyuan3D 2.1:** its licence excludes the EU, the UK and South Korea, which a game for everyone can't honour.

**What we may lose.** Meshy's model quality and its rig-and-animate in one call; ElevenLabs' expressive voices and seamless loops. Each is a side-by-side test Alex looks at or listens to before that kind switches. Today's providers stay behind their settings until then.

## What moves in-house with the models

Today a provider's own filter sits behind ours, and OpenRouter screens everything for CSAM. With our own models there is nobody behind us.

1. **The ask is refused before the GPU sees it.** The rater's hard lines (decision 7) already do this. Refusing the ask matters more than catching the output, because with our own model it is Aweborn's machine that would have made the picture.
2. **The server writes the fixed part of every 18+ picture prompt:** the stylised look decision 6 requires, adult subjects, and what to steer away from. The player's words are added to it and can't remove it.
3. **Every output is checked on the box before it is stored anywhere:** apparent age, real person, photoreal (the three rules `checkImage(..., { adult: true })` already has). Today that check is a vision call to Claude Haiku through OpenRouter. For 18+ files it should run beside the generator, so an explicit picture never leaves Aweborn's machines unrated. That also closes the open question about Anthropic's terms. Fails closed.
4. **The model is a safety choice.** Illustrious and its relatives were trained on anime art and tend to draw young-looking characters. Under a hard line on apparent age "in any art style" that means many refusals and the worst kind of miss. So: Chroma1-HD first, in painterly and sculpted styles; Illustrious only once the apparent-age check has been measured against it, or not at all.
5. **Hash matching does not cover generated files.** PhotoDNA and NCMEC's lists recognise known pictures; a generated picture is new and can never match. Hash matching is still required for what players upload (thumbnails and card photos today, imports in the creative studio later). For what our models make, the checks in 1 to 3 are the control.
6. **No real people's likeness or voice as input at first:** no picture-to-picture from an upload, no uploaded reference, no voice cloning in 18+ worlds.
7. **A hard-line hit** is never delivered and is locked away from every public path. What the law then requires when our own model made it and no player saw it (report, preserve, or destroy) is **[Lawyer]**, before 18+ pictures go on. Known today: a provider reports apparent CSAM to NCMEC's CyberTipline once it knows of it, and keeps what it reported for one year (18 U.S.C. § 2258A as amended by the REPORT Act).
8. **3D and video inherit the picture check:** a model is built from a picture that already passed; a clip is checked frame by sampled frame, which is one reason video is last.

## The private path for 18+ files

**Built 2026-12-23 (night)** for pictures and sounds, items 1 to 4, with a 5-minute pass in place of signed links. What exists, what was chosen and what is left: [Phase 07](../../../phases/07-genai-creation.md#built-2026-12-23-night-the-private-path-for-18-files). The stand-in maker is off in production.

The seven items are in [the pictures note](../2026-12-adult-pictures-and-models/README.md#what-has-to-exist-before-adult-pictures-are-switched-on-steps-2-and-3-of-the-18-order-for-files): a private `adult/` home, the tag, placement refused before it is kept, gated delivery by short-lived signed links, the output check, the provider, the reporting setup. What this plan changes:

- **Item 6, the provider, is ours.** The box never publishes. It hands the finished file to the genai service, which stores it by its rating.
- **Items 1 to 4 need no GPU and no paperwork.** Build them first and prove them with the stand-in provider that already exists (it draws a gradient card): a "pretend 18+" file made, tagged, refused in a world for everyone, served only through the gate, never on the CDN, never passed between phones.
- **The same path carries every kind.** Pictures first; sounds, music, voice lines and models use the same tag and the same gate.
- **Add a quarantine home** beside `adult/`: no CDN, its own key, one role, every read logged.

## Text: should it move?

**Not yet, and when it does, only part of it.**

- **Cost.** 18+ text already runs on an open model (DeepSeek V4.1 Flash on DeepInfra or Parasail) for well under a dollar per million tokens; a mind's reply costs about $0.0002. A mind has to answer within a second or two, so our own text model must be loaded all day: about $714 a month on AWS, or $75 to $170 on a rented card, to replace a few dollars.
- **Quality.** The planner uses a top model by Alex's own decision (2026-10-16: "the calls where quality shows"). What fits on one card is good, and is not that.
- **Safety.** The rater is a text model and it is what holds the hard lines. It should not be swapped for a smaller one without a test set that shows the smaller one catches the same things.
- **Dependency.** OpenRouter is the thinnest dependency Aweborn has: one key, many hosts, and the 18+ model is already open-weight, so it can move in a day when there is a reason.
- **When to look again:** when the GPU box is awake most of the day anyway. Then 18+ text, the small calls and a rater candidate ride on it for almost nothing, measured with the planner's existing model comparison.
- **What does move now:** the checks on 18+ files (point 3 above).

This plan covers what the game makes. The company's agents (Paperclip) stay on Claude.

## The build, in stages

A kind has finished moving when its old key leaves [CONFIG.md](../../../CONFIG.md). Privacy and Terms move in the same push as each switch (the standing rule): Privacy names every AI provider today.

| # | Stage | Needs | Ends with |
|---|---|---|---|
| 0 | **Paperwork, in parallel:** the GPU limit request; ~~NCMEC registration and~~ the NCMEC runbook (2026-12-29: no registration, the public form on notice); the hash-matching application; the lawyer questions | Alex's yes on AWS | — |
|   | *2026-12-23 (night): the counsel agent was asked for the NCMEC registration, the runbook, the hash-matching application and the lawyer questions, each prepared for one approval by Alex. The GPU limit request waits for Alex's choice of host.* | | |
| 1 | **The private path**, proven with a stand-in file. **Built 2026-12-23 (night)** for pictures and sounds | nothing | 18+ files have a home, a tag and a gate |
| 2 | **The GPU service:** the stack, the worker, the model list (name, source, hash, licence) with our copy of every file. First model: Z-Image-Turbo beside today's pictures | the GPU limit | pictures for everyone on our own box, if Alex prefers them |
|   | *2026-12-23 (late): the stack, the worker, the genai service's side and the first recipe (Z-Image-Turbo) are written and tested without a GPU. Not created: the GPU limit is still 0. [server/gpu-worker](../../../server/gpu-worker/README.md).* | | |
|   | *2026-12-27: AWS granted the GPU limit on 2026-12-24 (8 vCPUs, case 179807678500807, from the mail digest). The box is still not created; that is Alex's choice, with [the steps and the cost](../../../server/gpu-worker/README.md#before-the-box-is-created-alex-or-a-session-at-his-word).* | | |
| 3 | **18+ pictures:** Z-Image-Turbo first (Alex, 2026-12-29; Chroma1-HD is on the box too), the on-box checks, quarantine | stages 1 and 2, the reporting runbook, lawyer's answer on a hit | the first 18+ picture; Venice never needed |
| 4 | **Voice, music, sounds:** Kokoro on the game server; ACE-Step and MOSS-SoundEffect on the box. 18+ characters get a voice | stage 2 (Kokoro: nothing) | `ELEVENLABS_API_KEY` retired |
| 5 | **3D:** picture → TRELLIS.2 → optimizer. Explicit 3D follows from stage 3. Rig and animation after | stage 2, the two licence reads | `MESHY_API_KEY` retired, last |
| 6 | **Video**, when a feature asks for it (replays for Social Publication, the creative studio) | a 48 GB card for sound | a new kind |
| 7 | **Text**, looked at again | the box busy most of the day | — |

**Mana.** A draw is still real cost × 100. For our own models the cost is GPU seconds at the hourly rate, measured per job; whether idle time is shared out is a choice for stage 2 ([MANA_COSTS.md](../../../MANA_COSTS.md) changes then).

## For Alex to decide

1. **The GPU host.** ~~AWS EC2, stopped when idle (recommended); or Google Cloud Run; or Vast.ai.~~ **Settled (Alex, 2026-12-23): AWS EC2**, woken when a player arrives and asleep when the game is empty. Not Vast.ai. Google Cloud Run is the fallback. [How it was settled](#the-first-wait-decides-alex-2026-12-23-night). [The comparison](#where-the-gpu-lives).
2. **Text stays where it is for now** (recommended).
3. **Chroma first for 18+ pictures; Illustrious held back** until measured (recommended).
4. **The first wait.** Accept 2 to 3 minutes after a quiet spell, or keep today's providers as the fast path for worlds for everyone until use is steady.

**Decided 2026-12-28, the spend cap.** Alex asked whether the service can be capped at a maximum spend; the answer was 40 awake hours a month (about $39 of GPU time plus about $21 of disk, about $60 in all, against about $735 if it never slept). Alex: *"That's perfect 40 awake hours a month."* How it holds: [server/gpu-worker/README.md](../../../server/gpu-worker/README.md#the-spend-cap-40-awake-hours-a-month).

**Decided 2026-12-29, the machine and the cap.** AWS had no `g6.2xlarge` free in any zone of us-east-1 for over an hour (94 refused starts in us-east-1c, then a refused rebuild in each of 1b, 1d, 1a and 1f; a `g6.xlarge` in place was refused too). Alex chose to move the box, then "Yes, keep $60 a month": the box is now a `g5.2xlarge` (one A10G, 24 GB, about $1.21 an awake hour) in us-east-1d, and the cap is 32 awake hours a month instead of 40, so the ceiling stays about $60.

**Decided 2026-12-29, 18+ pictures.** Alex: Z-Image-Turbo is the first model (*"Z image is a great start"*); the apparent-age check is required; the generation itself steers to clearly adult subjects without the prompter saying so; no NCMEC registration, the public CyberTipline form on notice. The frame and the check are written into the worker and tested without a GPU; the judge model is not yet chosen or measured: [server/gpu-worker/README.md](../../../server/gpu-worker/README.md#18-pictures-the-frame-and-the-check).

**Measured 2026-12-28, the first box.** A warm Z-Image-Turbo picture takes about 10 seconds on the L4, the first one after a start about 30 (the model loads). From a stopped box the first picture took about 2.6 minutes, inside the 2 to 3 minute estimate. AWS also refused to start the box for 38 minutes that night (no machine free in its zone), which the plan had not counted on. Side by side on eight prompts, today's provider made the better picture on most. The numbers: [server/gpu-worker/README.md](../../../server/gpu-worker/README.md).

## For the counsel agent and Stief

- **Still needed:** the NCMEC reporting runbook (no registration: Alex, 2026-12-29, reports go through the public CyberTipline form on notice); hash matching for uploads; the age check vendor.
- **No longer needed for this path:** written answers from Venice (pictures) and ElevenLabs (adult speech). Anthropic's is only needed while Haiku rates 18+ content.
- **New questions for the lawyer** (38 to 43 in [docs/legal/2026-11-game-layer-pages.md](../../legal/2026-11-game-layer-pages.md#addendum-8-our-own-models-2026-12-23-a-plan-no-page-changed)).

## Sources (2026-12-23)

- AWS: [Acceptable Use Policy](https://aws.amazon.com/aup/); [EC2 instance quotas](https://docs.aws.amazon.com/ec2/latest/instancetypes/ec2-instance-quotas.html); prices from [doit.com](https://www.doit.com/compute/spot/us-east-1/g6.xlarge) and [holori](https://calculator.holori.com/aws/ec2/g6e.xlarge/us-east-1)
- Pictures: [Chroma1-HD](https://huggingface.co/lodestones/Chroma1-HD); [licence survey](https://effoma.com/blog/open-weights-image-generation-licenses-2026/); [Z-Image](https://arxiv.org/pdf/2511.22699v3)
- 3D: [ComfyUI: Trellis.2 and Pixal3D are now native](https://blog.comfy.org/p/trellis2-and-pixal3d-are-now-native); [3D models and licences](https://threejsresources.com/ai/models); [UniRig](https://github.com/VAST-AI-Research/UniRig)
- Music and sounds: [music models tested](https://www.it-jim.com/blog/best-open-source-ai-music-generator/); [ACE Music v1 Flash's licence](https://boppy.me/blog/ace-music-v1-flash); [MOSS-SoundEffect v2.0](https://studio.aifilms.ai/blog/moss-soundeffect-v2-open-source-sound-design); [local sound models](https://freakyjolly.com/best-local-text-to-sfx-ai-models/)
- Voice: [open TTS compared](https://www.beam.cloud/blog/open-source-tts); [Kokoro and others](https://micdrop.dev/blog/top-open-source-text-to-speech-models)
- Video: [VRAM floors](https://ltx.io/blog/open-video-model-vram-requirements); [models compared](https://www.thundercompute.com/blog/best-open-source-ai-video-generation-models)
- Text and checks: [open LLM table](https://computingforgeeks.com/open-source-llm-comparison/); [self-hosted moderation](https://www.spheron.network/blog/self-host-ai-content-moderation-pipeline-gpu-cloud/)
- Reporting: [18 U.S.C. § 2258A](https://uscode.house.gov/us/usc/t18/s2258A/)
- Hosts and managed services (night): Cloud Run [pricing](https://cloud.google.com/run/pricing) and [GPU support](https://docs.cloud.google.com/run/docs/configuring/services/gpu); [Google Cloud Acceptable Use Policy](https://cloud.google.com/terms/aup); Cloud Run [GPU best practices](https://docs.cloud.google.com/run/docs/configuring/services/gpu-best-practices) and [GPUs generally available](https://cloud.google.com/blog/products/serverless/cloud-run-gpus-are-now-generally-available); [SageMaker Asynchronous Inference, the announcement](https://aws.amazon.com/about-aws/whats-new/2021/08/amazon-sagemaker-asynchronous-new-inference-option); Vast.ai [pricing](https://docs.vast.ai/guides/pricing), [serverless pricing](https://docs.vast.ai/guides/serverless/pricing), [billing](https://docs.vast.ai/instances/billing); 4090 and 3090 prices from [getdeploying](https://getdeploying.com/gpus/nvidia-rtx-4090), [computeprices](https://computeprices.com/providers/vast/gpus/rtx4090) and [markaicode](https://markaicode.com/pricing/vast-ai-pricing/); [SageMaker Asynchronous Inference](https://docs.aws.amazon.com/sagemaker/latest/dg/async-inference.html)
- Most model facts above come from roundups, not the makers' own pages. Read each model card and licence file when its stage starts.

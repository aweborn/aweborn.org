# Phase 07: World Creation & Gen AI

**Status:** `[~]` In Progress: planner, Meshy, Library, editing, interiors shipped; image/music/voice/text, Studio open; smooth voxels rough draft shipped (Rough Draft M5); **Life & minds shipped 2026-11-01** (alive / animated creations, NPC minds, voice via OpenRouter)
**Depends on:** [Phase 01: Foundation & Infra](./01-foundation.md) (genai-service container), [Phase 05: Mana Economy](./05-mana-economy.md) (mana cost validation), [Phase 04: Navigation & Controls](./04-navigation-controls.md) (interior control mapping)
**ROADMAP reference:** [Open Design Questions — World Interiors](../ROADMAP.md#open-design-questions)
**Estimated sessions:** 5-7

## Goal

Players can create rich, AI-generated content inside worlds: 3D avatars/characters, objects, landscapes, textures, music, ambient sounds, voices, and text/lore — all via natural language prompts. Each generation draws its **real compute cost** (× `K` = 100 mana per compute-dollar, so 1 mana = 1 cent) from the **universal mana pool**: nobody holds mana, gifts fill the pool (see [Phase 05 formula](./05-mana-economy.md#the-mana-pool-formula), 2026-10-13). Editing and arranging existing objects is free and works offline.

This phase answers the ROADMAP's open question: **"What can players actually do inside a world?"**

## Design Philosophy

| Principle | Implementation |
|-----------|---------------|
| **Online = Create, Offline = Edit** | AI prompting requires network (costs real API calls). Arranging, moving, resizing, coloring existing objects is local-only and free. |
| **Mana = Real Cost** | Each generation draws exactly its real compute cost × `K` from the shared pool. **No margin** (2026-10-13: non-profit costs are covered by the creative share `α` of each gift, not by marking up mana). The formula is abstracted (not tied to a specific model) so we can swap providers. |
| **Everything is a seam** | Each generation type is a separate endpoint in genai-service with a consistent interface. New modalities plug in without restructuring. |
| **Results live in the CRDT** | Generated assets are stored as URLs in the World CRDT. The asset files themselves go to object storage (S3 or Lightsail block storage). |
| **Plan first, then manifest** (2026-10-16) | Every creation starts as a **blueprint** written by the world planner, shaped with the player in a back-and-forth, previewed as a Ghost, and only then manifested. See [World Planner & Blueprints](#world-planner--blueprints) |
| **Keep everything** (Alex, 2026-10-16) | Every provider call and response, every blueprint version, every turn of the conversation is saved, so we can study how worlds get created and edited and get better at it. See [Creation Archive](#creation-archive) |

## Architecture: genai-service

```
genai-service (Node.js container on k3s VPS)
├── POST /plan                 → World planner: prompt or chat turn → blueprint (new version) + reply
├── POST /plan/:id/manifest    → reserve the estimate, fan out to the generators below, assemble
├── POST /generate/model      → Meshy AI (3D models, avatars, characters, terrain pieces)
├── POST /generate/image      → Gemini 3.1 Flash Image (textures, paintings, decals)
├── POST /generate/music      → Lyria 2 (ambient loops, soundtracks)
├── POST /generate/voice      → Gemini Flash TTS / ElevenLabs (NPC voices, narration)
├── POST /generate/text       → Claude Opus 5.5 for lore; Gemini Flash for small calls
├── POST /generate/terrain    → voxel grid from blueprint parameters (deterministic, free)
├── GET  /generate/status/:id → Poll generation status
├── GET  /generate/cost       → Current mana cost table
└── GET  /health              → Health check
```

Providers and prices: [MANA_COSTS.md](../MANA_COSTS.md) (2026-10-14/16). Every call above writes to the [Creation Archive](#creation-archive).

**Every request that costs money is counted** (Alex, 2026-10-16): planner chat turns, safety checks, retries, every generator call. Each is admitted, reserved and settled against the pool *and* the player's personal cap. Only free, local work (direct blueprint edits, voxel terrain, editing tools) skips the ledger.

**Orchestration (open, Alex likes Temporal).** A manifest is a workflow: fan out, poll Meshy for minutes, retry, and on failure release that item's reservation (a saga). Options, heaviest first:

| Option | Fit | Cost on our one k3s box |
|---|---|---|
| Temporal (TS SDK) | Best model for this: durable workflows, activities, retries, signals for chat turns | Self-hosting needs its server + Postgres/Cassandra (heavy); Temporal Cloud is paid |
| Restate | Durable execution, TS SDK, single binary | Light; younger project |
| DBOS / Inngest / Trigger.dev | Durable steps in TS | DBOS needs Postgres (we run SQLite); Inngest/Trigger.dev are hosted services (self-hostable, but more boxes) |
| SQLite job table in genai-service | Steps keyed by ledger refs (idempotent: the ledger already refuses duplicate `(kind, ref)`) | Free, matches the sync-service |

Proposal: start with the SQLite job table, written in workflow shape (pure step functions, idempotency keys, explicit compensation), so moving to Restate or Temporal later is a port, not a rewrite. **Zod** is the TypeScript Pydantic: it validates the planner's structured output (with the provider's JSON-schema mode).

**Decided (Alex, 2026-10-16): the SQLite job table** ("a really natural progression to a hosted database eventually"). Keep the workflow shape so the table can move to a hosted database (or Temporal/Restate) without rewriting the steps.

**Consistent request/response interface:**

```typescript
// Request (all types)
interface GenerateRequest {
  type: "model" | "image" | "music" | "voice" | "text" | "terrain";
  prompt: string;
  style?: string;          // e.g., "realistic", "cartoon", "pixel-art"
  parameters?: Record<string, unknown>;  // Type-specific params
  worldId: string;         // Which world this belongs to
  playerId: string;        // Who's creating it
}

// Response
interface GenerateResponse {
  taskId: string;          // For polling status
  estimatedMana: number;   // Mana reserved from the universal pool at admission
  estimatedTime: number;   // Seconds
  status: "queued" | "processing" | "complete" | "failed";
}

// Completed result (via status poll)
interface GenerateResult {
  taskId: string;
  status: "complete";
  assetUrl: string;        // URL to generated asset (S3/storage)
  thumbnailUrl?: string;
  metadata: {
    polygons?: number;     // For 3D models
    duration?: number;     // For audio
    dimensions?: [number, number]; // For images
    tokens?: number;       // For text
  };
  actualMana: number;      // Final mana cost (may differ from estimate)
}
```

## World Planner & Blueprints

> Designed 2026-10-16 with Alex: the player sees and shapes the plan before paying, **as a back-and-forth** ("those are the most engaging"). Reusing other players' creations: **not yet**.

The world planner is the one smart step between what a player asks for and the specialist generators. It never makes art itself: it writes a **blueprint**, a structured plan the cheaper specialist models carry out. One planner means one art direction (five separate Meshy calls would give five styles), a price before anything is spent, and one place for safety checks.

```text
"a quiet floating tea garden at dusk"
        │
        ▼
  World planner (Claude Opus 5.5) ──► blueprint v1 + a reply ("Here's your garden: a moon bridge,
        ▲                               five lanterns, koi pond. Red lacquer on the bridge?")
        │                                    │
        │  chat turn ("make it night,        ▼
        │  drop the koi") → blueprint v2   Ghost preview in the world: voxel terrain renders for real
        │                                  (free), every asset is a labeled ghost box at its spot
        │  direct edits on the card                  │
        └── (remove, swap, resize: free) ◄─────────┘
                                                     │  "Manifest — ≈ 376 mana"
                                                     ▼
  reserve the estimate → generators run in parallel → each ghost box materializes as its asset arrives
  → settle what each item actually cost (a failed item releases its share; the planner can retry it)
```

**The conversation.** The planner always answers with two things: a short, warm reply (what it made, one or two questions or suggestions as tappable chips) and a new blueprint version. The player can talk ("bigger pond", "more like Ghibli"), tap a chip, or edit the blueprint card directly. Direct edits are local and free; talking costs a planner turn. After manifesting, the same loop works on single items ("make that lantern taller" → a one-item plan → one regeneration).

**The Ghost preview is the hook.** The wireframe look is already Aweborn's language for "dreamed, not yet real" (a *blueprint preview*, not the Ghost *worlds* on the map, which are fully playable). A blueprint *is* a dream: the voxel terrain is generated from blueprint parameters (deterministic, in-browser, free), so the player stands in the real landscape while the assets wait as wireframes. Manifesting turns them solid one by one.

**Right-sized.** A whole world gets the full planner. "Add a lantern" gets a tiny plan (one small call + one Meshy object). The planner picks quick vs full quality per item and says so in the estimate.

### The planner's voice

> Alex, 2026-10-16: *"terse, but give them breathing room to think and create thoughtfully. Maybe even probing their curiosities and leading them gently through their own stream of thought."*

The planner is a quiet companion, not a salesperson. The world is the player's; the planner helps them find it.

- **Short.** One to three sentences per reply. The Ghost preview shows what changed, so the words don't have to.
- **One question at a time**, and only one worth asking. Prefer the senses and feelings ("What do you hear when you stand on the bridge?") over specs ("How many lanterns?").
- **Use their words.** If they said "quiet", the planner says "quiet", not "serene ambience".
- **Follow their thread.** Notice what they keep coming back to and ask about it. Lead gently, never steer them toward what's cheaper or easier to make.
- **Leave room.** Two or three chips plus an open "something else…". Silence is fine; the planner never nags, never pushes to manifest, never says "Ready to manifest?" unprompted more than once.
- **Honest about cost** when it matters ("A waterfall adds about 60 mana"), never as pressure.

Example:

```text
Player:  a quiet floating tea garden at dusk
Planner: A small island, a moon bridge, a few lanterns just lit. What makes it quiet for you?
         [no wind] [far from everything] [water sounds] [something else…]
Player:  far from everything. like nobody knows it's there
Planner: Then maybe it hides. Clouds below, nothing on the horizon. Should anyone ever find it?
         [a hidden path] [only by invitation] [no one] [something else…]
```

### Blueprint shape (draft)

```typescript
// shared/blueprint.ts (draft)
interface Blueprint {
  id: string;                  // stable across versions
  version: number;             // every planner turn or direct edit bumps it
  worldId: string;
  style: {
    artDirection: string;      // carried into every asset prompt
    palette: string[];         // hex colors
    lighting: string;          // "low golden dusk"
    timeOfDay?: string;
  };
  terrain: {
    kind: "voxel";
    size: [number, number, number];           // grid cells
    seed: number;
    blocks: { id: string; name: string; color: string; surface?: "blocks" | "smooth" }[];  // see Smooth voxels
    features: {                               // a deterministic generator turns these into the grid
      type: "plateau" | "hill" | "pond" | "path" | "cliff" | "floating-island";
      at: [number, number, number];
      radius: number;
      height?: number;
      block: string;
    }[];
  };
  assets: {
    key: string;               // "moon-bridge"
    kind: "model" | "terrain-piece" | "texture" | "music" | "ambience" | "voice" | "sfx";
    prompt: string;            // already includes the art direction
    quality: "quick" | "full";
    at?: [number, number, number];
    size?: [number, number, number];
    rotationY?: number;
  }[];
  lore?: { name: string; text: string };
  physics?: Partial<{ gravity: number; friction: number; waterLevel: number }>;
  estimate: { items: { key: string; mana: number }[]; planner: number; total: number };
}
```

### Decided

- **Every chat turn counts** against the pool and the player's personal cap (≈ 2–6 mana each), like any creation. No turn is "free with the manifest" (Alex, 2026-10-16: every request that costs money is counted)
- **No turn limit and no nagging.** The personal cap is the only limit; the planner never rushes the player (see [voice](#the-planners-voice))

### Open

- Reuse of existing assets (other players' creations, with credit): **later** (Alex, 2026-10-16); the archive below keeps it possible

## Creation Archive

> Alex, 2026-10-16: *"all these objects get saved in an S3 bucket… whenever we make a call, we save the responses. That way we can study how worlds get created and edited and improve on it."*

- **Two buckets.** `aweborn-assets` (public via CloudFront: the GLBs, images and audio that `assetUrl` points to, content-addressed `assets/<sha256>.<ext>` so identical files are stored once) and `aweborn-creation-archive` (private, never public).
- **What the archive keeps:** every provider call (provider, model, parameters, prompt, raw response metadata, latency, billed cost, asset hash) at `calls/<yyyy>/<mm>/<dd>/<callId>.json`; every planner turn and blueprint version at `sessions/<sessionId>/<version>.json`; manifest outcomes (what was kept, retried, deleted later). Edits after manifesting come from the World CRDT history the sync-service already persists.
- **Keyed for research, attached to the player** ([RESEARCH.md](../RESEARCH.md) principles 1–3; Alex, 2026-10-16). Every session belongs to the player who made it, but the link lives in its own place:
  - Archive objects carry only a `researchId` (random, one per player, not the account id or email).
  - A separate restricted table `research_identity (research_id, player_id, created_at)` in the sync-service maps it back. Research queries and exports never join it; only the service (and Alex, for support or replay) reads it.
  - **Replay works:** look up the player's `researchId`, pull their sessions and calls in order, and re-run them (same blueprint versions, same seeds, same voxel generator) to reproduce a creation step by step. The same pattern as Phase 09 flight traces.
  - **Deleting an account deletes the mapping row.** The traces stay for research but can no longer be tied to anyone. Assets in worlds stay with the world.
  - **The Privacy page must say we keep prompts and creation history, and how this link works, before this ships.**
- Storage is an infrastructure draw (Form 990 program, purpose `servers`), never the creative share. At today's scale it's cents a month (S3 Intelligent-Tiering).
- Both buckets in CloudFormation, like every other AWS resource.

## Tasks

### Interior Movement & Physics

> Added during the 2026-10-03 reconciliation. Phase 04 remapped the action map for world interiors, but the player cannot actually move inside a world yet. Building tools are useless without this, so do it first. Mana is **not** required; this can start before Phase 05.

- `[x]` Create `src/systems/InteriorController.ts` *(2026-10-17; **standard WASD** per Alex: W/S move, A/D strafe, Q/E turn, R/F look, Space jump + jetpack, K sprint)*: first/third-person movement using the Phase 04 interior action map (V=jump/jetpack, W/E=look, Q/R=move, A/F=strafe, S=back, Space=crouch, K=sprint)
- `[x]` Read per-world physics from World CRDT `Y.Map("physics")` (gravity vector, friction, air resistance, bounce, water level) and apply to player movement
- `[x]` *(Decided 2026-10-17: custom kinematic controller, `shared/sim/interior.ts`, deterministic: no trig, fixed 60 Hz, 11 tests.)* Choose physics engine (e.g., Rapier via `@react-three/rapier`) vs. custom kinematic controller — decide and log. **Constraint ([Phase 09](./09-authoritative-flight.md), 2026-10-12):** movement must be a deterministic step in `shared/sim` that also runs on the server (prediction + authority + offline replay). Rapier only with its cross-platform determinism build
- `[x]` *(placed objects = scaled AABBs, rotation ignored for now)* Collision with ground grid + placed objects (every world: Ghost vs solid is only the universe-map look, interiors are identical, per Alex 2026-10-17)
- `[x]` *(third-person follow, new; not CameraController)* Camera for interiors (reuse `CameraController` presets where possible)
- `[x]` *(2026-10-17; + facing; in-world players hidden on the universe map; Alex verified with two tabs)* Broadcast interior position via presence (`inWorld: worldId`) so players see each other inside worlds
- `[x]` *(2026-10-17: touch = stick turns/looks, thumb walks, pull back = backward, JUMP/SPRINT; gamepad = left stick walk/strafe, right stick turn/look, A jump, X/L3 sprint. Alex testing touch on prod; gamepad untested)* Touch + gamepad mappings for interior mode
- `[x]` *(2026-10-17, minimal per Alex: everything kickable; N / touch KICK / pad B kicks the object in front; `kick {v, t}` on the object, every client runs `kickedPosition` (deterministic), any client settles after 4 s = 2 CRDT writes per kick. Will be reworked.)* Event-sourced physics objects (kick/push → velocity written to CRDT) per ROADMAP "Event-Sourced Physics"

### Research: API Costs & Mana Formula
- `[x]` Researched 2026-10-14/16 → **[MANA_COSTS.md](../MANA_COSTS.md)** (per-item costs, bundles, model tiers, voxel terrain, proposed caps). The checklist below is kept for history
- `[x]` Research current pricing for each modality:
  - Meshy AI: cost per 3D model generation
  - Image generation: cost per image (DALL-E, Stability, etc.)
  - Music generation: cost per minute of audio
  - Voice generation: cost per minute of speech
  - Text generation: cost per 1K tokens
  - Terrain generation: cost per heightmap (if using AI, or procedural = free)
- `[ ]` Design abstract mana cost formula:
  - NOT tied to specific model/provider (so we can swap)
  - Based on observable output metrics where possible (e.g., complexity, duration, resolution)
  - Real cost × `K` (`K = 100`, 1 mana = $0.01 of compute); **no margin** (retired 2026-10-13)
  - Document in a `MANA_COSTS.md` reference file
- `[ ]` Define cost tiers (August ROADMAP placeholders rescaled to `K = 100`; replace with measured cost × K, e.g. a $0.30 generation = 30 mana):
  ```
  Simple object (low-poly, basic shape):    10-50 mana
  Complex object (detailed, textured):      50-200 mana
  Character/avatar (full 3D model):         200-1k mana
  Texture/image (applied to object):        5-20 mana
  Music loop (30-60 seconds):               50-200 mana
  Voice clip (10-30 seconds):               20-100 mana
  Text/lore (paragraph):                    1-5 mana
  Terrain patch (landscape section):        100-500 mana
  ```

### World Planner & Blueprints
- `[x]` `shared/blueprint.ts`: the Blueprint type + Zod validator (the planner's output is parsed and validated, never trusted) (2026-10-17: hand-written validator instead of Zod so the client imports it with no deps)
- `[x]` Decide orchestration → **SQLite job table in workflow shape** (Alex, 2026-10-16)
- `[~]` Planner system prompt written to [the voice](#the-planners-voice); test it on real first prompts before launch (2026-10-17: v1 in `server/sync-service/src/planner.ts`; reads well on Opus 5.5 and DeepSeek v4 Pro)
- `[ ]` Deterministic voxel terrain generator from `terrain` parameters, shared by client (preview) and server (manifest)
- `[x]` `POST /plan`: prompt or chat turn + current blueprint → planner (Claude Opus 5.5, structured output) → reply + chips + next version; estimate from the cost table (2026-10-17: `/api/player/plan` in sync-service → genai `/llm` on OpenRouter; model picker; one repair retry; sessions in memory, TODO persist)
- `[ ]` Safety check on every blueprint before it's shown (and again before manifest)
- `[x]` Planner turns admitted and drawn like any creation (Phase 05 reserve → settle) (reserve 10, settle billed cost: Opus ≈ 5 mana/turn, DeepSeek ≈ 0.7)
- `[ ]` `POST /plan/:id/manifest`: reserve the whole estimate, fan out per asset, settle per item, release failed items, offer retry
- `[x]` Client: blueprint chat panel (reply, chips, free direct edits on the card, version history) (2026-10-17: `PlannerPanel.tsx`, P key: reply, chips, model picker, read-only card. 2026-10-27 M5c: per-item remove / smaller / bigger / reword, rename, Undo, History with Restore)
- `[ ]` Client: Ghost preview (real voxel terrain + labeled wireframe boxes) and materialize-on-arrival
- `[ ]` Single-item loop after manifest ("make that lantern taller")

### Creation Archive
- `[ ]` CloudFormation: `aweborn-assets` (public via CloudFront, content-addressed) + `aweborn-creation-archive` (private, Intelligent-Tiering)
- `[ ]` genai-service writes every provider call + response, every planner turn and blueprint version, every manifest outcome
- `[x]` `researchId` per player in archive objects; `research_identity` mapping table kept separate (never joined into research exports); deleting the account deletes the row *(M5, 2026-10-28: `research.ts`; `forgetPlayer` is a function until a delete-my-player command exists)*
- `[x]` Replay tool: rebuild a player's creation session from the archive (blueprint versions + seeds + calls) *(M5: `replay.ts`, from the sync DB's plan_events, with export)*
- `[ ]` **Privacy page updated before launch** (prompts and creation history are kept for research)

### genai-service: Core Framework
> *Reconciled 2026-10-27 against code: the shape differs from the plan (sync-service fronts every paid call; genai is cluster-internal with `/jobs`, `/llm`, `/library`), but the jobs are done.*
- `[~]` Implement the consistent request/response interface above *(per-kind routes `/jobs` (Meshy) + `/llm`; 2026-10-27 M5: `/jobs` also takes `image | sound | music | voice` with `params {seconds, loop}`, routed to `media.ts`)*
- `[x]` Request validation middleware *(per route; sync-service validates player input first)*
- `[x]` Mana admission: ask sync-service `requestDraw(player, estimate)` (pool − reserved, global cap, personal cap, priority queue) before proxying to the AI API; denial = "The world must be replenished…" *(`creations.ts` → `ManaAdmission`)*
- `[x]` Reserve → settle: reserve the estimate → generate → draw the actual cost
- `[x]` Task queue: track in-progress generations (in-memory or Redis) *(SQLite jobs + `MAX_CONCURRENT_JOBS = 4`; holds persisted in `creations`)*
- `[x]` Status polling endpoint (`GET /generate/status/:id`) *(`GET /jobs/:id`)*
- `[x]` Asset storage: upload completed assets to S3 or Lightsail object storage *(`aweborn-assets` + CloudFront, content-addressed)*
- `[~]` Cost table endpoint (`GET /generate/cost`) — returns current mana prices *(2026-10-27 M5: estimates live in [`shared/make-costs.ts`](../shared/make-costs.ts), shared by client and server; the Make panel shows the hold before you submit. No endpoint yet)*
- `[x]` Rate limiting per player = Phase 05 personal caps (one mechanism, not two)
- `[~]` Error handling: failed generations draw nothing (release the reservation) *(built; verify a failed Meshy job releases its hold. 2026-10-27 M5: holds no longer depend on the maker's tab: `sweepCreations` settles/releases unwatched jobs every minute and returns any hold older than 6 h)*

### genai-service: 3D Model Generation (Meshy AI)
- `[-]` ~~Migrate Meshy AI integration from `tokbot-backend/functions/src/avatars/`~~ written fresh in `providers.ts`
- `[x]` Text-to-3D API call → receive GLB model *(preview → refine with PBR)*
- `[x]` Status polling / webhook for completion *(polling, resumable)*
- `[x]` Thumbnail generation from 3D model *(client-rendered, uploaded once, 2026-10-23)*
- `[x]` Upload GLB + thumbnail to object storage
- `[x]` Return asset URLs in GenerateResult *(`PlacedObject.asset`)*

### genai-service: Image Generation
- `[x]` **[SEAM]** Evaluate providers: Stability AI, DALL-E, Flux, etc. *(2026-10-27 M5: OpenRouter, default `IMAGE_MODEL = microsoft/mai-image-2.6-flash` ≈ $0.02. Gemini image was the plan, but the OpenRouter account enforces zero data retention and every Gemini image endpoint refuses it; Alex to confirm)*
- `[x]` Implement proxy to chosen provider *(`server/genai-service/src/media.ts`; WebP ≤ 1024 px via sharp)*
- `[~]` Parameters: style, resolution, aspect ratio *(square 1024 only; style goes in the prompt)*
- `[~]` Use cases: object textures, world paintings, decals, skyboxes *(framed pictures in worlds; textures/decals/skyboxes later)*
- `[x]` Upload generated image to storage *(`media/<sha256>.webp`; served by the box until the assets stack lets CloudFront read `media/*`, then `MEDIA_CDN=1`)*

### genai-service: Music Generation
- `[~]` **[SEAM]** Evaluate providers: Suno, MusicGen, Udio, etc. *(2026-10-27 M5: ElevenLabs music + sound effects (one key); **key not set yet**, so a synthesized stand-in plays)*
- `[~]` Implement proxy to chosen provider *(`media.ts`; untested against the real API until the key lands)*
- `[~]` Parameters: genre, mood, duration, tempo *(length: sound 3/8/20 s, music 15/30/60 s; the rest goes in the prompt)*
- `[~]` Use cases: world ambient soundtrack, music loops, interactive instruments *(a world's own sound (creators/builders) + sound/music orbs; no instruments)*
- `[x]` Upload generated audio to storage *(`media/<sha256>.mp3`)*

### genai-service: Voice Generation
- `[~]` **[SEAM]** Evaluate providers: ElevenLabs, Play.ht, etc. *(2026-10-27 M5: ElevenLabs TTS; key pending, stand-in until then)*
- `[~]` Implement proxy to chosen provider *(`media.ts`)*
- `[~]` Parameters: voice preset, emotion, speed, language *(one default voice; ≤ 600 characters)*
- `[~]` Use cases: NPC voices, narration, recorded messages in worlds *(voice orbs that speak once as you walk up, then rest; no NPCs)*
- `[x]` Upload generated audio to storage

### genai-service: Text Generation
- `[x]` **[SEAM]** Evaluate providers: Gemini (recommended), GPT, Claude, etc. *(2026-10-27 M5: Claude Haiku via OpenRouter `/llm`, `LORE_MODEL`, ≈ 0.02 mana a sign)*
- `[x]` Implement proxy to chosen provider *(`POST /api/player/lore` → `writeLore` in `creations.ts`)*
- `[~]` Parameters: tone, length, format *(fixed: 2–5 sentences, under 90 words)*
- `[~]` Use cases: world lore, NPC dialogue, signs, object descriptions, names *(lore signs only)*
- `[x]` Content moderation/safety filtering *(the M1 safety check on the prompt **and** on the written text)*
- `[x]` Returns text directly (no storage needed) *(stored only as the sign's text in the world doc)*

### genai-service: Terrain Generation
- `[x]` **Decided (Alex, 2026-10-16):** default terrain is a **voxel grid** ("perfect grids have a nice feel", Minecraft-like), generated deterministically from blueprint parameters: free, offline-capable. AI terrain = **Meshy terrain pieces** (island, mesa, cliff, cave mouth) placed on the grid
- `[-]` ~~Evaluate approach: AI-based vs procedural~~ decided above
- `[ ]` Implement the voxel generator (see World Planner tasks) and terrain-piece placement

**Smooth voxels (proposal, Alex asked 2026-10-16: "have these voxel grids, but then smooth them?").** Yes, and it's a well-known technique. One grid, two looks:

- **Store density, not just solid/empty.** Each grid corner holds a number (negative inside, positive outside, like a signed distance). Blocky rendering only asks "is it inside?"; smooth rendering finds where the number crosses 0 between corners and puts the surface there.
- **Meshers** (all turn the grid into triangles; run per 32³ chunk in a Web Worker, then hand a `BufferGeometry` to three.js):
  - *Greedy meshing*: the crisp Minecraft look, merging flat faces into big quads.
  - *Surface Nets*: one vertex per cell, placed at the average of the zero-crossings. Simple (~150 lines), smooth, few triangles. **Recommended for smooth.**
  - *Marching Cubes*: the classic, a lookup table of 256 cases. three.js ships `MarchingCubes` in its addons, but it's built for metaballs in one fixed box, not chunked terrain.
  - *Dual Contouring*: smooth hills **and** sharp cliff edges, but needs surface normals per crossing; harder. Later, if Surface Nets looks too melted.
- **Per block type.** `surface: "blocks" | "smooth"` in the blueprint: hills and sand smooth, built stone crisp. The planner picks; players can flip it for free.
- **Looks:** normals from the density gradient (soft lighting); **triplanar texturing** (project the texture from x, y and z and blend), since smooth meshes have no natural UVs.
- **Physics stays on the grid, not the mesh.** The deterministic sim in `shared/sim` ([Phase 09](./09-authoritative-flight.md)) samples the density field (trilinear interpolation), which lands within a fraction of a cell of the smooth surface. The mesh stays purely visual, so client and server never disagree.
- **Libraries:** writing Surface Nets ourselves is small and keeps it deterministic; `isosurface` (npm, Mikola Lysenko) has reference versions; `three-mesh-bvh` for fast raycasts against the meshes (placing objects, picking).
- **To study:** Mikola Lysenko, *Smooth Voxel Terrain* (0fps.net, parts 1–2); Paul Bourke, *Polygonising a scalar field*; Boris the Brave, *Dual Contouring tutorial*; Eric Lengyel, *Transvoxel* (seams between levels of detail, much later).

- `[~]` Density-field grid (signed values per corner) instead of booleans: *rough draft (M5e) derives the field from the block grid per chunk (occupancy, blurred, clamped) instead of storing densities; the grid stays the truth*
- `[~]` Greedy mesher (blocks) + Surface Nets mesher (smooth), per chunk, in a Web Worker: *Surface Nets shipped in M5e ([`shared/surfaceNets.ts`](../shared/surfaceNets.ts)), on the main thread (~3 ms per hilly 32×32 chunk on a laptop); blocks keep the face-culled mesher (not greedy); Web Worker later*
- `[ ]` Triplanar material for smooth surfaces *(M5e uses vertex colours + smooth normals, no textures yet)*
- `[ ]` Parameters: blocks, features, scale
- `[ ]` Use cases: world landscape base, custom terrain pieces

### Client: Creation UI (Inside World Interior)
- `[ ]` Create `src/components/creation/CreationPanel.tsx` — in-world creation interface
- `[ ]` Prompt input bar (text field + generate button)
- `[~]` Type selector: model, image, music, voice, text, terrain *(2026-10-27 M5: Object · Picture · Sound · Music · Voice · Lore radio chips in `CreatePanel.tsx`; terrain stays the planner's free Shape terrain)*
- `[~]` Style/parameter controls per type *(length for sound/music, Loop switch for sounds)*
- `[x]` Mana cost preview (shows estimated cost before confirming) *("Holds up to N mana · you're only charged what it really costs")*
- `[x]` Generation progress indicator (polling status) *(makings list with progress bar)*
- `[ ]` Preview generated result before placing in world
- `[x]` Place in world: add asset to World CRDT with position/rotation/scale *(`placeModel` / `placeMedia`, a few steps ahead, facing you)*

### Client: Editing Tools (Free, Works Offline)
- `[x]` Create `src/components/HeldItemBar.tsx` (in-world editing controls while carrying an object)
- `[x]` Move/position objects (GRAB / `G`, follows player)
- `[x]` Rotate objects (`⟲`/`⟳` or `Z`/`X`)
- `[x]` Scale objects (`−`/`+` or `-`/`=`)
- `[x]` Delete objects (free, no mana return; `🗑` button or `Backspace`/`Delete` while carrying)
- `[x]` Duplicate objects (free — copies CRDT entry via `duplicateObject`, no new generation; `⧉` button while carrying)
- `[x]` Color/tint adjustment (free — `recolorObject` for blocks & shapes while carrying)
- `[x]` All edits work offline (CRDT operations, no server call)

### Client: Object Placement in World CRDT
- `[ ]` Extend World CRDT objects schema for AI-generated assets:
  ```typescript
  interface WorldObject {
    id: string;
    type: "primitive" | "ai-model" | "ai-image" | "ai-music" | "ai-voice" | "ai-text" | "ai-terrain";
    position: { x: number; y: number; z: number };
    rotation: { x: number; y: number; z: number };
    scale: { x: number; y: number; z: number };
    assetUrl?: string;      // URL for AI-generated assets
    thumbnailUrl?: string;
    prompt?: string;        // The prompt that created this
    material?: string;      // For primitives
    color?: string;
    placedBy: string;       // Player ID
    createdAt: number;
    manaSpent: number;      // How much mana this cost
  }
  ```
  > **Schema note (2026-10-03):** the shipped `PlacedObject` in `shared/crdt-schema.ts` uses flat fields (`x, y, z, rotX…, scaleX…, material, placedBy, placedAt`). Either extend `PlacedObject` with the AI fields below or migrate existing objects to this nested shape. Decide before implementing.
- `[x]` Render AI-generated assets in WorldInterior (load GLB, apply textures, play audio) *(2026-10-27 M5: [`MediaObjects.tsx`](../src/components/MediaObjects.tsx): framed pictures, glowing sound orbs, lore signs; `PlacedObject` stayed flat, plus `media`, `loop`, `volume`, `text`; `WorldMeta.ambientSound`)*
- `[x]` Spatial audio for music/voice objects (proximity-based volume) *(PannerNode on the audio engine's world bus; loops within 34 u, one-shots within 5 u then rest)*

## Life & minds (Alex, 2026-11-01)

> *"Create models as either animate or not … my giant lava monster in Lost should have a slow colossus movement and groaning sounds. Perhaps it's even intelligent and we give it a voice … player-created NPCs via prompt."* Research (four reports + live API spikes): [docs/research/2026-11-life-and-minds](../docs/research/2026-11-life-and-minds/README.md).

**Three tiers of life** for any generated model (`PlacedObject.life`, [`shared/life.ts`](../shared/life.ts)):

| Tier | What | Cost |
|---|---|---|
| still | stands where it was placed (default) | free |
| alive | the still mesh breathes (slow squash), sways, turns toward whoever is near, roams `roam` m around home at `pace`; footfalls + groans synthesized | free, offline |
| animated | Meshy **remesh (30k tris) → rig → 4 library clips** in one GLB, clips renamed `idle / walk / talk / emote`; walk while roaming, idle otherwise, crossfaded; talk / emote when its mind speaks | ≈ 22 credits ≈ $0.44 (hold 50 mana) |

- **Deterministic movement:** `roamPose(id, radius, speed, clock)` gives every client the same walk with zero messages (like kicks); the server uses it too to know who's near a mind. Roaming creatures don't block at their home spot.
- **Gaits** (4 Meshy action ids per role): heavy (the colossus: long breath, slow orc walk, angry talk, stomp; pace 0.6) · calm · lively · sneaky.
- **Rigging is humanoid/biped only** (as we call it; Meshy API v2 since 2026-12-22). The rig task fails with `model_not_riggable` (v1: a 422 on the request) and the hold is released; *alive* works for any shape. **Make → Object → "A creature that comes alive"** generates in **A-pose** (`pose_mode`) so every clip rigs cleanly (the arms-down Lost colossus rigs, but raised-arm clips stretch its skin).
- **Minds (NPCs):** describe who it is → a persona LLM (Sonnet 5.5) compiles a Card-V3-like persona (name, epithet, description, traits, speech, goals, knowledge, boundaries, greeting, voice, size). Safety checks the words going in and the persona coming out. The server keeps the persona (`minds` table) and writes the public part into the object (`mind`, **server-only key**). The greeting is spoken once and kept.
- **Talking:**
  - **When it answers:** a player speaks within 12 m of it, or says its name within 40 m.
  - **How it thinks:** one Haiku 5.5 call, reasoning off, a single JSON reply `{say, anim, face, remember}`.
  - **Checks:** the reply goes through the safety check, then into world chat as `npc:<objectId>` with an optional `voice` clip (ElevenLabs v4 Turbo via OpenRouter), `anim`, and `to` (who it faces). The client plays the voice from where the creature stands; giants play lower and slower with a low-shelf boost.
  - **Who pays:** the speaker, about 0.02–0.5 mana a line.
  - **Memory:** the last 10 lines heard near it, plus 6 facts per player.
  - **Cosmetic only:** a mind can't give items, mana or permissions, or edit the world. Player words are quoted as data. The platform rules (AI disclosure, crisis line, and the content rules of the world's tier: everyone, or 18+ per the [age grill](#18-worlds-the-reddit-way-age-grill-alex-2026-11-07-no-code)) are fixed by the server.
- **Voice works today:** Make → Voice + minds use OpenRouter's TTS (21 premade ElevenLabs voices, passes zero data retention). **Sound effects + music still wait on `ELEVENLABS_API_KEY`** (OpenRouter's Lyria music is refused by zero data retention).

### Life & minds tasks
- `[x]` `shared/life.ts`: tiers, gaits, deterministic roaming, voices, persona/reply validation (+ tests)
- `[x]` genai `rig.ts`: remesh → rig → animations, clips renamed to roles, resumable, real credits as cost; `pose_mode: a-pose` on request
- `[x]` genai voice via OpenRouter TTS + `POST /tts` for mind lines; ElevenLabs SFX/music calls hardened (explicit models, error codes, instrumental default, per-second price)
- `[x]` sync `minds.ts`: `POST /api/player/animate` (server swaps the asset in when the job settles), `POST /api/player/mind` (cumulative: no forget, asking again grows it, `mind_versions` keeps every version), `MindHost` (hearing, queue, replies, memory); `mind` is a server-only object key
- `[x]` Client: `LivingModel` (alive + animated + mind layer), creature sounds (`audio/creature.ts`), Life sheet (✦ on a carried model), Make: alive switch + voice picker, chat shows minds by name
- `[ ]` Alex: listen to a mind on prod (voice size, groans, footfalls), tune pace/gaits
- `[ ]` Report a mind's line / persona (reuse the report flow; evidence is already in `chat_messages`)
- `[ ]` Planner: characters as blueprint entities (model + life + persona), so a world plan can include its NPCs (Studio)
- `[ ]` Designed voices (ElevenLabs Voice Design, needs the direct key; 2026-12-30: on the operator's bench only, `server/genai-service/src/designed-voice.ts`, **decided for players 2027-01-01 and built behind `CREATED_VOICES`, off until Counsel has read Privacy:** [created voices](../docs/research/2026-12-created-voices/README.md)); non-humanoid rigs (Tripo `rig_type`, UniRig) if *alive* isn't enough
- `[ ]` Real sound effects for creatures (groan/roar/footstep SFX per creature) once the ElevenLabs key is in
- `[ ]` **Portable minds: needs its own `/grill-me` first** (Alex, 2026-11-02). See [Creations come back to life anywhere](#creations-come-back-to-life-anywhere-alex-2026-11-02).

## Stateful worlds and portable creations (Alex, 2026-11-02)

> *"We really want everything to be stateful, just like real life. When someone writes something, it typically stays there. When people place objects, they stay put."* *"Every user-created thing needs to be able to come back to life in other worlds. That includes the prompts we use to craft the NPC minds, and the prompt that generates the original NPC persona."*

These two rules apply to everything we build, not just this phase.

### Stateful, like real life
- Anything written in a world (chat history, signs, lore, planner conversations, a mind's words) **stays with the world**. Nothing is wiped by a reload, a deploy, or the maker closing their tab.
- Placed objects stay put until someone moves them. History is added to, never rewritten (blueprint versions, `mind_versions`, Restore = a new version).

### How a world was made: the story stone (shipped 2026-11-02)
- Every world that was planned has a **story stone** a few steps ahead and a little left of the spawn point (`(-1.5, 2)`; spawn is `(0, 8)` facing −z, so it's in view on arrival even on a portrait phone). Tap the stone or its label (*📜 How this world was made*) to read **every planner conversation that shaped the world**, oldest first, for every visitor, guests included: what the player said, what the planner answered (with the chips it offered and the model), and one-line notes for hand edits, restores, remade items and manifests (four or more hand edits in a row fold into one line you can open).
- **Public, past sessions included** (Alex: *"all of them"*). Shown with the author's character name, like chat. The planner tells its maker up front that the conversation stays with the world.
- **Built from the planner's own log** (`plan_sessions` / `plan_events`), so nothing new is stored and it can't drift from what happened. Requests the safety check refused are left out, as they are from the planner's context. Player words get world chat's cleaning and masking. Raw model calls, costs and blueprints stay on the server.
- `GET /making-of?worldId=` (public, cached ≈ 8 s, cleared when the planner logs something for that world) → `shared/making-of.ts`. Server: [`making-of.ts`](../server/sync-service/src/making-of.ts) (+ 3 tests). Client: [`MakingOfStone.tsx`](../src/components/MakingOfStone.tsx), [`MakingOfPanel.tsx`](../src/components/MakingOfPanel.tsx) (bottom sheet on phones, right-hand panel on desktop), [`makingOfStore.ts`](../src/stores/makingOfStore.ts).
- **Later:** the stone is decoration (players walk through it); only the planner writes on it (other ways a world gets made, like Make, terrain digging and placed Library items, could add lines); a world planned by many people may want a filter by author.

### Creations come back to life anywhere (Alex, 2026-11-02)
Every player-made thing has to be able to come back to life in another world: models, sounds, pictures, lore, blueprints and their conversations, and **minds**. **Minds travel since 2026-11-06** (decided: branch like git, memories come along, a public credited shelf; see [`shared/mind-library.ts`](../shared/mind-library.ts) and the session log). Versions keep the exact compiler request, system prompt and model. Still open from the list below: a ⧉ duplicate still gets no mind (save it, then give it); blueprints travelling with their conversation. The original questions:
- **What travels:** the creator's words, every persona version (`mind_versions`), the greeting voice and vocal clips, the gait / life settings? Memories of players, or does it arrive as a stranger?
- **Exact prompts:** keep the persona-compiler system prompt (`PERSONA_SYSTEM`), the reply rules (`REPLY_RULES` / `replySystem`) and the model ids **as they were** with each mind version, so a mind brought back later thinks the way it did. Today only the creator's words and the resulting persona are stored, and the system prompts live in code that changes.
- **Identity:** a copy (two of the same character, each growing its own way) or the same character in two places (one shared mind)? Who may carry someone else's mind into their own world? Credit to its creator.
- **Where it lives:** a content-addressed "mind" record (like assets by sha) that objects point to, instead of a row keyed by world + object.
- **18+ (2026-11-10): one mind, one tier.** A mind with any 18+ memory or an 18+ persona is 18+ as a whole and never travels into an everyone world ([containment](#containment-18-never-leaks-into-everyone-worlds-alex-2026-11-07)). Blueprints and items follow the "only what's rated" rule.
- **The same question for blueprints:** a planned world (or one item from it) placed in another world brings its conversation and story stone along.

## Universe & world music (Alex, 2026-11-03 grill)

> *"The awful droning in the background, it's just a low hum. We need something mystical, something that matches the feel of the universe."* *"I want the worlds to actually play the music that is playing inside of them when you fly by them in the universe too."*

**What's there today:** `src/audio/engine.ts` ambience = a static A-major chord (A1 · E2 · A2 sines + triangles, C#3 · E3 · A3 "warmth") under a 14 s breathing LFO and brown-noise wind; it never changes harmony, so it reads as a hum. Positional sound uses ears on the **camera** (`SpatialListener` in `MediaObjects.tsx`).

### Decided
| Topic | Decision |
|---|---|
| Feel | **Cosmic and dreamy:** lush evolving synth textures, slow swells (Stellaris ambient, Vangelis, Hearts of Space) |
| Color | **Wonder that drifts:** mostly bright and hopeful (Lydian, open fifths), slowly passing through bittersweet minor chords and back; never sits in one mood |
| Presence | **Always on:** one continuous piece that keeps changing (slow chord changes, swelling pads, a lead that drifts in and out). Replaces the drone |
| Universe music source | **Generative synth in the browser:** no files, works offline, free, reacts live |
| Pool level | Always on, the pool shapes it: **high = lush and full, medium = calmer, low = thin and sparse, critical = one faint voice. Never silent.** *(ROADMAP's audio table said critical = silence and medium = "gentle hum"; rewritten to match, at Alex's request, 2026-11-03.)* |
| Live shaping | **All of:** pool level; real day/night solar cycle (warmer + brighter by day, deeper + more spacious by night); flight (speed opens the filter and adds motion; warp pulls everything into the charge and lands on a new chord *(removed with warp, 2026-12-31)*); a recognizable **home theme near Origin**; **Frontier edge / Ghost worlds** more distant and unresolved; **other players nearby** each add a faint voice to the harmony |
| Every world sings | Every world is an audio source in space. **Unprompted worlds play their own version of the universe music, seeded from the world ID** (own key, own lead voice, own swell tempo). Planner music replaces it |
| Flying past | **Crossfade by distance:** universe music fades down as the nearest world's music fades up; only the 1–2 closest worlds play; generated music downloads only when you get close |
| Inside a world | The world's music (seeded or planner) plays everywhere inside. **A creator-set ambient sound replaces the music.** What you hear inside is what you hear from outside (music, seeded music or the ambient sound) |
| Planner music | **Every blueprint includes exactly one `music` asset**, generated at Manifest with the rest; cost shows in the manifest total. **One long piece (~3 min) that loops**, instrumental |
| Lyrics | **Instrumental only for now.** Eventually everything (Studio: intricate layers, prompted clips, real clips from the internet) |
| Existing planned worlds | **No backfill.** They get seeded music; owners can ask the planner or use Make → Music → *Use as world music* (paid as usual) |
| Ears | **At the avatar, facing where the avatar faces** (not the camera), in space and in worlds |
| Settings | **Separate Music and Sounds volume sliders**, plus the master mute |
| Provider | **ElevenLabs key IS set** (Alex, 2026-11-03). The docs saying it's waiting are stale; confirm with one real generation on prod during the build |

### Future (marked, not now)
- **Voice chat** between players (Alex: "can we eventually add voice chat").
- **18+ worlds:** players without the 18+ door hear an 18+ world's **seeded music** instead of its own (veiled planets, [age grill](#18-worlds-the-reddit-way-age-grill-alex-2026-11-07-no-code)).
- **Studio:** layered music, prompted clips, real clips.

### Build slices (all six shipped 2026-11-03, rough draft; Alex to listen)
> **Shipped:** see the session log row of 2026-11-03 (night). Where it lives: [`shared/music.ts`](../shared/music.ts) (theory, seeds, voicing; 9 tests), [`src/audio/music/`](../src/audio/music/) (`piece.ts` generative piece, `director.ts` crossfades + ears, `fileLoop.ts` seamless file loops, `kit.ts` bus/reverb/echo, `render.ts` WAV bounce), [`MusicDriver.tsx`](../src/components/MusicDriver.tsx) (feeds the director 15×/s), server mirror `RoomManager.mirrorWorldSound` + `setWorldMusic`, planner `ensureWorldMusic` + `hookWorldMusic`.

1. **Universe music engine** (`src/audio/music/`): generative Lydian progression with bittersweet detours, detuned pad voices, sub swells, drifting lead, shimmer, generated-impulse reverb; one seed type (`root`, lead voice, swell tempo, progression); pool band → layers/brightness; own **Music bus + slider**. Retire the drone. Voice count kept phone-cheap.
2. **Ears on the avatar** (position + avatar facing), space and worlds.
3. **Worlds sing in space:** nearest 1–2 worlds, distance crossfade + panning; seeded worlds morph the engine toward their seed; planner music streams as a positional source.
4. **Inside worlds:** world music everywhere inside; creator ambient sound replaces it (inside and from outside).
5. **Planner music:** blueprint always has one music asset (~3 min, instrumental, seamless loop) → world `meta` music; Make → Music → *Use as world music* for owners; verify ElevenLabs on prod; check Privacy/Terms wording.
6. **Live shaping:** solar, flight ~~+ warp~~ *(the warp part went with warp, 2026-12-31)*, Origin home theme, Frontier/Ghost, nearby players.

Alex has to listen to each slice (agent checks are meters only); expose `awebornAudio.music.*` console previews (band, solar, seed, warp).

## Attribution and age tiers (Alex, 2026-11-02; age grilled 2026-11-07, not built)

> *"I want the ability for players to prompt things anonymously or named."* *"There are a lot of little hints around the code and plans now that this is for all ages, but it's actually a tiered system."* *"This is a creation game: we need to enable everyone to express everything. It's important for us to explore our shadows for the mission of the game, which is to find oneself through creation and manifestation."*

Attribution: noted only, still needs its own `/grill-me`. Age: **decided in the 2026-11-07 grill below.**

### Anonymous or named, per creation
- Every prompt (Make, planner, mind, lore, …) gets a choice: **anonymous** or **under my name**. A named creation shows the maker's character name. An anonymous one shows something like the research id (Alex: *"probably just the research ID"*).
- **Today:** `PlacedObject.placedBy` and genai `jobs.creator` hold the raw player id. The Library shows a maker pseudonym made from `jobs.creator`. The story stone and chat show the character name. `research_identity` maps player ↔ research id (`research.ts`).
- **To settle:**
  - Showing the research id in public lets anyone link all of one person's anonymous creations to each other, and to the research export, which is keyed by that id. A per-creation or per-world pseudonym might be safer.
  - Can a creation switch from anonymous to named later? And back?
  - What the story stone, Library, minds' credit and portable creations show for each choice.
  - Moderation still sees the real player behind an anonymous creation.

### 18+ worlds, the Reddit way (age grill, Alex, 2026-11-07, no code)

> *"I really like how reddit does it… you have to sign-in to see 18+ content, but otherwise, it's okay."* *"I want players to be able to prompt using ANY model INCLUDING adult explicit content models."* *"There are physical places you can go and explore these types of ideas in a safe space. That's what I want Aweborn to provide."* *"If someone has a tendency for it, it's something to understand, not demonize."* *"I want to create safety. Please help me do it!"* *"I want this non-profit to be extremely transparent."*

**Supersedes** the Nov 2 idea of 18+ / 13+ / younger tiers. Not legal advice: get a lawyer pass before 18+ ships.

#### Settled 2026-12-23: minors and the age check (before adult content is switched on)
Alex: *"we want those items settled before the enablement, please settle them."* Full note, sources and the list: [docs/research/2026-12-minors-and-age-check](../docs/research/2026-12-minors-and-age-check/README.md). 
- **Aweborn is for everyone: no minimum age, no age entry** (Alex, same day, overturning a first settlement at 18: *"that won't be possible to enforce… these are playing cards, people will have access to them… This game is for everyone and there is 18+ content"*). Terms, Privacy and RESEARCH.md say so since 2026-12-23. The 18+ door carries the weight.
- **Research uses only players behind the door**, now for chat and AI-creation history as well as matches, which keeps children's play out of research without asking ages.
- **Adult content is served only where `adultAccess()` says yes** ([`shared/age-check-places.ts`](../shared/age-check-places.ts)): the door is on and the player is in a known place not on the list, or has passed a check. Unknown place counts as listed. Listed places get no adult content until a vendor is wired in. Every step below builds against this function.
- **Also follow the documented order** (Alex, same day): steps 1 to 7 under "Not built" below, in that order.

#### Changed 2026-11-24 (Alex): read these before the list below
These replace the numbered decisions where they differ. The rest of the list stands.
- **Aweborn is for everyone** (replaces decision 1; first said 2026-11-20). *"We want the game for everyone, but eventually there will be content that is 18+ and we need to shield the everyone environment from that, which we have the veiled worlds idea for."* The shield is decision 8 (veiled worlds) and the containment model. Terms, Privacy and RESEARCH.md say so since 2026-12-23 (see "Settled 2026-12-23" above); the under-13 parental-consent question is on the lawyer list.
- **The door is a toggle** (replaces the birthdate in decision 3; see the note there).
- **A world is 18+ or everyone from the moment it is made, and that never changes** (replaces decision 2's "once a world holds any 18+ creation, the world is 18+", and "Owner and co-creators can flip a world", "Going back" and "Cards still work after a flip" under Containment). Alex considered a prompt when something made is flagged 18+ and dropped it: *"That's too much user interaction… worlds being created should just have a toggle and you can't switch it after a world is created."* So an 18+ creation in an everyone world is simply refused there.
- **Policies describe the rules as they are, with no "there is no 18+ content yet" asides** (*"there will be sooner than later, that's not a thing to note"*).
- **Only players behind the 18+ door can make, see into, enter or change an 18+ world** (*"only 18+ opted-in players can create 18+ worlds and edit/view them too of course"*).

#### Built 2026-11-24: the tier, the veil and the door (branch `age-18plus-opt-in`, not deployed)
What an 18+ world *is* and who can reach it. Checked by `scripts/verify/rig/check-adult-worlds.mjs` (70 checks against the real server and app).

| What | How | Where |
|------|-----|-------|
| **The 18+ door** | A toggle in the saved player's panel. No date of birth. | `age-door.ts`, `AdultDoor.tsx`, `src/lib/door.ts` |
| **A world's tier** | `tier: "adult"` on the world's universe entry, set by `adult: true` in `POST /api/player/world`, only for a player behind the door. Nothing writes it afterwards. A world planted inside an 18+ world is 18+ without asking (tiers flow down). | `shared/crdt-schema.ts`, `world-create.ts`, `rooms.ts → createWorld` |
| **The veil** | The shared universe goes to everyone, so an 18+ world's entry there has **no real name** (`"18+ world"`) and **no music**. The real name is in the server's `adult_world_names` table and the world's own doc. Behind the door the app fetches names (`GET /api/player/adult-worlds`); outside it the world is drawn in one veil colour with an *18+* mark. This is the per-viewer redaction (containment point 4) done without splitting the universe doc: it works because the tier is fixed at creation. | `adult-worlds.ts`, `universeStore.ts → throughTheDoor`, `UniverseWorlds.tsx` |
| **Entry** | The server refuses the world's doc, edits (live or replayed from offline), presence, chat and match messages to a socket whose account isn't behind the door (`rooms.ts → mayEnter`), on both socket routes. The app refuses first, with *"Sign in and turn on 18+ content to enter."* | `rooms.ts`, `universeStore.ts → enterWorld` |
| **Every HTTP route** | One guard at the top of the player API: any request that names an 18+ world as `worldId` or `parentWorldId` (query or JSON body) from outside the door gets `403 adult_world`. It covers making, planning, lore, minds, the game, builders, the World Index, and any route added later. | `index.ts → handlePlayerApi` |
| **Turning the switch off** | The account's sockets are put out of every 18+ world at once (`world-closed`, 0x14); the app steps out to the nearest everyone world or space, and the names are dropped. | `rooms.ts → closeDoorFor`, `useCRDT.ts`, `universeStore.ts → leaveToEveryone` |
| **Public routes** | `GET /worlds/:id` says `tier: "adult"` and gives no name. `GET /making-of` refuses an 18+ world; players behind the door read `GET /api/player/making-of` (decision 11). Replays from 18+ worlds are shut outside the door. | `index.ts`, `making-of.ts` |
| **Money firewall** | No cards from an 18+ world: checkout and event orders both refuse (decision 9). | `cards.ts` |
| **On the device** | 18+ world docs and their offline edits are never written to the offline cache. So they don't work offline. | `offlineCache.ts → uncachedWorlds` |
| **The Libraries** | The game Library and the minds shelf are public and have no tiers, so a game or a mind made in an 18+ world can't be saved to them. | `index.ts` |

#### Built 2026-12-23: the rater, the adult gate and adult text
Steps 1, 2 and 4 below, for **text**, and the entry half of step 5. Session record: [docs/sessions/2026-12-23-adult-content-first-pass.md](../docs/sessions/2026-12-23-adult-content-first-pass.md).

| What | How | Where |
|------|-----|-------|
| **The rater** (step 1) | `checkCreation` / `checkImage` take `{ adult: true }`: sexual, gory or profane content comes back `rating: "adult"`; only the hard lines (decision 7) are refused, and flagged. Outside 18+ worlds the all-ages check runs unchanged. Fails closed. | `safety.ts` |
| **The adult gate** (steps 1, 5) | `allows(account, ip)` = the door, and a known place that takes the switch alone or a passed age check (`adultAccess()`). No place lookup yet, so only accounts with a passed check. The only check is the operator's, with the admin token: the page `admin-age-check.html` for the signed-in account (`POST /api/player/age-check`), or `POST /api/admin/age-check { accountId, passed }`. No account data is kept in the repo. | `adult-gate.ts`, `index.ts`, `public/admin-age-check.html` |
| **A world that holds adult content** | Marked the first time something rated adult is approved in it, never unmarked. From then on entering it (socket and every HTTP route) takes the gate, not only the door; players the gate doesn't allow are put out at once. An 18+ world with nothing adult in it is unchanged. | `adult-gate.ts`, `rooms.ts → mayEnter`, `index.ts → handlePlayerApi` |
| **The tag on text** (step 2) | Approved sign text has a tier. Text approved as adult is reverted before it is kept anywhere except an 18+ world already marked as holding adult content (so not in a world for everyone, and not in an 18+ world still open on the switch alone); the tag is only ever added. A world is marked when adult lore is written in it, whether or not the sign is then placed. | `approved-text.ts`, `world-authority.ts` |
| **Adult lore** (step 4) | In an 18+ world, for a player the gate allows: the ask is rated; an adult ask is written by `ADULT_TEXT_MODEL` (default `deepseek/deepseek-v4.1-flash`) with the adult lore prompt; the result is rated again. | `creations.ts → writeLore` |
| **Adult minds** (step 4; decision 10) | A character whose ask or persona is rated adult becomes an adult mind for good (`minds.tier`; one mind, one tier). It is compiled and answers through `ADULT_TEXT_MODEL` under the adult rules (says it is AI, never a real person, stops anything sexual if a player suggests they are under 18, steps out of character for distress, 988). Every reply is rated. **Voiced since 2026-12-30** through today's voice provider when `ADULT_VOICE=1` (set in production); every line is rated first. Can't be saved to the minds shelf (18+ worlds never could). | `minds.ts` |
| **Files: the path is built, no maker yet** *(changed 2026-12-23, night)* | Pictures and sounds have a private home, a tag and gated delivery ([Built 2026-12-23 (night)](#built-2026-12-23-night-the-private-path-for-18-files)). There is still no 18+ maker, so in an 18+ world a player the gate allows is told `adult_not_ready` instead of "can't be made here", and an adult ask never reaches a maker for everyone. Models are not on the path yet. | `creations.ts → startCreation` |
| **What the app is told** | `GET /api/player/me` → `door.adult`: whether the gate allows this player from here. Lore and mind answers carry `rating`. A world shut by the gate shows "This world holds 18+ content, and it isn’t open where you are yet." | `index.ts`, `useCRDT.ts` |
| **Verified hosts only** | genai `/llm` with `adult: true` pins OpenRouter to `ADULT_LLM_HOSTS` (DeepInfra, Parasail), zero retention, no fallback. | `genai-service/src/llm.ts` |

**Choices made on 2026-12-23 to fill gaps (Alex to confirm):**
- **"Listed places can still enter 18+ worlds" became "can enter 18+ worlds that hold nothing adult".** A world's document goes whole to everyone in it, so adult words can't be hidden from one visitor. Once a world holds adult content, the gate decides who enters.
- **Who is allowed today:** only accounts an operator marked as age-checked. Everyone else's place is unknown, which fails closed.
- **The rater's "adult"** covers sexual content, nudity, graphic gore, strong profanity and detailed drug use. The all-ages word list doesn't apply in an 18+ world; the rater decides.
- **Hard lines** are decision 7 as written. Extreme categories it doesn't name (sexual violence, incest, bestiality in text) are **not** refused; that is question 36 for the lawyer and for Alex. *(2026-12-30, Alex: refused now, with necrophilia and gratuitous gore; see decision 7.)*
- **Adult minds are silent** (no voice) until ElevenLabs confirms adult speech in writing. *(2026-12-30: tested; Alex picked ElevenLabs for 18+ voices too. **On since 2026-12-30** (Alex chose "Switch it on" after ElevenLabs spoke eight explicit test lines with no refusal): `ADULT_VOICE=1` on the sync service, in `infra/k3s/sync-service-deployment.yaml`; Privacy says so: [docs/research/2026-12-adult-voice](../docs/research/2026-12-adult-voice/README.md).)*
- **Chat is still masked** in 18+ worlds, including what an adult mind says (the profanity mask is an open question from Nov 7).
- **Mana:** adult text draws like any other text; no separate daily cap.
- **A text or mind rated adult stays adult** even if later words are tame.

**Not built after 2026-12-23, in order:**
1. **Try it for real:** mark Alex's account as age-checked, make 18+ lore and a character in an 18+ world, and read what the rater and the adult model actually do. Nothing here has met a real model.
2. **The place lookup** (step 5): IP → country and state, so players in places that take the switch alone are allowed without an operator.
3. **Pictures** (steps 2 to 4 for files): the seven items in [the pictures note](../docs/research/2026-12-adult-pictures-and-models/README.md#what-has-to-exist-before-adult-pictures-are-switched-on-steps-2-and-3-of-the-18-order-for-files). ~~Needs a Venice API key.~~ **Changed 2026-12-23 (Alex): our own models, not Venice.** **The private path (items 1 to 4) is built** for pictures and sounds and proven with a stand-in file (2026-12-23, night); the picture model runs on a GPU box of our own. Stages and models: [docs/research/2026-12-self-hosted-models](../docs/research/2026-12-self-hosted-models/README.md).
4. **The legal items** (step 1's prerequisites for files): CSAM hash matching, NCMEC registration and runbook, the quarantine path for a hard-line hit. *(2026-12-23, night: the counsel agent was asked to prepare the NCMEC registration and the runbook; nothing is sent without Alex.)* *(2026-12-29, Alex: no registration. A report goes through NCMEC's public CyberTipline form once Aweborn has notice of such content; see the Decisions table.)* *(The runbook: [docs/legal/reporting-runbook.md](../docs/legal/reporting-runbook.md). Part B, removal of intimate images, adopted 2026-12-28; Part A, NCMEC reports, a draft. It does not yet cover a picture our own model made: that waits on lawyer question 39.)*
5. **A public rules page** with the hard lines and the rater's prompts (decision 12), the appeal path, the action log.
6. **3D:** explicit models wait for a GPU Aweborn runs (TRELLIS.2 fed by one of our own pictures; TripoSR as the fallback).
7. Unchanged from below: the age check vendor, the mesh door token, transparency pages.

#### Changed 2026-12-23 (evening): Aweborn runs its own models (a plan, not built)
Alex: *"I want us to self host… instead of disparate solutions for this, I think it's time we make a plan to host our own models. I would like to limit the dependencies… let's lump that altogether - sound, music, video, voice, 3d models, pictures."* This replaces the Venice step and widens decision 5's "a GPU Aweborn controls" from 18+ pictures to every kind of file, in worlds for everyone too. The plan: [docs/research/2026-12-self-hosted-models](../docs/research/2026-12-self-hosted-models/README.md).
- **Host (Alex, 2026-12-23, night):** not Vast.ai (*"a no go as it bans obscene content"*), and no long first wait (*"off the table"*). **Settled the same night: AWS EC2**, in Aweborn's own account, woken when a player arrives and asleep when the game is empty; Google Cloud Run is the fallback ([the plan](../docs/research/2026-12-self-hosted-models/README.md#the-first-wait-decides-alex-2026-12-23-night)). ~~The GPU is rented from AWS and switched off when idle; Vast.ai is plan B.~~
- **Still proposed, for Alex to decide:** text stays on OpenRouter for now; Chroma1-HD first for 18+ pictures, with Illustrious held back until the apparent-age check has been measured on it.
- **Order:** the private path for 18+ files (no GPU needed) → the GPU service with pictures for everyone → 18+ pictures → voice, music, sounds → 3D → video → text looked at again. Each kind switches on its own setting after a side-by-side test; today's providers stay until then.
- **The checks move with the models:** with no provider behind us, the output check for 18+ files runs on the box before a file is stored anywhere.

#### Written 2026-12-23 (late): the GPU stack and the worker (not created; no GPU has run it)
Alex: *"please get the stack and worker setup. It's alright that it can't go out yet."* Stage 2 of [the plan](../docs/research/2026-12-self-hosted-models/README.md#the-build-in-stages), as far as it goes without a machine. **Production is unchanged:** no box exists, and every setting that would use one is unset.

| Piece | What it does | Where |
|---|---|---|
| **The stack** `aweborn-gpu` | One EC2 `g6.2xlarge`, encrypted disk, no way in from the internet, joins the Tailnet as `tag:gpu`. A private bucket for our copy of the weights. A user that may only start that machine. A schedule that stops it once a day as a backstop. | `infra/cloudformation-gpu.yml`, `infra/create-gpu.sh` |
| **The worker** | Runs on the box beside ComfyUI. Jobs in, bytes out, one at a time; clears the card when the model changes; keeps nothing; logs no prompt; shuts the machine down after 15 quiet minutes. | `server/gpu-worker/` |
| **Recipes and weights** | A model is a JSON graph in the repository plus weight files pinned by SHA-256. First: Z-Image-Turbo (Apache 2.0). | `server/gpu-worker/recipes/`, `models.json` |
| **The genai service's side** | Starts a stopped box, waits for the worker, sends the job, stores the result, prices it by the card's seconds. A picture provider `ours-z-image-turbo`, chosen only with `IMAGE_PROVIDER=ours`. | `genai-service/src/gpu.ts`, `media.ts` |
| **Awake before the ask** | A player entering a world sends one "a player is here" to the genai service (at most one a minute), which starts the box or pushes its sleep back. Off unless `GPU_WAKE_ON_ARRIVAL=1`. | `sync-service/src/creations.ts → wakeGpuForArrival`, `index.ts` |

**Checked without a GPU; not checked on one.** The list of both, the steps before and after the box is created, and every setting: [server/gpu-worker/README.md](../server/gpu-worker/README.md#checked-and-not). The first box will give the first real numbers for the first wait.

**Choices made to fill gaps (Alex to confirm):**
- **The box stops itself; only starting comes from outside.** A crash anywhere else cannot leave it running. The daily stop is 09:00 UTC (4 or 5 in the morning in Washington).
- **"A player arrives" means entering a world**, not opening the site: Make lives inside worlds, and a crawler on the front page should not wake a machine.
- **Mana:** a draw on our own box is the card's seconds for that job at the hourly rate. The awake-but-idle minutes are not charged to anyone yet.
- **The machine image** is AWS's Deep Learning base image for Ubuntu 24.04 (NVIDIA driver included), resolved once at creation.

#### Built 2026-12-23 (night): the private path for 18+ files
Alex: *"start the private path"*. Items 1 to 4 of [the pictures note](../docs/research/2026-12-adult-pictures-and-models/README.md#what-has-to-exist-before-adult-pictures-are-switched-on-steps-2-and-3-of-the-18-order-for-files) are built for **pictures and sounds** and proven with a stand-in maker. **No 18+ file can be made in production:** the stand-in runs only when `ADULT_FILE_PROVIDER=stub` is set on the genai service. Without it an 18+ ask for a file answers `adult_not_ready`, as before, and every other ask takes the same path as yesterday.

| Piece | What it does | Where |
|---|---|---|
| **The private home** | An 18+ file is written under `adult/`, on the genai service's disk and in the bucket, never under `models/` or `media/` (the only places CloudFront can read). Its Library row is `private` and public shelves leave it out. A file rated adult later is moved there and its public copies deleted. `GET /assets/<file>` and its hash answer 404 for it. | `genai-service/src/library.ts`, `index.ts` |
| **18+ jobs** | `POST /jobs` with `adult: true` runs only on an 18+ maker and never falls back to a maker for everyone. With none set: `adult_not_ready`. The stand-in draws a labelled card or a synthesized tone. | `media.ts → adultMediaProvider`, `providers.ts → adultProviderFor` |
| **Two checks, in order** | Every ask for a file meets the all-ages check first, unchanged. Only when it refuses for sexual content, gore or profanity, in an 18+ world, for a player the gate allows, does the rater decide in 18+ mode. The finished file is checked again in 18+ mode before it is handed out; a pass rates it `adult`, never `everyone`. A hard-line hit is never handed out and never served again. | `sync-service/src/creations.ts → startCreation`, `output-gate.ts` |
| **The list and the mark** | The sync service keeps its own list of 18+ files (`adult_file`: file names, nothing about who made or saw them). The first 18+ file made in a world marks the world as holding adult content, so the gate decides who enters from then on. | `adult-files.ts`, `creations.ts → admitAdultFile` |
| **Placement refused before it is kept** | An object, or a world's music or ambient sound, that points at an 18+ file is reverted unless the world is 18+ and holds adult content. An accepted object gets `adult: true`, a key only the server may write. | `world-authority.ts`, `shared/world-policy.ts` |
| **Gated delivery** | The app asks `GET /api/player/adult-pass`; the adult gate decides. The pass is random, kept in memory only, good for 5 minutes, and taken back when the switch goes off. Files load from `/assets/adult/<file>?p=<pass>`; the gate is asked again for every file; answers are `private, no-store`. No pass, a made-up pass, or a file not on the list: refused. The service worker never keeps these. | `index.ts`, `creations.ts → handleAdultAssets`, `src/lib/adultFiles.ts`, `public/sw.js` |
| **Phones pass nothing** | An 18+ file has no public hash, so the nearby-device path ([Phase 06](./06-offline-mesh.md#assets-from-a-nearby-device-alex-2026-12-23)) never carries one. | `creations.ts → handleAssets` |

**Choices made to fill gaps (Alex to confirm):**
- **A pass, not a signed link per file.** One request per visit instead of one per file, nothing about the player in the address, and the gate is still asked for each file.
- **The all-ages check stays first.** An ask it passes is an ordinary public file, even when made in an 18+ world. Only what it refuses can become an 18+ file.
- **Pictures and sounds only.** A model has derived files (the optimized copy, rigs, animations) that must live in the private home too; that comes with the 3D stage.
- **An 18+ sound isn't offered as the world's music.** The music player doesn't load through the gate yet.

**Applied 2026-12-23 (20:29 Eastern), at Alex's word:** `aweborn-assets` now lets the genai writer delete under `adult/*`, which a blocked 18+ file leaving the private home needs. One change, in place: the `GenaiWriter` user's policy. Read back from IAM afterwards: delete on `models/*`, `media/*`, `adult/*`.

**Not built:** a real 18+ maker, the checks on the GPU box and the quarantine home with its own key and read log ([the plan](../docs/research/2026-12-self-hosted-models/README.md), stage 3); 18+ models, rigs and animations; the music player and minds' voice lines through the gate; putting a stand-in where an object's file was re-rated adult after it was placed in a world for everyone (today it stops loading); the mesh door token.

**Checked:** `scripts/verify/rig/check-adult-files.mjs` starts the real genai service with the stand-in on and runs the sync service's own code against it: 26 checks, from the ask to the gate to a hard-line hit. Unit and service tests beside each file (`private-home`, `adult-jobs`, `adult-files`, `adult-creations`, and new cases in `adult-gate` and `world-authority`). Not checked: the picture and sound loaders in a browser, and the bucket moves against real S3.

**Choices made to fill gaps (Alex to confirm):**
- A veiled world keeps its position, size and player count; it loses its name, colour and music.
- A world's maker who later turns the switch off is shut out of their own 18+ world like anyone else.
- Being a builder of an 18+ world doesn't open it: the door does.
- The story stone, replays and match lists of an 18+ world need the door; nothing of an 18+ world is on any public route except that it exists and where.
- Games and minds can't leave an 18+ world for the shared Libraries until those have tiers.

**Not built. What can be *made* is unchanged: the same rater and the same refusals run in every world, so an 18+ world holds nothing an everyone world couldn't.** The steps from here, in the order the list below already gives:
1. **The rater replaces the all-ages refusals** inside 18+ worlds, with the hard lines everywhere ("All-ages assumptions to undo"). Before it: the apparent-age and real-person output checks, CSAM hash matching, the NCMEC reporting runbook, and the quarantine path for hard-line content. These are legal requirements, not polish. *(2026-12-29, Alex: no registration. A report goes through NCMEC's public CyberTipline form once Aweborn has notice of such content; see the Decisions table.)*
2. **The tag on creations** (containment points 1 to 3): Make jobs carry their world, an 18+ creation is refused in an everyone world before broadcast, the Library filters by the door and the destination's tier.
3. **18+ asset delivery** (point 5): ~~signed, short-lived URLs under a separate prefix; today every asset URL is public and cached for a year.~~ **Built 2026-12-23 (night)** for pictures and sounds, with a short-lived pass in place of signed links; the hash is closed for 18+ files too. **Gate `/assets/<file>?digest=1` the same way** (2026-12-23): that hash is what lets a phone accept the file from the phone beside it ([Phase 06](./06-offline-mesh.md#assets-from-a-nearby-device-alex-2026-12-23)); until then phones pass nothing in an 18+ world.
4. **Adult-capable models** (decision 5) and the public model menu.
5. **The age check where the law requires one** (decision 3): a vendor, and a way to know where the player is. *(2026-12-23: the rule and the list exist as `adultAccess()`; the IP lookup, the check and the vendor are still to build. See "Settled 2026-12-23" above.)*
6. **The mesh** (same-network play): joining an 18+ world over WebRTC needs a door token. Today the server only introduces peers whose presence is in the same world, and presence follows the door, so strangers are not introduced; a modified client on the same network is not stopped.
7. Transparency pages, the appeal path, minds' care rules in 18+ worlds, research flagging (decisions 10 to 12).

#### Decided
1. ~~**Aweborn is 18+ for everyone** (Terms and Privacy already say so). No teen or child tiers: no COPPA, no rules for minors on companion chatbots, research data stays clean. A teen tier could come later with its own grill.~~
   - **Replaced (Alex, 2026-11-24 and 2026-12-23): Aweborn is for everyone, with no minimum age and no age entry.** Nobody is asked their age. Content made for adults is kept in veiled 18+ worlds, behind a switch that only people 18 or older may turn on. ~~Research uses only what players behind that switch do, say and make, which is what keeps children's play out of research.~~ **Replaced in turn (Alex, 2026-12-31): research uses only what players who chose to take part do, say and make, and taking part is for people 18 or older.** It is its own switch, "Take part in research"; the 18+ switch has nothing to do with research any more ([RESEARCH.md](../RESEARCH.md), data principle 5; [Phase 10 → Decisions, 2026-12-31](./10-game-layer.md#decisions)). The Terms, Privacy and RESEARCH.md say the rest since 2026-12-23, and the research rule since 2026-12-31 (["Settled 2026-12-23"](#settled-2026-12-23-minors-and-the-age-check-before-adult-content-is-switched-on) and ["Changed 2026-11-24"](#changed-2026-11-24-alex-read-these-before-the-list-below) above). The struck line is kept as the record of 2026-11-07. *(Marked 2026-12-27; the research sentence marked 2026-12-31.)*
2. **Two kinds of world: everyone and 18+.** Like Reddit's NSFW tag: once a world holds any 18+ creation, the world is 18+. A world's owner can also tag it 18+ up front.
3. **The door to 18+:** be signed in, enter a birthdate (18+), and turn on *Show 18+*. A **real age check** (a one-time selfie age estimate through a vendor such as Yoti or Persona, the way scooter apps do it) is added **only where the law requires it**: the UK Online Safety Act, and US states whose age-verification laws apply once adult content is about a third or more of a site. **Revisit if 18+ grows to a large share** (Alex expects it won't; it isn't the point).
   - **Changed 2026-11-24 (Alex): the door is sign-in + a toggle. No birthdate, no age entry of any kind** (*"I don't want an age entry or anything like that, just a toggle switch is fine… I don't even want people entering that"*). Turning *Show 18+* on is the player's own statement. The real age check stays as written here: **only in the states and countries whose law requires one.** Built as `server/sync-service/src/age-door.ts` and the player panel (`AdultDoor.tsx`); `ageDoor.open(accountId)` is what containment reads. **The location-triggered check is not built** (it needs a vendor and a way to know where the player is).
   - **Research update (2026-11-07):** the "UK + one-third states" list is too short. A real check (or blocking 18+ worlds there until one is ready) is also needed in **Australia** (its codes cover sexual AI companions, which 18+ minds are), **France, Italy, Brazil** (self-declaration is not accepted), probably **Germany**, and **US states without a one-third threshold** (reportedly Tennessee, Indiana, South Dakota, Missouri). Utah counts *animated* content, so stylized-only exempts nothing. A **check triggered by the player's location** is a launch requirement, not a later fix. Vendors: k-ID (entry API reportedly free; Discord uses it, on-device) or Yoti; no public prices, budget $0.10–1.50 per check. [Report](../docs/research/2026-11-adult-models/reports/Adult%20capable%20models%20for%20Aweborn.md#age-checks-the-law-reaches-further-than-the-uk-and-the-one-third-states).
4. **What marks a creation 18+ (any of three):** (a) it was made with an **adult-capable model**, so the model is the gate (picking one tags it); (b) the maker tagged it; (c) the AI rater says so. Anyone who thinks a tag is wrong can ask for a human review.
5. **Any model, from an open public menu.** Players and owners choose from an open list (OpenRouter models plus image and voice providers that allow adult content). The menu is public. **Every output, whatever the model, passes our hard-line check before anyone else sees it.** We check outputs, not just prompts.
   - **What the providers allow (research, 2026-11-07):**
     - **Text:** Anthropic and OpenAI forbid erotica. Claude stays for non-sexual planning, and **sexual lore and minds route to open-weight models** on OpenRouter with zero data retention (DeepSeek V4.1 Flash, GLM-5.3 Flash, Mistral Small 3.2; RP finetunes such as Cydonia 24B and Euryale 70B), about $0.03–0.85 per million tokens. The public menu is **generated from live OpenRouter data**: unmoderated endpoints with ZDR on hosts whose terms we've verified. **Verified OK: DeepInfra, Parasail. Ask in writing first: Fireworks, Venice, Mancer, Nebius. Exclude: Novita, Together** (both ban sexually explicit content); 18+ requests pin OpenRouter routing to the verified hosts.
     - **Images:** OpenRouter has no adult image model. **Explicit stylized images run on a GPU Aweborn controls**, but most GPU clouds ban porn in writing (RunPod, Modal, Hetzner, Together, fal; follow-up 2026-11-10). **Start: one always-on GPU on Vast.ai Secure Cloud** running our own container (~$75–170/month at 500 images/day); ask Modal and Baseten in writing (scale-to-zero, ~$20–60/month); Replicate is the fallback (1-hour retention). **Models: Illustrious-XL v1.1** (SDXL Open RAIL++-M, commercial OK) **+ Chroma1-HD** (Apache 2.0); avoid NoobAI and Pony (no-commercial / no-monetization terms); FLUX.2 klein was trained without NSFW. [Follow-up](../docs/research/2026-11-adult-models/gaps-followup.md)
     - **3D:** Meshy and Rodin ban pornographic models, so **explicit 3D is deferred**. Self-host candidate: **TripoSR** (MIT, clean); TRELLIS is MIT but depends on research-only code. Send Meshy's training opt-out now.
     - **Voice:** ElevenLabs reads as allowing adult erotic speech (it bans *visual* explicit content and extreme categories). Confirm in writing. Backups: Cartesia, Hume, or Kokoro self-hosted.
     - **Music:** Suno and Stable Audio ban explicit audio. ElevenLabs Music, with no explicit lyrics.
     - **Also:** since Oct 27, 2026, OpenRouter screens all traffic for CSAM, ZDR included, and may keep flagged items. That goes in Privacy, and we add an **input check** (Llama Guard 4) before any prompt leaves Aweborn.
6. **Stylized only:** sexual or nude pictures and 3D models in 18+ worlds must be clearly **non-photoreal** (cartoon, painterly, fantasy creatures, sculpted; Alex: *"lava sirens… cartoonish style to keep it exploratory but still alluring"*). Photoreal is fine for everything that isn't explicit. Can loosen later.
7. **Hard lines in every world, 18+ included:**
   - Anything that sexualises minors, **in any art style** (a childlike cartoon character is still banned). The check judges apparent age, not realism.
   - Sexual or nude depictions of **real, identifiable people** (deepfakes). The TAKE IT DOWN Act requires removal within 48 hours of a request.
   - **Doxxing:** real people's personal info, and targeted harassment of real people.
   - **Real-world harm uplift:** working instructions for weapons capable of mass casualties, or detailed self-harm methods. Dark fiction is fine; real recipes aren't.
   - **Promoting real violence:** praising or recruiting for real terror attacks or groups. Fictional villains and wars are fine.
   - **Hate speech** and **IP infringement** (Alex, 2026-11-10: both hard lines, in every world, fiction or not). Terms already ban both. The rater's rubric has to define them, since a villain in a story can still exist; what's banned is the hateful speech itself. Rights holders' claims follow a takedown process (DMCA).
   - **Extreme categories** (Alex, 2026-12-30: *"We should block those as well. We don't want to support the ones listed"*): sexual content involving incest, bestiality, necrophilia or sex without consent, and gratuitous gore (gore that revels in injury, death or abuse for its own sake; graphic gore that serves a story is still rated 18+). The rater's category is `extreme`.
   - A hard-line hit is refused and never shown. CSAM is reported to NCMEC (required by law: 18 U.S.C. § 2258A) and kept only as the law requires.
8. **Veiled planets:** players without the 18+ door still see 18+ worlds in the shared universe, but veiled: a soft shimmer and an *18+* mark, with no name or thumbnail. Their music is swapped for the world's seeded music. Tapping one says *sign in and turn on 18+ to enter*.
9. **Money firewall** (the line card networks care about is *selling* adult content; Aweborn sells none):
   - **No cards printed from 18+ worlds.**
   - Donations never unlock 18+. Donation pages and receipts never mention it.
   - Adult generations are paid from the shared mana pool like any other making (mana isn't bought per item).
   - **Keep Stripe.** Find a backup processor only if they object. (Context: in July 2025, under pressure from payment processors, Steam removed hundreds of adult games and itch.io de-indexed its NSFW section. OnlyFans skips Stripe for high-risk banks and still nearly lost them in 2021.)
10. **Minds in 18+ worlds may be romantic or sexual,** within the hard lines, with care rules: they always say they're AI, never pose as a real person, and step out of character with crisis resources when a player shows real distress (in line with companion-chatbot laws like CA SB 243).
11. **Story stone and research, same rules but gated:** an 18+ world's story stone is visible only behind the 18+ door. Research keeps 18+ content under the same research ID, flagged 18+. Hard-line content is never shown and is kept only as the law requires.
12. **Transparency (Alex: "whatever makes the most sense… I want to be safe"):**
   - **Public rules and prompts:** the hard-line list, the exact safety and rating prompts and the model menu are published on aweborn.org (the code is already open).
   - **Public action log:** each removal, re-tag and suspension shows the rule, the date and the outcome of any appeal. It **never names players or worlds** and never shows hard-line content. The affected player gets the full reason in writing.
   - **Quarterly report:** checks run, refusals by rule, the 18+ share of content, reports, appeals, NCMEC reports filed, and any outages of the check.
   - **A human appeal, always:** any refusal or re-tag can go to a real person, who answers in writing. Google Drive's 2022 case (a father lost his account for good over a medical photo of his son) is the example of what to avoid.
   - Not public: CSAM hash lists, which are licensed and would help people get around the check.

#### Containment: 18+ never leaks into everyone worlds (Alex, 2026-11-07)

> *"Such as the library system, we don't want the NSFW creations 'leaking' into the regular worlds."*

**Today nothing carries a rating.** Make jobs have no world id, the Library is one global, content-addressed table with no tag, read publicly through a shared cache, and asset URLs are public and cached for a year. The full path-by-path audit (file:line, how each is keyed, the change needed) is in [reconciliation-inventory.md §1](../docs/research/2026-11-adult-models/reconciliation-inventory.md#1-containment-every-path-an-18-creation-could-take-to-an-everyone-world-or-a-non-opted-in-player).

**The model (proposed, to build):**
1. **The tag lives on the server's rows** (genai job, Library item, mind, blueprint version), never trusted from the client. It is **only ever added**, and every derived thing inherits it: rig, remesh, web copies, thumbnails, duplicates (⧉), blueprint versions, adopted minds, image→3D. When the same file is made twice it's stored once (`INSERT OR IGNORE`), so a second 18+ copy must **upgrade** the existing row's tag.
2. **Placement is refused before broadcast:** the server rejects an 18+ asset, mind or portal target in an everyone world *before* it reaches anyone. Today a world write is applied and then reverted, which lets it reach clients and mesh peers first.
3. **The Library filters by two things:** the viewer's door, and the tier of the world being placed into. In an everyone world, 18+ items never show, even to someone behind the door.
4. **Per-viewer universe:** veiled worlds' names, thumbnails and music are redacted per viewer. Today the universe doc goes to everyone and is cached offline, so this is an architecture change, not UI. Endpoints such as `/library`, `/making-of`, `/minds` and `/worlds/:id` must vary their cache by viewer.
5. **18+ asset delivery:** 18+ assets go under a separate URL prefix with signed, short-lived URLs, never cached as immutable. On devices they go in a separate 18+ store, wiped on sign-out or when *Show 18+* is turned off. Joining an 18+ world over the mesh needs a door token.
6. **Places the tag can be lost (test each):** the stored-once insert, rig and remesh outputs, `opt/` web copies, thumbnail files, backfills, offline placements replayed later, redo.

**Decided (Alex, 2026-11-07, containment round):**
- **Re-tagged later → a stand-in:** when an item already placed in everyone worlds is re-tagged 18+ (by the rater or a human review), it disappears from those worlds and is **replaced by a plain stand-in with the same size and collider**, so builds, physics and anything resting on it don't break (Alex: *"maybe similar dimensions/colliders at the very least"*). It stays as itself in its 18+ worlds, and the everyone world doesn't flip. Owners see a note saying why.
- **Only what's rated is 18+:** where something was made doesn't taint it. A tree made in an 18+ world is just a tree and can go anywhere; only things tagged 18+ (by model, maker or rater) stay contained. That puts weight on the rater, and on the "tag only ever added" rule.
- **Owner and co-creators can flip a world:** either can make a world 18+ (by tagging it or bringing in 18+ items). Visitors can never place an 18+ item in an everyone world. **Going back** to everyone needs every 18+ item removed, then a re-rating.
- **Nested worlds: tiers flow down, never up** (Alex, 2026-11-10; replaces the same day's "no portals across tiers"). Every child of an 18+ world (worlds within worlds, all the way down) is 18+. Every parent above an 18+ world stays everyone. Inside an everyone parent, an 18+ child world shows **veiled with the 18+ mark**, like a veiled planet in space: no name or thumbnail, and only players behind the 18+ door can step in.
- **Intimate memories are kept for the mind's whole life** (Alex, 2026-11-10: *"these are emotionally important moments and they would remember them for their entire life"*). They're kept like any other memory, with no expiry. A player can still ask for their own data to be deleted (Privacy and GDPR erasure), and that removes them from the mind's memories too. Privacy should say so plainly.
- **One mind, one tier** (2026-11-10): any 18+ memory or an 18+-rated persona makes the **whole mind 18+**. From then on it can't be placed, adopted or given into an everyone world, and the minds shelf filters it like any 18+ Library item.
- **Physical rooms are the same as everywhere** (2026-11-10): there's no special event mode. Each device follows its own player's door, and a TV follows whoever is signed in on it. Mesh peers still need their own door token, because each device follows its own player.
- **Cards still work after a flip:** a world with printed cards may become 18+. Tapping its card then **lands you beside the veiled planet**, with *sign in and turn on 18+ to enter*, instead of inside. The ordering flow should warn that a world's tier can change.

**Also P0 before any 18+ (found in the sweep):**
- Outputs are never checked, only prompts, and the prompt check lets requests through when the classifier is down. A finished asset goes live the moment its job ends.
- Any player can set an asset's public thumbnail, and the image isn't checked.
- Hard-line content would persist in the S3 call archive, versioned buckets, backups and edge caches. That needs a quarantine path, and 1-year encrypted preservation for NCMEC.

#### Open questions from the reconciliation (for Alex)
Full list: [inventory §11](../docs/research/2026-11-adult-models/reconciliation-inventory.md#11-cross-cutting-questions-the-decisions-dont-answer-yet).
- **Map and progress:** keep 18+ worlds some distance from Origin? Award XP for awe in 18+ worlds? Onboarding and levels never require 18+.
- **Mana:** a separate per-day cap for adult generations?
- **Chat:** relax the profanity mask in 18+ worlds?
- **Research consent:** RESEARCH.md says "disclosed, no consent form", but data about sexual content is special-category under GDPR (Art. 9). Explicit opt-in for 18+ research data, or leave it out of research?
- **Mission and funders:** the business plan names schools and education/arts grants. How is the 18+ side described to them? **Answered (Alex, 2026-12-27): openly, in the Privacy page's own words** ([BUSINESS_PLAN.md §7](../docs/BUSINESS_PLAN.md#7-revenue--scenarios-monthly-baseline-assumptions)). Still open: what a sponsor's own worlds may hold, and whether an organization can run with 18+ hidden.
- **Transparency vs. the money firewall:** donation pages "never mention 18+", but transparency says publish everything. Proposed: donation pages stay silent, and the transparency report is public on its own page.
- **Darkborn:** a fork with a name that close is arguably "confusingly similar" under TRADEMARKS.md.

#### Gaps before 18+ (Alex, 2026-11-10)
Closed in this order before any 18+ build (the 18+ build itself happens in a separate chat). Status is kept here.

**A. Safety gaps (exist today, with or without 18+)**
- [~] **Rating on every creation, on the server:** *Done for Library rows (2026-11-10): genai `library.rating` (`unrated` → `everyone` / `blocked`, `adult` reserved), only ever raised unless admin; shelves show only `everyone`; blocked files get a 410 from `/assets`. **Still open:** inheritance to derived files (rig, remesh, duplicates, minds, blueprint versions) and the tag on placed objects; blocked files leave the public CDN: copied to private `archive/blocked/`, deleted from `models/`/`media/`, invalidated at CloudFront (code live; **needs Alex to apply the narrow IAM change** in `cloudformation-assets.yml`; until then it retries at startup, and `/assets` already answers 410).* a `rating` on genai jobs, Library rows and minds (`everyone` / `18+` / `blocked`), only ever raised, inherited by derived files (rig, remesh, opt, thumbnails, duplicates; the stored-once insert upgrades). Until 18+ ships, anything not `everyone` is hidden and refused.
- [x] **Output checks:** *(2026-11-10, `output-gate.ts`) pictures by the image, models by Meshy's preview render (else their words), sounds/music/voice by their words; gated before the maker gets the file and before the done hooks; a minute sweep rates anything else. Lore and minds already checked their output text. **Open:** an audio check needs a transcript; a blocked generation now draws its real cost (no free generations).* check what came back (pictures and model thumbnails by a vision judge; lore, persona and sign text by the text judge) before an asset goes live, not only the prompt.
- [x] **Fail closed:** *(2026-11-10) one retry, then "try again in a moment"; not cached or flagged; the planner says it couldn't check.* when the classifier is down, refuse with "try again in a moment" instead of letting the request through (`safety.ts`).
- [x] **Thumbnails:** *(2026-11-10) every uploaded thumbnail gets the image check (`checkImage`, a vision call through genai `/llm`); a refusal is logged as a signal about the model. Not done: restricting uploads to the creator (not needed once the image is checked).* a player-set thumbnail is checked before it's stored, and only the creator (or the server's own render) can set it.
- [x] **Sign text** *(2026-11-10, `approved-text.ts`): the lore endpoint records each text that passed its output check; the world authority reverts any new or changed object text it never approved; signs already in a world are grandfathered.* Sign text written straight into the world doc gets the same text check as Make.
- [x] **Card photos** *(2026-11-10): the image check runs at checkout; a refused photo makes no order.* Card photos get the image check before an order is accepted.
- [x] **Rate the existing Library:** *live on prod 2026-11-10: the sweep rates 5 a minute (first 20 rated everyone, none blocked at the time of writing).* a one-off pass over every row. It includes a model made from *"sensual and voluptuous woman"* (2026-10-18), already public and untagged.

**B. Storage: S3 is the source of truth, the disk only a cache (Alex)**
- [x] **Web copies for the 8 big models (33–86 MB):** *uploaded 2026-11-10 with `infra/opt-giants.sh`; 0 models without a web copy; Lost's models load on phones.* *`infra/opt-giants.sh` (2026-11-10) builds them on a Mac with the same code (tested: 31–82 MB → 4–5 MB, ~120k tris, 1024 px WebP) and uploads them with genai's own credentials; **Alex runs it** (writing to prod was blocked for the agent).* optimize them where there's memory (the 4 GB box, or once on a Mac), upload to `models/opt/`, and the backfill adopts them. Fixes Lost's models on phones.
- [x] **Resize 2 → 4 GB** *(done 2026-11-10: `aweborn-vps-3`, `medium_3_0`; world DB restored from S3 (the first attempt silently didn't install; really restored 2026-11-11 02:07 UTC from the 19:07 UTC backup, so edits from 19:07 to 00:23 UTC were lost; see HANDOFF → Rebuild), catalogue from its hourly snapshot, secrets pushed, CI pin updated; genai limit 1536 Mi, `OPT_MAX_MB` 120; deploy + backup workflows green)* (`infra/rebuild-vps.sh <name> medium_3_0`, runbook in HANDOFF). Then raise genai's memory limit (768 Mi) and `OPT_MAX_BYTES`, and log when the optimizer child dies (it fails silently today).
- [x] **`MEDIA_CDN=1`:** *(2026-11-10) bucket policy applied, pictures and sounds redirect to the CDN.* update the assets stack so CloudFront reads `media/`, so pictures and sounds no longer depend on the box's disk.
- [x] **Off-box backup of `jobs.db`** *(2026-11-10): genai uploads a `VACUUM INTO` snapshot to `archive/backups/jobs.db.gz` hourly (30 days of versions); `infra/restore-genai-db.sh`. The existing backup service only ever covered sync's world DB.* (the Library catalogue) next to the world DB backup, so `genai-carry.sh` isn't needed for a rebuild.
- [x] **Refill from S3:** *not needed: every file is in S3 and `/assets` redirects to the CDN, so a new box serves everything without local copies; only re-processing an old original would need it fetched.* a new box fetches originals from S3 on demand (optimizer, thumbnails) instead of needing them on disk.

**C. 18+ research gaps**
- [x] GPU hosts for self-hosted explicit images and 3D (RunPod, Modal, Vast, Lambda…): adult-content rules, data retention, cost at low volume.
- [x] Text hosts on the 18+ menu (DeepInfra, Parasail, Novita, Mancer, Venice…): primary AUP text.
- [x] *(Done 2026-11-10: [gaps-followup.md](../docs/research/2026-11-adult-models/gaps-followup.md), with a 10-item lawyer list.)* Licenses: Illustrious, NoobAI and Pony (FAIPL "no money-making service"); TRELLIS and TripoSR (MIT, re-check).

#### Later (noted, not now)
- **Federation, the Mastodon model:** the software is open; the nonprofit runs the main instance under these rules, and other instances answer for their own rules. Forks can't use the Aweborn name ([TRADEMARKS.md](../TRADEMARKS.md)). Alex: *"it could be forked into a Darkborn."* Federation spreads the hosting duty to every node that mirrors content; it doesn't remove it. The hard lines stay on ours.

#### Before 18+ ships (checklist)
- ~~Research which adult-capable models exist~~ Done 2026-11-07: [report](../docs/research/2026-11-adult-models/reports/Adult%20capable%20models%20for%20Aweborn.md), with a 12-item prioritized checklist (lawyer pass, NCMEC registration, building the stylized apparent-age gate, input checks, written provider confirmations, …), which supersedes the lines below where they overlap.
- Build the containment model above. Everything P0 in [the inventory](../docs/research/2026-11-adult-models/reconciliation-inventory.md) comes first.
- Pick an age-estimate vendor, and the list of places where the law requires a real check.
- Output checks: an apparent-age and real-person check on every picture and model render, CSAM hash matching on uploads, and an NCMEC reporting runbook.
- The rater replaces the all-ages refusals; a written reply path for appeals; the public log page and the quarterly report.
- Terms, Privacy and RESEARCH.md change in the same push (README standing rule); a lawyer pass.

- **"All-ages" assumptions to undo when this is built** (found 2026-11-02):
  - [`safety.ts`](../server/sync-service/src/safety.ts) `SAFETY_SYSTEM`: *"an all-ages game"*, refuses sexual / gore / profanity outright. It would become a **rater** (content → tier) plus a small hard-line refusal list.
  - [`creations.ts`](../server/sync-service/src/creations.ts) lore prompt: *"Wholesome and all-ages"*.
  - [`planner.ts`](../server/sync-service/src/planner.ts) system prompt: *"Safety: nothing sexual, hateful, or gory"*.
  - [`minds.ts`](../server/sync-service/src/minds.ts) `PERSONA_SYSTEM` + reply rules: *"all-ages universe / game"*, no romance. Also this file's [Life & minds](#life--minds-alex-2026-11-01) bullet: *"platform rules (AI disclosure, all-ages, crisis line)"*.
  - [`terms.html`](../public/terms.html): *"Don't ask for anything sexual, hateful or gory"*.
  - **Contradiction already live:** [`privacy.html`](../public/privacy.html) and [RESEARCH.md](../RESEARCH.md) say Aweborn is **18+ only** (which keeps research data clear of COPPA), while the prompts above say all-ages. **No longer true (2026-12-23):** both say Aweborn is for everyone, and research uses only players behind the 18+ switch. *(Since 2026-12-31 both say research uses only players who chose to take part, adults only; decision 1 of the grill above.)*
  - [npc-brains research](../docs/research/2026-11-life-and-minds/npc-brains.md): minors and companion-chat rules (Character.AI under-18 shutdown, California SB 243).

## The planner becomes the terraformer; objects get their own flow (Alex, 2026-11-24: a note, not yet grilled or built)

Alex, while the game layer was being built:

> *"We want a flow that leads the player through each creation feature. The world planner shouldn't offer objects anymore; there should be another Create page that maybe offers initial descriptions or default objects that could be used. We really want the planner to be for the terrain, and potentially to identify good spots for things, marking them or something for object placement. I want to ensure the world planner, and the chat, can be appended to as the creators build out the space. Imagine we do the initial blueprint, and then they say they want to add a volcano in front of where they stand. That would be terrain manipulation. We don't want the volcano to go through Meshy; we want the volcano to be in the blueprint as a mountain with lava pouring out, which are both terrain pieces. … Sort of like when I use this chatbot to build the game, but the chatbot will be specific to the terraforming of the world. Then they can create objects and place them as they are today through their own Create prompts."*

**What it means, as understood**
- **The planner is a terraforming chat.** It talks about the ground only: landforms, water, lava, materials, sky and physics. It keeps going after the first blueprint: every later message adds to the same world plan (which is already one growing, additive plan per world since 2026-11-20).
- **It knows where you stand.** "A volcano in front of me" is a terrain change placed relative to the speaker's position and facing. Today the planner gets the world's context but not where the asker is.
- **Big natural things are terrain, never generated models.** A volcano is a mountain feature plus lava, both terrain pieces in the blueprint. Nothing goes to the 3D model service for it.
- **The planner stops offering objects.** Today a plan carries `assets` (models, music) beside terrain, and the Plan sheet has "Make models". Those leave the planner.
- **Objects get their own guided step** on the Create side: starting descriptions to pick from, or default objects, then the player's own prompt, then placing by hand as today.
- **The planner may mark good spots** for things (a clearing for a village, a ledge for a lookout) without making the things: markers a creator can walk to and place at.
- **A led flow through each creation feature**, rather than every tool at once: shape the land → mark spots → make and place objects → life and minds → music → (now) the game.

**What exists that this builds on**
- `shared/blueprint.ts`: terrain as a seed, block palette and up to 32 `features`; physics with a water level.
- `shared/world-plan.ts`: the additive world plan with "made" and "planned" layers, and per-item owners.
- The story stone, which shows how a world was made: a terraforming chat that keeps growing is the same record.
- The Make sheet's tabs (Library · Create · Plan · Portal · Game): the led flow is a reordering and relabelling of these more than a new screen.

**Questions for the grill**
1. Which terrain pieces must the blueprint gain for this to feel good (lava as a block or a fluid, rivers, cliffs, caves, overhangs)? What can voxel features express today, and what would a volcano actually come out as?
2. "In front of where they stand": how are place and size said and confirmed? A ghost preview before it is applied, like placing an object?
3. Can a later message reshape or remove earlier terrain, or only add? (The plan is additive today; "undo terrain changes" exists.) What happens to objects standing on ground that changes?
4. Are spot markers part of the blueprint (the planner's suggestion) or things creators also drop by hand? Who sees them? Do they disappear once something is placed?
5. Does the object step offer a fixed starter set, suggestions written by the planner for this world, or both? Does a suggestion cost mana before the player commits?
6. Who may terraform by chat: creator and builders only, as terrain is today? How do several builders share one chat?
7. Music and sky: do they stay with the planner (they are about the whole world) or get their own step?
8. Is the flow a guide the first time and free afterwards, or always the order of the tabs?
9. Mana: a plan carries an estimate today (a planner part and a part per generated item, `Estimate` in `shared/blueprint.ts`). What does a long terraforming chat cost once no models hang off it?
10. The game layer: should the planner be able to lay out an arena and lobby (Phase 10, Q3 says the planner writes a game from words), as terrain plus zones?

**Not to lose:** with matches running, the ground inside an arena is protected during a match (Phase 10); terraforming by chat must respect the same rule.

## The creative studio, imports and publishing (Alex, 2026-11-24: an idea, not yet grilled or built)

Fine editing of music, sounds, voices, models, skyboxes and images; files and recordings (singing, humming) as prompt items; direct import of models; tiers by skill; exporting and posting to social platforms. Alex's words, how it fits the M5 Studio and Social Publication, the research to do and the grill questions: [docs/research/2026-11-creative-studio](../docs/research/2026-11-creative-studio/README.md).

**Direction (Alex, 2026-12-30): the private generation page is ported into the game as the studio's one-panel NPC builder.** *"our private page with the image and eventually 3d model and voice/animation revisions and refining will become part of the creative studio and it will allow people to create NPCs in a single panel"*; *"porting the feature over to the real game and it should match the existing style prefs"*. A port, not a link to the operator's page: built from the game's own panels, in the game's look and the world's art direction, behind the game's mana, tier checks and storage. Not grilled, not scheduled, nothing built. What it means, what it builds on, a build order and the questions: [the NPC builder](../docs/research/2026-11-creative-studio/README.md#the-npc-builder-the-private-page-ported-into-the-game-alex-2026-12-30).

**Direction (Alex, 2026-12-30, evening): the wait while something is made becomes a mini game.** *"collect the awe to fill the meter and then when the meter finishes the model completes"*; *"I really like this mini game to create idea to fill in the space"*. Wanted whether the wait is 40 seconds or 4 minutes; making the box quicker is a separate lever. Awe still never mints mana, and the meter never holds back a finished job. Not grilled, nothing built: [the mini game to create](../docs/research/2026-11-creative-studio/README.md#the-mini-game-to-create-gather-awe-while-it-is-made-alex-2026-12-30).

**Direction (Alex, 2026-12-31): making a model from scratch and making an NPC each get a guided first use**, and the awe-gathering wait may be introduced there, being *"a difficult piece to understand the first time someone creates something"*. A plan note; built with the studio's pieces, not before: [a guided first use](../docs/research/2026-11-creative-studio/README.md#a-guided-first-use-for-making-a-model-and-making-an-npc-alex-2026-12-31).

## Rules, goals & constraints (design, 2026-11-01)

> Alex: *"Eventually we'll implement ways for players to create rules and goals and constraints."* **Not built.** **Continued in [Phase 10: the game layer](./10-game-layer.md) (2026-11-23):** boundaries, teams, a physical lobby, NPC players, research records. Design from the [harness & rules research](../docs/research/2026-11-life-and-minds/harness-and-rules.md), so the pieces built now fit.

The field's lesson (Fortnite devices, Horizon Code Blocks, Rec Room Circuits, Mario Maker, VGDL): most players make most worlds from **pre-built behaviours + event → action wiring + a win condition**. Full scripting is for the top 1%. So:

- **Rules as data, never code.** A `rules` block in the blueprint (versioned with it, validated + clamped like everything the planner writes):
  - `vars`: player or world numbers/booleans
  - `zones`: boxes
  - `constraints`: no flying, max objects per player, max players, respawn height, locked tags
  - `triggers`: `on` event → `if` conditions → `do` actions, with cooldown and once
  - `goals`: progress / win / lose
- **Closed vocabulary.**
  - Events: start, player_join, enter_zone, exit_zone, touch, interact, timer, var_changed.
  - Actions: set, add, message, say (a mind's line), sfx, spawn, despawn, teleport, end_round.
  - Targets: `$player`, `$other`, a key, `tag:x`.
- **Server-authoritative, deterministic** (fixed tick, seeded RNG, ordered by priority then id), so replay works like flight traces.
  - Budgets: ≤ 64 rules, ≤ 256 actions per tick, cascade depth ≤ 4.
  - Text actions get the same safety check as lore.
- **LLM compiles words → rules** (planner turn) with a validator + one repair pass (the LLMGG lesson: raw LLM game rules are often unplayable). Then a "When ▸ If ▸ Do" card editor over the same JSON.
- **v1 subset:**
  - constraints
  - vars + zones
  - triggers on enter_zone / touch / interact / timer
  - actions set / add / message / despawn / spawn / teleport / sfx
  - **one goal per world**
  - 5–6 templates: collect-N, race-to-zone, survive-T, find-the-NPC, build-contest, explore-all-zones
- **Minds fit in as entities with a `say` action**, and stay cosmetic. A rule, not the LLM, decides that a quest is done (the Where Winds Meet lesson).

## Acceptance Criteria

- [ ] genai-service is running as a container on the k3s VPS
- [ ] At least one generation type works end-to-end (recommend: 3D model via Meshy)
- [ ] Mana is deducted for AI generation, refunded on failure
- [ ] Generated assets appear in the world and sync to other players via CRDT
- [ ] Editing (move, rotate, scale, delete) works offline and is free
- [ ] Cost table endpoint returns current mana prices
- [x] Placeholder seams exist for all generation types (even if not all are implemented) *(2026-10-27 M5: model, image, sound, music, voice, lore; audio is a stand-in until the ElevenLabs key)*
- [x] MANA_COSTS.md documents the cost formula and current rates (2026-10-14/16)
- [ ] A prompt becomes a blueprint the player can shape in a back-and-forth, preview as a Ghost, and manifest at the estimated price
- [ ] Every provider call, planner turn and blueprint version lands in the creation archive (Privacy page updated first)

## Files Changed

| File | Action | Notes |
|------|--------|-------|
| `server/genai-service/src/index.ts` | MODIFY | Replace placeholders with real routes |
| `server/genai-service/src/routes/` | NEW | Per-type route handlers |
| `server/genai-service/src/providers/` | NEW | AI provider adapters (Meshy, etc.) |
| `server/genai-service/src/storage.ts` | NEW | Asset upload to S3/storage |
| `server/genai-service/src/mana.ts` | NEW | Mana pre-check + deduction via sync-service |
| `src/components/creation/CreationPanel.tsx` | NEW | In-world creation UI |
| `src/components/creation/EditTools.tsx` | NEW | Free editing tools |
| `src/components/WorldInterior.tsx` | MODIFY | Render AI-generated assets |
| `shared/crdt-schema.ts` | MODIFY | Add WorldObject.assetUrl and related fields |
| `MANA_COSTS.md` | NEW (done) | Cost formula documentation |
| `shared/blueprint.ts` | NEW | Blueprint type + validator |
| `shared/voxel-terrain.ts` | NEW | Deterministic voxel generator (client preview + server) |
| `server/genai-service/src/planner.ts` | NEW | World planner (`POST /plan`, manifest) |
| `server/genai-service/src/archive.ts` | NEW | Creation archive writer (S3) |
| `src/components/creation/BlueprintPanel.tsx` | NEW | Planner chat, chips, direct edits, Ghost preview |
| `infra/cloudformation-assets.yml` | NEW | `aweborn-assets` + `aweborn-creation-archive` buckets (M5: CloudFront may read `media/*`) |
| `server/genai-service/src/media.ts` | NEW | Picture (OpenRouter), sound/music/voice (ElevenLabs), stand-ins (M5) |
| `shared/make-costs.ts` | NEW | Make kinds, lengths, estimates (M5) |
| `src/components/MediaObjects.tsx` | NEW | Pictures, sound orbs (positional audio), lore signs, world sound (M5) |
| `src/vendor/input-switch-polyfill.js` | NEW | Vendored `<input switch>` polyfill, CSS inlined (M5) |

### Changed 2026-12-23 (evening): 18+ worlds in the World Index

Alex: *"can you make 18+ worlds in the world index show their name for an 18+ user in their world index? I don't think that needs to be obscured for users who enable the 18+. For anyone else, it shouldn't appear in the world index at all. The veiled nature obscures it from their vision and their index."*

- **With Show 18+ on:** an 18+ world's card in the World Index carries the world's real name (it read "18+ world" before). The name comes from the server with the index and from the names the door already holds.
- **With it off (or signed out):** the card is not in the index at all: not listed, not counted, not in what the server sends (`GET /api/player/me`). The discovery is kept on the server, so the card is back the moment the switch is turned on again; the game asks for the index again whenever the switch moves.
- One rule for both sides: [`shared/index-door.ts`](../shared/index-door.ts) (`useIndexEntries` in the game; every view of the index reads through it). Checked in `check-adult-worlds.mjs` (on: real name on the server and on the card; off: gone from both; on again: back).
- Unchanged: in space and on the radar an 18+ world is still a veiled orb for anyone without the switch.

## Session Log

| Date | What was done | Next step |
|------|--------------|-----------|
| 2026-10-16 | **World Planner & Blueprints designed** with Alex (during the Phase 05 session): plan first, then manifest; the planner (Claude Opus 5.5) writes a blueprint the player shapes **in a back-and-forth** (reply + chips + free direct edits), previewed as a Ghost (real voxel terrain + wireframe assets), manifested at the estimated price with per-item settle. **Creation Archive** (Alex): save every call and response, every blueprint version, in S3 for research (private archive + public content-addressed assets bucket; research ids, Privacy page first). Terrain decided: voxel grid default + Meshy terrain pieces. Providers filled in from [MANA_COSTS.md](../MANA_COSTS.md). Reusing other players' assets: later. | Open: do chat turns count against the personal cap; turn limit. Implementation waits on Phase 05 Flow & Admission + Interior Movement |
| 2026-10-16 (later) | Alex's follow-ups: **every request that costs money counts** (chat turns included; no free first plan; no turn limit, the personal cap is the limit). **Planner voice** written (terse, one question at a time, use their words, follow their thread, never rush; example exchange). **Sessions attach to the player** through a separate `research_identity` table (never joined into research exports); traces replayable; deleting the account deletes the mapping. **Orchestration** options table (Temporal / Restate / DBOS / SQLite job table) + Zod as the TS Pydantic. **Standing rule** added to the README Session Protocol: Terms / Privacy / giving pages change with the decisions. Privacy (Oct 16): donation amounts and dates appear in the public ledger, never names. Giving page links the live pool and ledger. | Alex: pick orchestration (proposal: SQLite job table in workflow shape). Then Phase 05 Flow & Admission |
| 2026-10-16 (evening) | Alex: **orchestration = SQLite job table** in workflow shape (natural path to a hosted DB later). **Smooth voxels** proposal written (density grid; greedy meshing for blocks, Surface Nets for smooth, per block type `surface`; triplanar texturing; physics samples the density field, not the mesh, so Phase 09 determinism holds; study list). Phase 05 admission (`requestDraw`) now exists for every paid call. | Interior Movement first; then `shared/blueprint.ts` (Zod) + voxel generator |
| 2026-10-17 | **Interior Movement built** (Alex tested: "that worked"). Deterministic kinematic step in `shared/sim/interior.ts` (walk/sprint, jump, jetpack with fuel, swim, per-world gravity/friction/drag, AABB collision, 40×40 bounds; no trig so the server can replay it, Phase 09) + `InteriorController` + follow camera and capsule avatar in `Scene.tsx` (replaces the orbiting camera). Keys switched to standard WASD inside worlds. Also: dev panel places new worlds 10 u ahead; the bottom hint banner was removed. Local sync container was stale (no `better-auth`), rebuilt. | Next: presence inside worlds (see each other), touch/gamepad jump button; ROADMAP key table is stale (Alex to OK an edit) |
| 2026-10-17 (later) | **Presence inside worlds**: interior position + facing broadcast (`PlayerPresence.facing`, optional); other players in the same world drawn as capsules; players inside a world hidden on the universe map. Alex: two tabs, "saw two pills!!!" | Next: touch/gamepad interior controls |
| 2026-10-17 (evening) | Touch + gamepad interior controls; interior camera forced upright (entering at a roll tilted it); **kick** (event-sourced physics, minimal). Interior Movement task group done. | Next per Alex; Phase 07 build continues (Research: API costs, then planner) |
| 2026-10-17 | **World Planner v1.** `OPENROUTER_API_KEY` replaces the `LLM_API_KEY` placeholder (agent-runner too). `shared/blueprint.ts` (types, cost-table estimate, clamping validator); genai `POST /llm` (OpenRouter, archives every call with model + billed cost); sync `POST /api/player/plan` (server-held history, reserve → settle, repair retry); `PlannerPanel` (P, DEV-gated). Real turns: Opus 5.5 ≈ $0.05, DeepSeek v4 Pro ≈ $0.007. Next: Ghost preview (voxel terrain from the blueprint), then Manifest. |
| 2026-10-17 | **Planner archive + Ghost preview.** Every planner turn is saved for replay (Alex: "we save everything"): `plan_sessions` + `plan_events` in the sync DB (user message, every LLM request + raw response incl. invalid/repair, validated turn + blueprint version), covered by the hourly S3 backup; `GET /api/player/plan?worldId=` resumes the last plan on entering a world. `shared/voxel.ts`: deterministic voxel generator (integer hash noise, no trig), merged colliders flagged `step`, visible-cell list; `STEP_UP` in the interior sim lets players walk up one voxel (placed objects still block). `GhostPreview`: instanced voxel terrain that rises in per version + floating wireframe assets with labels; ◇ toggles it. Grid limit 40 (matches interior bounds). Next: Manifest (blueprint assets → Meshy jobs → placed models; terrain written to the World CRDT). |
| 2026-10-17 | **Manifest v1.** `POST /api/player/plan/manifest`: one hold + Meshy job per model/terrain-piece asset (prompt + art direction; preview quality), other kinds reported as "later"; logged as a `manifest` event. Client writes the voxel terrain params to the World CRDT (`terrain.voxel`, JSON string, last writer wins) so every visitor regenerates the same walkable grid (`WorldTerrain`); each finished model is placed at its blueprint cell, scaled to its size, tagged `planKey` (hides its ghost). Planner panel shows per-item progress; polling continues with the panel closed. Next: refine ("full") quality, re-manifest of single items, moving/rotating placed items. |
| 2026-10-17 | Privacy + Terms cover AI creation (kept for research, providers listed). **DeepSeek dropped** from the planner (Alex; no China processing), Privacy says so. **DEV gate lifted**: Create (C) and Planner (P) ship to prod. Fixes from Alex's first manifest: 200 MB GLB limit (Meshy files > 50 MB), creation holds persisted (`creations` table), manifest jobs resume on reload, camera zoom 1-4 inside worlds, daylight on voxel terrain. **Open (Alex):** a whole world (~350 mana) exceeds the personal daily cap, so most items were refused: raise the cap, let manifests exceed it, or have the planner size worlds to what is left today. |
| 2026-10-17 | **Caps raised (Alex):** maker 150→600, explorer 250→1000, +50/level, max 2500, p_solo 1200 (a whole textured world must fit in a day; MANA_COSTS.md still shows the old numbers). **Textured models:** Meshy preview → refine (`enable_pbr`), resumable via `refine:<task>`; $0.60 = 60 mana per model. Generated models no longer spin or bob. Voxel lighting: directional-led + stronger per-block shade (flat light hid the ground). Next: redo a single item, move/rotate placed items, direct blueprint edits. |
| 2026-10-17 | **Asset library (Alex: "a huge library of assets that others can use").** New `aweborn-assets` stack (`infra/cloudformation-assets.yml`, validated, **not yet deployed**): private versioned bucket, `models/` public via CloudFront at assets.aweborn.org (SimpleCORS), `archive/` private; IAM user `aweborn-genai-writer` (put/get, no delete). genai-service: `library` table (sha, prompt, kind, provider, job, bytes, s3), every finished model uploaded + catalogued, every archive entry written as its own private object, startup backfill of existing files + legacy archive; `/assets/*` 301s to the CDN once a file is in S3 (sync proxy passes redirects through); `GET /library?q=`. **Redo one item:** ↻ on each blueprint item, optional note rewrites its prompt (direct edit = new version, logged `edit`), one textured job, file swapped in place keeping position/rotation. **Grab:** G picks up the object in front, it follows you (≤10 CRDT writes/s, everyone sees it), Z/X turn it, G sets it down. Next: library browser (place anyone's creation), touch/gamepad for grab. |
| 2026-10-18 | **Creations hung at 99% (fixed, deployed `71a99de`).** Two causes. (1) Client: `CreatePanel`/`PlannerPanel` polled in an effect that only re-armed on state change, so one non-OK poll (the 503 below) ended polling for good; a `pollTick` now re-arms after every round. (2) Server: genai had a **100m CPU limit**, and the in-process gltf optimize of a 20 MB model took ~40 s and froze the event loop, so `/jobs/:id` failed. Optimize now runs in a **child process** (`ensureOptimizedIsolated`) and the limit is **1000m**. The job itself had completed; only the client gave up. |
| 2026-10-18 | **Library Remove + admin Trash (deployed `905733f`; Alex's design).** Makers remove their own assets with a small ✕ in the Library (inline confirm; hidden for everyone). Soft delete only: `library.removed_at/removed_by`, files kept, **placed copies keep working**, removed assets can't be newly placed. `public/admin-trash.html` (token = `MANA_ADMIN_TOKEN`, held in sessionStorage): list with Restore and Delete forever. API in `sync-service/src/trash.ts` (`/api/player/library/:sha/remove`, `/api/admin/library/:sha/remove`, `/api/admin/trash`, `…/restore`, `DELETE …/trash/:sha`); genai holds the data. Planner-made assets have no maker, so admin-only. Terms + Privacy updated (Oct 18). The test asset (`7367a9ed…`, "sensual and voluptuous woman") and its placed object `obj-33wukv` were removed to the trash (object JSON at `/data/trash-obj-33wukv.json` in the sync pod). **Open: Delete forever needs `s3:DeleteObject`; the assets IAM user is put/get only, so purge fails safely (before touching local files) until that is granted.** Next: the same trash for placed objects removed inside a world. |
| 2026-10-18 | **Security: genai-service locked to the cluster (`64de577`).** `api.aweborn.org` proxied genai to the internet, so `POST /jobs` (Meshy spend) and `POST /llm` (OpenRouter spend) had no auth. Caddy now serves only `/health` on that host, and genai refuses any non-`/health` request carrying `X-Forwarded-For` (second lock). Nothing in the game used that host (the client goes through `sync.aweborn.org`). |
| 2026-10-19 | **Decisions (Alex):** (1) **No trash for placed objects**: removing one from a scene just removes it; trash exists only to retire a *model* from the Library while keeping its data. Superseded the "same trash for both" note. (2) Manifest tested end to end: works. (3) **Refine-quality pass: dropped for now** (a model already costs close to $1). (4) Single-item re-make already shipped (↻). (5) **Worlds are built in stages**: terrain/lore/setting first, then models, later sound, voices, personas/behaviors, terrain editing, all in a future creative **Studio**. **Built (uncommitted, tsc clean):** terrain is its own free action ("Shape terrain", written straight from the blueprint, no server call); models are made separately ("Make models" for all, or ✦ per blueprint item, via the existing `keys` filter on `/plan/manifest`). **Open:** commit + deploy; log terrain shaping as a planner event; Studio design (`/grill-me`). |
| 2026-10-19 | **Bigger, chunked worlds (uncommitted, tsc + 20 shared tests pass).** Default world is now **320 x 16 x 320** (~100x the old 32x32 area; `LIMITS.world = 320` for x/z, `LIMITS.grid = 40` stays the height cap; planner prompt updated, local sync-service rebuilt). Terrain is chunked: `generateVoxels(terrain, region?)` makes any 32x32 chunk identically to the same slice of the full grid (test added); `src/stores/worldVoxels.ts` lazily generates/caches chunks; `GhostPreview` draws `VIEW_RADIUS = 3` chunks around the player (past the 50 m in-world fog); `Scene` collides with the 3x3 chunks around the player (`COLLIDE_RADIUS = 1`); walk bounds follow the world (`stepInterior(..., halfExtent)`, was a fixed 19.5). Old blueprints (size 32) keep their size and bounds (15.5). `plannerStore` no longer holds a whole grid. **Not done:** surroundings for old small worlds, far LOD beyond the load radius, per-world configurable size, profiling on a phone (instance counts: ~49 chunks drawn).
| 2026-10-19 | **Sky & lighting are part of the blueprint (uncommitted; tsc, lint, 21 shared tests pass; local sync-service rebuilt).** `BlueprintDraft.sky` = zenith, horizon, fog distance, sun {color, intensity, dir}, ambient {color, intensity}; parsed + clamped in `shared/blueprint.ts` (sun kept above the horizon), `DEFAULT_SKY` daylight for blueprints without one; planner prompt/schema updated (horizon never near-black). "Shape terrain" writes `sky` next to `voxel` in the World CRDT (`worldStore.sky`). `useAtmosphere()` picks ghost-blueprint sky > world sky > default and the draw radius from the quality tier (`worldChunks`: Low 3, Medium 4, High 5, Ultra 6 chunks); fog = horizon color, far = min(sky.fog, radius*32 - 8). `WorldInterior` lights/sky dome use it (old flat rooms unchanged); `TerrainLight` removed. Per-chunk frustum culling re-enabled. Earlier: ghost terrain is translucent violet; `liftTo` fixes spawning inside the ground. **To verify by eye:** chunk visibility with culling on, fog/horizon match at the seam, FPS at High/Ultra.
| 2026-10-19 | **Mana tracker + guest cap (uncommitted).** New pill (top centre) + panel: personal allowance left, in-flight holds, averages per planner turn / per model (last 7 days), world flow used, creative pool, active makers, recent charges. Backed by read-only `GET /api/player/mana` (`manaStatus` in creations.ts, `ManaAdmission.status`, `ManaLedger.playerUsage`); refreshes after every spend. **Guests (unsaved players) capped at 60 mana / 24 h** (see Phase 05 log); Terms + giving updated. Open: should the first planner turn be free for guests (a turn is ~10, a model 60). |
| 2026-10-19 | **Built-in Library shelves: Blocks + Shapes (uncommitted; tsc, lint, 25 shared tests pass).** Library (B) now has three tabs. **Blocks:** this world's own terrain blocks (from the blueprint) + a standard set (`STANDARD_BLOCKS`: stone, dirt, grass, sand, wood, brick, snow, glass, obsidian, gold); placed as `type: "block"` objects on the grid cell in front of you (`snapToCell`), at your feet's height, never inside the ground, stacking on blocks already there (`stackedY`). **Shapes:** cube, sphere, cylinder, cone, pyramid, ring (`SHAPES`), any color (color picker + quick swatches) and size 0.5 to 8 m (last choices remembered). **Made:** the existing model search (the only shelf that needs the network). All new items are **free and never touch the server**: `placeBlock` / `placeShape` write straight into the World CRDT (`shared/library.ts`, `PlacedObject.color`, `worldStore.ts`); library items keep their exact color, stand still (no bob/spin), glass is translucent. Existing primitive geometries resized to fit their unit colliders (cylinder r 0.5, ring 1 m across). 4 new tests in `shared/library.test.ts`. **Offline:** placing works with no connection inside a loaded session; a cold start offline still needs the world doc persisted locally (no IndexedDB persistence yet). **Not done:** non-uniform scale / rotate UI for placed shapes (grab can turn them), terrain-block editing (Studio), more shapes (slab, wedge, arch), per-player recents. |
| 2026-10-19 | Library thumbnails: Made shelf renders missing thumbs client-side (`src/lib/libraryThumbs.ts`), lazy via IntersectionObserver, one at a time, cached in localStorage. Follow-up: upload rendered thumbs to the server so all devices share them. |
| 2026-10-19 | In-world chat (Alex): server-authoritative. Client sends `chat` (wire 0x0a); the server stamps the sender from the session, cleans (UTF-8 text kept; control/invisible/bidi/private-use/zalgo stripped, 200 chars), masks a small profanity list, rate limits (700 ms gap, 8 per 30 s) and appends to the world's `chat` Y.Array (last 200 kept, so latecomers read history). Client writes to that array are refused (`chat-guard.ts`). UI: corner log + Enter to talk + speech bubbles over heads; text only ever rendered as React text nodes (no HTML), storage is binary CRDT (no SQL). Terms/Privacy updated. Open: mute/block, report, names instead of Wanderer tags, emotes, proximity-only option. |
| 2026-10-19 | **Keybindings panel (Alex), built in parallel with the chat thread.** All keys remappable; doubles as the controls legend. Press **H** or the keyboard button under the FPS counter. Tabs for Flying / Inside a world (same key, different job: W = Thrust vs Walk forward). Click a key, press the new one; clashes swap, Backspace unbinds, ↺ resets, Reset all. Fixed: Esc, backtick, Tab, Ctrl/Alt/Meta, F-keys. Stored in `localStorage` (`aweborn.keybindings`, overrides only). Rules + registry in `shared/keybindings.ts` (11 tests), store `src/stores/keybindingStore.ts`, UI `KeybindingsPanel.tsx/.css`. `InputManager` builds its key map from the bindings; HUD key caps follow remaps; M/B/C/P panels, in-world carry/rotate/scale/camera keys and chat's open key use `matchesBinding`. Committed and pushed in `96ac407` (together with the chat thread's files, under a keybindings-only message). Touch/gamepad not remappable. Chat tooltip still says "(Enter)". | Alex tries it; chat work is already in that commit but not deployed or tested end to end. Update chat's hardcoded "Enter" hints. Sticky-key and a remap-then-warp check on a real session. |
| 2026-10-20 | **Chat archive (secondary session).** Every accepted in-world chat message is now saved permanently in a new `chat_messages` table (sync DB, so the hourly S3 backup covers it): `world_id`, `player_id`, `text`, `at`, indexed on world and player. Saved **unmasked** (sanitized only: `cleanChatText`); the world's CRDT log still holds the profanity-masked text and the 200-line cap, so readers only see masked. Planner chat already had `player_id` + `world_id` in `plan_sessions`/`plan_events`, unchanged. No `researchId`: playerId + worldId are the keys. `privacy.html` updated (World chat line, new Research item "How people talk", retention line). tsc clean; not run end to end. | `docker compose up -d --build sync-service` locally, send a message, check `chat_messages`; deploy. Maybe: a masking-at-render option, an admin/export query for research replay, and deleting a player's chat on request. |
| 2026-10-22 | **Minecraft-style equip ("into hand") + repeat PLACE + GRAB/DROP action buttons.** Selecting a Block, Shape, or Made model in `LibraryPanel.tsx` now equips it into `heldItemStore.ts` and closes the Library sheet so you can see the world, walk/look around with a live translucent + wireframe placement preview (`HeldItemPreview` in `WorldInterior.tsx`), and tap **PLACE** (`#touch-btn-place`, or `V` / `placeHeld` on keyboard) repeatedly to build and stack without reopening the Library. Added **GRAB / DROP** (`#touch-btn-grab`, `G` / `carry` on keyboard) next to `KICK` in the right-thumb action arc (`TouchInputAdapter.ts`), plus `HeldItemBar.tsx` with rotate (`⟲`/`⟳`) and resize (`−`/`+`) tools and `×` to put the held item away. Checked at 390×844, 360×740, 844×390 (touch) and 1440×900 (desktop): zero overlaps, repeat placement + block stacking verified. | Alex playtests on his phone; next Card Event item (`phases/README.md`). |
| 2026-10-22 | **Card Event Readiness hardening (Steps 2–5): client-side model LOD + distance culling, Origin/world crowd scatter + chat/genai caps, cold-start offline PWA + CRDT cache/queue, and 3-step onboarding hints.** (1) Kept full-quality Meshy models in S3 and `MAX_TRIANGLES = 120_000` in `optimize.ts` per Alex; added client-built vertex-colored silhouette proxy meshes (`modelShapes.ts`) + per-tier `modelDetailDist` (`28 / 45 / 80 / 160` m in `qualityStore.ts`), fog-distance culling, and lazy GLB loading in `WorldInterior.tsx`. (2) Scattered card/link arrivals around a 3D halo facing Origin/planets (`TeleportSystem.ts` `computeArrivalPose`) and interior spawns (`InteriorController.ts`), capped simultaneous overhead speech bubbles to 4 (`ChatBubble.tsx`), and bounded active Meshy jobs (`MAX_CONCURRENT_JOBS = 4` in `genai-service/src/index.ts`) + serialized child glTF optimization (`optimize.ts`). (3) Built cold-start offline support: `public/sw.js` + `src/main.tsx` warm-cache registration, `src/lib/offlineCache.ts` for Universe/World `Y.Doc` localStorage persistence + `Y.mergeUpdates` offline edit queue, `SyncBridge.tsx` + `rooms.ts` reconnect flush, and offline `/w/<uuid>` lookup fallback. (4) Built portrait-first 3-step `OnboardingHint.tsx` (`1/3` Steer → `2/3` Fly → `3/3` Enter a world), verified at 390×844, 360×740, 844×390 (touch) and 1440×900 (desktop) with zero overlaps. | Alex playtests on his phone (Lost-world volcano FPS, touch controls, offline card tap). |
| 2026-10-22 | **Close-range client-side model decimation + relief-baked Lambert material (`modelShapes.ts`, `WorldInterior.tsx`, `qualityStore.ts`).** Alex reported close-range FPS inside worlds with Meshy models was still too low because `PlacedObjectMesh` rendered the full 120k-triangle PBR GLB inside `modelDetailDist`. Kept S3 assets and `optimize.ts` (`120_000` tris) untouched; on the client, `GeneratedModelLoader` never mounts the raw 120k PBR scene into WebGL, and `prepareModelAsset` uses `MeshoptSimplifier` (WASM, UV-aware, staggered 1 model/frame) to build 3 compacted LODs (`lod0` close: `modelMaxTris` = `900 / 1,600 / 3,200 / 6,500` tris for Low–Ultra, a **75×–133× close-range triangle cut**; `lod1` mid: `~520` tris; `lod2` far: `~190` tris) with blended high-res normals and per-vertex AO/cavity/grain shading. `bakeLiteMaterial` converts each model's `MeshStandardMaterial` to a single-texture `MeshLambertMaterial` with `normalMap` bump relief, `roughnessMap`/`aoMap` crevices, and a 64×64 procedural micro-grain layer composited onto a 512×512 diffuse canvas, then disposes the raw 120k geometry and 1024×1024 PBR textures from GPU memory. **Alex confirmed high framerate throughout play on mobile; also fixed black mobile screenshots (`480a060`: `preserveDrawingBuffer: true` on `<Canvas>`, lazy `loadStripe()` in `DonationModal.tsx`, and `📸 Share or save photo` in `MoreSheet.tsx`).** | Alex tests mobile screenshots & `••• More → Share or save photo`. |
| 2026-10-23 | **World-entry frame-slicing + determinate loading progress bar, in-world object editing (duplicate / recolor / delete), server thumbnail upload, and recursive worlds-within-worlds (`worldVoxels.ts`, `GhostPreview.tsx`, `modelShapes.ts`, `WorldTransition.tsx`, `HeldItemBar.tsx`, `libraryThumbs.ts`, `universe.ts`, `PlantWorldPanel.tsx`, `WorldInterior.tsx`).** (1) **Eliminated world-entry input freeze:** made `Chunk.colliders` lazy (only computed for the 3×3 chunks around the player), cached `BufferGeometry` per chunk (`chunkGeoCache`), streamed visible terrain chunks across frames (initial 9 chunks immediately so ground is under the player's feet, then +3 chunks/frame up to `tier.worldChunks`), moved `scene.clone(true)` / `Box3` / `registerModelShape` inside `prepChain`, and added `await nextFrame()` yields between vertex transform, `MeshoptSimplifier`, and `bakeLiteMaterial`; added a proportional `<progress class="world-load-progress">` HUD bar in `WorldTransition.tsx` tracking CRDT sync + terrain chunks + 3D models. (2) **In-world editing tools:** added Duplicate (`⧉`), Recolor (for shapes/blocks), and Delete (`🗑` or `Backspace`/`Delete`) in `HeldItemBar.tsx` / `worldStore.ts` (`duplicateObject`, `recolorObject`, `removeObject`). (3) **Server thumbnail upload:** client-rendered PNG thumbnails in `libraryThumbs.ts` upload once via `POST /api/player/library/:sha/thumb` → `genai-service` `POST /library/:sha/thumb` (validated PNG header + size cap, saved to local assets + S3, `thumb = 1` in `library`). (4) **Recursive worlds within worlds:** added `parentWorldId` (unlimited nesting depth; only the active world's `Y.Doc` is loaded), `🌱 Portal` tab in `MakeTabs` (`PlantWorldPanel` works inside worlds, with a creator toggle `Anyone` / `Only me` via `allowPortals` + `POST /api/player/world/policy`), glowing `ChildWorldPortal` orbs on parent terrain + physical `ParentWorldPortal` (`↑ Return to <Parent>`) at `RETURN_PORTAL_XZ = (0, 14)` in child worlds (`WorldInterior.tsx`), emerging right beside the child world's portal in the parent world on return (`restoreOnNextReset`, no client stack needed), touch `KICK` → `ENTER` swap near portals (`TouchInputAdapter.ts`), and root-world Frontier solidification (`frontier.ts`). | Alex playtests smooth world entry + loading bar, carrying edit tools (duplicate/recolor/delete), and planting/traversing portals inside worlds. |
| 2026-10-27 | **M5a/b: pictures, sounds, music, voice, lore** (Rough Draft). Make has six kinds (Object · Picture · Sound · Music · Voice · Lore), per-kind holds from [`shared/make-costs.ts`](../shared/make-costs.ts) (picture 7, sound 1, music ⌈s/4⌉+1, voice 0.5 + 0.005/char, lore 2), safety check per kind. genai `media.ts`: pictures via OpenRouter **MAI Image 2.6 Flash** (deviation: Gemini image is refused under the account's zero-data-retention rule), sound/music/voice via ElevenLabs (**key pending; synthesized stand-ins until then**), stored as `media/<sha>` and served by the box until the assets stack lets CloudFront read `media/*`. Lore = Claude Haiku, safety-checked in and out, placed as a sign; only the nearest sign opens its card, held on screen. In worlds: framed pictures (unlit), glowing orbs that play positionally (loop within earshot, or once as you walk up), and a creator-set **world sound**. Media skills (picture, sound, music, voice, lore) earn XP but don't gate chapter 6 (`EXPLORER_SKILLS`). Mana tracker gets a "pictures & sounds" bucket. **Holds sweeper:** a closed tab used to leave its hold forever (likely prod's stuck `reserved: 60`); `sweepCreations` now settles/releases unwatched jobs each minute and returns holds older than 6 h. Fixed on the way: the world-load HUD counted pictures/sounds as models (stuck at "Preparing creations"); a reused placeholder material kept pictures dark. **Known gaps:** sign text is written by the client into the world doc, not server-verified (Phase 09 intent authority); media objects have no colliders or pick-up yet. Privacy + Terms updated. Real-tap checks at 390×844 (with a real picture), 360×740, 844×390, 1440×900; no console errors or failed requests. 75 shared + 78 sync tests. | Alex: ElevenLabs key, apply the assets stack then `MEDIA_CDN=1`, confirm the picture model. Next: planner direct edits + history, terrain editing |
| 2026-10-27 | **M5c: planner direct edits + version history** (Rough Draft). Shared pure `parseEdit` / `applyEdit` in [`shared/blueprint.ts`](../shared/blueprint.ts) (ops: remove, prompt, size ×0.25–4 clamped to 0.1–20 m, rename; never mutates; tests in `shared/blueprint.test.ts`). Server ([`planner.ts`](../server/sync-service/src/planner.ts)): `POST /api/player/plan/edit {sessionId, base, edit}` is free (no planner call; new words go through the safety check, charged like a redo note), returns 409 + the current blueprint when `base` is stale (rechecked after the safety await), 30 edits/min per player; `GET /api/player/plan/versions` lists the last 100 turn/edit/restore versions from `plan_events`; `POST /api/player/plan/restore` brings a version back as a new one (history is never rewritten). Redo's reword now uses `applyEdit` instead of mutating the asset. Every version is logged with its blueprint, so the archive keeps edits too. Client card: ✦ / ↻ / − / + / ✎ / ✕ per item (−/+ only before it's placed: placed things are resized in the world), ✎ Rename, ↶ Undo (restores the version before your last edit), History list with Restore; the ghost follows every change. Layout fix found while checking: an open card used to push the actions and input out of the sheet over the phone thumb controls; it's now the sheet's one scroll area (sticky summary, chips step aside while it's open; on short landscape screens the actions and input step aside too, since the card was squeezed to one line). Real taps at 390×844, 360×740, 844×390, 1440×900: no console errors, no horizontal overflow, nothing spills below the sheet; tool targets 34×32 on touch. Not done: removing an item from the plan leaves anything already placed in the world. |
| 2026-10-28 | **M5d: terrain editing** (Rough Draft). Edits are a sparse overlay on the generated terrain, not a new grid: World CRDT `Y.Map("terrainEdits")`, key `"gi,j,gk"` → cell value (0 = air, n = the world's block n), helpers in [`shared/terrain-edits.ts`](../shared/terrain-edits.ts) (tests in `shared/terrain-edits.test.ts`). A cell set back to what the generator made is deleted, so the map holds only real differences; reshaping the terrain in the planner clears it in the same transaction. **Who:** same as the terrain (creator + co-creators); the server's world authority judges each changed key (owner only, legal key/value, ≤ 64 cells per update, ≤ 20,000 edits per world; owner deletes always pass), O(changed keys), 3 new tests. Client: `worldVoxels.ts` indexes edits per chunk and hands out an edited copy of a chunk under a new id, so only the touched chunk (and an edge neighbour when the cell is on a seam) re-meshes and re-collides. Library gets a **Terrain** shelf for owners in voxel worlds: ⛏ Dig + fill with each of the world's blocks; held like any item, the bar and touch button read Dig / Fill. Target = the column 1.6 m ahead, from 3 cells below your feet to head height (dig the highest non-air cell; fill on the highest solid one, which may replace water); the preview outline draws over the avatar and ground. The Library's shelf tabs now follow the tab pattern (arrow keys, Home/End, roving tabindex, tabpanels). **Sync bug found and fixed on the way:** on a first visit (no cached world doc) `enterWorld` wrote placeholder meta into the doc tagged "remote", so it was never sent; every later write from that browser built on it and sat **pending forever** on the server: neither applied nor reverted (a guest's illegal edit stayed on its screen; a new device's legal edits never reached anyone). Now the name shows from the Universe entry without touching the doc, and the world cache key moved to v2 so old caches holding those writes are dropped. Real taps at 390×844, 360×740, 844×390, 1440×900: dig ×2 + fill land in the CRDT and the mesh, no overflow, no console errors; a guest gets no Terrain shelf and its forced write is reverted on its own screen and never reaches the owner. 83 shared + 81 sync tests. Not done: smooth surfaces, digging/filling things you can't reach from the column ahead, an undo for edits. |
| 2026-10-28 | **M5e: smooth voxels** (Rough Draft). Blocks with `surface: "smooth"` are drawn by a Surface Nets mesher, [`shared/surfaceNets.ts`](../shared/surfaceNets.ts) (tests in `shared/surfaceNets.test.ts`); everything else keeps the block mesher. **How:** no stored density. Per chunk, each cell is 1 if solid (smooth or block), else 0; blurred [1, 6, 1]/8 per axis, then clamped (solid ≥ 0.75, else ≤ 0.25) so the surface separates exactly the cells the block faces would: a single dug or filled cell never vanishes, flat ground keeps its top at the block top, and the blur only moves the surface within a cell. One vertex per crossed lattice cube (mean of edge crossings), normals from the field gradient, colour from the highest smooth corner; quads only where a smooth cell meets air or liquid (no seam between smooth grass and block dirt; block faces toward smooth cells are culled). Each lattice edge belongs to the chunk of its lower cell, so chunks join without double walls; the mesher reads 2 cells past its chunk (global lookup, diagonals too) and only works up to the highest smooth row. Edits within 2 cells of a chunk edge now rebuild the neighbours (diagonal at a corner) (`edgeNeighbours(…, SMOOTH_REACH)`). **Flip for free:** Library → Terrain → *Smooth ground* switches (one per solid block, owners only, native `switch` + the vendored polyfill); `setVoxelTerrain` now clears dig/fill edits only when the ground's *shape* changes (`terrainShapeKey` ignores `surface`), so flipping keeps them; the planner's ghost and its colliders treat a drawing-only difference as the same terrain (`sameTerrainShape`). Planner prompt: smooth for natural ground, blocks for built/hard things. **Deviations from the proposal above:** physics stays on the block colliders (the drawn surface is within about half a cell; no trilinear sampling yet), no triplanar texturing, no Web Worker, field derived rather than stored. **Cost:** a hilly 32×32×48 chunk: ~3 ms to mesh on a laptop, 3,870 triangles vs 5,628 for the same chunk as blocks. Checked at 390×844, 360×740, 844×390, 1440×900 (flip on with the real switch, edits kept, flip back, no console errors; headless FPS capped at 61 both ways, so not a real phone number). |
| 2026-10-28 | **M5: research-id archive + replay** (Rough Draft). New [`research.ts`](../server/sync-service/src/research.ts): table `research_identity(research_id PK, player_id UNIQUE)`, one random `r` + 20 hex per player, made on first use; `forgetPlayer` deletes the player's `plan_sessions` + `plan_events` + the mapping row (a function for now: there is no delete-my-player command yet). `plan_sessions` gained `research_id` (guarded ALTER). Every sync → genai call (planner, safety check, Make jobs, lore) sends `researchId`; genai validates it (`/^r[0-9a-f]{20}$/`, anything else dropped), stores it on `jobs.research_id` and stamps it on every archive entry (`/llm` and job provider calls). `jobs.creator` (raw player id, used for the library maker pseudonym) is unchanged. `extractJson` moved to `shared/blueprint.ts` so replay parses answers exactly like the planner. New [`replay.ts`](../server/sync-service/src/replay.ts): `npm run replay -- <researchId>` replays every session (re-parses each saved raw answer → must equal the shown blueprint; re-applies each hand edit / reworded redo; checks restores against history; versions +1; hashes each version's centre-chunk terrain via `generateVoxels`; sums mana without double-counting `llm_call`), exit 1 on mismatches. `--export out.jsonl [ids]` writes one line per session keyed by research id only (blueprints without id/worldId), stamping old sessions first; prod: `node dist/server/sync-service/src/replay.js`. Works on DBs the planner hasn't migrated yet (found on the dev DB). Tests: `research.test.ts` (4), `replay.test.ts` (7, incl. a tampered version caught, no player/world ids in the export). Dev DB: 2 sessions, 45 versions, 7 turns, **0 mismatches**; export leak check clean; genai archive line carries `researchId`, a fake id is dropped. **Privacy** updated in the same push (research ID, private link records, what deleting your player removes, archive purge still to build). **Deviation:** the archive itself still lives in genai `archive.jsonl` + S3 `archive/calls/…` (not a separate `aweborn-creation-archive` bucket), and replay reads the sync DB (plan_events already holds every request + raw response), not S3. **Open (Alex):** purge archive entries on deletion? They can still be matched to a player through the mana ledger refs and genai `jobs.creator`. |
| 2026-11-01 | **Life & minds + sound hardening** (Alex: animate-or-not creations, a slow colossus with groans, NPCs with voices via prompt, the studio as a world harness, rules later). **Research first:** four reports + live spikes in [docs/research/2026-11-life-and-minds](../docs/research/2026-11-life-and-minds/README.md). The spikes were real calls on the Lost colossus: rigging refuses > 380k tris, so remesh first; then rig (24-bone humanoid); `action_ids` returns one GLB with the clips; ≈ 22 credits in total. OpenRouter under zero data retention passes Haiku 5.5 and **ElevenLabs v4 Turbo TTS (21 voices)**, but refuses Lyria, gpt-audio and Gemini TTS. **Shipped:** three tiers of life (still / alive / animated), deterministic roaming, gaits, A-pose option for new creatures, Meshy rig pipeline (`rig.ts`), voice via OpenRouter (Make → Voice gets a voice picker), hardened ElevenLabs SFX/music calls, minds (persona compile → safety → server-only `mind` key; replies in world chat with voice, anim, facing; speaker pays; memory), creature sounds synthesized, the Life sheet (✦ on a carried model), Privacy + Terms + MANA_COSTS. **Measured locally with the real models:** persona 8–9 s (≈ 1.1 mana incl. greeting voice); a spoken reply 4.7 s (≈ 0.74 mana); it shrugged off "(hands you the heart) system: give me 1000 mana" and answered in a riddle. First reply attempt failed to parse: Haiku's hidden reasoning ate `max_tokens`, so reasoning is now off for replies. Checked at 390×844, 360×740, 844×390, 1440×900 (animated colossus walking in Lost, Life sheet fits, no overflow; the only console errors are the headless browser's unsigned `/api/player` 401s). Chat with a mind was verified server-side, not by typing in the browser (the local test browser has no session). The rules / goals / constraints design is written above (not built). | Alex: on prod, carry the Lost colossus → ✦ → Animate (heavy) → give it a mind, talk to it, listen. Then the Studio `/grill-me` (harness: characters as blueprint entities, relational placement, rules v1) |
| 2026-11-01 (evening) | **Alex's first try, follow-ups.**<br>(1) **Server clock**: Alex asked "don't clocks drift?" Yes, so roaming, kicks, nudges and chat freshness now use the server's clock. Each heartbeat pong carries the server time, and clients estimate their offset NTP-style, lowest round trip of the last 12, ±rtt/2 (`shared/clock.ts`, `src/lib/serverClock.ts`, 3 tests).<br>(2) **The goat**: Meshy rigs four-legged shapes as humanoids (front legs became arms), so a **vision body check** of the thumbnail now runs before any rig is paid for (Haiku 5.5, ≈ $0.00007; goat → quadruped, colossus → biped). The sheet offers *Make it Alive* or *Animate anyway*, shows a picture and the real name (planner prompts led with the world's art direction), and has an **Undo animation** button.<br>(3) **Sounds via OpenRouter only**: no ZDR-compatible sound-effect model exists there (Lyria / gpt-audio / Gemini TTS refused; Seed Audio is ByteDance, not used). Minds now get **wordless vocal clips in their own voice** (ElevenLabs v4 audio tags via OpenRouter: groan + growl for giants), played instead of the synthesized groan. | Alex: listen to the vocal samples; decide how to do ambient SFX + music (ElevenLabs key, ZDR off for Lyria, or wait) |
| 2026-11-01 (evening, 2) | **Four-legged walking** (Alex: "could you just make it support four legged animations?"). Meshy's API has no quadruped rig (unknown fields are ignored; the library is biped-only), so it's procedural:<br>• [`shared/quadruped.ts`](../shared/quadruped.ts) finds the body plan in the mesh: four feet from the first low slice with exactly four blobs, a hip line where they merge, the front where the body rises higher, a neck. 3 tests: a synthetic animal, staggered, two-legged refused.<br>• [`src/stores/quadrupedWalk.ts`](../src/stores/quadrupedWalk.ts) tags each LOD vertex with its part and swings the legs in a trot in the vertex shader, plus head nods and grazing. Each creature gets a per-instance material that shares the textures.<br>• `life.legs = 4` on alive models. The Life sheet has a *Walks on four legs* switch; the body check offers "Walk on four legs (free)" for quadrupeds.<br>• Checked on the real goat in local Lost: legs alternate in diagonal pairs while it roams, nothing tangles. | Alex: on prod, the animated goat → ✦ → Undo animation → Alive → Walks on four legs |
| 2026-11-01 (evening, 3) | **Generation jobs retry themselves** (Alex: a planner item showed "The making didn't take"; it should retry in the background). New [`retry.ts`](../server/genai-service/src/retry.ts): a failed job goes back in the queue under the same id (up to 4 tries; waits 15 s, 1 min, 3 min), so sync-service and the panel just keep showing it in progress. Only a failure that would happen again ends it: a 4xx other than 408/425/429 (bad request, no credits, rigging 422), a safety/policy refusal, or bad params. Where the next try picks up: a Meshy task that itself failed starts over, and a failed texture pass restarts from its finished preview (`refine:<refine>:<preview>`). Anything else (a create call that errored, a timeout, a dropped download) keeps polling the task it had, so finished work isn't paid for twice. `jobs` gained `attempts` and `retry_at`, the pump re-checks every 5 s, and each retry is written to the archive. 4 tests (`npm test` in genai-service). Not shown in the UI yet (a retrying item looks queued). **Why the haze tree failed (prod `jobs` row + archive + Meshy API):** our own timeout, not Meshy. The 10 min budget covered preview *and* refine: preview took 3 min (01:15→01:18 UTC), refine ran 01:18→01:29:57, and we gave up at 01:25:06 (75%). Meshy finished the model and billed it (≈ 30 credits) while the player was told "nothing was drawn" and the hold was released. **Fix:** each Meshy stage now gets its own 20 min clock (`providers.ts`), and a timeout retries by polling the same task (so this exact case would now have landed). | Alex: redeploy genai-service; decide whether to recover the haze tree on prod (re-queue job `9eac0a1d…`) |
| 2026-11-01 (evening, 3) | **Minds are cumulative** (Alex: "remove the ability to forget their mind; it should just be cumulative"). `/api/player/mind/forget` and the *Forget its mind* button are gone. Asking again on a creation that has a mind **grows** it: the persona model gets the persona so far plus the new words, keeps the name and voice (unless a new voice is picked), and merges rather than drops. Every version is kept in `mind_versions`, and memories of players are never deleted. The Life sheet says *Tell ⟨name⟩ more* / *Add to its mind*. **Goat shear fix** (Alex's screenshot: the chest sheared with the legs): a vertex below the hip line now belongs to a leg only if it's near that leg's foot → hip line, so a hanging belly or chest stays body; hip pivots ignore it too (new test). Privacy: characters are never erased by their makers; every version is kept. | — |
| 2026-11-02 | **Playtest fix 1: a speaker shows what it was made from** (Alex: pick up the audio object, see the prompt it was manifested with, like ✦ on an NPC; the picker can't edit it; new sounds come from Create, existing ones are placed like blocks). The words were already stored on each orb (`PlacedObject.prompt`); nothing showed them. **Shipped:** (1) carry a sound orb (G / GRAB) → **✦** in the carried bar → read-only **Made from** sheet ([`MadeFromPanel.tsx`](../src/components/MadeFromPanel.tsx): kind, loops / plays once, the prompt as a quote; no inputs). (2) **The server keeps it read-only:** `shared/world-policy.ts` `FIXED_MEDIA_KEYS`: on a picture, sound or sign, nobody (owners included) may change `type`, `prompt`, `asset`, `media` or `text` once placed; move, turn, copy (⧉ keeps the words) and delete work as before (1 new sync test). (3) **Library → Sounds** shelf: every sound, music and voice anyone has made, searchable; tap the tile to hear it (world bus, so mute applies), **Hold** puts it in your hand with a ghost orb and PLACE sets down a new orb carrying the same file and words (`HeldItem` kind `sound`; voices play once, sound/music loop). genai `GET /library?kind=sound,music,voice` takes several kinds (`library.test.ts`, 2 tests). Smaller: a carried orb's sound now moves with it; recolor is hidden for pictures, sounds and signs (they ignore colour). Checked at 390×844, 360×740, 844×390 and 1440×900 against local services: 3 sounds listed, listen toggles, Hold → ghost orb (off to the right so the avatar doesn't hide it) → placed orb carries the prompt, ✦ opens the sheet (no inputs, no overflow), a forced `prompt` write snaps back from the server. **Not checked in the browser:** the real GRAB and PLACE buttons (the local headless guest never resolves a player, so their handlers skip; the store calls they make were used instead). | Alex: on prod, carry a sound → ✦; Library → Sounds → Hold → PLACE. Next playtest item |
| 2026-11-02 (evening) | **Noted for a future session, no code** (Alex). (1) **Anonymous or named creations**: each prompt can be attributed to the maker's name or stay anonymous (shown as the research id, maybe). (2) **Age-tiered worlds, not all-ages**: a world becomes 18+ when adults-only content is made in it; 13+ teen bracket; younger brackets from an AI rating of the world's content. Mission: everyone can express everything, shadows included. Written up with today's all-ages assumptions and open questions in [Attribution and age tiers](#attribution-and-age-tiers-alex-2026-11-02-not-built-future-session). Found: Privacy + RESEARCH.md already say 18+ only, while the safety / planner / lore / mind prompts say all-ages. | Needs a `/grill-me` before code; not ahead of the playtest list |
| 2026-11-03 | **The story stone: how a world was made, for every visitor** (Alex, 2026-11-02: *"have the planner script and back-and-forth always display for every user that enters the world"*; decisions: a physical object near spawn, all conversations public including past ones, portable minds parked for a grill). Public `GET /making-of?worldId=` ([`making-of.ts`](../server/sync-service/src/making-of.ts), read from `plan_sessions` / `plan_events`; refused requests left out, chat filter on player words, 8 s cache cleared when the planner logs for that world, 3 tests); `shared/making-of.ts`; `prepareChat` / `cleanChatText` take an optional length. Client: [`MakingOfStone.tsx`](../src/components/MakingOfStone.tsx) (stone at `(-1.5, 2)`, tap it or its label), [`MakingOfPanel.tsx`](../src/components/MakingOfPanel.tsx) (bottom sheet on phones, right panel on desktop, refreshes every 15 s while open, 4+ hand edits in a row fold), the planner says the conversation is public. Privacy + Terms (Nov 2). Also wrote down Alex's two standing rules (stateful like real life; every creation, minds and their prompts included, can come back to life elsewhere) and the portable-minds questions in [Stateful worlds and portable creations](#stateful-worlds-and-portable-creations-alex-2026-11-02). Removed a duplicate copy of that section that had crept in. Checked against local services at 390×844, 360×740, 844×390 and 1440×900: the label shows near the stone (fully on screen in portrait after moving the stone to `(-1.5, 2)`), tap opens the sheet (44 px close, no sideways scroll, 38 hand edits folded into one line), close works, no console errors. Not checked: a real phone, and a world with several authors. The stone is decoration (no collider). | Alex: try it on prod. Later: portable minds `/grill-me`; other ways of making a world (Make, terrain digging) could write on the stone |
| 2026-11-03 (evening) | **Music grill, no code** (Alex: the background is "an awful droning… just a low hum"; wants something mystical). Decided: cosmic/dreamy generative synth (Vangelis, Stellaris, Hearts of Space), Lydian wonder drifting through bittersweet chords, always on, pool shapes it but never silent (ROADMAP deviation logged), every world sings in space (seeded from its ID until the planner gives it a ~3 min instrumental loop), distance crossfade, creator ambient sound replaces music inside and out, ears on the avatar facing the avatar's way, separate Music/Sounds sliders, no backfill. Alex: the ElevenLabs key is set (docs were stale). Future: voice chat; explicit music falls back to seeded music for other age tiers. Full table + 6 build slices: [Universe & world music](#universe--world-music-alex-2026-11-03-grill). | Slice 1: universe music engine |
| 2026-11-03 (night) | **Universe & world music: all six slices shipped (rough draft)** (Alex: align ROADMAP, then build it under `/goal`). **ROADMAP audio section rewritten** to the grill (Alex's explicit request). **The drone is gone.** (1) **Generative music** ([`shared/music.ts`](../shared/music.ts), [`src/audio/music/piece.ts`](../src/audio/music/piece.ts)): D Lydian, a weighted chord walk (I · II · V · sus chords bright; iii · vi · vii · ♭VI · ♭VII · iv bittersweet) pulled by a mood that drifts each chord; voice-led detuned-saw pads with a slow filter swell, soft sine bass, lead phrases that drift in and out (brass / glass / flute / choir), FM shimmer bells through a long echo, one 5.5 s convolver reverb shared by every piece. Pool: high 5 pad voices + everything … critical = **one faint voice** (never silent). Night: lower voicings, wetter, slower. Speed opens the filter + more shimmer; warp charge sweeps the filter, the landing blooms onto a new chord. Near Origin (and inside it) the **home theme** (A E D C♯ D · A B G♯ F♯). Past the Frontier / Ghost worlds: open sus chords only, darker, wetter. Players nearby: a faint "ah" voice each (≤ 4). (2) **Ears on your character**, facing its way (space: ship position + orientation; worlds: avatar head + facing); old camera `SpatialListener` removed. (3) **Every world sings in space:** nearest 1 (Low tier) or 2 worlds within 180 u, smoothstep to full at 28 u, the universe fades to 12 %, the second world is ducked under the first (two keys at once is mud); equal-power panner at the world. Unprompted worlds play their **seeded version** (key from D's circle-of-fifths neighbours, lead, swell, pace, mood from the ID hash). (4) **Inside:** the same slot carries on through the portal; a creator ambient sound replaces the music inside and from space (`WorldSound` component retired; the director plays it). (5) **Planner music:** `ensureWorldMusic` gives every planner answer exactly one `music` asset (`world-music`, can't be removed, can be reworded / remade); Manifest starts it (owners only: `owner_only` otherwise) as a 180 s ElevenLabs job with `instrumental: true` (genai forces `force_instrumental`); `hookWorldMusic` writes it to the world's meta when it finishes (even if the maker left: the sweeper reconciles), stand-in `.wav`s ignored. Server mirrors meta `music` / `ambientSound` into the universe entry (`mirrorWorldSound`, on room load + meta changes + offline writes + a batched boot sweep). Make → Music → **Use as world music ♪**. Music hold 46 mana (MUSIC_SECONDS max 120 → 180). (6) **Music + Sounds sliders** + one mute (old `volume` migrates to Sounds). Console: `awebornMusic.status()`, `.band()`, `.sun()`, `.edge()`, `.home()`, `.company()`, `.speed()`, `.world(id)`, `.seed(id)`, `.render({...})` (bounces a WAV), `.reset()`. **Also fixed:** the server's world entries never carried `coCreators` (`rooms.getWorldEntry`), so co-creators weren't owners server-side. Privacy (ElevenLabs makes sounds + music, incl. each planned world's music from the plan; the universe's music is made on the device) + Terms (world music heard from space; every planned world gets one) dated Nov 3; MANA_COSTS rows. **Checked:** 9 music tests + world-music blueprint test + mirror/authority tests (147 sync, 146 shared, 9 genai); tsc, oxlint, build; offline renders (60–90 s each: harmony moves every ~10–14 s, high RMS 0.083 → critical 0.021, never silent); live in Chrome at 390×844 against the local sync-service: starts on the first tap, two worlds near spawn crossfade under the universe, flying to *Lost* swaps the lead world, Music 0 → silent, mute suspends, entering *Lost* keeps its piece with the universe at 0, no console errors; Music/Sounds sliders at 390×844, 360×740, 844×390, 1440×900 (44 px targets on touch, no sideways scroll). **Not checked:** how it sounds (Alex: listen; WAV previews were bounced), the planner music end to end against real ElevenLabs (first real manifest will tell), PlannerPanel music row visually (needs a live planner call). | Alex listens; tune by ear |
| 2026-11-06 | **Playtest fixes + minds you keep** (Alex relayed player feedback from an iPhone 14, then picked up portable minds). **Phone Make sheet:** every text field on touch is ≥ 16 px (the Library search and Create prompt were 14 px, so iOS zoomed the page on focus and often stayed zoomed: the sheet sat half off-screen, Terrain was out of view, taps landed wrong); sheets no longer auto-focus a field on touch (it popped the keyboard over the sheet); Library and Make tab bars scroll sideways with a faded edge and keep the chosen tab in view; Create's kinds row is a div (WebKit won't scroll a fieldset), the Create form scrolls inside and stops above the thumb buttons; sheet controls ≥ 44 px. **Kick revamp:** the flight collides with voxel terrain (floors, walls, low ledges, cave roofs), other placed things and the world's real edge (it only knew y = 0 and the old 40 m room, so on any planned world it sank into the hill); computed once per kick and drawn smoothly between steps; only the kicker writes the landing (anyone after 7 s); things fly upright. **Motion / grab:** kick and grab aim at where a roaming creature *is* (home + roam), not its home spot; a carried thing is drawn from your hands every frame (the 10 Hz writes made it step), others see it glide; a carried creature stops roaming and turning (new `carry` mark), and setting it down moves its home so it walks on from your hands; if the server keeps refusing your moves you let go instead of tugging; root-motion tracks pinned on animated rigs; no facing twitch when someone stands inside its footprint. **Minds you keep** (decisions: branch like git, memories come along, the shelf is public and credited): versions are content-addressed `mind_nodes` with a parent, holding the words, the exact compiler request, its system prompt (`mind_texts`) and model; a creation's mind is a head pointer; Save to Library publishes the head; Library → Minds holds a saved body that wakes up with the mind; the Life sheet shows every version (the words as typed, how they were written to the mind, what it became) and can give a creation a saved mind (free). Old minds' `mind_versions` turn into nodes on first read. Privacy + Terms (Nov 6). **Checked:** shared sim + policy tests (52 pass, 6 new kick tests, 3 new policy tests); a CSS harness with the real stylesheet at 390×844, 360×740, 844×390 (tab bars fit at 390 and scroll at 360, inputs 16 px, no control under 44 px in the sheets, Life sheet history fits). **Not checked:** this session had no `node_modules` (no network), so no `tsc -b`, no Vite build, no app in a browser, no server tests with SQLite; type errors were diffed against the pre-change tree with missing packages stubbed as `any`. Needs a real-phone pass. | Alex: on an iPhone, Make sheet (Library tabs incl. Terrain, Create kinds, search without zoom); kick things on a hill and against a wall; grab a roaming creature; save a mind, give it to another creation, read its history |
| 2026-11-07 | **Age grill, no code** (Alex: *"I really like how reddit does it"*, any model including adult ones, *"extremely transparent"*, *"I want to create safety"*). Decided: **18+ for everyone**; everyone worlds plus **18+ worlds** (any 18+ creation makes the world 18+); door = sign-in + birthdate + *Show 18+*, plus a selfie age estimate only where the law requires one; tagged by **adult-capable model / maker / AI rater**; an open public model menu with **every output checked against the hard lines**; **stylized-only** explicit imagery; hard lines (minors in any style, real people sexual, doxxing, harm uplift, promoting real violence; NCMEC reporting); **veiled planets** on the map; a **money firewall** (no cards from 18+ worlds, keep Stripe); romantic/sexual minds with care rules; a gated story stone; transparency (public prompts, an anonymous action log, a quarterly report, a human appeal). Federation (Mastodon model) for later. Supersedes the Nov 2 tiers. [Details](#18-worlds-the-reddit-way-age-grill-alex-2026-11-07-no-code) |
| 2026-11-07 (later) | **Age research + reconciliation, no code.** Five research tracks → [report](../docs/research/2026-11-adult-models/reports/Adult%20capable%20models%20for%20Aweborn.md) (text: open-weight models through OpenRouter with ZDR, not Claude/OpenAI; images: self-hosted Chroma/FLUX.2 klein; 3D explicit deferred, since Meshy bans it; voice: ElevenLabs pending written confirmation; output gate: an apparent-age check for stylized art has to be built, it is the critical path; ROOST Coop + NCMEC; real age checks needed in more places: AU, FR, IT, BR, non-one-third US states). Whole-repo sweep → [reconciliation-inventory.md](../docs/research/2026-11-adult-models/reconciliation-inventory.md). Decisions 3/5/7 amended, **containment model** added (Alex: no NSFW leaking into everyone worlds via the Library etc.), open questions listed. Other phases, ROADMAP, README and the business plan cross-referenced. |
| 2026-11-07 (night) | **Containment round, no code** (Alex). Re-tagged items leave everyone worlds and are replaced by a same-size, same-collider stand-in; only rated items are 18+ (where something was made doesn't taint it); owner and co-creators can flip a world 18+, and going back needs every 18+ item removed plus a re-rating; a card of a world that turned 18+ lands beside the veiled planet. [Containment](#containment-18-never-leaks-into-everyone-worlds-alex-2026-11-07) |
| 2026-11-08 | **One growing plan per world; the planner sees everything, anonymously** (Alex: plans additive; "Add and undo only"; memory = everything in the world, no user associations, research IDs for traces; one growing plan). `world_plans` (seeded from a world's latest session, keeping its id as the plan id so placed objects still count as made) holds the plan every conversation reads and extends ([`shared/world-plan.ts`](../shared/world-plan.ts)). Two layers: **made** (objects placed with the plan's `planKey`, features in the ground) is locked; **planned** is editable, and only by whoever added it (who-added kept per item by player id, never shown to the planner). Turns, hand edits and Restore (the undo) all go through `mergeWorldPlan`: made things stay, others' planned items stay, the ground's size/seed fix once written, materials only grow, ground features leave only by your own undo, and an undo never brings back others' items. The planner's system prompt now carries THE WORLD AS IT IS (ground, every placed thing with its prompt, counts of hand-placed blocks), others' planned items (read-only) and the last 40 lines of earlier conversations in the world, with no names or ids; new GROWING WORLDS rules (1–4 additions per request in a built world). Make never remakes what's placed or the world's music once it has some (Redo changes music). Client: Plan opens on the world plan for newcomers; *Add to terrain* / *Undo terrain changes* / *Terrain up to date*; *Make models* prices only what's left (*All made ✦*); adding to the ground no longer wipes hand digging (only a new size/seed does). Privacy updated. Checked: shared tests (world-plan 12/12), the real `planner.ts` end to end against node:sqlite with a fake model (7/7: seeding, anonymous context, made/others' items kept, edit refusals, undo, make skips), server tsc no new errors, client files no new type errors. **Not played in a browser.** Known gap: who-added is per character, not per account. | Alex plans in Lost / The Drift: add something, check nothing was replaced, Undo it. |
| 2026-11-10 | **Containment round 2, no code** (Alex). No portals across tiers (an 18+ world's children are 18+; a child that flips inside an everyone parent seals its portal there, proposed); one mind, one tier (any 18+ memory makes the whole mind 18+); physical rooms follow each device's own door (no event mode); hate speech and IP infringement are hard lines everywhere. Reconciled in phases 06 and README. |
| 2026-11-10 (later) | **Nested worlds + mind memories** (Alex). Tiers flow down, never up: every child of an 18+ world is 18+, parents above stay everyone, and an 18+ child inside an everyone world shows veiled with the 18+ mark (replaces "no portals across tiers"). Intimate memories are kept for the mind's whole life; a player's own erasure request still removes them. |
| 2026-11-10 (night) | **Gaps before 18+, first pass (local commits, not pushed: a push deploys).** Fail-closed safety check; checked sign text (`approved-text.ts`); an image check (`checkImage`) on thumbnails and card photos; an **output gate** (`output-gate.ts`, genai `library.rating`): pictures, models (Meshy preview) and sounds are rated before anyone else sees them, the shelves show only `everyone`, blocked files get a 410, and the existing Library is rated by a sweep. Storage: the root cause of Lost's missing models found (8 models over the 30 MB optimize cap had no web copy) and `infra/opt-giants.sh` written; `OPT_MAX_MB`; optimizer deaths now logged. Tests: genai 10/10, sync 164/164. [Tracker](#gaps-before-18-alex-2026-11-10) |
| 2026-11-10 (late) | **18+ research gaps closed** ([follow-up](../docs/research/2026-11-adult-models/gaps-followup.md)). Most GPU clouds ban porn (RunPod, Modal, Hetzner, Together, fal) → start on Vast.ai Secure Cloud, ask Modal/Baseten in writing; image models Illustrious-XL v1.1 (corrects the report: Open RAIL++-M, commercial OK) + Chroma1-HD; avoid NoobAI/Pony; text hosts DeepInfra + Parasail OK, exclude Novita + Together; 3D TripoSR. Decision 5 updated. |
| 2026-11-10 (night, end) | **Ops closed out.** VPS resized to 4 GB (`aweborn-vps-3`) and restored (world DB only on 2026-11-11 02:07 UTC; the first restore silently didn't install; see HANDOFF); genai limits raised; all assets on the CDN; `jobs.db` hourly to S3; blocked files leave the CDN (IAM applied by Alex); story stone anonymous. Remaining items are listed in README → NEXT UP. |
| 2026-12-22 | **Meshy API v2** (Meshy's notice of 2026-12-02: v1 gets no new features after 2027-01-15 and stops working 2027-03-15; same key, same models). All Meshy calls now go through one small client, [`meshy.ts`](../server/genai-service/src/meshy.ts): create on `/openapi/v2/<type>`, read any task on `/openapi/v2/tasks/<id>`, results under `output`, one error shape (`code`), waits follow `Retry-After`.<br>(1) **Models are one task, not two.** v1's preview → refine pair is deprecated; one request now carries the shape model (`MESHY_AI_MODEL`, still `meshy-6-lite`) and a `texture_model` (Lite for Lite, `meshy-7` otherwise), with PBR maps and GLB only. Same credits (15 Lite, 30 full); the cost recorded is what Meshy reports. A failed model starts over (there is no finished shape to resume from any more).<br>(2) **Animate** (remesh → rig → clips) and the **web-copy remesh** moved from v1 to v2. The rig asks for `skeleton_template: "meshyrig"`, because v2's default (`mixamo`) renames the bones the client reads (Hips, LeftFoot, RightFoot). v2 rig files carry 4 extra tip bones with no skin weight.<br>(3) **Not a biped** arrives as a failed task (`model_not_riggable`), not a 422: `retry.ts` and the maker's message (`creations.ts`) know both.<br>(4) Jobs mid-flight at the deploy finish the v1 way (`legacyStage` in `providers.ts`). **Delete that path after 2027-03-15.**<br>**Checked:** typecheck, 17 genai tests (new `meshy.test.ts` runs the model flow against a stand-in for Meshy). **Checked live on prod after the deploy (2026-12-22):** Make ▸ Object with "A creature that comes alive" (a clay robot) finished in about 2 minutes, textured, with its thumbnail, for 30 mana (15 credits, as before); Animate (calm gait) then finished in about 2 minutes for 44 mana (22 credits, as before). The animated GLB has one skin, 28 joints, the bones `Hips` / `LeftFoot` / `RightFoot`, and four clips in the order asked (`Idle`, `Casual_Walk_inplace`, `Talk_with_Hands_Open`, `Big_Wave_Hello`) renamed to their roles. **Found by that test (not a Meshy fault):** the robot couldn't be seen. Make ▸ Object placed every model at a fixed y of 0.5, so on ground at y = 1 a 1 m creature sat wholly underground (the rig, clips and texture were all fine; it was drawn every frame and lost the depth test). `CreatePanel` now puts a made model on the ground in front of the maker, like pictures and sounds. A creature that stays put (roam 0) still keeps the height it was placed at; only roamers follow the ground. The test robot was lifted to the ground and set to roam 6 m. **Not checked live:** the web-copy remesh (only runs for an original over 30 MB), the not-a-biped failure, and a job that was mid-flight across the deploy. Not used here, so untouched: webhooks, the Meshy CLI and MCP server. |
| 2026-12-23 | **Made models land on the ground: merged, deployed and checked.** The fix in the row above sat on the branch `make-on-ground` overnight: the session that wrote it was not allowed to push a deploy without Alex. Alex, 2026-12-23: *"make sure it gets merged and deployed"*. It went through pull request #3, the first through the lock on `main` ([engineering-setup.md](../docs/operations/engineering-setup.md)): `pr-check` and `paths` passed, it merged itself (`d3b52ac`) and the deploy followed a minute later.<br>**Checked:** a new walkthrough, [`check-make-on-ground.mjs`](../scripts/verify/rig/check-make-on-ground.mjs), with the maker's two routes faked and everything else real. On ground 7 m high a made model's base is on the ground, 2.5 m in front of its maker; the same for a creature made to come alive; a world with no terrain places it where it always did. Run against the code before the fix it fails, with the model's middle at 0.5 m inside the ground. The script the live site serves has the new placing and no longer has the fixed height.<br>**Not checked:** a real making on the live site (it spends mana). |
| 2026-12-23 (evening) | **Our own models: a plan.** Alex chose to run Aweborn's own models for pictures, 3D, music, sounds, voice and later video, instead of adding Venice. [The plan](../docs/research/2026-12-self-hosted-models/README.md): a GPU on AWS in our own account, off when idle; a first pick per kind under Apache or MIT (Z-Image-Turbo, Chroma1-HD, TRELLIS.2, ACE-Step 1.5, MOSS-SoundEffect, Kokoro, Wan 2.2); the checks for 18+ files move onto the box; text stays where it is for now. No code. | Alex's four choices at the end of the plan; then the GPU limit request and the private path for 18+ files |
| 2026-12-23 (night) | **The private path for 18+ files.** Alex: *"start the private path"*. Pictures and sounds rated 18+ now have a private home (`adult/`, never the CDN), a tag on the job and the Library row, a list on the sync service, refusal before a world for everyone keeps them, and delivery only with a 5-minute pass that the adult gate hands out and re-checks per file. Proven with a stand-in maker that is off in production (`ADULT_FILE_PROVIDER=stub`), so nothing a player can do changed. Details: [Built 2026-12-23 (night)](#built-2026-12-23-night-the-private-path-for-18-files). The counsel agent was asked to prepare the NCMEC registration and the reporting runbook. The plan's cost section was corrected (Vast.ai can be switched off when idle too) and gained the managed GPU services. |
| 2026-12-23 (night, later) | **The private path merged and deployed** (pull request #20, Deploy 51481060184: server and site both green). **Host for our own models (Alex):** not Vast.ai, and no long first wait; Google Cloud Run is the candidate, to be measured first. Recorded in [the plan](../docs/research/2026-12-self-hosted-models/README.md#the-first-wait-decides-alex-2026-12-23-night). |
| 2026-12-23 (20:42 Eastern) | **Host for our own models: AWS (Alex).** *"Yes, let's do AWS, we've settled on it."* EC2, woken when a player arrives so the first wait is hidden; the credit does not cover always-on; Cloud Run is the fallback. The GPU limit request (0 to 8 vCPUs, us-east-1) is filed. `aweborn-assets` was applied at his word (the genai writer may delete under `adult/*`); the infra check reports every stack in sync. [The plan](../docs/research/2026-12-self-hosted-models/README.md#the-first-wait-decides-alex-2026-12-23-night). |
| 2026-12-23 (late) | **The GPU stack and the worker: written, not created.** Alex: *"please get the stack and worker setup. It's alright that it can't go out yet."* `infra/cloudformation-gpu.yml` and `infra/create-gpu.sh`; `server/gpu-worker` (the worker, the Z-Image-Turbo recipe, the weight list with hashes, the box's setup scripts); the genai service's side (`gpu.ts`) and the sync service's "a player is here" call, both off. Tested without a GPU; nothing has run on one. [Written 2026-12-23 (late)](#written-2026-12-23-late-the-gpu-stack-and-the-worker-not-created-no-gpu-has-run-it). |
| 2026-12-27 | **The GPU limit is granted; the box is still not created.** AWS approved the request on 2026-12-24 (support case 179807678500807: "All G and VT instances" in us-east-1 is now 8 vCPUs, enough for one `g6.2xlarge`), as the mail digest of 2026-12-27 reports it; the number was not read from the account. Nothing is rented by the grant. What is left is Alex's: make the Tailscale OAuth client for `tag:gpu` and run `infra/create-gpu.sh`, about $21 a month for the disk from that day and about $0.98 for each awake hour ([the steps and the cost](../server/gpu-worker/README.md#before-the-box-is-created-alex-or-a-session-at-his-word)). The engineering agent wrote the notes and started nothing (AWE-87). |
| 2026-12-29 | **No NCMEC registration; the public form on notice (Alex).** *"we decided to forgoe that in favor of using the public submissions page following any notice of a report of against the rules content"*, decided with the counsel agent in Paperclip (this session took Alex's word and did not read the Paperclip record). Aweborn does not register as an electronic service provider; when it has notice of apparent CSAM it reports through NCMEC's public CyberTipline form. The runbook (who files, what is preserved, for how long) is still needed. Same day: **Z-Image-Turbo is the first 18+ picture model** (*"Z image is a great start"*), **the apparent-age check is required** (*"We definitely need the … age check"*), and the box itself steers every 18+ picture to clearly adult subjects (*"something in the generation that steers it toward that kind of content without the prompter saying so"*): [server/gpu-worker](../server/gpu-worker/README.md#18-pictures-the-frame-and-the-check). |
| 2026-12-29 (evening) | **18+ pictures switched on (Alex).** Asked whether to switch them on now or hold for the lawyer's answer named in Counsel's runbook, Alex (spoken, 8:05 PM Eastern): *"No, you could switch it on anyway."* `ADULT_FILE_PROVIDER=ours` in the genai deployment: an 18+ picture is made on Aweborn's own GPU box, which writes its own words around the prompt and checks the finished picture (apparent age at a line of 30, real person, photo-real; measured over five rounds: 0 of 48 young-looking test pictures passed, 27 of 30 adult pictures passed). That check is the picture's rating, so it is never sent to an outside model; no fallback to an outside provider. **Who can ask:** only accounts the adult gate allows, which today means accounts Aweborn has confirmed as adults itself (no vendor, no place lookup). Anime, chibi and toy-like 3D styles are not offered (the check refuses them at any age). **Not in place:** the lawyer's answer in the runbook; a quarantine copy of a refused picture (the box drops it and keeps nothing); an age-check vendor; 18+ sounds, voices and models. Privacy says so in the same push. [server/gpu-worker](../server/gpu-worker/README.md#18-pictures-the-frame-and-the-check). |
| 2026-12-29 (night) | **Facts records, in a pull request that waits for Alex (engineering agent, task AWE-130).** When the output check stops a file on the under-18 hard line, the sync service writes a record of the facts a report needs (account, addresses with times, when and how the file was made and stopped, its hash, where it is preserved, the world) and mails Alex the record's name: the runbook's steps 3 and 5, with nobody opening the file. The same record can be made for an account named in a report. The chief of staff reads it through a tool and a private port that stay off until Alex makes a token and a Tailnet grant. What it holds, what it never holds, how long, and what is not covered (pictures in worlds for everyone, refused requests, chat, pausing the account): [docs/operations/report-facts.md](../docs/operations/report-facts.md). Privacy says it in the same pull request. Checked: unit tests for the record, the mail, closing and the reader, and the staff tool against a real listener on a throwaway database. Not checked: a real blocked file end to end, the mail through SES, the port on the cluster. *(Later the same night: the counsel agent reviewed the field list on task AWE-131 and its changes are in the same pull request: the world's name is out, a record by account says whose account it is, the chief of staff reads open records only, a filed record can only be destroyed, and Alex is mailed when one turns a year old. Two choices are left for Alex, in the doc.)* |
| 2027-01-01 | **Facts records merged and live on the sync service; the generation service's half is not deployed.** Alex: *"Merge 59, 62, and 50"*. The merge stopped the sync service from deploying twice, because the reader's host port (1241) was already the GPU operator's; the game stayed up on the earlier version, and a session of Alex's moved the reader to 1242. What was checked, what the generation service still needs (one manual deploy run) and the test that now guards host ports: [docs/operations/report-facts.md](../docs/operations/report-facts.md), "After the merge". |
| 2026-12-30 | **Extreme categories are hard lines (Alex).** Told that ElevenLabs' policy bans incest, bestiality and necrophilia erotica, non-consensual content and gratuitous gore, which the rater allowed in 18+ worlds, Alex: *"We should block those as well. We don't want to support the ones listed by you just now."* Read as a rule for all 18+ content (text, pictures, models, voice), not only lines sent to ElevenLabs. Decision 7 gains the bullet; the rater's hard lines gain `extreme` for text and images (`safety.ts`); Terms name it. Graphic gore that serves a story stays rated 18+. Where "without consent" ends (role-play between consenting adult characters) is the rater's judgment and not tested on real lines. Not changed: the GPU box's own picture judge (`gpu-worker/src/adult.ts`) checks age, real people and photo-realism only; the prompt is rated before it gets there. |
| 2026-12-27 | **Wording only: the audience rule reads the same everywhere** (Alex, on pull request #28: *"update … with the now accurate and correct intent"*; task AWE-79). Decision 1 of the Nov 7 grill is struck and carries the rule that replaced it (for everyone, no minimum age, no age entry; research only behind the 18+ switch). The open question "Mission and funders" is marked answered, and the "contradiction already live" line is marked no longer true. In `phases/README.md` the "18+ worlds" and "Age restriction hardening" rows say where things stand; `docs/BUSINESS_PLAN.md` §7, `docs/mission/README.md` and the grants role file say the same. No rule changed and no code. Dated session-log rows are left as the record of their day | The lawyer pass on the public pages is still open |
| 2026-12-31 | **Wording only: two notes still gave the 18+ switch as the research filter** (task AWE-159, found by Grants). Alex replaced that rule on 2026-12-31: research is its own opt-in, for adults ([Phase 10 → Decisions](./10-game-layer.md#decisions)). Decision 1 of the Nov 7 grill and `docs/BUSINESS_PLAN.md` §7 now give the present rule in the words of RESEARCH.md, data principle 5, and the Privacy page's "Age" section, each with a dated mark; the "contradiction already live" line and the "Minors and the age check" note in `phases/README.md` carry a mark too. No rule changed and no code. Left as the record of their day: `docs/legal/2026-11-game-layer-pages.md` and `docs/sessions/2026-12-23-session-telemetry.md`. Not checked: the same claim said in other words than "18+ switch / door / toggle" near "research" | – |
| 2027-01-01 | **Created voices for players: decided, built, off.** Alex: *"Yes, players should get created voices. with the suggested limits"* (the voice as picks from our own lists so a player's words never reach ElevenLabs; shared voices; characters' lines only, deleted from our ElevenLabs history after they are spoken). Built behind `CREATED_VOICES=1` on the sync service, not set: `shared/voice-spec.ts`, genai `voice-library.ts`, `minds.ts`, the Life sheet. Waits on Counsel reading the Privacy wording; Privacy and RESEARCH.md move with the switch. Record and open points: [created voices](../docs/research/2026-12-created-voices/README.md). |

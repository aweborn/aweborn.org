/**
 * Aweborn — Shared CRDT Schema Types
 *
 * These types define the structure of Yjs documents used by both the
 * client and the sync-service. They mirror the ROADMAP.md spec exactly.
 *
 * Import path:
 *   - Client:  import type { WorldEntry, ... } from "@aweborn/shared/crdt-schema"
 *   - Server:  import type { WorldEntry, ... } from "../../shared/crdt-schema.js"
 */
import type { Game } from "./game.js";

// ── Spatial ──────────────────────────────────────────────────────────

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Sector coordinate — derived from a position by dividing by SECTOR_SIZE
 * and flooring. Each axis is an integer.
 */
export interface SectorCoord {
  sx: number;
  sy: number;
  sz: number;
}

/** Sector grid resolution (units per axis). Matches LOD Medium→Far boundary. */
export const SECTOR_SIZE = 1000;

/** Minimum distance between resolved world positions (units). */
export const MIN_WORLD_DISTANCE = 50;

/** Convert a world position to a sector coordinate. */
export function positionToSector(pos: Vec3): SectorCoord {
  return {
    sx: Math.floor(pos.x / SECTOR_SIZE),
    sy: Math.floor(pos.y / SECTOR_SIZE),
    sz: Math.floor(pos.z / SECTOR_SIZE),
  };
}

/** Deterministic string key for a sector (used as room name / map key). */
export function sectorKey(s: SectorCoord): string {
  return `${s.sx}:${s.sy}:${s.sz}`;
}

/**
 * Get sector keys for a 3×3×3 cube centered on the given sector.
 * This is the set of sectors a client subscribes to.
 */
export function adjacentSectorKeys(center: SectorCoord): string[] {
  const keys: string[] = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dz = -1; dz <= 1; dz++) {
        keys.push(sectorKey({ sx: center.sx + dx, sy: center.sy + dy, sz: center.sz + dz }));
      }
    }
  }
  return keys;
}

// ── Universe CRDT (Layer 1) ──────────────────────────────────────────

/**
 * A single world's metadata entry in the Universe CRDT.
 * Stored in Y.Map("worlds") keyed by world id.
 *
 * ~100 bytes serialized.
 */
export interface WorldEntry {
  id: string;
  name: string;
  creator: string;

  /** Position requested by the creator ("plant where you stand"). Immutable. */
  intendedPosition: Vec3;

  /** Position after server spatial resolution. Written ONLY by server. */
  resolvedPosition: Vec3;

  /** Unix timestamp (ms) of when the server last resolved this position. */
  resolvedAt: number;

  /** Display color (hex). */
  color: string;

  /** Sector key (derived from resolvedPosition). */
  sector: string;

  /** false = Ghost on the universe map (outside the Frontier, meter not yet full). Only a look: interiors are identical. */
  solidified: boolean;

  /** Unix timestamp (ms) of when the world was solidified. 0 if ghost. */
  solidifiedAt: number;

  /** Ephemeral presence count (updated by server). */
  playerCount: number;

  /** Unix timestamp (ms) of last activity. */
  lastActive: number;

  /** Unix timestamp (ms) of creation. */
  createdAt: number;

  /** If planted inside another world (recursive CRDTs): the enclosing world's ID. Absent = outer space. */
  parentWorldId?: string;

  /** Whether any signed-in player may plant child portals inside this world (`true` by default; `false` = creator only). */
  allowPortals?: boolean;

  /** Players the creator named as co-creators: they may change anything in the world (Rough Draft M1). Server-written. */
  coCreators?: string[];

  /**
   * The world's music and ambient sound, mirrored by the server from the world's
   * own meta so it can sing in space before anyone loads its doc (2026-11-03).
   * Each is a generated file name (`<sha256>.mp3|wav`). Server-written.
   */
  music?: string;
  ambientSound?: string;

  /**
   * What the world looks like inside, for its card painting: one small JSON string
   * (shared/world-look.ts), mirrored by the server from the world's own doc
   * (2026-12-23). Absent = nobody has shaped the world yet, or an 18+ world. Server-written.
   */
  look?: string;

  /**
   * The world's card painting from the image model: a file in the asset store
   * (`<sha256>.webp`, shared/card-painting.ts). Absent = its card shows the
   * built-in painting made from `look`. Server-written (card-art.ts).
   */
  cardArt?: string;

  /**
   * `"adult"` = an 18+ world (absent = for everyone). Chosen when the world is made and
   * never changed (Alex, 2026-11-24); a world planted inside an 18+ world is 18+ too.
   * Only players behind the 18+ door can make, enter, see into or change one.
   * For an 18+ world this shared entry holds no real name and no music, because the
   * universe goes to everyone: `name` is `ADULT_WORLD_NAME`, and the real name is on
   * the server (`adult-worlds.ts`) and in the world's own doc. Server-written.
   */
  tier?: "adult";
}

/** What an 18+ world is called wherever its real name must not show (the shared universe, lists, anything public). */
export const ADULT_WORLD_NAME = "18+ world";

/** Is this an 18+ world? */
export const isAdultWorld = (w: { tier?: unknown } | null | undefined): boolean => w?.tier === "adult";

/** `{ tier }` from an untrusted value. */
export function worldTierField(tier: unknown): { tier?: "adult" } {
  return tier === "adult" ? { tier } : {};
}

/** `{ look }` from an untrusted value: a short string or nothing (shared/world-look.ts parses it). */
export function worldLookField(look: unknown): { look?: string } {
  return typeof look === "string" && look.length > 0 && look.length <= 400 ? { look } : {};
}

/** Fixed interior XZ coordinates of the Return Portal inside any nested child world (right behind the `(0, 10)` spawn). */
export const RETURN_PORTAL_XZ = { x: 0, z: 14 } as const;

/**
 * Universe-level mana state (Phase 05, formula v3: the pool is the treasury).
 * Stored in Y.Map("mana") on the Universe CRDT. **Server-authoritative:** the
 * sync-service rebuilds it from the append-only ledger and is the only writer.
 * All amounts are in mana (1 mana = $0.01, `K = 100` per dollar).
 */
export interface ManaState {
  /** The treasury now: all money in − all draws out. */
  pool: number;
  /** What players can create with now (≤ pool). */
  creative: number;
  /** Estimates held for in-flight manifestations. */
  reserved: number;
  /** Σ money in + Σ awe reach. Never falls; sets the Frontier. */
  highWater: number;
  /** `c · ∛(highWater)`, `c = ∛10`. */
  frontierRadius: number;
  /** Lifetime mana in, all sources. */
  totalIn: number;
  /** Lifetime draws by Form 990 function (shooting-star color). */
  drawnBy: Record<ManaFunction, number>;
  /** Lifetime draws by in-game purpose (shooting-star motion). */
  drawnByPurpose: Record<ManaPurpose, number>;
  /** Lifetime mana the creative share gave up to cover bills (disclosed shrink). */
  shortfall: number;
  params: { K: number; alpha: number; tauDays: number; c: number };
  /** Unix ms of the last gift (0 = none yet). */
  lastDonationAt: number;
  /**
   * How full the pool feels, 0…1: creative ÷ 30 days of creation draw
   * (`shared/mana-level.ts`). Drives ambience (M2) and the sky (M4).
   * Optional: older servers and cached docs don't have it.
   */
  level?: number;
  /**
   * The name the latest giver chose to show in the golden wave, or null
   * (most gifts stay anonymous; opt-in only, M4). Optional for older docs.
   */
  lastDonorName?: string | null;
  /**
   * The latest card sale (M6): when, which world, and the buyer's name only
   * if they chose to show it. Drives the card swell + beam. Optional for older docs.
   */
  lastCard?: { at: number; worldId: string | null; name: string | null } | null;
}

export type ManaFunction = "program" | "management" | "fundraising";
/** `refunds`: a gift returned to its giver (or a lost dispute), recorded as a labeled draw (Alex, 2026-10-27). */
export type ManaPurpose = "creations" | "research" | "cards" | "servers" | "compensation" | "refunds" | "other";

/** Public mana constants (Phase 05, decided 2026-10-14). */
export const MANA_PARAMS = {
  /** Mana per dollar: 1 mana = $0.01. */
  K: 100,
  /** Creative fraction of each unrestricted inflow. */
  alpha: 0.5,
  /** Drain horizon of the creative share, days. */
  tauDays: 30,
  /** Frontier scale: r = c · ∛(highWater) = 100 u · ∛($ ever in / 1,000). */
  c: Math.cbrt(10),
} as const;

/** Living Frontier radius for a given high-water line (mana). */
export function frontierRadiusFor(highWater: number): number {
  return highWater > 0 ? MANA_PARAMS.c * Math.cbrt(highWater) : 0;
}

/**
 * Personal caps, mana per rolling 24 h (approved by Alex 2026-10-16; see
 * MANA_COSTS.md). Solar ±10% applies on top. Raised 2026-10-17 (Alex): a
 * whole textured world (~9 models × 60 + planner turns) must fit in a day.
 */
export const MANA_CAPS = {
  /** Rolling window for personal caps and the global flow, ms. */
  windowMs: 24 * 60 * 60 * 1000,
  /** Players active within this long share the global flow. */
  activeMs: 30 * 60 * 1000,
  /** Chapters 1–4 (move … build): nothing generative yet. */
  beforeMaker: 0,
  /**
   * An unsaved (anonymous) player: no generative allowance. Guests explore,
   * enter worlds, place blocks and library models freely; making something
   * from thought draws on the shared pool and needs a signed-in player
   * (Alex, 2026-10-20; was 60 on 2026-10-19).
   */
  guest: 0,
  /** Chapter 5 (Maker tutorials). */
  maker: 600,
  /** Chapter 6, and chapter 7 (Voyager) at the level it was reached. */
  explorer: 1000,
  /** Added per level earned as a Voyager… */
  perLevel: 50,
  /** …up to this. */
  max: 2500,
  /** The global flow never drops below this: a lone player can always make a whole world. */
  pSolo: 1200,
} as const;

/**
 * Open-flow days: while one is running, the universe's flow is the whole
 * creative share instead of creative / τ, and each player's own daily cap is
 * lifted too (Alex, 2027-01-01 4:30 PM ET), so only the creative share bounds
 * a player who can make at all. Guests and chapters 1–4 still make nothing.
 * Provider spend limits and every age and content check are unchanged. Each entry ends by itself;
 * delete it to end it sooner. Afterwards the flow reads as used up until the
 * day's draws leave the 24 h window.
 */
export const MANA_OPEN_FLOW: readonly { from: number; until: number; note: string }[] = [
  // Alex, 2027-01-01 3:32 PM ET: friends are playing, flow "to unlimited"; 3:39 PM: "for the next week". Ends 4 AM ET Jan 9.
  { from: Date.UTC(2027, 0, 1, 20, 0), until: Date.UTC(2027, 0, 9, 9, 0), note: "friends playing through the winter break" },
];

/** Whether an open-flow day is running at `at` (ms). */
export function openFlowAt(at: number): boolean {
  return MANA_OPEN_FLOW.some((w) => at >= w.from && at < w.until);
}

/** Where a player is on the ladder (chapters 1–7; 7 is Voyager, reached by finishing Explorer). */
export interface PlayerProgress {
  chapter: number;
  voyager: boolean;
  /** Levels earned since reaching Voyager. */
  levelsSinceVoyager: number;
}

/** `base(level)`: a player's personal cap per 24 h, before solar. */
export function baseCap(p: PlayerProgress): number {
  if (p.voyager) {
    return Math.min(MANA_CAPS.max, MANA_CAPS.explorer + MANA_CAPS.perLevel * Math.max(0, Math.floor(p.levelsSinceVoyager)));
  }
  if (p.chapter >= 6) return MANA_CAPS.explorer;
  if (p.chapter === 5) return MANA_CAPS.maker;
  return MANA_CAPS.beforeMaker;
}

// ── World CRDT (Layer 2) ─────────────────────────────────────────────

/**
 * World metadata — Y.Map("meta") inside a World Y.Doc.
 */
export interface WorldMeta {
  name: string;
  creator: string;
  createdAt: number;
  color: string;
  solidified: boolean;
  parentWorldId?: string;
  allowPortals?: boolean;
  coCreators?: string[];
  /** The world's own sound (Rough Draft M5): a generated sound/music file that loops for everyone inside. Replaces the music, inside and from space. */
  ambientSound?: string;
  /** The world's music (2026-11-03): one long instrumental loop, from the planner or Make → Music. Absent = the world's seeded version of the universe music. */
  music?: string;
  /** The world's game (Phase 10): server-written copy of the stored record (shared/game.ts). Absent = the world isn't a game. */
  game?: Game;
}

/** A generated audio file name, as stored in world meta. */
export const AUDIO_ASSET_RE = /^[a-f0-9]{64}\.(mp3|wav)$/;

/** `{ music, ambientSound }` from untrusted values: only well-formed file names survive. */
export function worldSoundFields(music: unknown, ambientSound: unknown): { music?: string; ambientSound?: string } {
  return {
    ...(typeof music === "string" && AUDIO_ASSET_RE.test(music) ? { music } : {}),
    ...(typeof ambientSound === "string" && AUDIO_ASSET_RE.test(ambientSound) ? { ambientSound } : {}),
  };
}

/**
 * Per-world physics parameters — Y.Map("physics").
 * Each world can have different physics rules.
 */
export interface PhysicsParams {
  gravityX: number;
  gravityY: number;
  gravityZ: number;
  friction: number;
  airResistance: number;
  bounceCoefficient: number;
  waterLevel: number;
}

/** Default Earth-like physics. */
export const DEFAULT_PHYSICS: PhysicsParams = {
  gravityX: 0,
  gravityY: -9.8,
  gravityZ: 0,
  friction: 0.3,
  airResistance: 0.01,
  bounceCoefficient: 0.5,
  waterLevel: -10,
};

/**
 * A placed object inside a world — stored in Y.Map("objects")
 * keyed by object id.
 */
export interface PlacedObject {
  /** Manifested from a blueprint: `${blueprintId}:${assetKey}` (hides that item's ghost) */
  planKey?: string;
  id: string;
  type: string;
  x: number;
  y: number;
  z: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  material: string;
  /** Library items (blocks, shapes): the exact color they were placed with (`#rrggbb`). Absent = derived from the world color. */
  color?: string;
  placedBy: string;
  placedAt: number;
  /** Generated asset (Phase 07): content-addressed GLB name, served at `/assets/<name>`. */
  asset?: string;
  /**
   * The file is an 18+ file (Phase 07, 2026-12-23). **Server-written only**: the world authority
   * sets it when it accepts the object. It tells the app to load `asset` through the gate
   * (`/assets/adult/<file>` with a pass, src/lib/adultFiles.ts) and to keep no copy. Such an
   * object can only stand in an 18+ world that holds adult content.
   */
  adult?: boolean;
  /** The prompt that made it (shown on hover later; kept with the creation archive). */
  prompt?: string;
  /**
   * Media objects (Rough Draft M5). `type` says how they show:
   *   "picture"  a framed generated image (asset = <sha>.webp)
   *   "sound"    a glowing orb that sounds in 3D (asset = <sha>.mp3|wav); `media` says sound | music | voice
   *   "sign"     a sign carrying `text` (lore)
   */
  media?: "sound" | "music" | "voice";
  /** Sounds: loop while you're near (ambience, music) vs play once as you arrive (a voice, a chime). */
  loop?: boolean;
  /** Sounds: 0–1 (default 0.8). */
  volume?: number;
  /** Signs: the lore text. */
  text?: string;
  /**
   * Life (Phase 07 Life & minds, shared/life.ts): still | alive (procedural breathing, turning,
   * roaming) | animated (`asset` is a rigged GLB with idle/walk/talk/emote clips). Placer/owners edit it.
   */
  life?: import("./life.js").ObjectLife;
  /** Animated models: the still model it was rigged from (to switch back). */
  stillAsset?: string;
  /** A mind (NPC): the public part of its persona. **Server-written only** (world-policy SERVER_ONLY_OBJECT_KEYS). */
  mind?: import("./life.js").ObjectMind & { greeting?: string; greetingVoice?: string; sounds?: string[] };
  /**
   * Event-sourced physics (Phase 07): a kick from (x, y, z) at time `t` (ms).
   * Every client simulates the same flight; once settled, x/y/z is updated
   * and the kick removed.
   */
  kick?: { vx: number; vy: number; vz: number; t: number; by?: string };
  /**
   * Being carried (grab, 2026-11-06): who holds it and when they last moved it (server ms).
   * While fresh, every client draws it where the carrier puts it (a roaming creature stops
   * roaming, nothing turns to face anyone); a stale mark (carrier gone) is ignored.
   */
  carry?: { by: string; t: number };
  /**
   * Collision nudge (Phase 06, M7c): the server moved this new object off a spot another player's object
   * already took (typically two phones that placed things offline). `fx`/`fz` is where it was placed,
   * `t` the server time (ms); clients slide it from there to x/z once.
   */
  nudge?: { fx: number; fz: number; t: number };
}

/**
 * Terrain data — Y.Map("terrain").
 * Procedural generation seed + per-chunk modifications overlay.
 */
export interface TerrainData {
  seed: number;
  // modifications stored as nested Y.Map keyed by chunk coordinates
}

/**
 * Chat message — stored in Y.Array("chat").
 */
export interface ChatMessage {
  sender: string;
  text: string;
  t: number;
  /** A mind's line (sender `npc:<objectId>`, server-written): its spoken clip, body clip and who it answers. */
  voice?: string;
  anim?: "talk" | "emote";
  to?: string;
}

// ── Player Presence (Awareness Protocol) ─────────────────────────────

/**
 * Ephemeral player state broadcast via Yjs awareness (~40 bytes per player).
 * Not persisted.
 */
export interface PlayerPresence {
  id: string;
  position: Vec3;
  velocity: Vec3;
  /** null = flying in universe, string = inside a world */
  inWorld: string | null;
  color: string;
  /**
   * Inside a world: facing unit vector in XZ (Phase 07). While `inWorld` is
   * set, `position` is in that world's interior coordinates, not universe ones.
   */
  facing?: { x: number; z: number };
  /**
   * The match instance this player is in (Phase 10), absent in the live world. The server
   * already partitions presence by instance; this is for the paths that don't pass through
   * it (the same-network mesh, other tabs): a client drops presence from another instance.
   */
  instance?: string;
}

// ── World Index (per account; Phase 08B) ─────────────────────────────

/**
 * - `sighted`: came close enough to see it (flying, or arriving by link/card
 *   next to it). Face-down card.
 * - `visited`: went inside. Full art.
 * A world only ever moves sighted → visited.
 */
export type WorldIndexState = "sighted" | "visited";

/**
 * How a world was first found: flying up to it, or arriving by link (a
 * physical card is a link).
 */
export type DiscoveryMethod = "flight" | "link";

/**
 * Card edition fixed at first discovery (Phase 08).
 * - `dreamt`: discovered while the world was a Ghost outside the Living Frontier.
 *   Stays Dreamt forever even after the Frontier solidifies the world.
 * - `solid`: discovered after the world was already solid.
 */
export type CardEdition = "dreamt" | "solid";

export interface WorldIndexEntry {
  worldId: string;
  state: WorldIndexState;
  method: DiscoveryMethod;
  /** Fixed at first discovery: 'dreamt' if found while still a Ghost, else 'solid'. */
  edition?: CardEdition;
  /** The character that found it first. */
  characterId: string | null;
  /** First found (sighted or visited). */
  discoveredAt: number;
  /** First visit, or null while only sighted. */
  visitedAt: number | null;
  /** Times entered; re-entering within 30 s counts once. */
  visitCount: number;
  lastVisitedAt: number | null;
  /** The world as it is now (for the card); null = it has faded. */
  world?: WorldIndexWorld | null;
  /** Client only: found while offline, not yet confirmed by the server. */
  pending?: boolean;
}

/** What a World Index card shows about its world. */
export interface WorldIndexWorld {
  name: string;
  color: string;
  creator: string;
  position: Vec3;
  sector: string;
  /** Ghost or solid (live world state). Card appearance uses `WorldIndexEntry.edition` when present. */
  solidified?: boolean;
  /** Enclosing world ID if this is a nested world inside another world. */
  parentWorldId?: string;
  /** Its builders (co-creators), so you can manage them from the World Index. */
  coCreators?: string[];
  /** What it looks like inside, for the card painting (`WorldEntry.look`). */
  look?: string;
  /** Its card painting from the image model, if it has one (`WorldEntry.cardArt`). */
  cardArt?: string;
  /** "adult" = an 18+ world: in the index only with *Show 18+* on (shared/index-door.ts). */
  tier?: "adult";
}

// ── WebSocket Protocol ───────────────────────────────────────────────

/**
 * Room types used in WebSocket URL routing.
 *
 * - `/universe?sectors=0:0:0,1:0:0,...` — subscribe to sector rooms
 * - `/world/{worldId}` — join a specific world
 */
export type RoomType = "universe" | "world";

/**
 * World IDs are lowercase UUIDv4 (`crypto.randomUUID()`), e.g.
 * `3f2b8c1e-7a4d-4e9b-9c2a-1d5e6f7a8b9c`. They are permanent: printed NFC
 * cards encode `https://aweborn.org/w/<worldId>` and can never be patched.
 */
export const WORLD_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Whether a string is a valid world ID (lowercase UUIDv4). */
export function isWorldId(id: string): boolean {
  return WORLD_ID_PATTERN.test(id);
}

// ── Origin (the Aweborn Portal) ──────────────────────────────────────

/**
 * Permanent world ID of **Origin**, the Aweborn Portal at (0, 0, 0).
 * Printed on the Origin NFC card (`/w/<ORIGIN_WORLD_ID>`). NEVER change it.
 */
export const ORIGIN_WORLD_ID = "5949dfc5-3a9b-46b7-a2c8-ad19323c5fa7";

/** Origin's fixed position: the center of the universe. */
export const ORIGIN_POSITION: Readonly<Vec3> = Object.freeze({ x: 0, y: 0, z: 0 });

/**
 * Origin's WorldEntry. The server seeds it into the Universe CRDT so
 * `/worlds/:id` and `/w/<id>` resolve it like any world, and the spatial
 * resolver keeps other worlds clear of the portal. In space, clients render
 * and simulate the portal specially. Since Phase 11 it has an inside: an
 * ordinary world doc, closed to building except for its builders
 * (shared/world-policy.ts → isClosedWorld; shared/origin-interior.ts).
 */
export const ORIGIN_WORLD_ENTRY: Readonly<WorldEntry> = Object.freeze({
  id: ORIGIN_WORLD_ID,
  name: "Origin",
  creator: "system",
  intendedPosition: { ...ORIGIN_POSITION },
  resolvedPosition: { ...ORIGIN_POSITION },
  resolvedAt: 0,
  color: "#e8b94a",
  sector: "0:0:0",
  solidified: true,
  solidifiedAt: 0,
  playerCount: 0,
  lastActive: 0,
  createdAt: 0,
});

// ── Teleport links (/w/<worldId>) ────────────────────────────────────

/**
 * Parse a teleport link path: `/w/<worldId>`.
 * This is a permanent public format (printed on NFC cards).
 *
 * Every link lands the player **inside** its world, like opening a game pack
 * (Alex, 2026-10-13). Origin's own link lands inside Origin for a returning
 * player and at the portal on a first visit (Phase 11; TeleportSystem).
 * Older links may carry `?a=in`; any query string is ignored.
 *
 * - `null`: not a teleport link (any other path).
 * - `{ worldId: null }`: looks like a link but the ID is malformed.
 */
export function parseTeleportLink(pathname: string): { worldId: string | null } | null {
  const m = pathname.match(/^\/w\/([^/]*)\/?$/);
  if (!m) return null;
  let id: string;
  try {
    id = decodeURIComponent(m[1]).toLowerCase();
  } catch {
    id = ""; // malformed %-encoding
  }
  return { worldId: isWorldId(id) ? id : null };
}

/**
 * Parse a WebSocket URL path into room routing info.
 */
export function parseRoomPath(url: string): { type: RoomType; id: string; sectors?: string[] } | null {
  // /universe?sectors=0:0:0,1:0:0
  if (url.startsWith("/universe")) {
    const params = new URL(url, "http://localhost").searchParams;
    const sectorsParam = params.get("sectors");
    const sectors = sectorsParam ? sectorsParam.split(",") : [];
    return { type: "universe", id: "universe", sectors };
  }

  // /world/{worldId}
  const worldMatch = url.match(/^\/world\/([a-zA-Z0-9_-]+)/);
  if (worldMatch) {
    return { type: "world", id: worldMatch[1] };
  }

  return null;
}

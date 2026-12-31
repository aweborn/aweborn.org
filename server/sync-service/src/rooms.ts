/**
 * Aweborn — Room Manager
 *
 * Manages WebSocket rooms for the two-layer CRDT architecture:
 * - Universe room: clients subscribe to sector-based sub-rooms
 * - World rooms: clients join when entering a world, leave on exit
 *
 * Handles lazy loading/unloading of World Y.Docs, periodic flushing
 * to SQLite, and integration with the spatial resolver.
 */

import { randomUUID } from "node:crypto";
import * as Y from "yjs";
import type { WebSocket } from "ws";
import { recordDiscovery } from "./identity.js";
import { onFirstDiscovery } from "./awe.js";
import type { WorldEntry, Vec3 } from "../../../shared/crdt-schema.js";
import { DEFAULT_PHYSICS } from "../../../shared/crdt-schema.js";
import {
  ADULT_WORLD_NAME,
  isAdultWorld,
  worldTierField,
  positionToSector,
  sectorKey,
  ORIGIN_WORLD_ID,
  RETURN_PORTAL_XZ,
  worldSoundFields,
  worldLookField,
} from "../../../shared/crdt-schema.js";
import {
  initUniverseDoc,
  flushUniverseDoc,
  addWorldToUniverse,
  getAllWorldEntries,
  updatePlayerCount,
  updateResolvedPosition,
  worldSoundDiffers,
  copyWorldSound,
  lookOfDoc,
  copyWorldLook,
} from "./universe.js";
import { cardArtField, isCardArtFile } from "../../../shared/card-painting.js";
import { saveDoc, loadDoc, listDocIds, getDb } from "./persistence.js";
import { ManaLedger } from "./mana.js";
import { ManaAdmission } from "./admission.js";
import { Progress } from "./progress.js";
import { insideFrontier, solidifyWithinFrontier } from "./frontier.js";
import { createWorldDoc } from "./world-factory.js";
import { resolveNewWorld } from "./resolver.js";
import { prepareChat, cleanChatText, ChatLimiter, CHAT_HISTORY, CHAT_MAX_BYTES } from "../../../shared/chat.js";
import { touchesChat } from "./chat-guard.js";
import { recentChat } from "./moderation.js";
import { scrubUniverseDoc, scrubWorldDoc } from "./erase-player.js";
import { FORMER_PLAYER_ID } from "../../../shared/names.js";
import { WorldAuthority, CreateLimiter } from "./world-authority.js";
import { TERRAIN_LOCK_NOTICE, MATCH_BUILD_NOTICE } from "../../../shared/arena.js";
import type { Bounds } from "../../../shared/game.js";
import { accountOfCharacter, listCharacters } from "./identity.js";
import { isWorldOwnerId, isClosedWorld, canEditObject, coCreatorsField, sameValue, type WorldActor } from "../../../shared/world-policy.js";
import { SimHost } from "./sim-host.js";
import { sqliteSimStore } from "./sim-store.js";
import { FlightTelemetry } from "./telemetry.js";
import { Steering, type SteerNotice } from "./steering.js";
import { MeshIntro, MESH_SIGNAL_MAX_BYTES, type Intro } from "./mesh-intro.js";

const FLUSH_INTERVAL_MS = 60_000; // 60 seconds

// (Worlds planted by guests before 2026-10-21 have creator "guest"; new ones need sign-in.)

// ── Presence (Card Event Readiness, 2026-10-20) ───────────────────────────
// Relaying every presence message to every client was O(n²) sends and pegged
// a core at 50 players (scripts/loadtest/bots.mjs). Now the server keeps each
// socket's latest presence and, once per tick, sends every client ONE batch
// with the freshest states of the nearest players in the same place (space,
// or the same world). Same total bytes at small n, ~n× fewer sends, and a
// hard ceiling on what any phone has to parse.
/** Batches per second = 1000 / tick. Clients smooth between updates. */
const PRESENCE_TICK_MS = 100;
/** Most players any one client hears about per tick (nearest first). */
const PRESENCE_MAX_NEIGHBORS = 30;
/** Bigger presence payloads are dropped (a normal one is ~200 bytes). */
const PRESENCE_MAX_BYTES = 1024;

interface PresenceEntry {
  /** The client's JSON, validated as an object. */
  json: string;
  x: number;
  y: number;
  z: number;
  /** "" = flying in space; otherwise the world id (interior coordinates). */
  group: string;
  /** Where the client says it is (`inWorld`, "" = space). `group` differs only for a player in a match instance. */
  place: string;
  /** Last update time. */
  at: number;
}

/** Chat id for space (the universe outside worlds, Origin included). */
export const SPACE_CHAT_ID = "space";

interface WorldRoom {
  doc: Y.Doc;
  clients: Set<WebSocket>;
  lastFlush: number;
  /** Reverts client edits the sender wasn't allowed to make (Rough Draft M1). */
  authority: WorldAuthority;
}

interface UniverseClient {
  ws: WebSocket;
  /** Sector keys this client is subscribed to */
  sectors: Set<string>;
}

export class RoomManager {
  /** The Universe Y.Doc — always in memory */
  readonly universeDoc: Y.Doc;

  /** Per-world Y.Docs — loaded on demand */
  private worldRooms = new Map<string, WorldRoom>();

  /** Universe room clients */
  private universeClients = new Map<WebSocket, UniverseClient>();

  /** Flush interval handle */
  private flushTimer: ReturnType<typeof setInterval> | null = null;

  /** Authenticated playerId (active character) per socket (from the session cookie at upgrade). */
  private playerIds = new WeakMap<WebSocket, string>();
  /** Phase 10: every open socket of a player, so the match host can find them by id in O(1). */
  private playerSockets = new Map<string, Set<WebSocket>>();
  /** Phase 10: players in a match instance and its presence group `<worldId>#<matchId>` (see setPresenceGroup). */
  private presenceGroups = new Map<string, string>();
  /** Heartbeat (M7c): when each socket's last ping was answered. */
  private lastPing = new WeakMap<WebSocket, number>();
  /** Account behind a socket, for the World Index. */
  private accountIds = new WeakMap<WebSocket, string>();
  /** Chat send limits, per player. */
  private chatLimiter = new ChatLimiter();
  /** New objects per socket: 60 per 30 s (steady building is ~2/s; stops spam walls). */
  private createLimiter = new CreateLimiter<WebSocket>(60, 30_000);
  /** Space chat: last CHAT_HISTORY lines, in memory; read back from the archive (which keeps them all) at start. */
  private spaceChat: Array<{ sender: string; text: string; t: number }> = [];
  /** Latest presence per socket, sent out in batches. */
  private presence = new Map<WebSocket, PresenceEntry>();
  private presenceTimer: ReturnType<typeof setInterval> | null = null;
  private lastPresenceTick = 0;

  /** The universal mana pool & ledger (server-authoritative). */
  readonly mana: ManaLedger;
  /** Flow & admission: who may draw how much right now (Phase 05). */
  readonly admission: ManaAdmission;
  /** Awe = experience: XP, skills, chapters (Rough Draft M3). */
  readonly progress: Progress;
  /** Online flight authority (Phase 09, 9B): the shared sim, stepped per flying socket. */
  readonly sim = new SimHost(() => getAllWorldEntries(this.universeDoc), Date.now, sqliteSimStore(getDb()));
  /** Downsampled checked flight paths (Phase 09, 9D; admin-only, 14 days). */
  readonly telemetry = new FlightTelemetry(getDb());
  /** One screen steers (M9): which of a player's screens drives; the rest aren't relayed. */
  readonly steering = new Steering<WebSocket>();
  /** Auto-pairing for the offline mesh (Network-less A2): same world + same public IP. */
  readonly meshIntro = new MeshIntro<WebSocket>();
  /** Public IP per socket (Caddy's X-Forwarded-For), for meshIntro only. */
  private ips = new WeakMap<WebSocket, string>();
  private frontierCount: { at: number; n: number } | null = null;
  /** Minds (NPCs, Phase 07) listen to world chat: set by index.ts. */
  onWorldChat: ((worldId: string, playerId: string, text: string, at: { x: number; y: number; z: number } | null) => void) | null = null;

  constructor() {
    this.universeDoc = initUniverseDoc();
    // What was said in space before this start (it used to begin empty after every restart)
    try {
      this.spaceChat = recentChat(SPACE_CHAT_ID, CHAT_HISTORY);
    } catch (err) {
      console.error("[rooms] could not read space chat back", err);
    }
    this.sim.sampler = (id, s, neutral, t) => this.telemetry.note(id, s, neutral, t);
    this.sim.onActive = (ws, id) => this.sendSteer(this.steering.active(ws as WebSocket, id));
    this.startFlushTimer();
    this.lastPresenceTick = Date.now();
    this.presenceTimer = setInterval(() => this.presenceTick(), PRESENCE_TICK_MS);

    // When the universe doc changes, broadcast updates to subscribed clients
    this.universeDoc.on("update", (update: Uint8Array, _origin: unknown) => {
      this.broadcastUniverseUpdate(update);
    });

    // Mana: rebuilt from the ledger, published into the Universe doc, and
    // republished on every ledger change (clients read it reactively).
    this.mana = new ManaLedger(getDb());
    this.mana.publish(this.universeDoc);
    this.applyFrontier();
    // Mana first, then the worlds it solidifies: clients see the new
    // lastDonationAt before the flags flip, so the wave can hold them.
    this.mana.onChange(() => {
      this.mana.publish(this.universeDoc);
      this.applyFrontier();
    });
    this.admission = new ManaAdmission(this.mana);
    this.progress = new Progress(getDb(), () => this.worldsInFrontier(), Date.now, (characterId) => {
      // The other characters of the same saved player (Phase 11, Q2: signing in restores the unlocks)
      const account = accountOfCharacter(characterId);
      return account ? listCharacters(account).map((c) => c.id).filter((id) => id !== characterId) : [];
    });

    console.log("[rooms] room manager initialized");
  }

  /** Top-level worlds inside the Frontier now (explorer thresholds; cached a minute). */
  worldsInFrontier(now = Date.now()): number {
    if (this.frontierCount && now - this.frontierCount.at < 60_000) return this.frontierCount.n;
    const r = this.mana.state().frontierRadius;
    let n = 0;
    for (const w of this.allWorlds()) if (!w.parentWorldId && insideFrontier(w.resolvedPosition, r)) n++;
    this.frontierCount = { at: now, n };
    return n;
  }

  // ── Universe Room ────────────────────────────────────────────────

  /** Record the authenticated player behind a socket. */
  setPlayer(ws: WebSocket, playerId: string, accountId?: string): void {
    this.playerIds.set(ws, playerId);
    let socks = this.playerSockets.get(playerId);
    if (!socks) this.playerSockets.set(playerId, (socks = new Set()));
    socks.add(ws);
    this.admission.markActive(playerId);
    if (accountId) this.accountIds.set(ws, accountId);
  }

  /**
   * Client joins the universe room, subscribing to specific sectors.
   */
  joinUniverse(ws: WebSocket, sectorKeys: string[]): void {
    const client: UniverseClient = {
      ws,
      sectors: new Set(sectorKeys),
    };
    this.universeClients.set(ws, client);

    // Send current universe state to the new client
    const state = Y.encodeStateAsUpdate(this.universeDoc);
    ws.send(this.encodeMessage("universe-sync", state));
    // …and what's been said out in space, so latecomers can read it
    if (this.spaceChat.length) {
      ws.send(this.encodeMessage("chat", new TextEncoder().encode(JSON.stringify({ lines: this.spaceChat, history: true })), SPACE_CHAT_ID));
    }

    console.log(`[rooms] client joined universe (${sectorKeys.length} sectors)`);
    // The newest screen of a player steers (M9)
    const pid = this.playerIds.get(ws);
    if (pid) this.sendSteer(this.steering.join(ws, pid));
  }

  /**
   * Update a universe client's sector subscriptions (e.g., as they move).
   */
  updateSectors(ws: WebSocket, sectorKeys: string[]): void {
    const client = this.universeClients.get(ws);
    if (client) {
      client.sectors = new Set(sectorKeys);
    }
  }

  /**
   * Client leaves the universe room.
   */
  leaveUniverse(ws: WebSocket): void {
    this.presence.delete(ws);
    this.sendIntros(this.meshIntro.leave(ws));
    if (!this.universeClients.delete(ws)) return;
    const pid = this.playerIds.get(ws);
    if (pid) this.sendSteer(this.steering.leave(ws, pid));
  }

  /** Tell screens whether they steer (0x11 steer: 1 byte, 1 = driver, 0 = another screen drives). */
  private sendSteer(notices: SteerNotice<WebSocket>[]): void {
    for (const [ws, driver] of notices) {
      if (ws.readyState === ws.OPEN) ws.send(this.encodeMessage("steer", Uint8Array.of(driver ? 1 : 0)));
    }
  }

  /** The socket's public IP (index.ts, at upgrade). */
  setIp(ws: WebSocket, ip: string): void {
    if (ip) this.ips.set(ws, ip);
  }

  /** 0x12 mesh-signal { t: "intro", peer }: "offer a mesh link to this screen" (Network-less A2). */
  private sendIntros(intros: Intro<WebSocket>[]): void {
    for (const [ws, peer] of intros) {
      if (ws.readyState === ws.OPEN) ws.send(this.encodeMessage("mesh-signal", new TextEncoder().encode(JSON.stringify({ t: "intro", peer }))));
    }
  }

  /** Relay one SDP message between two screens of the same (world, IP) group. */
  private relayMeshSignal(ws: WebSocket, data: Uint8Array): void {
    if (data.length === 0 || data.length > MESH_SIGNAL_MAX_BYTES) return;
    let m: { t?: unknown; to?: unknown; kind?: unknown; sdp?: unknown };
    try {
      m = JSON.parse(new TextDecoder().decode(data));
    } catch {
      return;
    }
    if (m?.t !== "sdp" || (m.kind !== "offer" && m.kind !== "answer") || typeof m.sdp !== "string") return;
    const to = this.meshIntro.relayTarget(ws, m.to);
    if (!to || to.readyState !== to.OPEN) return;
    const out = { t: "sdp", from: this.meshIntro.token(ws), kind: m.kind, sdp: m.sdp };
    to.send(this.encodeMessage("mesh-signal", new TextEncoder().encode(JSON.stringify(out))));
  }

  // ── World Rooms ──────────────────────────────────────────────────

  /** Is this account behind the 18+ door (age-door.ts)? Set by index.ts. Until then, nobody is. */
  doorOpen: (accountId: string | null | undefined) => boolean = () => false;

  /** Is this an 18+ world? (Unknown worlds are not.) */
  isAdultWorld(worldId: string): boolean {
    return isAdultWorld(this.getWorldEntry(worldId));
  }

  /**
   * May this socket be in this world at all? An 18+ world is only for players behind the
   * 18+ door: no doc, no presence, no chat, no matches, no edits without it. Asked on
   * every way in, so turning the switch off shuts the world at once.
   */
  private mayEnter(ws: WebSocket, worldId: string): boolean {
    if (!this.isAdultWorld(worldId)) return true;
    const accountId = this.accountIds.get(ws);
    return this.doorOpen(accountId) && this.adultContentOk(worldId, accountId, this.ips.get(ws) ?? null);
  }

  /**
   * Once an 18+ world holds adult content, the door alone no longer opens it: the adult
   * gate decides (adult-gate.ts; the player's place, or a passed age check). Set by
   * index.ts. Until then, and for 18+ worlds with nothing adult in them, the door is enough.
   */
  adultContentOk: (worldId: string, accountId: string | null | undefined, ip: string | null) => boolean = () => true;

  /** Does this 18+ world hold adult content (adult-gate.ts)? Set by index.ts. Until then, none does. */
  holdsAdultContent: (worldId: string) => boolean = () => false;

  /** The address a character is connected from in this world (for the adult gate), if they are in it. */
  ipInWorld(worldId: string, playerId: string): string | null {
    const room = this.worldRooms.get(worldId);
    if (!room) return null;
    for (const ws of room.clients) if (this.playerIds.get(ws) === playerId) return this.ips.get(ws) ?? null;
    return null;
  }

  /** A world just came to hold adult content: everyone in it whom the adult gate doesn't allow leaves. Returns how many left. */
  recheckAdultWorld(worldId: string): number {
    const room = this.worldRooms.get(worldId);
    if (!room) return 0;
    let left = 0;
    for (const ws of [...room.clients]) {
      if (this.mayEnter(ws, worldId)) continue;
      if (ws.readyState === ws.OPEN) ws.send(this.encodeMessage("world-closed", new Uint8Array(0), worldId));
      this.leaveWorld(ws, worldId);
      left++;
    }
    return left;
  }

  /** An account turned *Show 18+* off: its sockets leave every 18+ world they are in. Returns how many left. */
  closeDoorFor(accountId: string): number {
    let left = 0;
    for (const [worldId, room] of this.worldRooms) {
      if (!this.isAdultWorld(worldId)) continue;
      for (const ws of [...room.clients]) {
        if (this.accountIds.get(ws) !== accountId) continue;
        if (ws.readyState === ws.OPEN) ws.send(this.encodeMessage("world-closed", new Uint8Array(0), worldId));
        this.leaveWorld(ws, worldId);
        left++;
      }
    }
    return left;
  }

  /**
   * Client enters a world. Lazy-loads the world doc from SQLite if
   * it's not already in memory.
   */
  joinWorld(ws: WebSocket, worldId: string): Y.Doc | null {
    // Origin has an inside since Phase 11 (slice 1): an ordinary world doc, closed to building
    // except for its builders (applyWorldUpdate). The portal in space is its door.
    // 18+ worlds: only behind the 18+ door. Refused before anything is loaded or sent.
    if (!this.mayEnter(ws, worldId)) {
      if (ws.readyState === ws.OPEN) ws.send(this.encodeMessage("world-closed", new Uint8Array(0), worldId));
      return null;
    }

    let room = this.worldRooms.get(worldId);

    if (!room) {
      // Lazy load from SQLite
      const doc = new Y.Doc();
      const saved = loadDoc(worldId);
      if (saved) {
        Y.applyUpdate(doc, saved);
        console.log(`[rooms] loaded world "${worldId}" from database`);
      } else {
        // World doc doesn't exist in DB — it might be a newly created world
        // that hasn't been saved yet, or an invalid worldId
        const entry = this.getWorldEntry(worldId);
        if (!entry) {
          console.warn(`[rooms] world "${worldId}" not found in universe`);
          return null;
        }
        // Create a fresh world doc from the entry
        const newDoc = createWorldDoc(entry);
        Y.applyUpdate(doc, Y.encodeStateAsUpdate(newDoc));
        newDoc.destroy();
        console.log(`[rooms] created new world doc for "${worldId}"`);
      }

      // The world's game (Phase 10): the server's table is the source; the doc carries a copy
      this.syncWorldGame(worldId, doc);

      room = {
        doc,
        clients: new Set(),
        lastFlush: Date.now(),
        authority: new WorldAuthority(doc, () => this.isAdultWorld(worldId) && this.holdsAdultContent(worldId)),
      };
      this.worldRooms.set(worldId, room);

      // Broadcast world doc updates to all clients in the room
      doc.on("update", (update: Uint8Array, origin: unknown) => {
        this.broadcastWorldUpdate(worldId, update, origin);
      });
      // The world's music / ambient sound sings in space too: keep its universe entry in step
      this.mirrorWorldSound(worldId, doc);
      doc.getMap("meta").observe(() => this.mirrorWorldSound(worldId, doc));
      // Its card painting is made from its look: sky, ground, how much stands there
      this.mirrorWorldLook(worldId, doc);
      doc.getMap("terrain").observe(() => this.mirrorWorldLook(worldId, doc));
      doc.getMap("objects").observe(() => this.mirrorWorldLook(worldId, doc)); // shallow: placing and removing, not moving
    }

    room.clients.add(ws);

    // World Index: entering a world is a visit (sighted → visited, or new).
    // Not Origin: it is where everyone starts, not a discovery. Its card is face up from the
    // first sighting, and a visit to it must not end a newcomer's "has visited no world yet"
    // (the pointer to their first world hangs on that). Entering it still teaches "enter".
    const accountId = this.accountIds.get(ws);
    if (accountId && worldId === ORIGIN_WORLD_ID) {
      const characterId = this.playerIds.get(ws);
      if (characterId) this.progress.useSkill(characterId, "enter");
    } else if (accountId) {
      try {
        const characterId = this.playerIds.get(ws) ?? null;
        const entry = this.getWorldEntry(worldId);
        const edition = entry?.solidified === false ? "dreamt" : "solid";
        const now = Date.now();
        if (recordDiscovery(accountId, worldId, characterId, "visited", "flight", now, edition).firstVisit) {
          // Shared awe counts other *players*: guests count, your own other tabs don't.
          const others = new Set<string>();
          for (const c of room.clients) {
            if (c === ws) continue;
            const other = this.accountIds.get(c) ?? this.playerIds.get(c);
            if (other !== accountId) others.add(other ?? `guest:${others.size}`);
          }
          onFirstDiscovery({
            accountId,
            worldId,
            characterId,
            companions: others.size,
            at: now,
          });
          if (characterId) {
            this.progress.firstVisit(characterId, worldId, others.size);
            // A reaction: someone else's awe at what you made.
            const creator = entry?.creator;
            if (creator && creator !== "system" && creator !== FORMER_PLAYER_ID && !listCharacters(accountId).some((c) => c.id === creator)) {
              this.progress.reaction(creator, worldId, accountId);
            }
          }
        }
        if (characterId) this.progress.useSkill(characterId, "enter");
      } catch (err) {
        console.warn("[rooms] could not record discovery:", err);
      }
    }

    // Update player count in universe
    updatePlayerCount(this.universeDoc, worldId, room.clients.size);

    // Send current world state to the new client
    const state = Y.encodeStateAsUpdate(room.doc);
    ws.send(this.encodeMessage("world-sync", state, worldId));

    console.log(`[rooms] client joined world "${worldId}" (${room.clients.size} players)`);
    return room.doc;
  }

  /**
   * Client leaves a world. If it's the last client, flush to SQLite
   * and unload the doc from memory.
   */
  leaveWorld(ws: WebSocket, worldId: string): void {
    const room = this.worldRooms.get(worldId);
    if (!room) return;

    const had = room.clients.delete(ws);

    // Update player count
    updatePlayerCount(this.universeDoc, worldId, room.clients.size);

    // Phase 10: the match host hears when a player's last screen leaves a world (lobby pool, links, watching)
    const leaver = had ? this.playerIds.get(ws) : undefined;
    if (leaver && this.onLeftWorld && !this.playerOnline(worldId, leaver)) {
      try {
        this.onLeftWorld(worldId, leaver);
      } catch (err) {
        console.error("[rooms] onLeftWorld failed:", err);
      }
    }

    if (room.clients.size === 0) {
      // Last player left — flush and unload
      this.flushWorldDoc(worldId, room);
      room.doc.destroy();
      this.worldRooms.delete(worldId);
      console.log(`[rooms] unloaded world "${worldId}" (no players)`);
    }
  }

  // ── World Creation ───────────────────────────────────────────────

  /**
   * Create a new world at the given position.
   * Runs the spatial resolver and adds to the Universe CRDT.
   * If `parentWorldId` is set, this world is planted as a portal inside that world.
   */
  createWorld(
    name: string,
    creator: string,
    intendedPosition: Vec3,
    color: string,
    parentWorldId?: string,
    opts: { adult?: boolean } = {},
  ): WorldEntry {
    // 18+ flows down: a world planted inside an 18+ world is 18+ (Phase 07, nested worlds). Fixed here, for good.
    const adult = Boolean(opts.adult) || (parentWorldId ? this.isAdultWorld(parentWorldId) : false);
    const id = generateWorldId();
    const now = Date.now();
    const sector = sectorKey(positionToSector(intendedPosition));

    const entry: WorldEntry = {
      id,
      // An 18+ world's real name never goes into the shared universe; the caller keeps it (adult-worlds.ts)
      name: adult ? ADULT_WORLD_NAME : name,
      creator,
      intendedPosition,
      resolvedPosition: { ...intendedPosition },
      resolvedAt: 0,
      color,
      sector,
      solidified: false, // set below, once the resolver has placed it
      solidifiedAt: 0,
      playerCount: 0,
      lastActive: now,
      createdAt: now,
      ...(parentWorldId ? { parentWorldId } : {}),
      ...(adult ? { tier: "adult" as const } : {}),
    };

    const existingWorlds = getAllWorldEntries(this.universeDoc);
    let frontierCheckPos: Vec3;

    if (parentWorldId) {
      // Nested world inside a parent world: nudge away from sibling portals (and the parent's own Return Portal)
      const parentEntry = this.getWorldEntry(parentWorldId);
      const obstacles: { x: number; z: number }[] = existingWorlds
        .filter((w) => w.parentWorldId === parentWorldId)
        .map((w) => w.resolvedPosition);
      if (parentEntry?.parentWorldId) {
        obstacles.push(RETURN_PORTAL_XZ);
      }
      const pos = { ...intendedPosition };
      const MIN_PORTAL_DIST = 4;
      for (let pass = 0; pass < 8; pass++) {
        let moved = false;
        for (const sib of obstacles) {
          const dx = pos.x - sib.x;
          const dz = pos.z - sib.z;
          const d = Math.hypot(dx, dz);
          if (d < MIN_PORTAL_DIST) {
            const nx = d > 1e-4 ? dx / d : 1;
            const nz = d > 1e-4 ? dz / d : 0;
            pos.x = sib.x + nx * MIN_PORTAL_DIST;
            pos.z = sib.z + nz * MIN_PORTAL_DIST;
            moved = true;
          }
        }
        if (!moved) break;
      }
      pos.x = Math.max(-155, Math.min(155, pos.x));
      pos.z = Math.max(-155, Math.min(155, pos.z));
      entry.resolvedPosition = pos;
      entry.resolvedAt = now;

      const root = this.rootWorld(parentWorldId);
      entry.sector = root?.sector ?? "0:0:0";
      frontierCheckPos = root?.resolvedPosition ?? pos;
    } else {
      // Outer-space world: run spatial resolver against outer-space worlds only
      const spaceWorlds = existingWorlds.filter((w) => !w.parentWorldId);
      const resolvedPos = resolveNewWorld(spaceWorlds, entry);
      entry.resolvedPosition = resolvedPos;
      entry.resolvedAt = now;
      entry.sector = sectorKey(positionToSector(resolvedPos));
      frontierCheckPos = resolvedPos;
    }

    // Inside the Living Frontier, worlds are solid (ROADMAP). Outside they stay
    // Ghosts on the universe map until the Frontier reaches them. Same rule
    // for offline creations once synced.
    if (insideFrontier(frontierCheckPos, this.mana.state().frontierRadius)) {
      entry.solidified = true;
      entry.solidifiedAt = now;
    }

    // Add to Universe CRDT
    addWorldToUniverse(this.universeDoc, entry);

    // Create and persist the world doc (it carries the real name: only players behind the door ever get it)
    const worldDoc = createWorldDoc({ ...entry, name });
    const state = Y.encodeStateAsUpdate(worldDoc);
    saveDoc(id, state, "world", entry.sector);
    worldDoc.destroy();

    console.log(
      `[rooms] created world "${name}" (${id}) by ${creator}${parentWorldId ? ` inside ${parentWorldId}` : ""} at (${entry.resolvedPosition.x.toFixed(1)}, ${entry.resolvedPosition.y.toFixed(1)}, ${entry.resolvedPosition.z.toFixed(1)})`
    );
    this.sim.invalidateWorlds();
    return entry;
  }

  // ── Client Message Handling ──────────────────────────────────────

  /**
   * Handle an incoming message from a client.
   */
  handleMessage(ws: WebSocket, data: Buffer | ArrayBuffer | Buffer[]): void {
    try {
      const message = this.decodeMessage(data);
      if (!message) return;
      // Heartbeat (M7c): echo at once so the client can tell a live socket from a zombie. Not activity.
      if (message.type === "ping") {
        const now = Date.now();
        if (now - (this.lastPing.get(ws) ?? 0) < 2000) return; // at most one echo per 2 s per socket
        this.lastPing.set(ws, now);
        // The echo carries the server's clock (float64 LE ms): clients estimate their offset from it
        // (shared/clock.ts), so clock-driven things (roaming creatures, kicks) agree across devices.
        const t = new Uint8Array(8);
        new DataView(t.buffer).setFloat64(0, Date.now(), true);
        if (ws.readyState === ws.OPEN) ws.send(this.encodeMessage("ping", t));
        return;
      }
      const activeId = this.playerIds.get(ws);
      if (activeId) this.admission.markActive(activeId);

      switch (message.type) {
        case "universe-update": {
          // The Universe doc is server-written only (worlds via create-world,
          // mana via the ledger). Clients never send this; refuse it so nobody
          // can forge worlds or the mana pool.
          console.warn("[rooms] refused client universe-update");
          break;
        }
        case "world-update": {
          // Client sent a CRDT update for a specific world
          if (!message.worldId) break;
          if (!this.mayEnter(ws, message.worldId)) break; // 18+ worlds: no edits from outside the door, online or replayed
          const room = this.worldRooms.get(message.worldId);
          if (room) {
            if (touchesChat(room.doc, message.data)) {
              console.warn("[rooms] refused client write to chat log");
              break;
            }
            this.applyWorldUpdate(room.authority, message.data, ws, message.worldId);
          } else {
            // Offline edit flushed after reconnect when no one is currently in the room
            const entry = this.getWorldEntry(message.worldId);
            if (!entry) break;
            const doc = new Y.Doc();
            const saved = loadDoc(message.worldId);
            if (saved) Y.applyUpdate(doc, saved);
            else {
              const fresh = createWorldDoc(entry);
              Y.applyUpdate(doc, Y.encodeStateAsUpdate(fresh));
              fresh.destroy();
            }
            if (!touchesChat(doc, message.data)) {
              const replayWorld = message.worldId;
              const authority = new WorldAuthority(doc, () => this.isAdultWorld(replayWorld) && this.holdsAdultContent(replayWorld));
              this.applyWorldUpdate(authority, message.data, ws, message.worldId);
              authority.destroy();
              this.mirrorWorldSound(message.worldId, doc);
              saveDoc(message.worldId, Y.encodeStateAsUpdate(doc), "world", entry.sector);
            } else {
              console.warn("[rooms] refused offline client write to chat log");
            }
            doc.destroy();
          }
          break;
        }
        case "chat": {
          this.handleChat(ws, message.worldId, message.data);
          break;
        }
        case "create-world": {
          // Retired 2026-10-21: it let guests plant unlimited worlds. Worlds are
          // made via POST /api/player/world (signed-in, daily limit; world-create.ts).
          console.warn("[rooms] refused socket create-world (use POST /api/player/world)");
          break;
        }
        case "update-sectors": {
          // Client is updating their sector subscriptions
          const sectors = JSON.parse(new TextDecoder().decode(message.data)) as string[];
          this.updateSectors(ws, sectors);
          break;
        }
        case "join-world": {
          // Client wants to enter a world (multiplexed over universe connection)
          if (message.worldId) {
            const doc = this.joinWorld(ws, message.worldId);
            if (!doc) {
              console.warn(`[rooms] join-world failed: world "${message.worldId}" not found`);
            }
          }
          break;
        }
        case "leave-world": {
          // Client wants to leave a world
          if (message.worldId) {
            this.leaveWorld(ws, message.worldId);
          }
          break;
        }
        case "presence": {
          // Kept until the next batch tick (see presenceTick)
          this.storePresence(ws, message.data);
          break;
        }
        case "sim-input":
        case "sim-reset":
        case "sim-resume": {
          const pid = this.playerIds.get(ws) ?? null;
          const fix =
            message.type === "sim-input" ? this.sim.input(ws, pid, message.data)
            : message.type === "sim-reset" ? this.sim.reset(ws, pid, message.data)
            : this.sim.resume(ws, pid, message.data);
          if (fix && ws.readyState === ws.OPEN) ws.send(this.encodeMessage("sim-correct", fix));
          break;
        }
        case "steer": {
          // "Play here" (M9): only ever moves the controls between one player's own screens
          const pid = this.playerIds.get(ws);
          if (pid) this.sendSteer(this.steering.active(ws, pid));
          break;
        }
        case "match": {
          // Phase 10: lobby and match intents, handled by the match host (matches.ts)
          const playerId = this.playerIds.get(ws);
          if (!message.worldId || !playerId || message.data.length > 2048 || !this.onMatchIntent) break;
          if (!this.mayEnter(ws, message.worldId)) break;
          try {
            this.onMatchIntent(ws, message.worldId, playerId, JSON.parse(new TextDecoder().decode(message.data)));
          } catch {
            // not JSON: ignored
          }
          break;
        }
        case "mesh-signal": {
          this.relayMeshSignal(ws, message.data);
          break;
        }
        default:
          console.warn(`[rooms] unknown message type: ${message.type}`);
      }
    } catch (err) {
      console.error("[rooms] error handling message:", err);
    }
  }

  /**
   * Handle a client disconnecting.
   */
  handleDisconnect(ws: WebSocket): void {
    this.sim.drop(ws);
    // Remove from universe
    this.leaveUniverse(ws);

    // Remove from all world rooms
    for (const [worldId, room] of this.worldRooms.entries()) {
      if (room.clients.has(ws)) {
        this.leaveWorld(ws, worldId);
      }
    }
    const pid = this.playerIds.get(ws);
    const socks = pid ? this.playerSockets.get(pid) : undefined;
    if (pid && socks) {
      socks.delete(ws);
      if (socks.size === 0) this.playerSockets.delete(pid);
    }
  }

  // ── Deleting a player (erase-player.ts) ──────────────────────────

  /** Players deleted since this process started: a page still open somewhere can't keep showing them to others. Memory only. */
  private erasedPlayers = new Set<string>();

  /**
   * Close every connection these players have, at once. `beforeLeave` is called first for
   * each world a player is in, while they still count as online there (the match host's
   * leave path needs that). Returns how many sockets were closed.
   */
  dropPlayers(playerIds: ReadonlySet<string>, beforeLeave?: (worldId: string, playerId: string) => void): number {
    let closed = 0;
    for (const id of playerIds) {
      this.erasedPlayers.add(id);
      const socks = [...(this.playerSockets.get(id) ?? [])];
      if (beforeLeave) {
        for (const [worldId, room] of this.worldRooms) {
          if (!socks.some((ws) => room.clients.has(ws))) continue;
          try {
            beforeLeave(worldId, id);
          } catch (err) {
            console.error("[rooms] leaving a world before a delete failed:", err);
          }
        }
      }
      for (const ws of socks) {
        this.handleDisconnect(ws); // now, not when the close arrives: nothing more is accepted from it
        this.presence.delete(ws);
        this.playerIds.delete(ws);
        this.accountIds.delete(ws);
        try {
          ws.close(4401, "Player deleted");
        } catch { /* already closing */ }
        closed++;
      }
      this.playerSockets.delete(id);
      this.presenceGroups.delete(id);
    }
    return closed;
  }

  /**
   * Take deleted players out of the shared documents and this process's memory: the
   * universe (creator, builders), every world document that names them (found by their
   * id in the stored bytes, plus every loaded room), space chat, flight state. What
   * happens to each field is `scrubUniverseDoc` / `scrubWorldDoc` in erase-player.ts.
   * Safe to run again. Returns counts for the audit line (no ids).
   */
  forgetPlayers(playerIds: ReadonlySet<string>): Record<string, number> {
    const counts: Record<string, number> = {};
    const add = (k: string, n: number) => { if (n > 0) counts[k] = (counts[k] ?? 0) + n; };
    if (playerIds.size === 0) return counts;

    let touched: string[] = [];
    this.universeDoc.transact(() => { touched = scrubUniverseDoc(this.universeDoc, playerIds); }, "server");
    add("universe.worlds", touched.length);

    // Write what is in memory first, so the search below sees every world as it is now
    this.flushAll();
    const worldIds = new Set<string>([...touched, ...this.worldRooms.keys()]);
    const find = getDb().prepare("SELECT id FROM documents WHERE doc_type = 'world' AND instr(state_vector, CAST(? AS BLOB)) > 0");
    for (const id of playerIds) for (const r of find.all(id) as { id: string }[]) worldIds.add(r.id);
    for (const worldId of worldIds) {
      // Origin included: since Phase 11 it has a doc of its own, with chat and its builders' objects
      const r = this.withWorldDoc(worldId, (doc) => scrubWorldDoc(doc, playerIds));
      if (!r) continue;
      add("world.meta", r.meta);
      add("world.objects", r.objects);
      add("world.chat", r.chat);
    }

    // Space chat (memory): the lines stay, from "a former player"
    let space = 0;
    this.spaceChat = this.spaceChat.map((l) => (playerIds.has(l.sender) ? (space++, { ...l, sender: FORMER_PLAYER_ID }) : l));
    add("space.chat", space);
    for (const id of playerIds) {
      this.sim.forget(id);
      this.telemetry.forget(id);
      this.admission.forget(id);
    }
    this.flushAll();
    // Checked, not assumed: is the id still in any stored document?
    let left = 0;
    for (const id of playerIds) left += (getDb().prepare("SELECT COUNT(*) AS n FROM documents WHERE instr(state_vector, CAST(? AS BLOB)) > 0").get(id) as { n: number }).n;
    if (left > 0) {
      counts["documents.still_naming_them"] = left;
      console.error(`[erase] ${left} stored document(s) still hold a deleted player's id`);
    }
    return counts;
  }

  // ── Flush / Shutdown ─────────────────────────────────────────────

  /**
   * Flush all active world docs and the universe doc to SQLite.
   */
  flushAll(): void {
    let flushed = 0;

    // Flush universe
    flushUniverseDoc(this.universeDoc);
    this.sim.flush(); // last confirmed flight states (9C)
    this.telemetry.flush(); // flight path samples (9D)

    // Flush active worlds
    for (const [worldId, room] of this.worldRooms.entries()) {
      this.flushWorldDoc(worldId, room);
      flushed++;
    }

    if (flushed > 0) {
      console.log(`[rooms] periodic flush: ${flushed} world docs + universe`);
    }
  }

  /**
   * Graceful shutdown: flush everything and clean up.
   */
  shutdown(): void {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.presenceTimer) {
      clearInterval(this.presenceTimer);
      this.presenceTimer = null;
    }

    this.flushAll();

    // Destroy all docs
    for (const [, room] of this.worldRooms) {
      room.doc.destroy();
    }
    this.worldRooms.clear();
    this.universeDoc.destroy();

    console.log("[rooms] shutdown complete");
  }

  /**
   * Get stats for the /stats endpoint.
   */
  getStats(): {
    universeClients: number;
    activeWorlds: number;
    worldDetails: Array<{ id: string; players: number }>;
  } {
    const worldDetails: Array<{ id: string; players: number }> = [];
    for (const [id, room] of this.worldRooms) {
      worldDetails.push({ id, players: room.clients.size });
    }

    return {
      universeClients: this.universeClients.size,
      activeWorlds: this.worldRooms.size,
      worldDetails,
    };
  }

  // ── Private helpers ──────────────────────────────────────────────

  /** Public lookup by ID (used by `GET /worlds/:id`). */
  lookupWorld(worldId: string): WorldEntry | null {
    return this.getWorldEntry(worldId);
  }

  /** Every world in the universe (Create World's daily limit counts from these). */
  allWorlds(): WorldEntry[] {
    return getAllWorldEntries(this.universeDoc);
  }

  /** Follow `parentWorldId` up to the outer-space ancestor world (with cycle guard, no depth limit). */
  rootWorld(worldId: string): WorldEntry | null {
    let cur = this.getWorldEntry(worldId);
    const seen = new Set<string>();
    while (cur?.parentWorldId) {
      if (seen.has(cur.id) || seen.has(cur.parentWorldId)) break;
      seen.add(cur.id);
      const parent = this.getWorldEntry(cur.parentWorldId);
      if (!parent) break;
      cur = parent;
    }
    return cur;
  }

  /** Update whether other players may plant child portals inside `worldId`. */
  setWorldPortalPolicy(worldId: string, allowPortals: boolean): boolean {
    return this.setWorldPolicyKey(worldId, "allowPortals", allowPortals);
  }

  /** Replace the world's co-creators (already cleaned; creator-only, checked by the caller). */
  setWorldCoCreators(worldId: string, coCreators: string[]): boolean {
    return this.setWorldPolicyKey(worldId, "coCreators", coCreators);
  }

  /** Phase 10: a client's lobby / match intent (set by the match host). */
  onMatchIntent: ((ws: WebSocket, worldId: string, playerId: string, intent: unknown) => void) | null = null;

  /** Phase 10: send one lobby / match message to a client. */
  sendMatch(ws: WebSocket, worldId: string, msg: unknown): void {
    if (ws.readyState === 1) ws.send(this.encodeMessage("match", new TextEncoder().encode(JSON.stringify(msg)), worldId));
  }

  /** Phase 10: a player's last connection in a world closed or left it (set by the match host). */
  onLeftWorld: ((worldId: string, playerId: string) => void) | null = null;
  /** Phase 10: the ground locked by the matches running in a world right now (index.ts wires the match host). */
  terrainLocks: ((worldId: string) => Bounds[]) | null = null;
  /** Is this player in a match in this world right now? Set by index.ts (the match host). Their world updates are then refused whole. */
  playingIn: ((worldId: string, playerId: string) => boolean) | null = null;
  private matchBuildNoticeAt = new WeakMap<WebSocket, number>();

  /** Phase 10: a world's gravity (the match host's position check needs to know how fast a fall can be), or null without a live room. */
  worldGravity(worldId: string): { x: number; y: number; z: number } | null {
    const room = this.worldRooms.get(worldId);
    if (!room) return null;
    const p = room.doc.getMap("physics");
    const n = (k: string, d: number): number => (typeof p.get(k) === "number" && Number.isFinite(p.get(k) as number) ? (p.get(k) as number) : d);
    return { x: n("gravityX", DEFAULT_PHYSICS.gravityX), y: n("gravityY", DEFAULT_PHYSICS.gravityY), z: n("gravityZ", DEFAULT_PHYSICS.gravityZ) };
  }

  /** The presence group for a player who says they are in `place`: their match instance while they stand in its world. */
  private groupFor(playerId: string | undefined, place: string): string {
    const override = playerId ? this.presenceGroups.get(playerId) : undefined;
    return override && place && override.startsWith(place + "#") ? override : place;
  }

  /**
   * Phase 10: put a player in a match instance (`<worldId>#<matchId>`), or back in the
   * world (null). An instance is a partition of presence: its players see each other and
   * nobody else, at the arena's real coordinates. Applies at once to what they last sent.
   */
  setPresenceGroup(playerId: string, group: string | null): void {
    if (group === null) this.presenceGroups.delete(playerId);
    else this.presenceGroups.set(playerId, group);
    for (const ws of this.playerSockets.get(playerId) ?? []) {
      const e = this.presence.get(ws);
      if (e) e.group = this.groupFor(playerId, e.place);
    }
  }

  /** Phase 10: does this player have an open connection in the world's room? */
  playerOnline(worldId: string, playerId: string): boolean {
    const room = this.worldRooms.get(worldId);
    if (!room) return false;
    for (const ws of this.playerSockets.get(playerId) ?? []) if (ws.readyState === 1 && room.clients.has(ws)) return true;
    return false;
  }

  /** Phase 10: where a player stands in a world (their latest presence there, in a match instance or not), or null. */
  playerPosition(worldId: string, playerId: string): { x: number; y: number; z: number } | null {
    let best: PresenceEntry | null = null;
    for (const ws of this.playerSockets.get(playerId) ?? []) {
      const e = this.presence.get(ws);
      if (e && e.place === worldId && (!best || e.at > best.at)) best = e;
    }
    return best ? { x: best.x, y: best.y, z: best.z } : null;
  }

  /** Phase 10: send one lobby / match message to every screen a player has in a world. */
  sendMatchTo(playerId: string, worldId: string, msg: unknown): void {
    const room = this.worldRooms.get(worldId);
    const socks = this.playerSockets.get(playerId);
    if (!room || !socks) return;
    let data: Uint8Array | null = null;
    for (const ws of socks) {
      if (ws.readyState !== 1 || !room.clients.has(ws)) continue;
      data ??= this.encodeMessage("match", new TextEncoder().encode(JSON.stringify(msg)), worldId);
      ws.send(data);
    }
  }

  /** Phase 10 (game Library): place plain objects in a world as the server. Each needs an `id`; existing ids are left alone. */
  placeWorldObjects(worldId: string, objects: Record<string, unknown>[]): number {
    if (worldId === ORIGIN_WORLD_ID || objects.length === 0) return 0;
    return this.withWorldDoc(worldId, (doc) => {
      const map = doc.getMap("objects");
      let n = 0;
      for (const o of objects) {
        if (typeof o.id !== "string" || map.has(o.id)) continue;
        const m = new Y.Map<unknown>();
        for (const [k, v] of Object.entries(o)) m.set(k, v);
        map.set(o.id, m);
        n++;
      }
      return n;
    }) ?? 0;
  }

  /** Phase 10 (game Library): remove the objects an earlier bring placed (marked `gameProp`). Returns how many. */
  clearGameProps(worldId: string): number {
    if (worldId === ORIGIN_WORLD_ID) return 0;
    return this.withWorldDoc(worldId, (doc) => {
      const map = doc.getMap("objects");
      const gone: string[] = [];
      map.forEach((v, id) => {
        if (v instanceof Y.Map && typeof v.get("gameProp") === "string") gone.push(id);
      });
      for (const id of gone) map.delete(id);
      return gone.length;
    }) ?? 0;
  }

  /**
   * Phase 10: reads a world's current game from the server's table (set by index.ts;
   * null = no game). The world doc's `meta.game` is a server-written copy of it.
   */
  worldGame: ((worldId: string) => unknown) | null = null;

  /** Make a world doc's `meta.game` match the stored game (on room load: the world may have had no doc when it was saved). */
  private syncWorldGame(worldId: string, doc: Y.Doc): void {
    if (!this.worldGame || worldId === ORIGIN_WORLD_ID) return;
    const want = this.worldGame(worldId) ?? null;
    const meta = doc.getMap("meta");
    const have = meta.get("game");
    if (want === null ? have === undefined : sameValue(have, want)) return;
    doc.transact(() => {
      if (want === null) meta.delete("game");
      else meta.set("game", want);
    }, "server");
  }

  /** Server-only: write (or clear) the copy of a world's game in its doc. A world with no doc yet gets it when its room loads. */
  setWorldGame(worldId: string, game: unknown | null): void {
    if (worldId === ORIGIN_WORLD_ID) return;
    this.withWorldDoc(worldId, (doc) => {
      const meta = doc.getMap("meta");
      if (game === null) meta.delete("game");
      else meta.set("game", game);
    });
  }

  /** Server-only write of a policy key to the universe entry and the world's meta. */
  /**
   * Hand one of Aweborn's own worlds (creator `system`, never Origin) to a player
   * (admin only, 2026-11-08: Alex takes over Lost). False if it isn't Aweborn's.
   */
  claimSystemWorld(worldId: string, playerId: string): boolean {
    if (this.getWorldEntry(worldId)?.creator !== "system") return false;
    return this.setWorldPolicyKey(worldId, "creator", playerId);
  }

  /**
   * Rename a world (2026-12-25; the creator only, checked by the caller; never Origin). The name is
   * already cleaned (`cleanWorldName`). An 18+ world keeps its public stand-in name on the universe
   * entry: only its doc (and adult-worlds.ts, the caller's part) gets the real one. The id, and so
   * every card and link, is untouched.
   */
  renameWorld(worldId: string, name: string): boolean {
    if (worldId === ORIGIN_WORLD_ID) return false;
    const worldMap = this.universeDoc.getMap("worlds").get(worldId) as Y.Map<unknown> | undefined;
    if (!worldMap) return false;
    if (worldMap.get("tier") !== "adult") {
      this.universeDoc.transact(() => {
        worldMap.set("name", name);
      }, "server");
    }
    this.withWorldDoc(worldId, (doc) => doc.getMap("meta").set("name", name));
    return true;
  }

  private setWorldPolicyKey(worldId: string, key: "allowPortals" | "coCreators" | "creator", value: unknown): boolean {
    // Origin keeps its creator (`system`) and plants no portals; only its builders change (Phase 11, Q9)
    if (worldId === ORIGIN_WORLD_ID && key !== "coCreators") return false;
    const worlds = this.universeDoc.getMap("worlds");
    const worldMap = worlds.get(worldId) as Y.Map<unknown> | undefined;
    if (!worldMap) return false;
    this.universeDoc.transact(() => {
      worldMap.set(key, value);
    }, "server");
    this.withWorldDoc(worldId, (doc) => doc.getMap("meta").set(key, value));
    return true;
  }

  /**
   * Run `fn` on a world's doc as the server: the live room's doc (so every
   * client gets the change at once), or the saved copy, written back after.
   * Server writes never pass through the authority. Null if the world has no doc.
   */
  withWorldDoc<T>(worldId: string, fn: (doc: Y.Doc) => T): T | null {
    const room = this.worldRooms.get(worldId);
    if (room) {
      let out!: T;
      room.doc.transact(() => { out = fn(room.doc); }, "server");
      return out;
    }
    const saved = loadDoc(worldId);
    if (!saved) return null;
    const doc = new Y.Doc();
    Y.applyUpdate(doc, saved);
    const out = fn(doc);
    saveDoc(worldId, Y.encodeStateAsUpdate(doc), "world", this.getWorldEntry(worldId)?.sector);
    this.mirrorWorldSound(worldId, doc);
    this.mirrorWorldLook(worldId, doc);
    doc.destroy();
    return out;
  }

  /**
   * Copy what a world looks like inside (shared/world-look.ts: sky, ground
   * colours, terrain features, how much has been made) to its universe entry,
   * so its card can be painted without loading its doc (2026-12-23). Cheap
   * no-op when nothing changed. An 18+ world's look stays inside it.
   */
  mirrorWorldLook(worldId: string, doc: Y.Doc): void {
    if (worldId === ORIGIN_WORLD_ID) return;
    const worldMap = this.universeDoc.getMap("worlds").get(worldId) as Y.Map<unknown> | undefined;
    if (!worldMap) return;
    const look = worldMap.get("tier") === "adult" ? null : lookOfDoc(doc);
    if ((worldMap.get("look") ?? null) === look) return;
    this.universeDoc.transact(() => copyWorldLook(worldMap, look), "server");
  }

  /**
   * Copy a world's `music` / `ambientSound` from its own meta to its universe
   * entry (server-written), so every player in space hears it sing without
   * loading its doc (2026-11-03). Cheap no-op when nothing changed.
   */
  mirrorWorldSound(worldId: string, doc: Y.Doc): void {
    if (worldId === ORIGIN_WORLD_ID) return;
    const worldMap = this.universeDoc.getMap("worlds").get(worldId) as Y.Map<unknown> | undefined;
    if (!worldMap) return;
    const meta = doc.getMap("meta");
    if (worldMap.get("tier") === "adult") return; // an 18+ world's music stays inside it: from space it plays its seeded music
    if (!worldSoundDiffers(worldMap, meta)) return;
    this.universeDoc.transact(() => copyWorldSound(worldMap, meta), "server");
  }

  /** Server-only: set (or clear) a world's music, e.g. when its planner music finishes. */
  setWorldMusic(worldId: string, asset: string | null): boolean {
    if (worldId === ORIGIN_WORLD_ID) return false;
    if (asset !== null && !worldSoundFields(asset, null).music) return false;
    return this.withWorldDoc(worldId, (doc) => {
      const meta = doc.getMap("meta");
      if (asset) meta.set("music", asset);
      else meta.delete("music");
      return true;
    }) ?? false;
  }

  /**
   * Server-only: set (or clear) a world's card painting from the image model (card-art.ts).
   * It lives on the universe entry alone, so every card of the world shows it. Never for an 18+ world.
   */
  setWorldCardArt(worldId: string, asset: string | null): boolean {
    if (worldId === ORIGIN_WORLD_ID) return false;
    const worldMap = this.universeDoc.getMap("worlds").get(worldId) as Y.Map<unknown> | undefined;
    if (!worldMap) return false;
    if (asset !== null && (!isCardArtFile(asset) || worldMap.get("tier") === "adult")) return false;
    if ((worldMap.get("cardArt") ?? null) === asset) return true;
    this.universeDoc.transact(() => {
      if (asset) worldMap.set("cardArt", asset);
      else worldMap.delete("cardArt");
    }, "server");
    return true;
  }

  /**
   * Once per boot: mirror every saved world's sound and look into the universe (worlds
   * that got them before the mirrors existed). Batched so it never blocks.
   */
  sweepWorldSounds(batch = 5): void {
    const ids = [...this.universeDoc.getMap("worlds").keys()].filter((id) => id !== ORIGIN_WORLD_ID);
    let i = 0;
    const step = () => {
      for (const end = Math.min(ids.length, i + batch); i < end; i++) {
        const id = ids[i];
        if (this.worldRooms.has(id)) continue; // live rooms mirror themselves
        const saved = loadDoc(id);
        if (!saved) continue;
        const doc = new Y.Doc();
        try {
          Y.applyUpdate(doc, saved);
          this.mirrorWorldSound(id, doc);
          this.mirrorWorldLook(id, doc);
        } catch (err) {
          console.warn(`[rooms] sound mirror skipped ${id}: ${(err as Error).message}`);
        } finally {
          doc.destroy();
        }
      }
      if (i < ids.length) setTimeout(step, 150);
    };
    setTimeout(step, 5_000);
  }

  /** One placed object, as plain JSON (live room or saved doc), or null. */
  readWorldObject(worldId: string, objectId: string): Record<string, unknown> | null {
    const room = this.worldRooms.get(worldId);
    const read = (doc: Y.Doc) => {
      const v = doc.getMap("objects").get(objectId);
      return v instanceof Y.Map ? (v.toJSON() as Record<string, unknown>) : null;
    };
    if (room) return read(room.doc);
    const saved = loadDoc(worldId);
    if (!saved) return null;
    const doc = new Y.Doc();
    Y.applyUpdate(doc, saved);
    const out = read(doc);
    doc.destroy();
    return out;
  }

  /**
   * What a world holds, read-only (the planner's view, 2026-11-08): its ground (the
   * voxel terrain spec, if any) and every placed object as plain JSON. Live room or
   * saved doc; nothing is written. Null if the world has no doc yet.
   */
  readWorldState(worldId: string): { terrain: unknown; objects: Record<string, unknown>[] } | null {
    const read = (doc: Y.Doc) => {
      const raw = doc.getMap("terrain").get("voxel");
      let terrain: unknown = null;
      if (typeof raw === "string") {
        try { terrain = JSON.parse(raw); } catch { terrain = null; }
      }
      const objects: Record<string, unknown>[] = [];
      doc.getMap("objects").forEach((v: unknown) => {
        const obj = (v as { toJSON?: () => Record<string, unknown> }).toJSON?.();
        if (obj) objects.push(obj);
      });
      return { terrain, objects };
    };
    const room = this.worldRooms.get(worldId);
    if (room) return read(room.doc);
    const saved = loadDoc(worldId);
    if (!saved) return null;
    const doc = new Y.Doc();
    Y.applyUpdate(doc, saved);
    const out = read(doc);
    doc.destroy();
    return out;
  }

  /** Server-only edit of one placed object (life, minds: Phase 07). False if it isn't there. */
  editWorldObject(worldId: string, objectId: string, fn: (m: Y.Map<unknown>) => void): boolean {
    return this.withWorldDoc(worldId, (doc) => {
      const m = doc.getMap("objects").get(objectId);
      if (!(m instanceof Y.Map)) return false;
      fn(m);
      return true;
    }) ?? false;
  }

  /** May this character (or another on the same account) edit this object? Placer, creator or builders. */
  mayEditObject(worldId: string, playerId: string, accountId: string | null, obj: Record<string, unknown>): boolean {
    const w = this.getWorldEntry(worldId);
    if (!w) return false;
    const roles = { creator: w.creator, coCreators: w.coCreators };
    const chars = accountId ? listCharacters(accountId).map((c) => c.id) : [playerId];
    if (!chars.includes(playerId)) chars.push(playerId);
    const owner = chars.some((id) => isWorldOwnerId(id, roles));
    return canEditObject({ id: playerId, owner, mine: chars }, obj);
  }

  /** Is this character (or another on the same account) the world's creator or a co-creator? */
  isWorldOwner(worldId: string, playerId: string, accountId?: string | null): boolean {
    const w = this.getWorldEntry(worldId);
    if (!w) return false;
    const roles = { creator: w.creator, coCreators: w.coCreators };
    if (isWorldOwnerId(playerId, roles)) return true;
    return accountId ? listCharacters(accountId).some((c) => isWorldOwnerId(c.id, roles)) : false;
  }

  /** The live doc of a loaded world room (minds read it to find who is near). */
  liveWorldDoc(worldId: string): Y.Doc | null {
    return this.worldRooms.get(worldId)?.doc ?? null;
  }

  /** Where each player in a world stands right now (from presence), by player id. */
  playersInWorld(worldId: string): Map<string, { x: number; y: number; z: number }> {
    const out = new Map<string, { x: number; y: number; z: number }>();
    const room = this.worldRooms.get(worldId);
    if (!room) return out;
    for (const ws of room.clients) {
      const id = this.playerIds.get(ws);
      const p = this.presence.get(ws);
      if (id && p && p.group === worldId) out.set(id, { x: p.x, y: p.y, z: p.z });
    }
    return out;
  }

  /**
   * A server-written line in a world's chat log (a mind speaking): archived like any
   * line, and carries the optional voice clip / body clip / addressee.
   */
  pushWorldChat(worldId: string, line: { sender: string; text: string; voice?: string; anim?: string; to?: string }): boolean {
    const room = this.worldRooms.get(worldId);
    if (!room) return false;
    const now = Date.now();
    this.archiveChat(worldId, line.sender, line.text, now);
    room.doc.transact(() => {
      const chat = room.doc.getArray("chat");
      chat.push([{ ...line, t: now }]);
      const over = chat.length - CHAT_HISTORY;
      if (over > 0) chat.delete(0, over);
    }, "server");
    return true;
  }

  /**
   * Who is writing to this world, and do they own it (creator or co-creator)?
   * Ownership is checked against every character on the socket's account, and
   * only computed if a judgement actually needs it.
   */
  private actorFor(ws: WebSocket, worldId: string): WorldActor {
    const id = this.playerIds.get(ws) ?? null;
    const accountId = this.accountIds.get(ws);
    let owner: boolean | undefined;
    let mine: string[] | undefined;
    const entry = () => this.getWorldEntry(worldId);
    const chars = (): string[] => {
      if (mine) return mine;
      mine = accountId ? listCharacters(accountId).map((c) => c.id) : [];
      if (id && !mine.includes(id)) mine.push(id);
      return mine;
    };
    return {
      id,
      get owner() {
        if (owner !== undefined) return owner;
        const w = entry();
        if (!w || !id) return (owner = false);
        const roles = { creator: w.creator, coCreators: w.coCreators };
        owner = chars().some((c) => isWorldOwnerId(c, roles));
        return owner;
      },
      // What any character on this account placed, all of them may edit (2026-11-07)
      get mine() {
        return id ? chars() : undefined;
      },
    };
  }

  /** Apply a client's world update through the authority (reverting what they may not change). */
  private applyWorldUpdate(authority: WorldAuthority, update: Uint8Array, ws: WebSocket, worldId: string): void {
    const actor = this.actorFor(ws, worldId);
    const inMatch = actor.id !== null && (this.playingIn?.(worldId, actor.id) ?? false);
    // A closed world (Origin) changes only for its builders: everyone else's edits are reverted whole
    const closed = isClosedWorld(worldId) && !actor.owner;
    const { reverted, details, locked, playing } = authority.apply(update, ws, actor, () => this.createLimiter.take(ws), this.terrainLocks?.(worldId) ?? [], inMatch, closed);
    if (reverted) {
      console.warn(`[rooms] reverted ${reverted} change(s) in ${worldId} by ${actor.id ?? "guest"}: ${details.slice(0, 6).join(", ")}`);
    }
    // The ground under a running match is locked (shared/arena.ts): tell whoever tried, owners included
    if (locked && actor.id) this.sendMatchTo(actor.id, worldId, { t: "error", message: TERRAIN_LOCK_NOTICE });
    // A player in a match changes nothing in the live world (2026-12-23): say so, at most once every few seconds
    if (playing && actor.id) {
      const now = Date.now();
      if (now - (this.matchBuildNoticeAt.get(ws) ?? 0) > 4000) {
        this.matchBuildNoticeAt.set(ws, now);
        this.sendMatchTo(actor.id, worldId, { t: "error", message: MATCH_BUILD_NOTICE });
      }
    }
  }

  private getWorldEntry(worldId: string): WorldEntry | null {
    const worlds = this.universeDoc.getMap("worlds");
    const worldMap = worlds.get(worldId) as Y.Map<unknown> | undefined;
    if (!worldMap) return null;
    const parentWorldId = worldMap.get("parentWorldId") as string | undefined;
    const allowPortals = worldMap.get("allowPortals") as boolean | undefined;
    // Reconstruct from flat map (same logic as universe.ts)
    return {
      id: worldMap.get("id") as string,
      name: worldMap.get("name") as string,
      creator: worldMap.get("creator") as string,
      intendedPosition: {
        x: worldMap.get("intendedPosition.x") as number,
        y: worldMap.get("intendedPosition.y") as number,
        z: worldMap.get("intendedPosition.z") as number,
      },
      resolvedPosition: {
        x: worldMap.get("resolvedPosition.x") as number,
        y: worldMap.get("resolvedPosition.y") as number,
        z: worldMap.get("resolvedPosition.z") as number,
      },
      resolvedAt: worldMap.get("resolvedAt") as number,
      color: worldMap.get("color") as string,
      sector: worldMap.get("sector") as string,
      solidified: worldMap.get("solidified") as boolean,
      solidifiedAt: worldMap.get("solidifiedAt") as number,
      playerCount: worldMap.get("playerCount") as number,
      lastActive: worldMap.get("lastActive") as number,
      createdAt: worldMap.get("createdAt") as number,
      ...(parentWorldId ? { parentWorldId } : {}),
      ...(allowPortals !== undefined ? { allowPortals } : {}),
      ...coCreatorsField(worldMap.get("coCreators")),
      ...worldTierField(worldMap.get("tier")),
      ...worldLookField(worldMap.get("look")),
      ...cardArtField(worldMap.get("cardArt")),
    };
  }

  private startFlushTimer(): void {
    this.flushTimer = setInterval(() => {
      this.flushAll();
    }, FLUSH_INTERVAL_MS);
  }

  private flushWorldDoc(worldId: string, room: WorldRoom): void {
    const state = Y.encodeStateAsUpdate(room.doc);
    const entry = this.getWorldEntry(worldId);
    saveDoc(worldId, state, "world", entry?.sector);
    room.lastFlush = Date.now();
  }

  /**
   * Solidify every Ghost world the Frontier now reaches (Phase 05) and mirror
   * the flag into each world's own doc, live if loaded, else on disk.
   */
  private applyFrontier(): void {
    const ids = solidifyWithinFrontier(this.universeDoc, this.mana.state().frontierRadius);
    for (const id of ids) {
      const room = this.worldRooms.get(id);
      if (room) {
        room.doc.getMap("meta").set("solidified", true);
        continue;
      }
      const saved = loadDoc(id);
      if (!saved) continue;
      const doc = new Y.Doc();
      Y.applyUpdate(doc, saved);
      doc.getMap("meta").set("solidified", true);
      saveDoc(id, Y.encodeStateAsUpdate(doc), "world", this.getWorldEntry(id)?.sector);
      doc.destroy();
    }
    if (ids.length) console.log(`[frontier] solidified ${ids.length} world(s) inside r = ${this.mana.state().frontierRadius.toFixed(1)} u`);
  }

  /**
   * Broadcast a universe update to all subscribed clients.
   */
  private broadcastUniverseUpdate(update: Uint8Array): void {
    const msg = this.encodeMessage("universe-update", update);
    for (const [, client] of this.universeClients) {
      if (client.ws.readyState === 1) {
        // OPEN
        client.ws.send(msg);
      }
    }
  }

  /**
   * Broadcast a world update to all clients in that world room.
   */
  private broadcastWorldUpdate(
    worldId: string,
    update: Uint8Array,
    origin: unknown
  ): void {
    const room = this.worldRooms.get(worldId);
    if (!room) return;

    const msg = this.encodeMessage("world-update", update, worldId);
    for (const client of room.clients) {
      // Don't echo back to the sender
      if (client !== origin && client.readyState === 1) {
        client.send(msg);
      }
    }
  }

  /** Validate and keep a client's latest presence. The payload stays opaque JSON otherwise. */
  private storePresence(sender: WebSocket, data: Uint8Array): void {
    if (data.length === 0 || data.length > PRESENCE_MAX_BYTES) return;
    // Another screen of this player steers (M9): only the driver is seen by others
    if (this.steering.isFollower(sender, this.playerIds.get(sender))) return;
    let json: string;
    let p: { id?: unknown; position?: { x?: unknown; y?: unknown; z?: unknown }; inWorld?: unknown };
    try {
      json = new TextDecoder().decode(data);
      p = JSON.parse(json);
    } catch {
      return;
    }
    if (!p || typeof p !== "object" || Array.isArray(p)) return;
    // A deleted player is not shown again (the id in presence is still the client's word: one set lookup)
    if (this.erasedPlayers.size > 0 && typeof p.id === "string" && this.erasedPlayers.has(p.id)) return;
    const x = Number(p.position?.x), y = Number(p.position?.y), z = Number(p.position?.z);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
    // Presence follows the door too: nobody is "in" an 18+ world, or hears who is, from outside it
    const place = typeof p.inWorld === "string" && this.mayEnter(sender, p.inWorld) ? p.inWorld : "";
    // A player in a match is in its instance, whatever the client says (Phase 10): one map lookup
    const group = this.groupFor(this.playerIds.get(sender), place);
    this.presence.set(sender, { json, x, y, z, group, place, at: Date.now() });
    // Same world + same network → introduce for a direct mesh link (A2); O(1) when nothing changed
    this.sendIntros(this.meshIntro.place(sender, this.ips.get(sender) ?? null, place || null));
  }

  /**
   * One presence batch per client per tick: the players in the same place
   * (space, or the same world) that moved since the last tick, nearest first,
   * at most PRESENCE_MAX_NEIGHBORS. Players who fall out of range simply stop
   * arriving, and the client drops them after its stale timeout.
   */
  private presenceTick(): void {
    const since = this.lastPresenceTick;
    this.lastPresenceTick = Date.now();
    if (this.presence.size < 2) return;

    // Fresh entries, grouped by place
    const groups = new Map<string, Array<[WebSocket, PresenceEntry]>>();
    for (const [ws, e] of this.presence) {
      if (e.at <= since) continue;
      let g = groups.get(e.group);
      if (!g) groups.set(e.group, (g = []));
      g.push([ws, e]);
    }
    if (groups.size === 0) return;

    for (const [ws] of this.universeClients) {
      if (ws.readyState !== 1) continue;
      const me = this.presence.get(ws);
      const pool = groups.get(me?.group ?? "");
      if (!pool) continue;
      let picked: Array<[WebSocket, PresenceEntry]>;
      if (pool.length - 1 <= PRESENCE_MAX_NEIGHBORS || !me) {
        picked = pool.length - 1 <= PRESENCE_MAX_NEIGHBORS ? pool : pool.slice(0, PRESENCE_MAX_NEIGHBORS + 1);
      } else {
        const d2 = (e: PresenceEntry) => (e.x - me.x) ** 2 + (e.y - me.y) ** 2 + (e.z - me.z) ** 2;
        picked = pool
          .filter(([other]) => other !== ws)
          .map((pe) => [pe, d2(pe[1])] as const)
          .sort((a, b) => a[1] - b[1])
          .slice(0, PRESENCE_MAX_NEIGHBORS)
          .map(([pe]) => pe);
      }
      let body = "";
      for (const [other, e] of picked) {
        if (other === ws) continue;
        body += body ? "," + e.json : e.json;
      }
      if (!body) continue;
      ws.send(this.encodeMessage("presence-batch", new TextEncoder().encode("[" + body + "]")));
    }
  }

  /**
   * Someone talks out in space (Origin included): no world doc there, so the
   * server keeps the recent lines in memory and sends each new line to every
   * universe client. Same cleaning, filter, limits and archive as world chat.
   */
  private handleSpaceChat(ws: WebSocket, data: Uint8Array): void {
    const reply = (body: object) => {
      if (ws.readyState === 1) ws.send(this.encodeMessage("chat", new TextEncoder().encode(JSON.stringify(body)), SPACE_CHAT_ID));
    };
    const playerId = this.playerIds.get(ws);
    if (!playerId) return reply({ error: "no_session" });
    if (!this.universeClients.has(ws)) return;
    if (data.length === 0 || data.length > CHAT_MAX_BYTES) return;
    let raw: unknown;
    try {
      raw = (JSON.parse(new TextDecoder().decode(data)) as { text?: unknown }).text;
    } catch {
      return;
    }
    const original = cleanChatText(raw);
    const text = prepareChat(raw);
    if (!text) return;
    const now = Date.now();
    const limited = this.chatLimiter.check(playerId, now);
    if (limited) return reply({ error: limited });
    this.archiveChat(SPACE_CHAT_ID, playerId, original, now);
    const line = { sender: playerId, text, t: now };
    this.spaceChat.push(line);
    if (this.spaceChat.length > CHAT_HISTORY) this.spaceChat.splice(0, this.spaceChat.length - CHAT_HISTORY);
    const msg = this.encodeMessage("chat", new TextEncoder().encode(JSON.stringify({ lines: [line] })), SPACE_CHAT_ID);
    for (const [client] of this.universeClients) if (client.readyState === 1) client.send(msg);
  }

  /** Permanent archive (research replay): never trimmed, unlike the live logs. */
  private archiveChat(worldId: string, playerId: string, text: string, at: number): void {
    try {
      const d = getDb();
      d.exec(`CREATE TABLE IF NOT EXISTS chat_messages (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, world_id TEXT NOT NULL, player_id TEXT NOT NULL,
        text TEXT NOT NULL, at INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS chat_messages_world ON chat_messages(world_id, at);
        CREATE INDEX IF NOT EXISTS chat_messages_player ON chat_messages(player_id, at);`);
      d.prepare("INSERT INTO chat_messages (world_id, player_id, text, at) VALUES (?, ?, ?, ?)").run(worldId, playerId, text, at);
    } catch (err) {
      console.error("[rooms] failed to archive chat message", err);
    }
  }

  /**
   * A player says something in the world they're in. The sender is whoever the
   * server knows this socket to be (never anything the client claims); the text
   * is cleaned, filtered and rate limited here. It is appended to the world's
   * chat log, which every player in the room receives like any other change.
   */
  private handleChat(ws: WebSocket, worldId: string | null, data: Uint8Array): void {
    if (!worldId || worldId === SPACE_CHAT_ID) return this.handleSpaceChat(ws, data);
    const reply = (body: object) => {
      if (ws.readyState === 1) ws.send(this.encodeMessage("chat", new TextEncoder().encode(JSON.stringify(body)), worldId ?? undefined));
    };
    const playerId = this.playerIds.get(ws);
    const room = worldId ? this.worldRooms.get(worldId) : null;
    if (!playerId) return reply({ error: "no_session" });
    if (!room || !room.clients.has(ws)) return;
    if (data.length === 0 || data.length > CHAT_MAX_BYTES) return;
    let raw: unknown;
    try {
      raw = (JSON.parse(new TextDecoder().decode(data)) as { text?: unknown }).text;
    } catch {
      return;
    }
    const original = cleanChatText(raw); // archived as typed (sanitized, not masked)
    const text = prepareChat(raw); // what players see
    if (!text) return;
    const now = Date.now();
    const limited = this.chatLimiter.check(playerId, now);
    if (limited) return reply({ error: limited });
    // Permanent archive (research replay): never trimmed, unlike the CRDT log below.
    this.archiveChat(worldId!, playerId, original, now);
    room.doc.transact(() => {
      const chat = room.doc.getArray("chat");
      chat.push([{ sender: playerId, text, t: now }]);
      const over = chat.length - CHAT_HISTORY;
      if (over > 0) chat.delete(0, over);
    }, "server");
    const p = this.presence.get(ws);
    this.onWorldChat?.(worldId!, playerId, text, p && p.group === worldId ? { x: p.x, y: p.y, z: p.z } : null);
  }

  // ── Wire Protocol ────────────────────────────────────────────────
  //
  // Simple binary protocol:
  //   [1 byte: type] [2 bytes: worldId length] [N bytes: worldId] [rest: data]
  //
  // Message types:
  //   0x01 = universe-sync    (server → client: full state)
  //   0x02 = universe-update  (bidirectional: CRDT delta)
  //   0x03 = world-sync       (server → client: full state)
  //   0x04 = world-update     (bidirectional: CRDT delta)
  //   0x05 = create-world     (retired 2026-10-21: refused; use POST /api/player/world)
  //   0x06 = update-sectors   (client → server: JSON payload)
  //   0x07 = join-world       (client → server: worldId in header)
  //   0x08 = leave-world      (client → server: worldId in header)
  //   0x0a = chat             (client → server: { text }; server → client: { error } | { lines, history? } for space)
  //   0x0b = presence-batch   (server → client: JSON array of presence states, once per tick)
  //   0x0c = ping             (client → server; echoed back with the server's clock, float64 LE ms: heartbeat M7c + clock sync)
  //   0x0d = sim-input        (client → server: binary input bundle + predicted state, shared/sim/wire.ts, 9B)
  //   0x0e = sim-correct      (server → client: authoritative state + acked seq, only on disagreement)
  //   0x0f = sim-reset        (client → server: an out-of-sim move — spawn, teleport, world exit)
  //   0x10 = sim-resume       (client → server: back online; the offline flight log follows, 9C)
  //   0x11 = steer            (server → client: 1 byte, 1 = this screen steers, 0 = another screen of the player does;
  //                            client → server: empty, "Play here", M9)
  //   0x14 = world-closed     (server → client, worldId in header: this 18+ world is shut to you; the 18+ switch is off)
  //   0x13 = match            (JSON both ways, Phase 10: a world's lobby and matches; shared/match-protocol.ts)
  //   0x12 = mesh-signal      (JSON both ways, Network-less A2: server → client { t: "intro", peer } and
  //                            { t: "sdp", from, kind, sdp }; client → server { t: "sdp", to, kind, sdp })

  private static readonly MSG_TYPES: Record<string, number> = {
    "universe-sync": 0x01,
    "universe-update": 0x02,
    "world-sync": 0x03,
    "world-update": 0x04,
    "create-world": 0x05,
    "update-sectors": 0x06,
    "join-world": 0x07,
    "leave-world": 0x08,
    "presence": 0x09,
    "chat": 0x0a,
    "presence-batch": 0x0b,
    "ping": 0x0c,
    "sim-input": 0x0d,
    "sim-correct": 0x0e,
    "sim-reset": 0x0f,
    "sim-resume": 0x10,
    "steer": 0x11,
    "mesh-signal": 0x12,
    "match": 0x13,
    "world-closed": 0x14,
  };

  private static readonly MSG_TYPE_NAMES: Record<number, string> = Object.fromEntries(
    Object.entries(RoomManager.MSG_TYPES).map(([k, v]) => [v, k])
  );

  encodeMessage(type: string, data: Uint8Array, worldId?: string): Uint8Array {
    const typeNum = RoomManager.MSG_TYPES[type] ?? 0;
    const worldIdBytes = worldId ? new TextEncoder().encode(worldId) : new Uint8Array(0);
    const worldIdLen = worldIdBytes.length;

    const buf = new Uint8Array(1 + 2 + worldIdLen + data.length);
    buf[0] = typeNum;
    buf[1] = (worldIdLen >> 8) & 0xff;
    buf[2] = worldIdLen & 0xff;
    buf.set(worldIdBytes, 3);
    buf.set(data, 3 + worldIdLen);

    return buf;
  }

  decodeMessage(raw: Buffer | ArrayBuffer | Buffer[]): {
    type: string;
    worldId: string | null;
    data: Uint8Array;
  } | null {
    let bytes: Uint8Array;
    if (raw instanceof ArrayBuffer) {
      bytes = new Uint8Array(raw);
    } else if (Array.isArray(raw)) {
      bytes = new Uint8Array(Buffer.concat(raw));
    } else {
      bytes = new Uint8Array(raw);
    }

    if (bytes.length < 3) return null;

    const typeNum = bytes[0];
    const type = RoomManager.MSG_TYPE_NAMES[typeNum];
    if (!type) return null;

    const worldIdLen = (bytes[1] << 8) | bytes[2];
    const worldId = worldIdLen > 0
      ? new TextDecoder().decode(bytes.slice(3, 3 + worldIdLen))
      : null;
    const data = bytes.slice(3 + worldIdLen);

    return { type, worldId, data };
  }
}

// ── Helpers ──────────────────────────────────────────────────────────

/**
 * Generate a permanent world ID (lowercase UUIDv4).
 * Printed NFC cards encode `/w/<worldId>`, so IDs must never change.
 */
function generateWorldId(): string {
  return randomUUID();
}

import { useEffect, useRef, useState, useCallback } from "react";
import { playerReady } from "../lib/player";
import { notePingSent, notePong } from "../lib/serverClock";
import { noteRoundTrip } from "../lib/sessionTelemetry";
import { simLink } from "../lib/simLink";
import { useSteerStore } from "../stores/steerStore";
import { setPresenceSocketUp } from "./usePresence";
import { onMeshSignal, setMeshSignalSender } from "../lib/mesh";
import { onMatchMessage, setMatchSender } from "../lib/match";
import { loadDoor } from "../lib/door";
import { PLAYER_DELETED_CLOSE, deletingOnThisDevice, startOverAfterDelete } from "../lib/deletePlayer";
import { useUniverseStore, leaveToEveryone } from "../stores/universeStore";

const SYNC_URL = import.meta.env.VITE_SYNC_URL ?? "ws://localhost:1234";

/** Reconnect backoff after a dropped socket (doubles per failed try, with jitter). */
/** Said when the 18+ switch is on and the adult gate still shuts a world (it holds 18+ content; sync-service index.ts → AGE_CHECK_NEEDED).
 *  It names the player's own state: "isn't open where you are" read as a bug (playtest 2027-01-01). */
const AGE_NOT_CONFIRMED_NOTICE = "Your 18+ switch is on, but this world holds 18+ content and your age isn’t confirmed yet.";
const RECONNECT_MIN_MS = 500;
const RECONNECT_MAX_MS = 5_000; // was 10 s: on a metro the signal comes back for short windows (A4, 2026-10-31)
/** Back in view after this long hidden: assume the socket is a zombie, open a fresh one. */
const RESUME_RECYCLE_MS = 15_000;
/** Heartbeat (M7c): a ping this often while visible; this long with nothing at all from the server = a zombie socket. */
const PING_EVERY_MS = 5_000; // was 15 s / 40 s: a dead socket on flaky cellular is noticed in ~12 s, not ~55 s (A4)
const SILENT_MAX_MS = 12_000;

// ── Wire Protocol (mirrors server's RoomManager protocol) ────────────
//
// [1 byte: type] [2 bytes: worldId length] [N bytes: worldId] [rest: data]
//
const MSG_TYPES: Record<string, number> = {
  "universe-sync": 0x01,
  "universe-update": 0x02,
  "world-sync": 0x03,
  "world-update": 0x04,
  "create-world": 0x05, // retired 2026-10-21 (server refuses it): POST /api/player/world
  "update-sectors": 0x06,
  "join-world": 0x07,
  "leave-world": 0x08,
  "presence": 0x09,
  "chat": 0x0a,
  /** Server → client: JSON array of presence states, once per tick (2026-10-20). */
  "presence-batch": 0x0b,
  /** Heartbeat (M7c): client → server, echoed straight back. */
  "ping": 0x0c,
  /** Online flight authority (Phase 09, 9B; shared/sim/wire.ts, src/lib/simLink.ts). */
  "sim-input": 0x0d,
  "sim-correct": 0x0e,
  "sim-reset": 0x0f,
  /** 9C: back online; the offline flight log follows. */
  "sim-resume": 0x10,
  /** M9 one screen steers: server → client, 1 byte (1 = this screen steers, 0 = another screen does). */
  "steer": 0x11,
  /** Network-less A2: auto-pairing intros + SDP relay for the mesh (src/lib/mesh.ts). */
  "mesh-signal": 0x12,
  /** Phase 10: a world's lobby and matches, JSON both ways (shared/match-protocol.ts, src/lib/match.ts). */
  "match": 0x13,
  /** Server → client: this 18+ world is shut to you (the 18+ switch is off). */
  "world-closed": 0x14,
};

const MSG_TYPE_NAMES: Record<number, string> = Object.fromEntries(
  Object.entries(MSG_TYPES).map(([k, v]) => [v, k])
);

function encodeMessage(type: string, data: Uint8Array, worldId?: string): Uint8Array {
  const typeNum = MSG_TYPES[type] ?? 0;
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

function decodeMessage(raw: ArrayBuffer): {
  type: string;
  worldId: string | null;
  data: Uint8Array;
} | null {
  const bytes = new Uint8Array(raw);
  if (bytes.length < 3) return null;

  const typeNum = bytes[0];
  const type = MSG_TYPE_NAMES[typeNum];
  if (!type) return null;

  const worldIdLen = (bytes[1] << 8) | bytes[2];
  const worldId =
    worldIdLen > 0
      ? new TextDecoder().decode(bytes.slice(3, 3 + worldIdLen))
      : null;
  const data = bytes.slice(3 + worldIdLen);

  return { type, worldId, data };
}

// ── Connection State ─────────────────────────────────────────────────

export interface SyncConnection {
  /** Whether the WebSocket is currently connected */
  connected: boolean;
  /** Send a raw message to the server */
  send: (type: string, data: Uint8Array, worldId?: string) => void;
  /** Update sector subscriptions */
  updateSectors: (sectors: string[]) => void;
  /** Join a world room (start receiving world CRDT updates) */
  joinWorld: (worldId: string) => void;
  /** Leave a world room (stop receiving world CRDT updates) */
  leaveWorld: (worldId: string) => void;
}

export type UniverseUpdateHandler = (type: string, data: Uint8Array) => void;
export type WorldUpdateHandler = (type: string, worldId: string, data: Uint8Array) => void;
export type PresenceHandler = (data: Uint8Array) => void;
export type ChatNoticeHandler = (worldId: string | null, data: Uint8Array) => void;

/**
 * React hook that manages a WebSocket connection to the sync-service.
 *
 * This is the low-level transport hook. Higher-level stores (universeStore,
 * worldStore) build on top of this.
 *
 * Connects to /universe with sector subscriptions. World connections
 * are multiplexed over the same socket using the binary protocol.
 */
export function useSyncConnection(
  sectorKeys: string[],
  onUniverseUpdate?: UniverseUpdateHandler,
  onWorldUpdate?: WorldUpdateHandler,
  onPresence?: PresenceHandler,
  onChat?: ChatNoticeHandler,
): SyncConnection {
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const onUniverseUpdateRef = useRef(onUniverseUpdate);
  const onWorldUpdateRef = useRef(onWorldUpdate);
  const onPresenceRef = useRef(onPresence);
  const onChatRef = useRef(onChat);

  // Keep handler refs current
  onUniverseUpdateRef.current = onUniverseUpdate;
  onWorldUpdateRef.current = onWorldUpdate;
  onPresenceRef.current = onPresence;
  onChatRef.current = onChat;

  const send = useCallback(
    (type: string, data: Uint8Array, worldId?: string) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(encodeMessage(type, data, worldId) as unknown as ArrayBuffer);
      }
    },
    []
  );

  const updateSectors = useCallback(
    (sectors: string[]) => {
      send("update-sectors", new TextEncoder().encode(JSON.stringify(sectors)));
    },
    [send]
  );

  const joinWorld = useCallback(
    (worldId: string) => {
      // Send empty data — the worldId in the header is all the server needs
      send("join-world", new Uint8Array(0), worldId);
    },
    [send]
  );

  const leaveWorld = useCallback(
    (worldId: string) => {
      send("leave-world", new Uint8Array(0), worldId);
    },
    [send]
  );

  useEffect(() => {
    const sectorsParam = sectorKeys.join(",");
    const url = `${SYNC_URL}/universe?sectors=${encodeURIComponent(sectorsParam)}`;

    // Open the socket only once the player is resolved, so the session
    // cookie exists and the server attaches our playerId at upgrade.
    // (playerReady never rejects; guests connect without a session.)
    //
    // The socket must survive real life: phones lock, switch apps, hop
    // between Wi-Fi and cell, and the server restarts on deploys. Before
    // 2026-10-17 a dropped socket stayed dropped, so two phones lost each
    // other for the rest of the session. Now: reconnect with backoff, and on
    // coming back (visible again, back online, restored from bfcache) open a
    // fresh socket, because iOS often keeps a dead one that still says OPEN.
    // On reconnect the server resends universe-sync, SyncBridge rejoins
    // the active world room, and presence resumes on the next 50 ms tick.
    let cancelled = false;
    let ws: WebSocket | null = null;
    let retries = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let hiddenAt = 0;
    // Heartbeat (M7c): a server that vanishes without closing TCP (crash, network path gone) leaves a socket
    // that still says OPEN, and edits sent into it are lost. The watchdog only arms once this socket has had
    // a reply to a ping, so a server without ping support (mid-deploy) is never recycled in a loop.
    let lastRx = 0;
    let pongSeen = false;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const clearRetry = () => {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (cancelled || retryTimer) return;
      // In the background, wait for the page to come back (onResume).
      if (document.visibilityState === "hidden") return;
      // No network at all: the "online" event reconnects (onOnline)
      if (!navigator.onLine) return;
      const base = Math.min(RECONNECT_MAX_MS, RECONNECT_MIN_MS * 2 ** retries);
      const delay = base * (0.5 + Math.random() * 0.5); // jitter: don't stampede after a deploy
      retries++;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        connect();
      }, delay);
    };

    const connect = () => {
      if (cancelled) return;
      clearRetry();
      const sock = new WebSocket(url);
      sock.binaryType = "arraybuffer";
      ws = sock;
      wsRef.current = sock;

      sock.addEventListener("open", () => {
        if (ws !== sock) return;
        retries = 0;
        lastRx = Date.now();
        pongSeen = false;
        notePingSent();
        sock.send(encodeMessage("ping", new Uint8Array(0)) as unknown as ArrayBuffer);
        simLink.attach((type, data) => {
          if (ws === sock && sock.readyState === WebSocket.OPEN) sock.send(encodeMessage(type, data) as unknown as ArrayBuffer);
        });
        setConnected(true);
        setPresenceSocketUp(true);
        setMeshSignalSender((m) => {
          if (ws === sock && sock.readyState === WebSocket.OPEN) {
            sock.send(encodeMessage("mesh-signal", new TextEncoder().encode(JSON.stringify(m))) as unknown as ArrayBuffer);
          }
        });
        setMatchSender((worldId, m) => {
          if (ws === sock && sock.readyState === WebSocket.OPEN) {
            sock.send(encodeMessage("match", new TextEncoder().encode(JSON.stringify(m)), worldId) as unknown as ArrayBuffer);
          }
        });
        console.log("[sync] connected to sync-service");
      });

      sock.addEventListener("close", (ev) => {
        // This player was deleted from another device: nothing here is theirs any more, start over as a guest
        if (ev.code === PLAYER_DELETED_CLOSE && !deletingOnThisDevice()) {
          void startOverAfterDelete();
          return;
        }
        if (ws !== sock) return; // replaced on purpose (recycle / unmount)
        ws = null;
        wsRef.current = null;
        simLink.detach();
        useSteerStore.getState().setFollower(false);
        setPresenceSocketUp(false);
        setMeshSignalSender(null);
        setConnected(false);
        console.log("[sync] disconnected from sync-service; reconnecting");
        scheduleReconnect();
      });

      sock.addEventListener("error", (err) => {
        console.error("[sync] WebSocket error:", err);
      });

      sock.addEventListener("message", (event) => {
        if (ws !== sock) return;
        lastRx = Date.now();
        const msg = decodeMessage(event.data as ArrayBuffer);
        if (!msg) return;
        if (msg.type === "ping") {
          pongSeen = true;
          const rtt = notePong(msg.data);
          if (rtt !== null) noteRoundTrip(rtt);
          return;
        }

        switch (msg.type) {
          case "universe-sync":
          case "universe-update":
            onUniverseUpdateRef.current?.(msg.type, msg.data);
            break;
          case "world-sync":
          case "world-update":
            if (msg.worldId) {
              onWorldUpdateRef.current?.(msg.type, msg.worldId, msg.data);
            }
            break;
          case "world-closed":
            // The server shut an 18+ world on us: the switch went off on another screen, we never had it,
            // or the world holds 18+ content and the switch alone doesn't open it here (the adult gate)
            if (msg.worldId && useUniverseStore.getState().activeWorldId === msg.worldId) {
              void loadDoor().then((open) => {
                leaveToEveryone();
                if (open) void import("../systems/TeleportSystem").then((m) =>
                  m.showNotice({ kind: "error", title: "18+ world", detail: AGE_NOT_CONFIRMED_NOTICE, link: { href: "mailto:hello@aweborn.org", label: "Write to hello@aweborn.org" } }),
                );
              });
            }
            break;
          case "presence":
          case "presence-batch":
            onPresenceRef.current?.(msg.data);
            break;
          case "chat":
            onChatRef.current?.(msg.worldId, msg.data);
            break;
          case "sim-correct":
            simLink.onCorrection(msg.data);
            break;
          case "steer":
            useSteerStore.getState().setFollower(msg.data[0] === 0);
            break;
          case "mesh-signal":
            void onMeshSignal(msg.data);
            break;
          case "match":
            onMatchMessage(msg.worldId, msg.data);
            break;
        }
      });
    };

    /** Drop the current socket (possibly a zombie) and open a fresh one now. */
    const recycle = (why: string) => {
      if (cancelled) return;
      const old = ws;
      ws = null;
      wsRef.current = null;
      simLink.detach();
      setPresenceSocketUp(false);
      setMeshSignalSender(null);
      if (old) {
        old.close();
        setConnected(false);
      }
      console.log(`[sync] ${why}: opening a fresh connection`);
      retries = 0;
      connect();
    };

    const onResume = (why: string, force: boolean) => {
      if (cancelled || document.visibilityState === "hidden") return;
      const awayMs = hiddenAt ? Date.now() - hiddenAt : 0;
      hiddenAt = 0;
      if (!ws || ws.readyState === WebSocket.CLOSING || ws.readyState === WebSocket.CLOSED) {
        recycle(why);
      } else if (ws.readyState === WebSocket.OPEN && (force || awayMs > RESUME_RECYCLE_MS)) {
        recycle(why);
      }
      // CONNECTING: let it finish.
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        clearRetry(); // no reconnect storms while suspended
      } else {
        onResume("back in view", false);
      }
    };
    const onOnline = () => onResume("back online", true); // new network: the old socket is dead
    // navigator.onLine === false is reliable: drop the socket now (M7a). Otherwise edits keep going into a socket
    // that died with the network and are lost; with it closed they land in the offline queue (IndexedDB) instead.
    const onOffline = () => {
      if (cancelled) return;
      clearRetry();
      const old = ws;
      ws = null;
      wsRef.current = null;
      simLink.detach();
      setPresenceSocketUp(false);
      setMeshSignalSender(null);
      if (old) {
        old.close();
        setConnected(false);
        console.log("[sync] the browser went offline: playing solo until it's back");
      }
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) onResume("restored from bfcache", true);
    };

    const heartbeat = () => {
      if (cancelled || document.visibilityState === "hidden") return;
      const sock = ws;
      if (!sock || sock.readyState !== WebSocket.OPEN) return;
      if (pongSeen && Date.now() - lastRx > SILENT_MAX_MS) {
        recycle("no reply from the server");
        return;
      }
      notePingSent();
        sock.send(encodeMessage("ping", new Uint8Array(0)) as unknown as ArrayBuffer);
    };

    void playerReady.then(() => {
      if (cancelled) return;
      connect();
      pingTimer = setInterval(heartbeat, PING_EVERY_MS);
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("online", onOnline);
      window.addEventListener("offline", onOffline);
      window.addEventListener("pageshow", onPageShow);
    });

    return () => {
      cancelled = true;
      clearRetry();
      if (pingTimer) clearInterval(pingTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("pageshow", onPageShow);
      const old = ws;
      ws = null;
      old?.close();
      wsRef.current = null;
      simLink.detach();
      setConnected(false);
    };
    // Re-connect when sector keys change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectorKeys.join(",")]);

  return { connected, send, updateSectors, joinWorld, leaveWorld };
}

/**
 * A world's card painting from the image model (2026-12-23; a trial Alex asked
 * for: "Try the model based approach, I want to see the results. Keep the
 * procedural as a fallback").
 *
 * A world's makers ask for it from the World Index. The server writes the
 * brief itself, from what the world holds (shared/card-painting.ts), so nobody
 * types a prompt: the painting is of the world, in the Origin card's manner.
 * It is an ordinary picture job: the same mana (the asker's, the price of a
 * picture), the same words check before the model sees the brief, the same
 * output check before the file is used. When it is done the file's name goes
 * on the world's universe entry (`WorldEntry.cardArt`) and every copy of the
 * card shows it. The built-in painting (src/lib/cardPainting.ts) is the art
 * until then, and again if the makers clear it or the file can't load.
 *
 *   POST /api/player/worlds/card-painting       { worldId } → { jobId, estimate, remainingToday }
 *        then poll GET /api/player/create/:jobId like any creation
 *   POST /api/player/worlds/card-painting/clear { worldId } → { ok }
 *
 *   POST /api/admin/cards/world-art             { worldId, asset | null }   (admin token; index.ts)
 *        sets or takes off a painting by hand: moderation, or a painting chosen for a print run
 *
 * `CARD_PAINTINGS=off` closes asking (existing paintings stay).
 */
import { randomUUID } from "node:crypto";
import type * as Y from "yjs";
import type { RoomManager } from "./rooms.js";
import { startJob, onCreationDone, creationOf } from "./creations.js";
import { checkCreation, chargeCheck } from "./safety.js";
import { makeEstimate } from "../../../shared/make-costs.js";
import { cardPaintingBrief, CARD_PAINTING_REF, type CardPaintingFacts } from "../../../shared/card-painting.js";
import { parseWorldLook } from "../../../shared/world-look.js";
import { lookOfDoc } from "./universe.js";
import { ORIGIN_WORLD_ID, isWorldId } from "../../../shared/crdt-schema.js";

type Json = (status: number, body: unknown) => void;

const OPEN = process.env.CARD_PAINTINGS !== "off";
/** How many placed things the brief may draw on (it keeps what fits). */
const MAX_THINGS = 40;

const parse = (raw: unknown): unknown => {
  if (typeof raw !== "string") return null;
  try { return JSON.parse(raw); } catch { return null; }
};

/** What the brief is written from: the world's ground, sky and the words its things were made from. */
export function paintingFactsOf(doc: Y.Doc, name: string): CardPaintingFacts {
  const look = parseWorldLook(lookOfDoc(doc));
  const voxel = parse(doc.getMap("terrain").get("voxel")) as { blocks?: { name?: unknown }[] } | null;
  const ground = Array.isArray(voxel?.blocks) ? voxel.blocks.map((b) => (typeof b?.name === "string" ? b.name : "")).filter(Boolean) : [];
  const things: string[] = [];
  for (const o of doc.getMap("objects").values()) {
    if (things.length >= MAX_THINGS) break;
    const m = o as Y.Map<unknown>;
    const type = m.get("type");
    // What a thing looks like: models and pictures. Sounds and signs aren't seen in a painting
    if (type !== "model" && type !== "picture") continue;
    const prompt = m.get("prompt");
    if (typeof prompt === "string" && prompt.trim()) things.push(prompt);
  }
  return { name, sky: look?.sky, ground, features: look?.features, things };
}

function worldFor(rooms: RoomManager, playerId: string, accountId: string | null | undefined, body: unknown, json: Json): string | null {
  const raw = (body as { worldId?: unknown } | null)?.worldId;
  const worldId = typeof raw === "string" ? raw.toLowerCase() : "";
  if (!isWorldId(worldId) || worldId === ORIGIN_WORLD_ID || !rooms.lookupWorld(worldId)) { json(404, { error: "no_world" }); return null; }
  if (!rooms.isWorldOwner(worldId, playerId, accountId)) { json(403, { error: "not_yours", message: "Only a world's makers can paint its card." }); return null; }
  // No cards from 18+ worlds (Phase 07 decision 9), so no card paintings either
  if (rooms.isAdultWorld(worldId)) { json(403, { error: "adult_world", message: "18+ worlds don't have cards." }); return null; }
  return worldId;
}

export async function paintWorldCard(rooms: RoomManager, playerId: string, accountId: string | null | undefined, body: unknown, json: Json): Promise<void> {
  if (!OPEN) return json(503, { error: "closed", message: "Card paintings are resting right now." });
  const worldId = worldFor(rooms, playerId, accountId, body, json);
  if (!worldId) return;
  const name = rooms.lookupWorld(worldId)?.name ?? "";
  const facts = rooms.withWorldDoc(worldId, (doc) => paintingFactsOf(doc, name)) ?? { name };
  const brief = cardPaintingBrief(facts);

  const estimate = makeEstimate("image");
  const ref = `${CARD_PAINTING_REF}:${worldId}:${randomUUID()}`;
  const decision = rooms.admission.requestDraw({ playerId, ref, estimate, progress: rooms.progress.playerProgress(playerId) });
  if (!decision.ok) return json(402, { error: decision.reason, message: decision.message, remainingToday: decision.remainingToday });

  // The brief is made of players' words (the world's name, what its things were made from): check it like any prompt
  const safe = await checkCreation(playerId, "make:image", [brief], ref);
  chargeCheck(rooms.mana, playerId, ref, safe.costUsd);
  if (!safe.ok) {
    rooms.mana.release(ref);
    return json(422, { error: "unsafe", category: safe.category, message: "This world's card can't be painted from what's in it." });
  }
  try {
    const jobId = await startJob(ref, playerId, brief, "image");
    return json(200, { jobId, estimate, remainingToday: decision.remainingToday });
  } catch (err) {
    rooms.mana.release(ref);
    console.error("[card-art] genai unavailable:", (err as Error).message);
    return json(503, { error: "genai_unavailable", message: "Painting is resting right now. Try again soon." });
  }
}

export function clearWorldCard(rooms: RoomManager, playerId: string, accountId: string | null | undefined, body: unknown, json: Json): void {
  const worldId = worldFor(rooms, playerId, accountId, body, json);
  if (!worldId) return;
  rooms.setWorldCardArt(worldId, null);
  json(200, { ok: true });
}

/** A finished card painting becomes the world's card art. Registered once. */
let hooked = false;
export function hookCardPaintings(rooms: RoomManager): void {
  if (hooked) return;
  hooked = true;
  onCreationDone((jobId, outcome) => {
    if (!outcome.ok) return;
    const [kind, worldId] = (creationOf(jobId)?.ref ?? "").split(":");
    if (kind !== CARD_PAINTING_REF || !worldId) return;
    if (rooms.setWorldCardArt(worldId, outcome.asset)) console.log(`[card-art] world ${worldId} has a new card painting ${outcome.asset}`);
  });
}

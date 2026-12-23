import { test } from "node:test";
import assert from "node:assert/strict";
import { indexThroughDoor } from "./index-door.ts";
import { ADULT_WORLD_NAME, type WorldIndexEntry } from "./crdt-schema.ts";

const entry = (worldId: string, name: string, tier?: "adult"): WorldIndexEntry => ({
  worldId, state: "visited", method: "flight", discoveredAt: 1, visitCount: 1,
  world: { name, color: "#336699", creator: "p", position: { x: 0, y: 0, z: 0 }, sector: "0:0:0", ...(tier ? { tier } : {}) },
} as WorldIndexEntry);

const entries = new Map([
  ["a", entry("a", "Lost")],
  ["b", entry("b", ADULT_WORLD_NAME, "adult")],
  ["c", entry("c", ADULT_WORLD_NAME)], // saved before the tier was kept
  ["d", entry("d", "Plain here, 18+ in the universe")],
]);
const tierOf = (id: string) => (id === "d" ? "adult" : undefined);

test("with Show 18+ off, 18+ worlds are not in the index at all", () => {
  const seen = indexThroughDoor(entries, false, {}, tierOf);
  assert.deepEqual([...seen.keys()], ["a"]);
  assert.equal(entries.size, 4, "the entries themselves are kept");
});

test("with Show 18+ on, they are there under their real names", () => {
  const seen = indexThroughDoor(entries, true, { b: "The Velvet Room", c: "Casino Royale" }, tierOf);
  assert.deepEqual([...seen.values()].map((e) => e.world?.name), ["Lost", "The Velvet Room", "Casino Royale", "Plain here, 18+ in the universe"]);
  assert.equal(entries.get("b")?.world?.name, ADULT_WORLD_NAME, "the stored entry is untouched");
});

test("an index with no 18+ worlds comes back as it is", () => {
  const plain = new Map([["a", entry("a", "Lost")]]);
  assert.equal(indexThroughDoor(plain, false, {}), plain);
});

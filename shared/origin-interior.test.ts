import { test } from "node:test";
import assert from "node:assert/strict";
import { ORIGIN_FIXTURES, WELL_RADIUS, WELLKEEPER_LINES, originFixtureAt, parseLastCard, wellFill, wellWords } from "./origin-interior.js";
import { poolBand } from "./mana-level.js";
import { ORIGIN_WORLD_ID, isWorldId } from "./crdt-schema.js";
import { spawnInterior } from "./sim/interior.js";
import { isClosedWorld } from "./world-policy.js";

const A_WORLD = "3f2b8c1e-7a4d-4e9b-9c2a-1d5e6f7a8b9c";

test("an arrival stands in front of the well, facing it, and is asked for nothing", () => {
  const s = spawnInterior();
  const well = ORIGIN_FIXTURES.well;
  // Facing -z from the spawn means facing the well
  assert.ok((well.x - s.x) * s.fx + (well.z - s.z) * s.fz > 0);
  // The scatter around the spawn is ±2.25 m across and ±1.5 m deep (InteriorController.reset)
  for (const dx of [-2.25, 0, 2.25]) {
    for (const dz of [-1.5, 0, 1.5]) {
      assert.equal(originFixtureAt(s.x + dx, s.z + dz), null, `arrival at ${dx}, ${dz} is in reach of something`);
      assert.ok(Math.hypot(s.x + dx - well.x, s.z + dz - well.z) > WELL_RADIUS + 1);
    }
  }
});

test("a portrait phone shows the well, the Wellkeeper and the card portal on arrival", () => {
  // The camera sits 4.5 m behind the player and looks where they face. 390 × 844 at a 60°
  // vertical field of view sees about 15° to each side.
  const s = spawnInterior();
  const cam = { x: s.x - s.fx * 4.5, z: s.z - s.fz * 4.5 };
  const half = Math.atan(Math.tan(Math.PI / 6) * (390 / 844));
  for (const id of ["well", "wellkeeper", "cardPortal"] as const) {
    const f = ORIGIN_FIXTURES[id];
    const ahead = (f.x - cam.x) * s.fx + (f.z - cam.z) * s.fz;
    const side = Math.abs((f.x - cam.x) * -s.fz + (f.z - cam.z) * s.fx);
    // Three quarters of the way to the edge at most: the place has width, and so has its name
    assert.ok(ahead > 0 && Math.atan2(side, ahead) < half * 0.75, `${id} is at the edge of, or outside, a portrait phone's view on arrival`);
  }
});

test("each place is used from beside it, and only one at a time", () => {
  const { wellkeeper, cardPortal, door, well } = ORIGIN_FIXTURES;
  assert.equal(originFixtureAt(wellkeeper.x - 1, wellkeeper.z)?.id, "wellkeeper");
  assert.equal(originFixtureAt(cardPortal.x - 1, cardPortal.z)?.id, "cardPortal");
  assert.equal(originFixtureAt(door.x, door.z - 1)?.id, "door");
  // The well has nothing to use, even standing against it
  assert.equal(originFixtureAt(well.x, well.z - WELL_RADIUS - 0.4), null);
  // No two reaches overlap, so the button never changes meaning mid-step
  const used = Object.values(ORIGIN_FIXTURES).filter((f) => f.reach > 0);
  for (const a of used) {
    for (const b of used) {
      if (a === b) continue;
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > a.reach + b.reach, `${a.id} and ${b.id} overlap`);
    }
  }
  // The Wellkeeper stands outside the well's stone
  assert.ok(Math.hypot(wellkeeper.x - well.x, wellkeeper.z - well.z) > WELL_RADIUS + 0.5);
});

test("the well's level is the pool's level, and unknown is not empty", () => {
  assert.equal(wellFill({ level: 0.4 }), 0.4);
  assert.equal(wellFill({ level: 7 }), 1);
  assert.equal(wellFill({ level: -1 }), 0);
  assert.equal(wellFill({}), null);
  assert.equal(wellFill(null), null);
  assert.equal(wellFill({ level: Number.NaN }), null);
});

test("the well's words change where the sky's bands change", () => {
  assert.equal(wellWords(null), "");
  const seen = new Map<string, string>();
  for (let i = 0; i <= 100; i++) {
    const level = i / 100;
    const words = wellWords(level);
    const band = poolBand(level);
    assert.ok(words.length > 0);
    assert.equal(seen.get(band) ?? words, words, `two wordings inside the ${band} band`);
    seen.set(band, words);
  }
  assert.equal(new Set(seen.values()).size, 4);
});

test("the Wellkeeper's lines promise nothing a gift does not do", () => {
  const all = WELLKEEPER_LINES.join(" ").toLowerCase();
  assert.ok(all.includes("buys nothing"));
  for (const word of ["reward", "unlock", "bonus", "you get", "you will receive"]) {
    assert.ok(!all.includes(word), `"${word}" in the Wellkeeper's lines`);
  }
});

test("the last card is a real world that is not Origin", () => {
  const ok = { id: A_WORLD, name: "Lost", color: "#aabbcc", at: 1 };
  const parse = (v: unknown) => parseLastCard(v, isWorldId, ORIGIN_WORLD_ID);
  assert.deepEqual(parse(ok), ok);
  assert.equal(parse({ ...ok, id: ORIGIN_WORLD_ID }), null);
  assert.equal(parse({ ...ok, id: "nope" }), null);
  assert.equal(parse({ ...ok, name: "" }), null);
  assert.equal(parse({ ...ok, color: "red" }), null);
  assert.equal(parse({ ...ok, at: "now" }), null);
  assert.equal(parse(null), null);
  assert.equal(parse("x"), null);
});

test("Origin is the closed world", () => {
  assert.equal(isClosedWorld(ORIGIN_WORLD_ID), true);
  assert.equal(isClosedWorld(A_WORLD), false);
  assert.equal(isClosedWorld(null), false);
});

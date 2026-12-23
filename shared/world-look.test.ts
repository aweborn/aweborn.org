import { test } from "node:test";
import assert from "node:assert/strict";
import { parseWorldLook, worldLookOf, LOOK_MAX_THINGS } from "./world-look.ts";

const voxel = JSON.stringify({
  kind: "voxel", size: [64, 32, 64], seed: 7,
  blocks: [{ id: "grass", name: "Grass", color: "#6F9F5A" }, { id: "sand", name: "Sand", color: "#c9b98a" }, { id: "bad", name: "x", color: "red" }],
  features: [{ type: "pond", at: [0, 0, 0], radius: 4, block: "sand" }, { type: "hill", at: [1, 0, 1], radius: 9, block: "grass" }, { type: "pond", at: [9, 0, 9], radius: 2, block: "sand" }, { type: "volcano" }],
});
const sky = JSON.stringify({ zenith: "#4a6fb0", horizon: "#d5deef", fog: 200, sun: { color: "#fff1d6", intensity: 1.3, dir: [0, 1, 0] }, ambient: { color: "#a9b6d9", intensity: 0.6 } });

test("a shaped world's look: sky, sun, ground colours, features once each, things counted to the cap", () => {
  const raw = worldLookOf(voxel, sky, 40);
  assert.ok(raw && raw.length < 400);
  assert.deepEqual(parseWorldLook(raw), {
    sky: ["#4a6fb0", "#d5deef"], sun: "#fff1d6", ground: ["#6f9f5a", "#c9b98a"], features: ["hill", "pond"], things: LOOK_MAX_THINGS,
  });
  assert.equal(worldLookOf(voxel, sky, 41), raw, "more things past the cap change nothing, so the universe entry stays put");
});

test("an unshaped world has no look; a few placed things alone are one", () => {
  assert.equal(worldLookOf(undefined, undefined, 0), null);
  assert.equal(worldLookOf("not json", "{", 0), null);
  assert.deepEqual(parseWorldLook(worldLookOf(undefined, undefined, 2)), { things: 2 });
});

test("parseWorldLook keeps only well-formed parts", () => {
  assert.equal(parseWorldLook(undefined), null);
  assert.equal(parseWorldLook("{}"), null);
  assert.equal(parseWorldLook("x".repeat(500)), null);
  assert.deepEqual(
    parseWorldLook(JSON.stringify({ sky: ["#000000", "url(x)"], sun: "#FFF", ground: ["#112233", 5, "#44556"], features: ["lava", "cliff"], things: -3, extra: "<script>" })),
    { ground: ["#112233"], features: ["cliff"] },
  );
});

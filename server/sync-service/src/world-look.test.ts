import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { copyWorldLook, lookOfDoc } from "./universe.js";
import { parseWorldLook } from "../../../shared/world-look.js";

test("a world's look mirrors into its universe entry and clears when the world is emptied", () => {
  const u = new Y.Doc(), w = new Y.Doc();
  const entry = u.getMap("worlds").set("w1", new Y.Map()) as Y.Map<unknown>;
  assert.equal(lookOfDoc(w), null, "nobody has shaped it");
  assert.equal(copyWorldLook(entry, lookOfDoc(w)), false);

  w.getMap("terrain").set("sky", JSON.stringify({ zenith: "#101030", horizon: "#e08040", sun: { color: "#ffd28a" } }));
  w.getMap("terrain").set("voxel", JSON.stringify({ blocks: [{ color: "#3a2a2a" }], features: [{ type: "cliff" }] }));
  w.getMap("objects").set("o1", new Y.Map());
  assert.equal(copyWorldLook(entry, lookOfDoc(w)), true);
  assert.deepEqual(parseWorldLook(entry.get("look")), {
    sky: ["#101030", "#e08040"], sun: "#ffd28a", ground: ["#3a2a2a"], features: ["cliff"], things: 1,
  });
  assert.equal(copyWorldLook(entry, lookOfDoc(w)), false, "unchanged: no universe update");

  w.getMap("terrain").delete("sky");
  w.getMap("terrain").delete("voxel");
  w.getMap("objects").delete("o1");
  assert.equal(copyWorldLook(entry, lookOfDoc(w)), true);
  assert.equal(entry.has("look"), false);
});

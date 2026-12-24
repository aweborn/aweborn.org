import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import { paintingFactsOf } from "./card-art.js";
import { cardPaintingBrief } from "../../../shared/card-painting.js";

test("a card painting's brief is written from what the world holds: ground, sky, and the words its models and pictures were made from", () => {
  const doc = new Y.Doc();
  doc.getMap("terrain").set("voxel", JSON.stringify({ blocks: [{ id: "ash", name: "Ash", color: "#3a2a2a" }, { id: "rust", name: "Rust", color: "#8a4a2a" }], features: [{ type: "cliff" }] }));
  doc.getMap("terrain").set("sky", JSON.stringify({ zenith: "#2b1a3d", horizon: "#e88a4a", sun: { color: "#ffd28a" } }));
  const add = (id: string, fields: Record<string, unknown>) => {
    const m = new Y.Map<unknown>();
    for (const [k, v] of Object.entries(fields)) m.set(k, v);
    doc.getMap("objects").set(id, m);
  };
  add("a", { type: "model", prompt: "a goat colossus of black basalt" });
  add("b", { type: "picture", prompt: "a mural of the first sunrise" });
  add("c", { type: "sound", prompt: "wind over stone" });
  add("d", { type: "sign", text: "Keep out", prompt: "" });
  add("e", { type: "block" });

  const facts = paintingFactsOf(doc, "Ember Reach");
  assert.deepEqual(facts, {
    name: "Ember Reach", sky: ["#2b1a3d", "#e88a4a"], ground: ["Ash", "Rust"], features: ["cliff"],
    things: ["a goat colossus of black basalt", "a mural of the first sunrise"],
  });
  const brief = cardPaintingBrief(facts);
  assert.match(brief, /world called "Ember Reach"\. The land: ground of ash, rust, cliffs\. The sky goes from dark violet overhead to orange at the horizon\. Standing in it: a goat colossus of black basalt; a mural of the first sunrise\./);
});

test("an untouched world still gets a brief", () => {
  const facts = paintingFactsOf(new Y.Doc(), "Quiet");
  assert.deepEqual(facts, { name: "Quiet", sky: undefined, ground: [], features: undefined, things: [] });
  assert.match(cardPaintingBrief(facts), /Nothing has been built yet/);
});

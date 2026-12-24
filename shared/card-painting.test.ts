import { test } from "node:test";
import assert from "node:assert/strict";
import { cardPaintingBrief, colourWord, cardArtField, CARD_PAINTING_MAX, CARD_PAINTING_STYLE } from "./card-painting.ts";

test("colour words a model can read", () => {
  assert.equal(colourWord("#2b1a3d"), "dark violet");
  assert.equal(colourWord("#e88a4a"), "orange");
  assert.equal(colourWord("#d5deef"), "pale blue");
  assert.equal(colourWord("#0a0a0a"), "black");
  assert.equal(colourWord("nope"), "");
});

test("the brief names the world, its land, sky and things, and always ends with the whole style", () => {
  const brief = cardPaintingBrief({
    name: "Ember Reach", sky: ["#2b1a3d", "#e88a4a"], ground: ["Ash", "Rust"], features: ["cliff", "pond", "lava"],
    things: ["a goat colossus of black basalt", "A goat colossus of black basalt", "a lighthouse\nwith a \"red\" lamp"],
  });
  assert.equal(brief, `A painting of the inside of a world called "Ember Reach". The land: ground of ash, rust, cliffs, a pond. The sky goes from dark violet overhead to orange at the horizon. Standing in it: a goat colossus of black basalt; a lighthouse with a red lamp. ${CARD_PAINTING_STYLE}`);
});

test("a long list of things gives way; the style never does", () => {
  const brief = cardPaintingBrief({ name: "Crowded", things: Array.from({ length: 40 }, (_, i) => `a tall carved stone statue number ${i} with a lantern`) });
  assert.ok(brief.length <= CARD_PAINTING_MAX);
  assert.ok(brief.endsWith(CARD_PAINTING_STYLE));
  assert.ok(brief.includes("statue number 0"));
});

test("an empty world still has a brief", () => {
  assert.ok(cardPaintingBrief({ name: "" }).startsWith('A painting of the inside of a world called "Unnamed". Nothing has been built yet'));
});

test("only our own image files are card art", () => {
  const file = `${"a".repeat(64)}.webp`;
  assert.deepEqual(cardArtField(file), { cardArt: file });
  for (const bad of ["x.webp", `${"a".repeat(64)}.png`, `https://evil/${"a".repeat(64)}.webp`, 7, undefined]) assert.deepEqual(cardArtField(bad), {});
});

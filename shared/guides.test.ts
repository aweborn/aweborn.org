import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GUIDES, GUIDE_DONE, GUIDE_LEAVE_WORLD, GUIDE_NO_WORLD, GUIDE_TOOLS, GUIDE_WORDS, GUIDED,
  guideCount, guideInHand, guideNumber, guideOffered, guideStep, guideTabLine, guideWords, guidesFinished, type GuideState,
} from "./guides.ts";
import { TAUGHT_TOOLS, TOOL_STEP } from "./progress.ts";
import { teacherOf } from "./teachers.ts";

/** A saved player who has just been shown a tool, standing by its teacher. */
const start: GuideState = { saved: true, where: "origin", hasWorld: false, sheet: null, learned: {}, planned: false, making: false, gameSaved: false };
const at = (patch: Partial<GuideState>): GuideState => ({ ...start, ...patch });

test("every tool a teacher shows has a guide, and every step has its words", () => {
  assert.deepEqual([...GUIDE_TOOLS].sort(), [...TAUGHT_TOOLS].sort());
  assert.deepEqual([...GUIDED].sort(), [...GUIDE_TOOLS].sort());
  const said: string[] = [];
  for (const tool of GUIDE_TOOLS) {
    assert.ok(teacherOf(tool), `${tool} has a teacher to follow on from`);
    for (const step of GUIDES[tool]) {
      const w = GUIDE_WORDS[tool][step];
      assert.ok(w && w.title && w.touch && w.keys, `${tool}.${step} has a title and a line for a thumb and for keys`);
      // A line for a thumb names no key, and a card's title fits one line on a small phone
      assert.ok(!/\{/.test(w.touch), `${tool}.${step}: no key in the thumb's line`);
      assert.ok(w.title.length <= 28, `${tool}.${step}: "${w.title}" is short`);
      said.push(w.title, w.touch, w.keys);
    }
    assert.equal(Object.keys(GUIDE_WORDS[tool]).length, GUIDES[tool].length, `${tool} has no words for a step it does not have`);
    said.push(GUIDE_DONE[tool].title, GUIDE_DONE[tool].line);
  }
  said.push(GUIDE_NO_WORLD.title, GUIDE_NO_WORLD.touch, GUIDE_NO_WORLD.keys, GUIDE_LEAVE_WORLD.touch, GUIDE_LEAVE_WORLD.keys);
  // A guide is fixed text and asks for nothing: the Wellkeeper is the only one who speaks of giving
  assert.ok(!/give|gift|donat|\$|pay|buy/i.test(said.join(" ")), "no guide says anything of money");
});

test("the World teacher's guide: out, a spot, a name, then inside a world of the player's own", () => {
  assert.equal(guideStep("plant", at({ saved: false })), "save");
  assert.equal(guideStep("plant", start), "out");
  assert.equal(guideStep("plant", at({ where: "other" })), "out", "a world is planted out in space, so another world is left first");
  assert.equal(guideStep("plant", at({ where: "space" })), "spot");
  assert.equal(guideStep("plant", at({ where: "space", sheet: "plant" })), "name");
  assert.equal(guideStep("plant", at({ where: "space", sheet: "more" })), "spot");
  const planted = { learned: { world: true as const }, hasWorld: true };
  assert.equal(guideStep("plant", at({ ...planted, where: "space", sheet: "plant" })), "enter", "the sheet now offers the way in");
  assert.equal(guideStep("plant", at({ ...planted, where: "space" })), "enter");
  assert.equal(guideStep("plant", at({ ...planted, where: "origin" })), "enter");
  assert.equal(guideStep("plant", at({ ...planted, where: "own" })), null, "it ends with the player standing in their world");
  // Planted while unsaved cannot happen, but a planted world is never asked to be saved for
  assert.equal(guideStep("plant", at({ ...planted, saved: false, where: "space" })), "enter");
});

test("Plan, Create and Games happen in a world of the player's own, and end on the ladder's own step", () => {
  for (const tool of ["plan", "create", "game"] as const) {
    assert.equal(guideStep(tool, at({ saved: false, where: "own" })), "save", tool);
    assert.equal(guideStep(tool, start), "home", tool);
    assert.equal(guideStep(tool, at({ where: "space", hasWorld: true })), "home", tool);
    assert.equal(guideStep(tool, at({ where: "other", hasWorld: true, sheet: tool })), "home", `${tool}: someone else's world is not the place`);
    assert.equal(guideStep(tool, at({ where: "own" })), "open", tool);
    assert.equal(guideStep(tool, at({ where: "own", sheet: "library" })), "open", `${tool}: another sheet is not this one`);
  }
  const home = at({ where: "own", hasWorld: true });
  assert.equal(guideStep("plan", { ...home, sheet: "plan" }), "describe");
  assert.equal(guideStep("plan", { ...home, sheet: "plan", planned: true }), "build");
  assert.equal(guideStep("plan", { ...home, planned: true }), "open", "a plan made earlier still needs the sheet open to build from");
  assert.equal(guideStep("plan", { ...home, sheet: "plan", planned: true, learned: { terrain: true } }), null);

  assert.equal(guideStep("create", { ...home, sheet: "create" }), "describe");
  assert.equal(guideStep("create", { ...home, sheet: "create", making: true }), "wait");
  assert.equal(guideStep("create", { ...home, making: true }), "wait", "the wait is said with the sheet closed too");
  assert.equal(guideStep("create", { ...home, making: true, learned: { mesh: true } }), null);

  assert.equal(guideStep("game", { ...home, sheet: "game" }), "setup");
  assert.equal(guideStep("game", { ...home, sheet: "game", gameSaved: true }), null);
  assert.equal(guideStep("game", at({ where: "other", hasWorld: true, gameSaved: true })), "home", "somebody else's game is not theirs");
  // The ladder's step ends a guide wherever the player is
  for (const tool of ["plan", "create"] as const) assert.equal(guideStep(tool, at({ learned: { [TOOL_STEP[tool]!]: true } })), null, tool);
});

test("one guide in hand at a time, the world first", () => {
  assert.equal(guideInHand([], start), null);
  assert.deepEqual(guideInHand(["create", "plan"], start), { tool: "plan", step: "home" });
  assert.deepEqual(guideInHand(["create", "plant", "plan"], start), { tool: "plant", step: "out" }, "a world of their own comes before what is done in it");
  // Standing in the world just planted: the World guide is over and the next one begun takes its place
  const inside = at({ where: "own", hasWorld: true, learned: { world: true } });
  assert.deepEqual(guideInHand(["plant", "create"], inside), { tool: "create", step: "open" });
  assert.deepEqual(guidesFinished(["plant", "create"], inside), ["plant"]);
  assert.deepEqual(guidesFinished(["plant", "create"], start), []);
});

test("a guide is offered for a tool not yet used on this ladder; Games can always be walked through", () => {
  assert.equal(guideOffered("plant", {}), true);
  assert.equal(guideOffered("plant", { world: true }), false);
  assert.equal(guideOffered("plan", { terrain: true }), false);
  assert.equal(guideOffered("create", { mesh: true }), false);
  assert.equal(guideOffered("game", { world: true, terrain: true, mesh: true }), true);
  assert.equal(guideOffered("library", {}), false, "the Library is the required tutorial's own");
});

test("the words follow where the player is", () => {
  assert.equal(guideWords("plan", "home", { hasWorld: false, where: "origin" }), GUIDE_NO_WORLD);
  assert.equal(guideWords("plan", "home", { hasWorld: true, where: "space" }), GUIDE_WORDS.plan.home);
  assert.equal(guideWords("plant", "out", { hasWorld: false, where: "origin" }), GUIDE_WORDS.plant.out);
  assert.equal(guideWords("plant", "out", { hasWorld: false, where: "other" }), GUIDE_LEAVE_WORLD, "there is no door to walk to in an ordinary world");
  // In the Library, which Make opens first on a phone, the step is the tab above
  assert.equal(guideTabLine("plan"), "Tap Plan in the row above.");
  assert.equal(guideTabLine("game"), "Tap Game in the row above.");
});

test("the count on the card leaves saving out; the session's number counts every step", () => {
  assert.equal(guideCount("plant", "save"), null);
  assert.deepEqual(guideCount("plant", "out"), { n: 1, of: 4 });
  assert.deepEqual(guideCount("plant", "enter"), { n: 4, of: 4 });
  assert.deepEqual(guideCount("game", "setup"), { n: 3, of: 3 });
  for (const tool of GUIDE_TOOLS) {
    const numbers = [...GUIDES[tool].map((s) => guideNumber(tool, s)), guideNumber(tool, null)];
    assert.deepEqual(numbers, numbers.map((_, i) => i + 1), `${tool}: 1 for the first step, one more than the last when finished`);
  }
});

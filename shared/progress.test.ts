import { test } from "node:test";
import assert from "node:assert/strict";
import { chapterFor, emptyStats, explorerTargets, levelFor, masteredForLevel, xpForLevel, SKILLS, masteryUses, CHAPTERS, REQUIRED_CHAPTERS, REQUIRED_SKILLS, TOOLS, TOOL_CHAPTER, toolLock, progressView, CLIENT_SKILLS } from "./progress.ts";

test("level curve rises and the breadth gate holds levels back", () => {
  assert.equal(xpForLevel(1), 0);
  assert.ok(xpForLevel(3) > xpForLevel(2));
  assert.equal(levelFor(0, 0), 1);
  assert.equal(masteredForLevel(4), 1);
  assert.equal(levelFor(xpForLevel(4), 0), 3, "level 4 needs 1 mastered skill");
  assert.equal(levelFor(xpForLevel(4), 1), 4);
  assert.equal(levelFor(1e9, 0), 3, "without mastery you stop at 3");
});

test("chapters follow the ladder; the explorer bar shrinks with a sparse universe", () => {
  const s = emptyStats();
  assert.equal(chapterFor(s, 10), 1);
  s.skills.walk = 1;
  assert.equal(chapterFor(s, 10), 1, "a use that is not on the ladder ticks nothing");
  Object.assign(s.learned, { walk: true, sprint: true, jump: true });
  assert.equal(chapterFor(s, 10), 2);
  assert.equal(chapterFor(s, 10, 5), 5, "a floor skips ahead");
  assert.deepEqual(explorerTargets(2), { visits: 2, sightings: 2, distance: 5000, farthest: 1000 });
  for (const k of SKILLS) { s.skills[k] = masteryUses(k); s.learned[k] = true; }
  Object.assign(s, { visits: 2, sightings: 2, distance: 5000, farthest: 1000 });
  assert.equal(chapterFor(s, 2), 7);
  assert.equal(chapterFor(s, 10), 6);
});

test("the required set is what Alex listed: move, sprint, jump, place a block, leave, fly (Q3)", () => {
  assert.deepEqual([...REQUIRED_SKILLS], ["walk", "sprint", "jump", "place", "leave", "move"]);
  assert.equal(REQUIRED_CHAPTERS, 4);
  assert.deepEqual(CHAPTERS.map((c) => c.n), [1, 2, 3, 4, 5, 6, 7], "the leash (6) and Voyager (7, once Warp) keep their numbers");
  // Everything the required set asks for is something the app itself reports
  for (const s of REQUIRED_SKILLS) assert.ok(CLIENT_SKILLS.includes(s), s);
  const s = emptyStats();
  for (const k of REQUIRED_SKILLS) s.learned[k] = true;
  assert.equal(progressView(0, s, chapterFor(s, 10), 10).requiredDone, true);
});

test("locks: a new player starts with every tool locked, and each lock says what opens it", () => {
  for (const t of TOOLS) {
    const says = toolLock(t, 1);
    assert.ok(says && /unlocks when you finish/.test(says) && /Still to do: walk/.test(says), `${t}: ${says}`);
  }
  assert.equal(toolLock("library", 1, { walk: true }), "The Library unlocks when you finish First steps. Still to do: sprint, jump.");
  assert.equal(toolLock("library", 2), null, "the Library opens for the chapter that asks you to place something");
  assert.equal(toolLock("create", 2), "Create unlocks when you finish First flight. Still to do: place something, leave a world, fly.");
  for (const t of TOOLS) assert.equal(toolLock(t, REQUIRED_CHAPTERS + 1), null, `${t} is open once the required set is done`);
  for (const t of TOOLS) assert.ok(TOOL_CHAPTER[t] <= REQUIRED_CHAPTERS + 1, "no tool waits for more than the required set");
});

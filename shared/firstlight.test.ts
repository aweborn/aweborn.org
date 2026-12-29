import { test } from "node:test";
import assert from "node:assert/strict";
import { FIRSTLIGHT, LIGHT_REACH, TUTORIAL_STEPS, STEP_SKILL, STEP_WORDS, companyShown, controlsShown, inPrivateLane, landing, onPlot, plotFor, plotSpots, stepNumber, stepPlace, tutorialStep } from "./firstlight.ts";
import { ORIGIN_FIXTURES, WELLKEEPER_NAME } from "./origin-interior.ts";
import { REQUIRED_SKILLS } from "./progress.ts";

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const lane = { in: "origin", x: 0, z: 60 } as const;
const green = { in: "origin", x: 0, z: 27 } as const;

test("the steps are the ladder's required set, in its order, plus the walk through the gate", () => {
  assert.deepEqual(TUTORIAL_STEPS.map((s) => STEP_SKILL[s]).filter(Boolean), [...REQUIRED_SKILLS]);
  assert.equal(tutorialStep({}, lane), "walk");
  assert.equal(tutorialStep({ walk: true }, lane), "sprint");
  assert.equal(tutorialStep({ walk: true, sprint: true }, lane), "jump");
  const feet = { walk: true, sprint: true, jump: true } as const;
  assert.equal(tutorialStep(feet, lane), "village", "still in the lane: the gate is next");
  assert.equal(tutorialStep(feet, green), "place");
  assert.equal(tutorialStep(feet, { in: "space" }), "place", "outside Origin the block is still what is left");
  assert.equal(tutorialStep({ ...feet, place: true }, green), "leave");
  assert.equal(tutorialStep({ ...feet, place: true, leave: true }, { in: "space" }), "fly");
  assert.equal(tutorialStep({ ...feet, place: true, leave: true, move: true }, { in: "space" }), null);
  // Someone who flew before they ever walked starts at the first step all the same
  assert.equal(tutorialStep({ move: true, leave: true }, lane), "walk");
});

test("the way from the first step to the door never comes near the Wellkeeper or the well (Q8)", () => {
  const path = [FIRSTLIGHT.start, FIRSTLIGHT.walkLight, FIRSTLIGHT.sprintLight, FIRSTLIGHT.gate, FIRSTLIGHT.green, ...plotSpots(), FIRSTLIGHT.door];
  for (const p of path) {
    assert.ok(p.z >= ORIGIN_FIXTURES.door.z, `${JSON.stringify(p)} is on the far side of the door from the well`);
    assert.ok(dist(p, ORIGIN_FIXTURES.wellkeeper) > ORIGIN_FIXTURES.wellkeeper.reach * 3, `${JSON.stringify(p)} is well clear of ${WELLKEEPER_NAME}`);
  }
  for (const s of TUTORIAL_STEPS) assert.ok(!/give|gift|mana|well/i.test(Object.values(STEP_WORDS[s]).join(" ")), `${s} says nothing of giving`);
});

test("the first steps are straight ahead: no turning is needed before looking is taught", () => {
  const { at, face } = landing("walk")!;
  assert.deepEqual(at, FIRSTLIGHT.start);
  assert.equal(face.x, at.x, "facing straight down the lane");
  for (const p of [FIRSTLIGHT.walkLight, FIRSTLIGHT.sprintLight, FIRSTLIGHT.gate]) assert.equal(p.x, FIRSTLIGHT.start.x);
  assert.ok(FIRSTLIGHT.start.z > FIRSTLIGHT.walkLight.z && FIRSTLIGHT.walkLight.z > FIRSTLIGHT.sprintLight.z && FIRSTLIGHT.sprintLight.z > FIRSTLIGHT.gate.z);
  // The arrival scatter (2 m across) never starts someone already at the light
  assert.ok(dist(FIRSTLIGHT.start, FIRSTLIGHT.walkLight) > LIGHT_REACH + 2);
  assert.ok(dist(FIRSTLIGHT.walkLight, FIRSTLIGHT.sprintLight) >= 12, "the sprint is long enough to feel");
});

test("alone in the lane, together in the village, with no hard cut (Q4)", () => {
  assert.equal(inPrivateLane(FIRSTLIGHT.start.x, FIRSTLIGHT.start.z), true);
  assert.equal(inPrivateLane(FIRSTLIGHT.green.x, FIRSTLIGHT.green.z), false);
  assert.equal(inPrivateLane(ORIGIN_FIXTURES.well.x, ORIGIN_FIXTURES.well.z), false);
  const inLane = { x: 1, z: 60 }, onGreen = { x: 2, z: 27 }, nearGate = { x: 0, z: FIRSTLIGHT.gate.z + 3 };
  assert.equal(companyShown(inLane, onGreen), 0, "a learner in the lane sees nobody");
  assert.equal(companyShown(onGreen, inLane), 0, "and nobody sees a learner in the lane");
  assert.equal(companyShown(inLane, { x: -1, z: 58 }), 0, "two learners do not see each other");
  assert.equal(companyShown(onGreen, { x: 0, z: 22 }), 1);
  const fade = companyShown(nearGate, onGreen);
  assert.ok(fade > 0 && fade < 1, `the village fades in on the way to the gate (${fade})`);
  assert.ok(companyShown({ x: 0, z: FIRSTLIGHT.gate.z + 1 }, onGreen) > fade, "more the nearer the gate");
  for (const s of ["walk", "sprint", "jump", "village"] as const) assert.equal(inPrivateLane(landing(s)!.at.x, landing(s)!.at.z), true, `${s} lands alone`);
  assert.equal(inPrivateLane(landing("place")!.at.x, landing("place")!.at.z), false);
});

test("every player has one plot of their own; the plots don't overlap and keep the way to the door clear", () => {
  const spots = plotSpots();
  assert.equal(spots.length, FIRSTLIGHT.plots);
  for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) assert.ok(dist(spots[i], spots[j]) > FIRSTLIGHT.plotSize * 1.2, `${i} and ${j} overlap`);
  for (const p of spots) {
    assert.equal(inPrivateLane(p.x, p.z), false);
    assert.ok(Math.abs(p.x) > FIRSTLIGHT.plotSize / 2 + 0.5, "no plot lies on the middle line from the gate to the door");
    assert.ok(dist(p, FIRSTLIGHT.door) > ORIGIN_FIXTURES.door.reach + FIRSTLIGHT.plotSize, "nor at the door");
  }
  const mine = plotFor("player-a");
  assert.deepEqual(plotFor("player-a"), mine, "the same plot every time");
  assert.ok(spots.some((s) => s.x === mine.x && s.z === mine.z));
  const used = new Set(Array.from({ length: 400 }, (_, i) => JSON.stringify(plotFor(`p-${i}`))));
  assert.equal(used.size, FIRSTLIGHT.plots, "a crowd spreads over every plot");
  assert.equal(onPlot(mine, mine.x + 1, mine.z - 1), true);
  assert.equal(onPlot(mine, mine.x + 2, mine.z), false);
  assert.deepEqual(stepPlace("place", mine), mine);
  assert.deepEqual(stepPlace("leave", mine), FIRSTLIGHT.door);
});

test("one control at a time on a phone: each step adds one and takes none away (Q11)", () => {
  let before: readonly string[] = [];
  for (const s of TUTORIAL_STEPS) {
    const now = controlsShown(s);
    for (const c of before) assert.ok(now.includes(c as never), `${s} keeps ${c}`);
    assert.ok(now.length - before.length <= 1 || s === "leave", `${s} adds at most one control`);
    before = now;
  }
  assert.deepEqual(controlsShown("walk"), ["move"]);
  assert.ok(controlsShown("jump").includes("jump"));
  assert.ok(controlsShown("place").includes("make"));
  assert.ok(controlsShown(null).includes("rest"), "after the tutorial everything is there");
});

test("the session report's step number runs from the first step to done", () => {
  assert.deepEqual(TUTORIAL_STEPS.map(stepNumber), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(stepNumber(null), 8);
});

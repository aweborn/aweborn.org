import { test } from "node:test";
import assert from "node:assert/strict";
import { autoLockPick, newcomerCanGo, onScreen, pointerAngle, pointerBox, pointerSpot, POINTER_REACH } from "./targetPointer.ts";

// The reference screens in AGENTS.md
const SCREENS: [string, number, number, boolean][] = [
  ["phone", 390, 844, true],
  ["small phone", 360, 740, true],
  ["landscape phone", 844, 390, true],
  ["desktop", 1440, 900, false],
  ["Alex's desktop", 1728, 998, false],
];

test("a target is in plain view only in front of the camera and inside the margin", () => {
  assert.equal(onScreen(50, 50, true), true);
  assert.equal(onScreen(50, 50, false), false);
  assert.equal(onScreen(2, 50, true), false);
  assert.equal(onScreen(50, 99, true), false);
  assert.equal(onScreen(140, 50, true), false);
});

test("the arrow points to the side the target is on, behind the camera too", () => {
  const near = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 1e-9;
  assert.ok(near(pointerAngle(5, 0), 0), "right");
  assert.ok(near(pointerAngle(-5, 0), Math.PI), "left");
  assert.ok(near(pointerAngle(0, 5), -Math.PI / 2), "above is up the screen");
  assert.ok(near(pointerAngle(0, -5), Math.PI / 2), "below is down the screen");
  assert.ok(near(pointerAngle(0, 0), 0), "dead behind still says a side");
});

test("the arrow stays on the box's edge, inside the screen, at every reference size", () => {
  for (const [name, w, h, touch] of SCREENS) {
    const box = pointerBox(w, h, touch);
    assert.ok(box.right - box.left >= 200, `${name}: the box is wide enough (${box.right - box.left})`);
    assert.ok(box.bottom - box.top >= 60, `${name}: the box is tall enough (${box.bottom - box.top})`);
    for (let i = 0; i < 64; i++) {
      const p = pointerSpot((i / 64) * Math.PI * 2, box);
      const e = 1e-6;
      assert.ok(p.x >= box.left - e && p.x <= box.right + e && p.y >= box.top - e && p.y <= box.bottom + e, `${name}: inside`);
      const onEdge =
        Math.abs(p.x - box.left) < e || Math.abs(p.x - box.right) < e ||
        Math.abs(p.y - box.top) < e || Math.abs(p.y - box.bottom) < e;
      assert.ok(onEdge, `${name}: on the edge`);
    }
  }
});

test("the band starts below the controls guide by more than the turned arrow reaches", () => {
  // Where the guide ends at each layout (measured in the rig, 2026-12-23)
  for (const [name, w, h, touch, guideBottom] of [["phone", 390, 844, true, 276], ["small phone", 360, 740, true, 276], ["landscape phone", 844, 390, true, 172], ["desktop", 1440, 900, false, 213]] as [string, number, number, boolean, number][]) {
    const box = pointerBox(w, h, touch);
    assert.ok(box.top - POINTER_REACH > guideBottom, `${name}: the arrow's top at ${box.top - POINTER_REACH}, the guide ends at ${guideBottom}`);
  }
});

test("on a phone the box clears the bottom third, where the thumbs are", () => {
  const box = pointerBox(390, 844, true);
  assert.ok(box.bottom <= 844 * (2 / 3) + 40, `bottom edge at ${box.bottom}`);
  assert.ok(box.top >= 150, `top edge at ${box.top}`);
});

test("a window too small for the margins still gets a box the right way round", () => {
  for (const [w, h, touch] of [[240, 300, true], [500, 280, true], [320, 300, false]] as [number, number, boolean][]) {
    const box = pointerBox(w, h, touch);
    assert.ok(box.right - box.left >= 80 && box.bottom - box.top >= 60, `${w} × ${h}: ${JSON.stringify(box)}`);
  }
});

test("a newcomer's lock skips Origin when another world is in range", () => {
  const origin = { world: { id: "origin" } };
  const a = { world: { id: "a" } };
  const b = { world: { id: "b" } };
  assert.equal(autoLockPick([origin, a, b], "origin", true), a);
  assert.equal(autoLockPick([origin, a, b], "origin", false), origin);
  assert.equal(autoLockPick([a, origin], "origin", true), a);
  assert.equal(autoLockPick([origin], "origin", true), origin, "Origin alone is still a target");
  assert.equal(autoLockPick([], "origin", true), null);
});

test("a newcomer is not pointed at an 18+ world behind a closed door", () => {
  const origin = { world: { id: "origin" }, adult: false, far: 0 };
  const veiled = { world: { id: "veiled" }, adult: true, far: 29 };
  const open = { world: { id: "open" }, adult: false, far: 61 };
  const canGo = (door: boolean) => (c: typeof origin) => newcomerCanGo({ adult: c.adult, distanceFromOrigin: c.far }, door, 100);
  assert.equal(autoLockPick([origin, veiled, open], "origin", true, canGo(false)), open, "door shut: the nearer 18+ world is passed over");
  assert.equal(autoLockPick([origin, veiled, open], "origin", true, canGo(true)), veiled, "door open: it is a world like any other");
  assert.equal(autoLockPick([origin, veiled], "origin", true, canGo(false)), origin, "nothing they can enter: Origin, as before");
  assert.equal(autoLockPick([origin, veiled, open], "origin", false, canGo(false)), origin, "not a newcomer: nearest, as before");
});

test("a newcomer is not pointed at a world outside the beginner cradle", () => {
  const origin = { world: { id: "origin" }, far: 0 };
  const outside = { world: { id: "outside" }, far: 140 };
  const inside = { world: { id: "inside" }, far: 90 };
  const canGo = (cradle: number | null) => (c: typeof origin) => newcomerCanGo({ adult: false, distanceFromOrigin: c.far }, false, cradle);
  assert.equal(autoLockPick([origin, outside, inside], "origin", true, canGo(100)), inside, "the nearer world past the edge is passed over");
  assert.equal(autoLockPick([origin, outside], "origin", true, canGo(100)), origin, "nothing in reach: Origin, as before");
  assert.equal(autoLockPick([origin, outside, inside], "origin", true, canGo(null)), outside, "no cradle (no progress yet, or chapter 7): any world");
  assert.equal(newcomerCanGo({ adult: false, distanceFromOrigin: 100 }, false, 100), true, "on the edge counts as inside");
});

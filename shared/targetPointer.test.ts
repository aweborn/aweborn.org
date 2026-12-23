import { test } from "node:test";
import assert from "node:assert/strict";
import { autoLockPick, onScreen, pointerAngle, pointerBox, pointerSpot } from "./targetPointer.ts";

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

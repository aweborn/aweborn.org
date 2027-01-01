import { test } from "node:test";
import assert from "node:assert/strict";
import { FRESH_START, wentSomewhere } from "./startPlace.ts";

test("nothing saved: nowhere to return to", () => {
  assert.equal(wentSomewhere(null), false);
});

test("inside a world is a place they left off, wherever the star was parked", () => {
  assert.equal(wentSomewhere({ inWorld: true, at: { ...FRESH_START } }), true);
});

test("the point a new star is made at is not somewhere they went", () => {
  assert.equal(wentSomewhere({ inWorld: false, at: { ...FRESH_START } }), false);
  assert.equal(wentSomewhere({ inWorld: false, at: { x: 0.2, y: 2, z: 60.3 } }), false, "drift of a moment");
});

test("anywhere else in space is", () => {
  assert.equal(wentSomewhere({ inWorld: false, at: { x: 0, y: 2, z: 44 } }), true, "beside the portal, out of Origin's door");
  assert.equal(wentSomewhere({ inWorld: false, at: { x: 320, y: 20, z: -260 } }), true);
});

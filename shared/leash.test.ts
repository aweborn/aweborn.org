import { test } from "node:test";
import assert from "node:assert/strict";
import { leashAt, PLACED_LEASH_RADIUS } from "./leash.js";
import { initialFlightState, stepFlight, IN } from "./sim/flight.js";
import { decodeInputBundle, encodeInputBundle } from "./sim/wire.js";

const FAR = { x: 4000, y: 0, z: 0 };

test("with nowhere the game put them, the leash is Origin's", () => {
  assert.deepEqual(leashAt({ x: 0, y: 0, z: 50 }, 300, null, PLACED_LEASH_RADIUS), { radius: 300, center: null });
  assert.deepEqual(leashAt({ x: 0, y: 0, z: 900 }, 300, null, PLACED_LEASH_RADIUS), { radius: 300, center: null });
});

test("a card's world far out holds the player around that world, not around Origin", () => {
  const l = leashAt({ x: 4002, y: 0, z: 0 }, 300, FAR, PLACED_LEASH_RADIUS);
  assert.deepEqual(l, { radius: PLACED_LEASH_RADIUS, center: FAR });
  // Even past its edge: the pull is back to the world, not across the universe to Origin
  assert.equal(leashAt({ x: 4400, y: 0, z: 0 }, 300, FAR, PLACED_LEASH_RADIUS).center, FAR);
});

test("back at Origin the leash is Origin's again, with nothing to reset", () => {
  assert.equal(leashAt({ x: 0, y: 0, z: 14 }, 300, FAR, PLACED_LEASH_RADIUS).center, null);
  // …and a slip past Origin's edge is eased back to Origin, not pulled across the universe to the card's world
  assert.equal(leashAt({ x: 305, y: 0, z: 0 }, 300, FAR, PLACED_LEASH_RADIUS).center, null);
});

test("a card's world inside the Frontier changes nothing", () => {
  const near = { x: 100, y: 0, z: 0 };
  assert.equal(leashAt({ x: 101, y: 0, z: 0 }, 300, near, PLACED_LEASH_RADIUS).center, null);
  // an overshoot past Origin's edge is still Origin's to ease back
  assert.equal(leashAt({ x: 0, y: 0, z: 310 }, 300, near, PLACED_LEASH_RADIUS).center, null);
});

test("a place just beyond the edge keeps its own room, and Origin's leash takes over where they overlap", () => {
  const edge = { x: 350, y: 0, z: 0 };
  assert.equal(leashAt({ x: 350, y: 0, z: 0 }, 300, edge, PLACED_LEASH_RADIUS).center, edge);
  assert.equal(leashAt({ x: 290, y: 0, z: 0 }, 300, edge, PLACED_LEASH_RADIUS).center, null);
});

test("the flight step eases a player back to the leash's centre", () => {
  const world = { bodies: [], leashRadius: PLACED_LEASH_RADIUS, leashCenter: FAR };
  const s = { ...initialFlightState(FAR.x + 180, 0, 0), vx: 30 };
  const info = stepFlight(s, { bits: IN.neutral, yaw: 0, pitch: 0 }, world);
  assert.equal(info.leashed, true);
  assert.ok(s.vx <= 1e-12, `outward speed kept: ${s.vx}`);
  for (let i = 0; i < 600; i++) stepFlight(s, { bits: IN.neutral, yaw: 0, pitch: 0 }, world);
  assert.ok(Math.abs(Math.hypot(s.px - FAR.x, s.py, s.pz) - PLACED_LEASH_RADIUS) < 0.01, `at ${s.px}`);
  // Inside it nothing pulls
  const inside = initialFlightState(FAR.x + 20, 0, 0);
  assert.equal(stepFlight(inside, { bits: IN.neutral, yaw: 0, pitch: 0 }, world).leashed, false);
});

test("the leash's centre travels in the input bundle, and a bundle without one reads as before", () => {
  const state = initialFlightState(FAR.x, 0, 3);
  const frames = [{ bits: 1, yaw: 0, pitch: 0 }, { bits: 0, yaw: 3, pitch: -3 }];
  const withCenter = encodeInputBundle({ firstSeq: 9, epoch: 1, leashRadius: 150, leashCenter: FAR, state, frames });
  const plain = encodeInputBundle({ firstSeq: 9, epoch: 1, leashRadius: 150, state, frames });
  assert.equal(withCenter.length, plain.length + 24);
  const a = decodeInputBundle(withCenter);
  assert.deepEqual(a?.leashCenter, FAR);
  assert.equal(a?.leashRadius, 150);
  assert.deepEqual(a?.frames, frames);
  const b = decodeInputBundle(plain);
  assert.equal(b?.leashCenter, null);
  assert.deepEqual(b?.frames, frames);
  // No leash, no centre on the wire
  assert.equal(encodeInputBundle({ firstSeq: 9, epoch: 1, leashRadius: null, leashCenter: FAR, state, frames }).length, plain.length);
  // A tail of the wrong size, or one that is not a number, is refused
  assert.equal(decodeInputBundle(withCenter.slice(0, withCenter.length - 8)), null);
  const bad = withCenter.slice();
  new DataView(bad.buffer).setFloat64(bad.length - 8, NaN, true);
  assert.equal(decodeInputBundle(bad), null);
});

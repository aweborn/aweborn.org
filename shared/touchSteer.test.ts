import { test } from "node:test";
import assert from "node:assert/strict";
import { stickTurn, dragTurn, MATCH_HOLD_S, MATCH_FACTOR, spaceStickRate, SPACE_STICK_MAX } from "./touchSteer.ts";
import { FLIGHT_TURN_RATE as TURN_RATE } from "./sim/flight.ts";

// Kept in step with src/systems/TouchInputAdapter.ts (stick sizes, deadzone)
const DEADZONE = 0.1
const RADII = [56, 60, 68, 80]

test('stick and drag turn the star about the same amount for the same thumb travel', () => {
  for (const r of RADII) {
    for (const frac of [1 / 3, 0.5, 0.75, 1]) {
      const px = r * frac
      const ratio = stickTurn(px, r, MATCH_HOLD_S, DEADZONE, TURN_RATE) / dragTurn(px, r)
      assert.ok(ratio <= MATCH_FACTOR && ratio >= 1 / MATCH_FACTOR,
        `radius ${r}, ${Math.round(px)} px: stick/drag = ${ratio.toFixed(2)}`)
    }
  }
})

test('they meet near half deflection', () => {
  for (const r of RADII) {
    const px = r * 0.5
    const ratio = stickTurn(px, r, MATCH_HOLD_S, DEADZONE, TURN_RATE) / dragTurn(px, r)
    assert.ok(ratio > 0.7 && ratio < 1.3, `radius ${r}: ${ratio.toFixed(2)}`)
  }
})

test('the stick is still inside the deadzone, signed, and capped', () => {
  assert.equal(spaceStickRate(0.05, DEADZONE), 0)
  assert.equal(spaceStickRate(1, DEADZONE), SPACE_STICK_MAX)
  assert.equal(spaceStickRate(-2, DEADZONE), -SPACE_STICK_MAX)
})

test('a drag across a phone screen turns the star between a half and a full turn', () => {
  const a = dragTurn(375, 60)
  assert.ok(a > Math.PI * 0.9 && a < Math.PI * 2, a.toFixed(2))
})

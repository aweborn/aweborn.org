/**
 * Where adult content needs more than the 18+ switch.
 * Run: node --import tsx --test shared/age-check-places.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { adultAccess, needsAgeCheck, AGE_CHECK_US_STATES } from "./age-check-places.js";

test("a place we can't work out needs a check (fail closed)", () => {
  assert.equal(needsAgeCheck(undefined), true);
  assert.equal(needsAgeCheck({}), true);
  assert.equal(needsAgeCheck({ country: "US" }), true);
});

test("listed countries and states need a check; others don't", () => {
  assert.equal(needsAgeCheck({ country: "gb" }), true);
  assert.equal(needsAgeCheck({ country: "AU" }), true);
  assert.equal(needsAgeCheck({ country: "US", region: "tx" }), true);
  assert.equal(needsAgeCheck({ country: "US", region: "NY" }), true);
  assert.equal(needsAgeCheck({ country: "US", region: "DC" }), false);
  assert.equal(needsAgeCheck({ country: "US", region: "CA" }), false);
  assert.equal(needsAgeCheck({ country: "CA", region: "ON" }), false);
  assert.equal(AGE_CHECK_US_STATES.size, 28);
});

test("adult content needs the door first, then a known place that takes the switch alone, or a passed check", () => {
  assert.deepEqual(adultAccess({ doorOpen: false, place: { country: "US", region: "DC" } }), { ok: false, reason: "door_closed" });
  assert.deepEqual(adultAccess({ doorOpen: false, place: { country: "US", region: "DC" }, ageCheckPassed: true }), { ok: false, reason: "door_closed" });
  assert.deepEqual(adultAccess({ doorOpen: true, place: undefined }), { ok: false, reason: "place_unknown" });
  assert.deepEqual(adultAccess({ doorOpen: true, place: { country: "US", region: "TX" } }), { ok: false, reason: "age_check_needed" });
  assert.deepEqual(adultAccess({ doorOpen: true, place: { country: "US", region: "DC" } }), { ok: true });
  assert.deepEqual(adultAccess({ doorOpen: true, place: { country: "GB" }, ageCheckPassed: true }), { ok: true });
});

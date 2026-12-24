/** Run: npx tsx --test shared/cameraClip.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cameraClipFraction, CAMERA_CLIP_PAD, CAMERA_MIN_DISTANCE } from "./cameraClip.js";

const floor = { minX: -50, maxX: 50, minY: -1, maxY: 0, minZ: -50, maxZ: 50 };

test("nothing in the way: the camera stays where it wants to be", () => {
  assert.equal(cameraClipFraction(0, 1.5, 0, 0, 3, 6, [floor]), 1);
  assert.equal(cameraClipFraction(0, 1.5, 0, 0, 3, 6, []), 1);
});

test("looking up: a camera that would be under the floor stops just above it", () => {
  // Eye at 1.5 m, camera wanted 3 m below the floor's top and 6 m back
  const f = cameraClipFraction(0, 1.5, 0, 0, -3, 6, [floor]);
  const y = 1.5 + (-3 - 1.5) * f;
  assert.ok(y > 0, `camera y ${y} is above the floor`);
  const len = Math.hypot(4.5, 6);
  assert.ok(Math.abs(f * len - ((1.5 / 4.5) * len - CAMERA_CLIP_PAD)) < 1e-9);
});

test("a wall behind the player pulls the camera in front of it; the nearest thing wins", () => {
  const wall = { minX: -5, maxX: 5, minY: 0, maxY: 5, minZ: 3, maxZ: 4 };
  const post = { minX: -0.5, maxX: 0.5, minY: 0, maxY: 5, minZ: 2, maxZ: 2.2 };
  assert.ok(Math.abs(cameraClipFraction(0, 1.5, 0, 0, 1.5, 6, [wall]) * 6 - (3 - CAMERA_CLIP_PAD)) < 1e-9);
  assert.ok(Math.abs(cameraClipFraction(0, 1.5, 0, 0, 1.5, 6, [wall, post]) * 6 - (2 - CAMERA_CLIP_PAD)) < 1e-9);
  // Beside the line, or beyond the camera: no effect
  assert.equal(cameraClipFraction(0, 1.5, 0, 0, 1.5, 6, [{ ...post, minX: 2, maxX: 3 }]), 1);
  assert.equal(cameraClipFraction(0, 1.5, 0, 0, 1.5, 6, [{ ...wall, minZ: 7, maxZ: 8 }]), 1);
});

test("never closer than the minimum, and a box the eye is inside is ignored", () => {
  const close = { minX: -5, maxX: 5, minY: 0, maxY: 5, minZ: 0.2, maxZ: 1 };
  assert.ok(Math.abs(cameraClipFraction(0, 1.5, 0, 0, 1.5, 6, [close]) * 6 - CAMERA_MIN_DISTANCE) < 1e-9);
  const around = { minX: -1, maxX: 1, minY: 0, maxY: 3, minZ: -1, maxZ: 1 };
  assert.equal(cameraClipFraction(0, 1.5, 0, 0, 1.5, 6, [around]), 1);
});

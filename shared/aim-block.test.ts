import { test } from "node:test";
import assert from "node:assert/strict";
import { aimedCell, cellHoldsBody, AIM_REACH_M } from "./aim-block.js";

/** A world 40 cells wide: flat ground below y = 0, plus the blocks given by their centres. */
const world = (blocks: [number, number, number][] = []) => {
  const set = new Set(blocks.map((b) => b.join(",")));
  return (x: number, y: number, z: number) => y < 0 || set.has(`${x},${y},${z}`);
};
const SIZE = [40, 40] as const;
const eye = { x: 0.5, y: 1.6, z: 0.5 };

test("looking down at the ground ahead: the block goes on the ground where the line lands", () => {
  // 45° down, towards -z: from 1.6 m up it lands 1.6 m ahead
  const a = aimedCell(eye, { x: 0, y: -1, z: -1 }, SIZE, world());
  assert.deepEqual(a, { x: 0.5, y: 0.5, z: -1.5, hit: { x: 0.5, y: -0.5, z: -1.5 } });
});

test("looking at the side of a block three off the ground: the block goes against that side, not on the ground", () => {
  // A column of three blocks 3 m ahead, and a fourth on top; the player looks level at the third (y 2.5) from y 2.6
  const col: [number, number, number][] = [[0.5, 0.5, -3.5], [0.5, 1.5, -3.5], [0.5, 2.5, -3.5], [0.5, 3.5, -3.5]];
  const a = aimedCell({ x: 0.5, y: 2.6, z: 0.5 }, { x: 0, y: 0, z: -1 }, SIZE, world(col));
  assert.deepEqual(a, { x: 0.5, y: 2.5, z: -2.5, hit: { x: 0.5, y: 2.5, z: -3.5 } });
});

test("looking down onto the top of a stack: the block goes on top", () => {
  const a = aimedCell({ x: 0.5, y: 3.6, z: 0.5 }, { x: 0, y: -1, z: -1.2 }, SIZE, world([[0.5, 0.5, -1.5], [0.5, 1.5, -1.5]]));
  assert.deepEqual(a && { x: a.x, y: a.y, z: a.z }, { x: 0.5, y: 2.5, z: -1.5 });
  assert.deepEqual(a?.hit, { x: 0.5, y: 1.5, z: -1.5 });
});

test("looking up at the underside of an overhang: the block hangs under it", () => {
  const a = aimedCell(eye, { x: 0, y: 1, z: -0.5 }, SIZE, world([[0.5, 4.5, -0.5]]));
  assert.deepEqual(a && { x: a.x, y: a.y, z: a.z }, { x: 0.5, y: 3.5, z: -0.5 });
});

test("a bridge: looking at the side of a block in the air, the next block goes out from that side over nothing", () => {
  // A block at head height with nothing under it; the player looks at its +x side from 3 m off
  const a = aimedCell({ x: 3.5, y: 1.6, z: 0.5 }, { x: -1, y: 0, z: 0 }, SIZE, world([[0.5, 1.5, 0.5]]));
  assert.deepEqual(a && { x: a.x, y: a.y, z: a.z }, { x: 1.5, y: 1.5, z: 0.5 });
});

test("nothing within reach: no cell, so the old rule decides", () => {
  assert.equal(aimedCell(eye, { x: 0, y: 0, z: -1 }, SIZE, world()), null); // level: never meets the ground
  assert.equal(aimedCell(eye, { x: 0, y: -1, z: -6 }, SIZE, world()), null); // lands 9.6 m ahead
  assert.equal(aimedCell(eye, { x: 0, y: 0, z: -1 }, SIZE, world([[0.5, 1.5, -5.5]])), null); // a block whose face is 5.5 m off
  assert.ok(aimedCell(eye, { x: 0, y: 0, z: -1 }, SIZE, world([[0.5, 1.5, -4.5]]))); // and one whose face is 4.5 m off
  assert.equal(AIM_REACH_M, 4.5);
  // The camera's own line at its closest zoom, looking level (Scene.tsx: 3 m behind, 0.96 m above the eye at 1.5 m): flat ground is out of reach
  assert.equal(aimedCell({ x: 0.5, y: 1.5, z: 0.5 }, { x: 0, y: -0.96, z: -3 }, SIZE, world()), null);
});

test("an eye inside something filled, or no direction: no cell", () => {
  assert.equal(aimedCell({ x: 0.5, y: -0.5, z: 0.5 }, { x: 0, y: 0, z: -1 }, SIZE, world()), null);
  assert.equal(aimedCell(eye, { x: 0, y: 0, z: 0 }, SIZE, world()), null);
  assert.equal(aimedCell({ x: NaN, y: 1, z: 0 }, { x: 0, y: -1, z: 0 }, SIZE, world()), null);
});

test("a world an odd number of cells wide: cells are centred on whole numbers", () => {
  const filled = (x: number, y: number, z: number) => y < 0 || (x === 0 && y === 0.5 && z === -3);
  const a = aimedCell({ x: 0, y: 0.6, z: 0 }, { x: 0, y: 0, z: -1 }, [41, 41], filled);
  assert.deepEqual(a, { x: 0, y: 0.5, z: -2, hit: { x: 0, y: 0.5, z: -3 } });
});

test("a diagonal line never skips through a corner", () => {
  // Two blocks meeting corner to corner; a line through the corner must stop at one of them or pass cleanly, and always returns an empty cell
  const filled = world([[1.5, 1.5, -1.5], [2.5, 1.5, -2.5]]);
  for (let k = 0; k < 50; k++) {
    const a = aimedCell(eye, { x: 1 + k * 0.01, y: 0, z: -1 }, SIZE, filled);
    if (a) assert.equal(filled(a.x, a.y, a.z), false);
  }
});

test("the cell a body stands in is not a place for a block", () => {
  const feet = { x: 0.5, y: 0, z: 0.5 };
  assert.equal(cellHoldsBody({ x: 0.5, y: 0.5, z: 0.5 }, feet, 0.3, 1.7), true); // at the feet
  assert.equal(cellHoldsBody({ x: 0.5, y: 1.5, z: 0.5 }, feet, 0.3, 1.7), true); // at the head
  assert.equal(cellHoldsBody({ x: 0.5, y: 2.5, z: 0.5 }, feet, 0.3, 1.7), false); // above the head
  assert.equal(cellHoldsBody({ x: 0.5, y: -0.5, z: 0.5 }, feet, 0.3, 1.7), false); // the ground under the feet
  assert.equal(cellHoldsBody({ x: 1.5, y: 0.5, z: 0.5 }, feet, 0.3, 1.7), false); // the next cell (0.5 + 0.3 < 1)
  assert.equal(cellHoldsBody({ x: 1.5, y: 0.5, z: 0.5 }, { x: 0.9, y: 0, z: 0.5 }, 0.3, 1.7), true); // standing near its edge
});

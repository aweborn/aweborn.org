import { test } from "node:test";
import assert from "node:assert/strict";
import { STANDARD_BLOCKS, SHAPES, cleanColor, snapBlockToGrid, snapQuarterTurn, snapSpanToGrid, snapTurnStep, snapToCell, stackedY } from "./library.js";

test("standard blocks and shapes are well formed and unique", () => {
  assert.equal(new Set(STANDARD_BLOCKS.map((b) => b.id)).size, STANDARD_BLOCKS.length);
  for (const b of STANDARD_BLOCKS) assert.equal(cleanColor(b.color, "bad"), b.color);
  assert.equal(new Set(SHAPES.map((s) => s.id)).size, SHAPES.length);
  assert.ok(SHAPES.some((s) => s.id === "cube") && SHAPES.some((s) => s.id === "cone") && SHAPES.some((s) => s.id === "torus"));
});

test("cleanColor only lets real hex colors into the shared document", () => {
  assert.equal(cleanColor("#FFAA00"), "#ffaa00");
  assert.equal(cleanColor("#fa0"), "#fa0");
  assert.equal(cleanColor("red"), "#cccccc");
  assert.equal(cleanColor("url(javascript:1)", "#111111"), "#111111");
  assert.equal(cleanColor(42), "#cccccc");
});

test("snapToCell lands on terrain cell centers", () => {
  assert.equal(snapToCell(3.2, 320), 3.5);
  assert.equal(snapToCell(-3.2, 320), -3.5); // cell [-4, -3) has its center at -3.5
  assert.equal(snapToCell(3.2, 31), 3);
  assert.equal(snapToCell(snapToCell(7.9, 320), 320), 7.5); // idempotent
});

test("stackedY puts a new block on top of the ones already in the column", () => {
  const at = (y: number, x = 2.5, z = 2.5, type = "block") => ({ type, x, y, z });
  assert.equal(stackedY(1.5, 2.5, 2.5, []), 1.5);
  assert.equal(stackedY(1.5, 2.5, 2.5, [at(1.5)]), 2.5);
  assert.equal(stackedY(1.5, 2.5, 2.5, [at(1.5), at(2.5), at(3.5)]), 4.5);
  assert.equal(stackedY(1.5, 2.5, 2.5, [at(1.5, 9.5)]), 1.5, "another column does not count");
  assert.equal(stackedY(1.5, 2.5, 2.5, [at(1.5, 2.5, 2.5, "model")]), 1.5, "only blocks stack");
});

test("a block set down again rests on the grid, on the ground, on top of the blocks there", () => {
  const b = (x: number, y: number, z: number) => ({ type: "block", x, y, z });
  // Off the grid in every direction: the cell its center is in
  assert.deepEqual(snapBlockToGrid({ x: 3.2, y: 4.8, z: -3.2 }, [320, 320], null, []), { x: 3.5, y: 4.5, z: -3.5 });
  // Not below the ground
  assert.deepEqual(snapBlockToGrid({ x: 3.2, y: 0.4, z: 1.1 }, [320, 320], 6, []), { x: 3.5, y: 6.5, z: 1.5 });
  // Not inside another block: on top of it
  assert.deepEqual(snapBlockToGrid({ x: 3.2, y: 6.6, z: 1.1 }, [320, 320], 6, [b(3.5, 6.5, 1.5), b(9.5, 7.5, 1.5)]), { x: 3.5, y: 7.5, z: 1.5 });
  // Already on the grid: stays
  assert.deepEqual(snapBlockToGrid({ x: 3.5, y: 7.5, z: 1.5 }, [320, 320], 6, []), { x: 3.5, y: 7.5, z: 1.5 });
  assert.equal(snapQuarterTurn(0.3), 0);
  assert.equal(snapQuarterTurn(1.4), Math.PI / 2);
});

test("Snap on: a thing's sides meet the cell lines", () => {
  assert.equal(snapSpanToGrid(3.2, 320, 1), 3.5); // one cell wide: centered in a cell
  assert.equal(snapSpanToGrid(3.2, 320, 3), 3.5);
  assert.equal(snapSpanToGrid(3.2, 320, 2), 3); // two cells wide: centered on a line
  assert.equal(snapSpanToGrid(3.7, 320, 2), 4);
  assert.equal(snapSpanToGrid(3.2, 320, 0.4), 3.5); // smaller than a cell: as one cell
  assert.equal(snapSpanToGrid(3.2, 31, 1), 3); // odd worlds have their centers on whole metres
  assert.equal(snapTurnStep(0.5), Math.PI / 8);
});

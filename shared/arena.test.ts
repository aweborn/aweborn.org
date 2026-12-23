import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGame, stageOf, type Game } from "./game.js";
import { applyBuild, arenaAt, buildCount, buildOutside, builtId, canBuildInMatch, cleanBuild, isBuiltId, ARENA_OBJECTS_MAX, arenaView, cellLocked, snapshotArena, terrainCellMiddle, terrainLock, type ArenaObject } from "./arena.js";

function game(): Game {
  const p = parseGame({ template: "race", version: 3, arena: { at: [0, 0, -8], size: [20, 10, 20] }, zones: [] });
  assert.ok(p.ok);
  return p.value;
}
const obj = (id: string, x: number, y: number, z: number, extra: Record<string, unknown> = {}) => ({ id, type: "block", x, y, z, rotX: 0, rotY: 0.5, rotZ: 0, scaleX: 2, scaleY: 1, scaleZ: 1, material: "stone", color: "#ff0000", placedBy: "char-a", placedAt: 5, prompt: "a red block", ...extra });

test("the arena copy holds what is on the stage, with ids and looks, and nothing personal", () => {
  const g = game();
  const copy = snapshotArena([
    obj("in", 1, 1, -8),
    obj("out", 40, 1, -8),
    obj("npc", 2, 1, -8, { mind: { name: "Sage", persona: "secret" }, life: { mode: "alive", pace: 1, roam: 3 } }),
    obj("fly", 3, 1, -8, { kick: { vx: 1, vy: 1, vz: 1, t: 1, by: "char-b" }, carry: { by: "char-b", t: 1 } }),
    obj("sign", 4, 1, -8, { type: "sign", text: "Welcome" }),
    { id: "bad", type: "block", x: "1", y: 1, z: 1 },
  ], g);
  assert.deepEqual(copy.objects.map((o) => o.id), ["in", "npc", "fly", "sign"]);
  assert.equal(copy.cut, undefined);
  const first = copy.objects[0];
  assert.deepEqual(first, { id: "in", type: "block", x: 1, y: 1, z: -8, rotX: 0, rotY: 0.5, rotZ: 0, scaleX: 2, scaleY: 1, scaleZ: 1, material: "stone", color: "#ff0000" });
  const npc = copy.objects[1];
  assert.equal(npc.mind, undefined);
  assert.deepEqual(npc.life, { mode: "alive", pace: 1, roam: 3 });
  assert.equal(copy.objects[2].kick, undefined);
  assert.equal(copy.objects[2].carry, undefined);
  assert.equal(copy.objects[3].text, "Welcome");
  assert.ok(!JSON.stringify(copy).includes("char-a") && !JSON.stringify(copy).includes("secret") && !JSON.stringify(copy).includes("a red block"));
});

test("past the cap the objects farthest from the arena's middle are left out and counted", () => {
  const g = game();
  const many = Array.from({ length: ARENA_OBJECTS_MAX + 7 }, (_, i) => obj(`o${i}`, (i % 19) - 9, 1, -8 + ((i * 7) % 19) - 9));
  many.push(obj("middle", 0, 0.5, -8));
  const copy = snapshotArena(many, g);
  assert.equal(copy.objects.length, ARENA_OBJECTS_MAX);
  assert.equal(copy.cut, 8);
  assert.equal(copy.objects[0].id, "middle");
  // The same stage listed in another order gives the same copy
  assert.deepEqual(snapshotArena([...many].reverse(), g), copy);
  assert.deepEqual(snapshotArena(many, { ...g, arena: null }), { objects: [] });
});

test("the view: the copy on the stage, the live world everywhere else", () => {
  const g = game();
  const stage = stageOf(g)!;
  const at = (id: string, x: number, z: number, color = "red") => ({ id, x, y: 1, z, color });
  const copy: ArenaObject[] = [{ id: "wall", type: "block", x: 1, y: 1, z: -8, color: "red" }, { id: "gone", type: "block", x: 2, y: 1, z: -8, color: "red" }, { id: "moved-off", type: "block", x: 3, y: 1, z: -8, color: "red" }];
  const live = new Map([
    ["wall", at("wall", 5, -8, "blue")], // moved and recoloured since the start
    ["moved-off", at("moved-off", 50, 0)], // carried off the stage since
    ["added", at("added", 0, -8)], // put on the stage since
    ["lobby-thing", at("lobby-thing", 0, 14)], // outside the stage: live
  ]);
  const view = arenaView(live, stage, copy, (o) => ({ id: o.id, x: o.x, y: o.y, z: o.z, color: String(o.color) }));
  assert.deepEqual([...view.keys()].sort(), ["gone", "lobby-thing", "moved-off", "wall"]);
  assert.deepEqual(view.get("wall"), { id: "wall", x: 1, y: 1, z: -8, color: "red" });
  assert.equal(view.get("moved-off")!.x, 3);
  assert.equal(view.get("lobby-thing"), live.get("lobby-thing"));
});

test("the terrain lock covers the arena's columns, from the bottom up to its top", () => {
  const g = game(); // x -10..10, y 0..10, z -18..2
  const lock = terrainLock(g)!;
  const size: [number, number, number] = [64, 32, 64];
  assert.deepEqual(terrainCellMiddle(size, 32, 3, 32), [0.5, 3.5, 0.5]);
  assert.equal(cellLocked(lock, size, 32, 3, 30), true); // inside
  assert.equal(cellLocked(lock, size, 32, 1, 30), true); // under the floor
  assert.equal(cellLocked(lock, size, 32, 14, 30), false); // above the top
  assert.equal(cellLocked(lock, size, 42, 3, 30), true); // the margin
  assert.equal(cellLocked(lock, size, 44, 3, 30), false); // beside it
  assert.equal(cellLocked(lock, size, 32, 3, 40), false); // the lobby side
  assert.equal(cellLocked(null, size, 32, 3, 30), false);
  assert.equal(terrainLock({ ...g, arena: null }), null);
});

// ── Building inside a match (2026-12-23) ──

test("building in a match: only build-together, only blocks and shapes, only inside the arena, and nothing extra is kept", () => {
  const g = game();
  // The creators' switch: on by default for build together, off for the rest, and theirs to change
  const parsed = (over: Record<string, unknown>): Game => { const p = parseGame({ template: "race", arena: { at: [0, 0, -8], size: [20, 10, 20] }, zones: [], ...over }); assert.ok(p.ok); return p.value; };
  assert.equal(canBuildInMatch(g), false);
  assert.equal(canBuildInMatch(parsed({ template: "build-together" })), true);
  assert.equal(canBuildInMatch(parsed({ settings: { build: true } })), true);
  assert.equal(canBuildInMatch(parsed({ template: "build-together", settings: { build: false } })), false);
  // A game saved before the switch existed (a running match's own game, an old record): by its template
  const legacy = (template: Game["template"]): Game => { const { build: _build, ...settings } = g.settings; return { ...g, template, settings: settings as Game["settings"] }; };
  assert.equal(canBuildInMatch(legacy("build-together")), true);
  assert.equal(canBuildInMatch(legacy("race")), false);
  assert.equal(canBuildInMatch(null), false);
  const id = builtId(2, 7);
  assert.equal(id, "built:2:7");
  assert.equal(isBuiltId(id), true);
  assert.equal(isBuiltId("obj-abc123"), false);
  // A block: always one cell, whatever size was asked; extras are dropped
  assert.deepEqual(
    cleanBuild({ type: "block", x: 1.004, y: 0.5, z: -8, scaleX: 9, material: "stone", color: "#FF0000", text: "hello", asset: "x.glb", placedBy: "char-a", id: "obj-live" }, g, id),
    { id, type: "block", x: 1, y: 0.5, z: -8, rotX: 0, rotY: 0, rotZ: 0, scaleX: 1, scaleY: 1, scaleZ: 1, material: "stone", color: "#ff0000" },
  );
  // A shape keeps its turn and its size, within the Library's limits
  const cone = cleanBuild({ type: "cone", x: 0, y: 2, z: -8, rotY: 0.5, scaleX: 99, scaleY: 2, scaleZ: 0.01 }, g, id)!;
  assert.deepEqual([cone.type, cone.rotY, cone.scaleX, cone.scaleY, cone.scaleZ, cone.material, cone.color], ["cone", 0.5, 8, 2, 0.5, "default", "#cccccc"]);
  // Not a block or a shape, not a place, or outside the arena
  assert.equal(cleanBuild({ type: "model", x: 0, y: 1, z: -8, asset: "a.glb" }, g, id), null);
  assert.equal(cleanBuild({ type: "sound", x: 0, y: 1, z: -8 }, g, id), null);
  assert.equal(cleanBuild({ type: "block", x: "0", y: 1, z: -8 }, g, id), null);
  assert.equal(cleanBuild({ type: "block", x: 40, y: 1, z: -8 }, g, id), null);
  assert.equal(cleanBuild(null, g, id), null);
  assert.equal(buildOutside({ type: "block", x: 40, y: 1, z: -8 }, g), true);
  assert.equal(buildOutside({ type: "model", x: 0, y: 1, z: -8 }, g), false);
});

test("building in a match: the arena at any tick is the starting copy plus what was built and removed since", () => {
  const start: ArenaObject[] = [{ id: "wall", type: "block", x: 0, y: 0.5, z: -8 }];
  const a: ArenaObject = { id: "built:0:1", type: "block", x: 1, y: 0.5, z: -8 };
  const b: ArenaObject = { id: "built:1:2", type: "cube", x: 2, y: 0.5, z: -8 };
  const frames = [
    { t: 5, s: [] },
    { t: 10, s: [], c: [{ type: "build" as const, slot: 0, op: "add" as const, obj: a }] },
    { t: 20, s: [], c: [{ type: "reject" as const, slot: 0, why: "speed" as const, at: [0, 0, 0] as [number, number, number] }, { type: "build" as const, slot: 1, op: "add" as const, obj: b }] },
    { t: 30, s: [], c: [{ type: "build" as const, slot: 1, op: "remove" as const, id: a.id }] },
  ];
  const ids = (tick?: number) => arenaAt(start, frames, tick).map((o) => o.id);
  assert.deepEqual(ids(9), ["wall"]);
  assert.deepEqual(ids(10), ["wall", a.id]);
  assert.deepEqual(ids(25), ["wall", a.id, b.id]);
  assert.deepEqual(ids(), ["wall", b.id]);
  assert.deepEqual([buildCount(frames, 9), buildCount(frames, 20), buildCount(frames)], [0, 2, 3]);
  // The starting copy is never changed, and adding a known id replaces that piece
  assert.deepEqual(start.map((o) => o.id), ["wall"]);
  assert.deepEqual(applyBuild([a, b], { op: "add", obj: { ...a, x: 9 } }).map((o) => [o.id, o.x]), [[b.id, 2], [a.id, 9]]);
  assert.deepEqual(applyBuild([a], { op: "remove", id: "nothing" }), [a]);
});

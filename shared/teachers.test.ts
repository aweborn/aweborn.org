import { test } from "node:test";
import assert from "node:assert/strict";
import { TEACHERS, TEACHER_IDS, standBefore, teacherAt, teacherOf, teacherOffer, teacherState } from "./teachers.ts";
import { FIRSTLIGHT, inPrivateLane, landing, plotSpots, TUTORIAL_STEPS } from "./firstlight.ts";
import { ORIGIN_FIXTURES, originFixtureAt } from "./origin-interior.ts";
import { TAUGHT_TOOLS, TOOL_LABELS, TOOL_TEACHER, toolLock } from "./progress.ts";
import { INTERIOR_HALF_EXTENT } from "./sim/interior.ts";

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const all = TEACHER_IDS.map((id) => TEACHERS[id]);

test("every tool a teacher must show has exactly one teacher, named as the lock names them", () => {
  assert.deepEqual([...TAUGHT_TOOLS].sort(), all.map((t) => t.tool).sort());
  for (const t of all) {
    assert.equal(teacherOf(t.tool), t);
    assert.equal(TOOL_TEACHER[t.tool], t.name.replace(/^The/, "the"), "the lock says the teacher's own name");
  }
  assert.equal(teacherOf("library"), null, "the Library is the required tutorial's own");
});

test("the teachers stand on Origin's ground, apart from each other and from everything else that is used", () => {
  for (const t of all) {
    assert.ok(Math.abs(t.x) + 1 <= INTERIOR_HALF_EXTENT && Math.abs(t.z) + 1 <= INTERIOR_HALF_EXTENT, `${t.id} is inside the world's edge`);
    assert.equal(inPrivateLane(t.x, t.z), false, `${t.id} is not in the lane a learner is alone in`);
    // Nobody standing at a teacher is also at the door, the Wellkeeper or the card portal
    for (const f of Object.values(ORIGIN_FIXTURES)) if (f.reach > 0) assert.ok(dist(t, f) > t.reach + f.reach, `${t.id} is clear of ${f.id}`);
    for (const o of all) if (o !== t) assert.ok(dist(t, o) > t.reach + o.reach, `${t.id} is clear of ${o.id}`);
    for (const p of plotSpots()) assert.ok(dist(t, p) > FIRSTLIGHT.plotSize / 2 + 1, `${t.id} is off the plots`);
    // …and no teacher is asked about money: the Wellkeeper is not one of them and is nowhere near
    assert.ok(dist(t, ORIGIN_FIXTURES.wellkeeper) > 8, `${t.id} is away from the Wellkeeper`);
    assert.ok(!/give|gift|donat|\$|pay|buy/i.test([t.sign, ...t.lines, t.next].join(" ")), `${t.id} says nothing of money`);
  }
});

test("the world and the terrain come first: they stand beside the exit (Q3)", () => {
  for (const id of ["world", "terrain"] as const) assert.ok(dist(TEACHERS[id], FIRSTLIGHT.door) < 7, `${id} is beside the door`);
  for (const id of ["making", "games"] as const) assert.ok(dist(TEACHERS[id], FIRSTLIGHT.door) > 12, `${id} is further in`);
});

test("the required tutorial's way does not run through a teacher", () => {
  const way = [FIRSTLIGHT.start, FIRSTLIGHT.walkLight, FIRSTLIGHT.sprintLight, FIRSTLIGHT.gate, landing("place")!.at, FIRSTLIGHT.green, landing("leave")!.at, { x: 2, z: 15 }];
  for (let i = 0; i + 1 < way.length; i++) for (let k = 0; k <= 1; k += 0.05) {
    const p = { x: way[i].x + (way[i + 1].x - way[i].x) * k, z: way[i].z + (way[i + 1].z - way[i].z) * k };
    assert.equal(teacherAt(p.x, p.z), null, `nobody is talked to at ${JSON.stringify(p)}`);
  }
  for (const s of TUTORIAL_STEPS) { const l = landing(s); if (l) assert.equal(teacherAt(l.at.x, l.at.z), null, `${s} lands clear of the teachers`); }
});

test("who is talked to: the nearest teacher within reach", () => {
  for (const t of all) {
    assert.equal(teacherAt(t.x + 1, t.z), t);
    assert.equal(teacherAt(t.x + t.reach + 0.2, t.z), null);
    const s = standBefore(t);
    assert.equal(teacherAt(s.at.x, s.at.z), t, `someone sent to ${t.id} can talk at once`);
    assert.equal(originFixtureAt(s.at.x, s.at.z), null, `and is not at the door`);
    assert.ok(Math.abs(s.at.x) + 1 <= INTERIOR_HALF_EXTENT && Math.abs(s.at.z) + 1 <= INTERIOR_HALF_EXTENT);
    assert.deepEqual(s.face, { x: t.x, z: t.z });
  }
});

test("what a teacher offers follows the ladder, and the lock says who to see", () => {
  const t = TEACHERS.world;
  assert.equal(teacherState(false, {}, t), "early");
  assert.equal(teacherState(true, {}, t), "show");
  assert.equal(teacherState(true, { plant: true }, t), "shown");
  assert.equal(teacherState(true, { plan: true }, t), "show", "another teacher's tool does not count");
  assert.match(teacherOffer("early", t), /first flight/);
  assert.match(teacherOffer("show", t), new RegExp(TOOL_LABELS.plant));
  assert.match(teacherOffer("shown", t), /Go out through the door/);

  // Before the required set: what slice 2 said. After it: the teacher. Once shown: open.
  assert.match(toolLock("plant", 2, { walk: true, sprint: true, jump: true }, {})!, /unlocks when you finish First flight/);
  assert.equal(toolLock("plant", 5, {}, {}), "Plant a world unlocks when the World teacher in Firstlight shows it to you.");
  assert.equal(toolLock("plant", 5, {}, { plant: true }), null);
  assert.equal(toolLock("create", 5, {}, { plant: true }), "Create unlocks when the Making teacher in Firstlight shows it to you.");
  assert.equal(toolLock("library", 2, {}, {}), null, "no teacher stands before the Library");
  assert.equal(toolLock("create", 5, { mesh: true }, {}), null, "a tool already used on this ladder is never closed again");
  assert.equal(toolLock("game", 6, {}, {}), null, "nor any tool for someone past Maker");
  assert.match(toolLock("game", 5, { mesh: true, world: true }, {})!, /the Games teacher/);
  assert.equal(toolLock("plan", 6, {}, undefined), null, "with no word from the server on teachers, the chapter decides");
});

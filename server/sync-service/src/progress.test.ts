/**
 * Progress tests (Rough Draft M3). Run: npm test (node --test via tsx), in-memory SQLite.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { Progress } from "./progress.js";
import { ORIGIN_WORLD_ID } from "../../../shared/crdt-schema.js";
import { REQUIRED_SKILLS, SKILLS, TAUGHT_TOOLS, XP, masteryUses, toolLock } from "../../../shared/progress.js";

const fresh = (worlds = 10) => {
  let t = 1_000_000;
  const db = new Database(":memory:");
  const p = new Progress(db, () => worlds, () => t);
  return { db, p, tick: (ms: number) => (t += ms) };
};

test("a new character starts at chapter 1; walking, sprinting and jumping opens chapter 2", () => {
  const { p } = fresh();
  assert.equal(p.view("c1").chapter, 1);
  assert.deepEqual(p.playerProgress("c1"), { chapter: 1, voyager: false, levelsSinceVoyager: 0 });
  p.useSkill("c1", "walk");
  p.useSkill("c1", "sprint");
  const d = p.useSkill("c1", "jump");
  assert.equal(d.chapter, 2);
  const v = p.view("c1");
  assert.equal(v.chapter, 2);
  assert.equal(v.chapterName, "Builder");
  assert.equal(v.xp, 3 * XP.skillFirst + XP.chapter);
  assert.equal(v.steps.length, 1);
  assert.equal(v.requiredDone, false);
});

test("the required set in order: steps, place, leave, fly; then the tutorial is behind them", () => {
  const { p } = fresh();
  for (const s of ["walk", "sprint", "jump", "place", "leave"] as const) p.useSkill("c1", s);
  assert.equal(p.view("c1").chapter, 4);
  assert.equal(p.view("c1").requiredDone, false);
  assert.equal(p.useSkill("c1", "move").chapter, 5);
  assert.equal(p.view("c1").requiredDone, true);
});

test("the ladder does not need its order: flying first still counts when the rest is done", () => {
  const { p } = fresh();
  p.useSkill("c1", "move");
  p.useSkill("c1", "leave");
  assert.equal(p.view("c1").chapter, 1);
  for (const s of ["walk", "sprint", "jump", "place"] as const) p.useSkill("c1", s);
  assert.equal(p.view("c1").chapter, 5);
});

test("I've played before: the required set is learned at once, for no awe", () => {
  const { p } = fresh();
  p.useSkill("c1", "walk");
  const before = p.view("c1").xp;
  const d = p.playedBefore("c1");
  assert.deepEqual(d, { xp: 0, chapter: 5 });
  const v = p.view("c1");
  assert.equal(v.chapter, 5);
  assert.equal(v.requiredDone, true);
  assert.equal(v.xp, before, "no awe for skipping");
  assert.equal(v.stats.skills.place, undefined, "nothing is counted as used");
  assert.deepEqual(p.playedBefore("c1"), { xp: 0 }, "a second tap changes nothing");
});

test("signing in restores the unlocks: a character of a player who did the required set has done it too", () => {
  const db = new Database(":memory:");
  const account: Record<string, string[]> = { home: ["home", "phone"], phone: ["home", "phone"], stranger: ["stranger"] };
  const p = new Progress(db, () => 10, Date.now, (id) => (account[id] ?? []).filter((c) => c !== id));
  for (const s of ["walk", "sprint", "jump", "place", "leave", "move", "mesh"] as const) p.useSkill("home", s);
  assert.equal(p.view("home").chapter, 5);
  const v = p.view("phone");
  assert.equal(v.chapter, 5, "the second device's character is past the required set");
  assert.equal(v.xp, 0, "for no awe");
  assert.equal(v.steps.find((s) => s.id === "mesh")?.have, 0, "the maker tools stay each character's own");
  assert.equal(p.view("stranger").chapter, 1, "someone else's character is not touched");
  // Half-way is not done: nothing travels until the required set is finished
  const q = new Progress(new Database(":memory:"), () => 10, Date.now, (id) => (id === "b" ? ["a"] : ["b"]));
  for (const s of ["walk", "sprint", "jump", "place"] as const) q.useSkill("a", s);
  assert.equal(q.view("b").chapter, 1);
});

test("the village's ladder: everyone starts at the beginning once, and what they had is kept beside it", () => {
  const db = new Database(":memory:");
  let t = 5_000;
  const old = new Progress(db, () => 2, () => t);
  // A player at chapter 7, from before
  for (const k of SKILLS) old.useSkill("vet", k, masteryUses(k));
  old.firstVisit("vet", "w1", 0);
  old.firstVisit("vet", "w2", 0);
  old.sighted("vet", "w1");
  old.sighted("vet", "w2");
  old.flight("vet", 6000, 1200);
  for (let i = 0; i < 12; i++) { t += 600_000; old.flight("vet", 6000, 1200); }
  old.useSkill("mid", "walk");
  old.useSkill("mid", "sprint");
  old.useSkill("mid", "jump");
  const vet = old.view("vet");
  assert.equal(vet.chapter, 7);
  // The state of production before this code: no copy yet, no learned marks
  db.exec("DROP TABLE progress_before_village");
  db.exec(`UPDATE progress SET stats = json_remove(stats, '$.learned')`);

  t = 9_000;
  const p = new Progress(db, () => 2, () => t);
  const now = p.view("vet");
  assert.equal(now.chapter, 1, "the ladder starts again");
  assert.equal(now.voyager, false);
  assert.equal(now.steps.every((s) => s.have === 0), true, "every step undone");
  assert.equal(now.xp, vet.xp, "awe untouched");
  assert.equal(now.level, vet.level, "level untouched");
  assert.equal(now.mastered, vet.mastered, "mastery untouched");
  assert.deepEqual({ ...now.stats, learned: {} }, { ...vet.stats, learned: {} }, "counts, visits, sightings and distance untouched");
  assert.equal(p.view("mid").chapter, 1);

  const kept = db.prepare("SELECT character_id, chapter, floor, xp, saved_at FROM progress_before_village ORDER BY character_id").all();
  assert.deepEqual(kept, [
    { character_id: "mid", chapter: 2, floor: 1, xp: old.view("mid").xp, saved_at: 9_000 },
    { character_id: "vet", chapter: 7, floor: 1, xp: vet.xp, saved_at: 9_000 },
  ]);

  // A second boot does nothing more
  p.playedBefore("mid");
  assert.equal(new Progress(db, () => 2, () => t).view("mid").chapter, 5);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM progress_before_village").get() as { n: number }).n, 2);

  // Walking it again: no awe twice for the same chapters, and the levels since chapter 7 are not lost
  const levelAtWarp = (db.prepare("SELECT level_at_warp AS l FROM progress WHERE character_id = 'vet'").get() as { l: number }).l;
  p.playedBefore("vet");
  for (const k of ["mesh", "terrain", "world"] as const) p.useSkill("vet", k);
  const again = p.view("vet");
  assert.equal(again.chapter, 7, "an explorer is back at chapter 7 after the required set and the three maker tools");
  assert.equal(again.xp, vet.xp, "no chapter pays twice");
  assert.equal((db.prepare("SELECT level_at_warp AS l FROM progress WHERE character_id = 'vet'").get() as { l: number }).l, levelAtWarp);
});

test("the kept copy can be put back: chapters return, and a chapter earned since is not lowered", () => {
  const db = new Database(":memory:");
  const old = new Progress(db, () => 2);
  for (const s of ["walk", "sprint", "jump", "place"] as const) old.useSkill("a", s);
  old.useSkill("b", "walk");
  assert.equal(old.view("a").chapter, 3);
  db.exec("DROP TABLE progress_before_village");
  const p = new Progress(db, () => 2);
  assert.equal(p.view("a").chapter, 1);
  p.playedBefore("b"); // b has since gone further than they had been
  assert.equal(p.restoreBeforeVillage(), 1);
  assert.equal(p.view("a").chapter, 3);
  assert.equal(p.view("b").chapter, 5);
  assert.equal(p.restoreBeforeVillage(), 0, "putting it back twice changes nothing");
  assert.equal(p.view("newcomer").chapter, 1, "someone who arrived after has nothing to put back");
});

test("grants dedupe: the same sighting, visit or reaction never pays twice", () => {
  const { p } = fresh();
  assert.equal(p.sighted("c1", "w1").xp, XP.sighting);
  assert.equal(p.sighted("c1", "w1").xp, 0);
  assert.equal(p.firstVisit("c1", "w2", 2).xp, XP.firstVisit * 2, "shared awe doubles a first visit");
  assert.equal(p.firstVisit("c1", "w2", 0).xp, 0);
  assert.equal(p.reaction("maker", "w2", "acctA").xp, XP.reaction);
  assert.equal(p.reaction("maker", "w2", "acctA").xp, 0);
  assert.equal(p.reaction("maker", "w2", "acctB").xp, XP.reaction);
  const s = p.view("c1").stats;
  assert.equal(s.sightings, 1);
  assert.equal(s.visits, 1);
});

test("going inside Origin is a visit like any other, and the pointer still knows a newcomer", () => {
  const { p } = fresh();
  assert.equal(p.view("c1").newcomer, true, "nobody has been anywhere yet");
  // Origin pays what any first visit pays, and counts
  assert.equal(p.firstVisit("c1", ORIGIN_WORLD_ID, 0).xp, XP.firstVisit);
  assert.equal(p.firstVisit("c1", ORIGIN_WORLD_ID, 0).xp, 0, "once");
  assert.equal(p.view("c1").stats.visits, 1);
  assert.equal(p.view("c1").newcomer, true, "inside Origin only: still to be pointed at a first world");
  p.firstVisit("c1", "w1", 0);
  assert.equal(p.view("c1").stats.visits, 2);
  assert.equal(p.view("c1").newcomer, false);
  // A world first, Origin never: not a newcomer either
  p.firstVisit("c2", "w1", 0);
  assert.equal(p.view("c2").newcomer, false);
});

test("flight is capped at max speed × elapsed; every 1,000 u pays", () => {
  const { p, tick } = fresh();
  p.flight("c1", 50, 10); // first report: up to 60 s worth
  tick(10_000);
  p.flight("c1", 1_000_000, 900); // 10 s at most 100 u/s + slack → 1,200
  const s = p.view("c1").stats;
  assert.equal(s.distance, 1250);
  assert.equal(s.farthest, 900);
  assert.equal(p.view("c1").xp, XP.distance);
});

test("creation XP is concave and capped per rolling day", () => {
  const { p, tick } = fresh();
  const a = p.creation("c1", 100, "job1"); // 10·√100 = 100 + first mesh skill
  assert.equal(a.xp, 100 + XP.skillFirst);
  p.creation("c1", 10_000, "job2"); // 1,000 → capped to the remaining 300
  p.creation("c1", 100, "job3"); // cap reached
  const creationXp = p.view("c1").xp - XP.skillFirst - XP.skillMastered;
  assert.equal(creationXp, XP.creationDailyMax);
  tick(25 * 60 * 60 * 1000);
  assert.equal(p.creation("c1", 100, "job4").xp, 100);
  assert.equal(p.creation("c1", 100, "job4").xp, 0, "same job never pays twice");
});

test("the whole ladder: chapter 7 is Voyager and starts counting levels since", () => {
  const { p, tick } = fresh(3); // sparse universe: visit 3, sight 3
  for (const s of SKILLS) p.useSkill("c1", s, masteryUses(s));
  assert.equal(p.view("c1").chapter, 6);
  for (const w of ["a", "b", "c"]) { p.sighted("c1", w); p.firstVisit("c1", w, 0); }
  p.flight("c1", 1000, 1200);
  assert.equal(p.view("c1").chapter, 6, "still needs 5,000 u in total");
  for (let i = 0; i < 4; i++) {
    tick(20_000);
    p.flight("c1", 1000, 0);
  }
  const v = p.view("c1");
  assert.ok(v.stats.distance >= 5000);
  assert.equal(v.chapter, 7);
  assert.equal(v.voyager, true);
  assert.equal(v.levelsSinceVoyager, 0);
  assert.deepEqual(p.playerProgress("c1"), { chapter: 7, voyager: true, levelsSinceVoyager: 0 });
});

test("matches: awe once per match, capped per rolling day", () => {
  const { p, tick } = fresh();
  assert.equal(p.match("c1", 30, "m1", 70).xp, 30);
  assert.equal(p.match("c1", 30, "m1", 70).xp, 0); // the same match never pays twice
  assert.equal(p.match("c1", 30, "m2", 70).xp, 30);
  assert.equal(p.match("c1", 30, "m3", 70).xp, 10); // what the cap leaves
  assert.equal(p.match("c1", 30, "m4", 70).xp, 0);
  assert.equal(p.match("c2", 8, "m4", 70).xp, 8); // per character
  tick(24 * 3600_000 + 1);
  assert.equal(p.match("c1", 30, "m5", 70).xp, 30);
  assert.equal(p.view("c1").xp, 100);
});

test("a teacher shows a tool: only after the required set, for no awe, and it is the player's across characters", () => {
  const { p } = fresh();
  assert.equal(p.teach("c1", "plant"), null, "not before the first flight");
  assert.deepEqual(p.view("c1").stats.taught, {});
  for (const s of REQUIRED_SKILLS) p.useSkill("c1", s); // walked, not skipped: the teachers still have their tools to show
  assert.deepEqual(p.view("c1").stats.taught, {});
  const xp = p.view("c1").xp;
  assert.equal(p.teach("c1", "library"), null, "the Library has no teacher");
  const d = p.teach("c1", "plant");
  assert.ok(d);
  assert.equal(d!.xp, 0, "being shown is not doing");
  assert.deepEqual(p.view("c1").stats.taught, { plant: true });
  assert.equal(p.view("c1").xp, xp);
  assert.equal(p.view("c1").chapter, 5, "being shown does not move the ladder: using the tool does");
  p.teach("c1", "plant");
  assert.deepEqual(p.view("c1").stats.taught, { plant: true }, "a second showing changes nothing");
  for (const t of ["plan", "create", "game"] as const) p.teach("c1", t);
  assert.deepEqual(p.view("c1").stats.taught, { plant: true, plan: true, create: true, game: true });
});

test("“I’ve played before” opens the four making tools too, for no awe; walking the steps leaves them to the teachers", () => {
  const { p } = fresh();
  const d = p.playedBefore("vet");
  assert.equal(d.xp, 0);
  assert.deepEqual(p.view("vet").stats.taught, { plant: true, plan: true, create: true, game: true });
  for (const t of TAUGHT_TOOLS) assert.equal(toolLock(t, p.view("vet").chapter, p.view("vet").stats.learned, p.view("vet").stats.taught), null, t);
  for (const s of REQUIRED_SKILLS) p.useSkill("new", s);
  assert.equal(p.view("new").chapter, 5);
  assert.deepEqual(p.view("new").stats.taught, {});
  assert.match(toolLock("create", 5, p.view("new").stats.learned, p.view("new").stats.taught) ?? "", /the Making teacher/);
});

test("a character past the required set before the teachers came keeps its tools; a later boot changes nothing", () => {
  const db = new Database(":memory:");
  const first = new Progress(db, () => 10, () => 1_000);
  first.playedBefore("old");
  first.view("early"); // still at chapter 1
  // As slice 2 wrote them: no `taught` in the stats at all
  db.prepare("UPDATE progress SET stats = json_remove(stats, '$.taught')").run();
  const second = new Progress(db, () => 10, () => 2_000);
  assert.deepEqual(second.view("old").stats.taught, { plant: true, plan: true, create: true, game: true });
  assert.deepEqual(second.view("early").stats.taught, {});
  // Walked since, with the teachers standing: not opened behind their back on the next boot
  for (const s of REQUIRED_SKILLS) second.useSkill("early", s);
  const third = new Progress(db, () => 10, () => 3_000);
  assert.deepEqual(third.view("early").stats.taught, {});
});

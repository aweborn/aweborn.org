/**
 * The animation baker, with no GPU: every output is checked by Khronos's own
 * glTF validator (no errors, at least one animation, named "idle").
 */
import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error the validator ships no types
import validator from "gltf-validator";
import { addAmbientIdle, addAmbientTalk, addSkeletalIdle, addSkeletalTalk, animationsOf, CLIPS, findHead, parseGlb, rigLooksSane, writeGlb } from "./animate.ts";
import { animalGlb, boxGlb, personGlb } from "./glb-fixtures.ts";
import { planMotion } from "./motion.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */

async function valid(buf: Buffer): Promise<any> {
  const report = await validator.validateBytes(new Uint8Array(buf));
  assert.equal(report.issues.numErrors, 0, JSON.stringify(report.issues.messages.filter((m: any) => m.severity === 0).slice(0, 5)));
  assert.ok(report.info.animationCount >= 1, "the file has no animation");
  return report;
}

/** An animation channel's values, read back from the file. */
function channel(buf: Buffer, node: number, path: string, clip = "idle"): number[][] {
  const g = parseGlb(buf);
  const a = g.json.animations.find((x: any) => x.name === clip);
  assert.ok(a, `no clip called ${clip}`);
  const ch = a.channels.find((c: any) => c.target.node === node && c.target.path === path);
  assert.ok(ch, `no ${path} channel on node ${node}`);
  const acc = g.json.accessors[a.samplers[ch.sampler].output], view = g.json.bufferViews[acc.bufferView];
  const n = acc.type === "VEC4" ? 4 : 3;
  return Array.from({ length: acc.count }, (_, i) => Array.from({ length: n }, (_, c) => g.bin.readFloatLE(view.byteOffset + (i * n + c) * 4)));
}

test("the fixtures themselves are valid glTF", async () => {
  for (const f of [boxGlb(), animalGlb(), personGlb()]) assert.equal((await validator.validateBytes(new Uint8Array(f))).issues.numErrors, 0);
});

test("every ambient clip bakes into a valid GLB with one animation called idle", async () => {
  for (const clip of CLIPS) {
    const g = parseGlb(boxGlb());
    const info = addAmbientIdle(g, { clips: [clip], pivot: "base" });
    const out = writeGlb(g);
    const report = await valid(out);
    assert.equal(report.info.animationCount, 1, clip);
    assert.deepEqual(animationsOf(out), ["idle"], clip);
    assert.equal(info.tier, "ambient");
    assert.ok(info.seconds >= 4 && info.keys > 100, clip);
  }
});

test("clips mix, and the loop ends where it began", async () => {
  const g = parseGlb(boxGlb());
  addAmbientIdle(g, { clips: ["bob", "spin", "pulse", "sway", "wobble", "rattle", "flicker", "breathe"], pivot: "center" });
  const out = writeGlb(g);
  await valid(out);
  const pivot = parseGlb(out).json.scenes[0].nodes[0];
  for (const path of ["translation", "scale"]) {
    const v = channel(out, pivot, path);
    v[0].forEach((x, i) => assert.ok(Math.abs(x - v[v.length - 1][i]) < 1e-4, `${path} does not loop`));
  }
  const r = channel(out, pivot, "rotation"); // a full turn ends on the same pose: q or -q
  const dot = Math.abs(r[0].reduce((s, x, i) => s + x * r[r.length - 1][i], 0));
  assert.ok(dot > 0.9999, "rotation does not loop");
});

test("the pivot is where it should be: a tree's foot, a lantern's hook", () => {
  for (const [pivot, y] of [["base", 0], ["top", 3], ["center", 1.5]] as const) {
    const g = parseGlb(boxGlb());
    addAmbientIdle(g, { clips: ["sway"], pivot });
    const root = g.json.nodes[g.json.scenes[0].nodes[0]];
    assert.deepEqual(root.translation, [0, y, 0], pivot);
    assert.deepEqual(g.json.nodes[root.children[0]].translation, [-0, -y, -0], pivot);
    assert.equal(g.json.scenes[0].nodes.length, 1);
  }
});

test("a hanging thing swings further than a standing one, and strength scales it", () => {
  const swing = (pivot: "base" | "top", strength?: number): number => {
    const g = parseGlb(boxGlb());
    addAmbientIdle(g, { clips: ["sway"], pivot, strength });
    const out = writeGlb(g);
    return Math.max(...channel(out, g.json.scenes[0].nodes[0], "rotation").map((q) => Math.abs(q[2])));
  };
  assert.ok(swing("top") > swing("base") * 1.5);
  assert.ok(swing("base", 2) > swing("base") * 1.8);
});

test("baking twice leaves one idle, and keeps a clip that was already there", async () => {
  const g = parseGlb(boxGlb());
  addAmbientIdle(g, { clips: ["bob"], pivot: "center" });
  g.json.animations.push({ ...g.json.animations[0], name: "walk" });
  const again = parseGlb(writeGlb(g));
  addAmbientIdle(again, { clips: ["spin"], pivot: "center" });
  const out = writeGlb(again);
  await valid(out);
  assert.deepEqual(animationsOf(out), ["idle", "walk"]);
});

test("a rigged animal gets a skeletal idle: valid, legs still, tail and head moving, phase running down the tail", async () => {
  const g = parseGlb(animalGlb());
  assert.deepEqual(rigLooksSane(g), { ok: true, joints: 16, influencing: 16 });
  const info = addSkeletalIdle(g);
  const out = writeGlb(g);
  await valid(out);
  assert.deepEqual(animationsOf(out), ["idle"]);
  assert.equal(info.tier, "rigged");
  assert.equal(info.joints, 16);

  const node = (name: string): number => g.json.nodes.findIndex((n: any) => n.name === name);
  /** How far a bone turns from rest over the clip, in degrees. */
  const turn = (name: string): number => {
    const rest = g.json.nodes[node(name)].rotation ?? [0, 0, 0, 1];
    return Math.max(...channel(out, node(name), "rotation").map((q) => 2 * Math.acos(Math.min(1, Math.abs(q.reduce((s, x, i) => s + x * rest[i], 0)))) * 180 / Math.PI));
  };
  assert.ok(turn("tail1") > 1.5 && turn("tail3") > turn("tail1"), "the tail should sway, more at its tip");
  assert.ok(turn("head") > 1.5, "the head should move");
  for (const leg of ["legFL", "legFR", "legBL", "legBR"]) assert.ok(turn(leg) < 0.6, `${leg} should stay planted`);
  assert.ok(turn("spine") > 0.5 && turn("spine") < 2, "the trunk breathes gently");

  // The tip of the tail reaches its peak later than its base.
  const peak = (name: string): number => { const v = channel(out, node(name), "rotation").map((q) => q[1]); return v.indexOf(Math.max(...v)); };
  assert.notEqual(peak("tail1"), peak("tail3"));
  // The body rises and falls a little.
  const lift = channel(out, node("hips"), "translation").map((t) => t[1]);
  assert.ok(Math.max(...lift) - Math.min(...lift) > 0.001);
});

// ---------- talk ----------

/** How far a bone turns from rest over a clip, in degrees, key by key. */
function turns(buf: Buffer, name: string, clip: string): number[] {
  const g = parseGlb(buf);
  const i = g.json.nodes.findIndex((n: any) => n.name === name);
  const rest = g.json.nodes[i].rotation ?? [0, 0, 0, 1];
  return channel(buf, i, "rotation", clip).map((q) => 2 * Math.acos(Math.min(1, Math.abs(q.reduce((s, x, k) => s + x * rest[k], 0)))) * 180 / Math.PI);
}
const moved = (buf: Buffer, clip: string): Set<string> => {
  const g = parseGlb(buf);
  return new Set(g.json.animations.find((a: any) => a.name === clip).channels.map((c: any) => g.json.nodes[c.target.node].name));
};

test("the head is found on a skeleton with no names: a person's, an animal's, and one with nothing but a spine", () => {
  const name = (buf: Buffer): string => { const g = parseGlb(buf); return g.json.nodes[findHead(g)!.node].name; };
  assert.equal(name(personGlb()), "neck");
  assert.equal(name(animalGlb()), "neck"); // not the tail, which is as high but behind
  assert.equal(findHead(parseGlb(boxGlb())), null);
  // A person with the arms raised above the head: the arms are off to the sides, the head is not.
  const up = parseGlb(personGlb());
  for (const n of up.json.nodes) if (/^(elbow|hand)/.test(n.name ?? "")) n.translation[1] = Math.abs(n.translation[1]) + 0.1;
  assert.equal(up.json.nodes[findHead(up)!.node].name, "neck");
  // A spine and legs only: the spine nods.
  const strip = (drop: RegExp) => {
    const g = parseGlb(personGlb());
    const gone = new Set<number>(g.json.nodes.map((n: any, i: number) => (drop.test(n.name ?? "") ? i : -1)).filter((i: number) => i >= 0));
    for (const n of g.json.nodes) if (n.children) n.children = n.children.filter((c: number) => !gone.has(c));
    g.json.skins[0].joints = g.json.skins[0].joints.filter((j: number) => !gone.has(j));
    return g;
  };
  const worm = strip(/^(neck|head|shoulder|elbow|hand)/);
  assert.equal(worm.json.nodes[findHead(worm)!.node].name, "spine");
  // Legs under a hip and nothing else: nothing to nod, and the baker says so.
  const legs = strip(/^(spine|chest|neck|head|shoulder|elbow|hand)/);
  assert.equal(findHead(legs), null);
  assert.throws(() => addSkeletalTalk(legs), /nothing to nod/);
});

test("a person gets a talk clip beside idle: head and arms move, feet stay planted, it starts and ends at rest", async () => {
  const g = parseGlb(personGlb());
  addSkeletalIdle(g);
  const info = addSkeletalTalk(g);
  const out = writeGlb(g);
  const report = await valid(out);
  assert.equal(report.info.animationCount, 2);
  assert.deepEqual(animationsOf(out), ["idle", "talk"]);
  assert.equal(info.tier, "rigged");
  assert.equal(g.json.nodes[info.head!].name, "neck");
  assert.equal(info.gesturing, 2);

  const most = (n: string): number => Math.max(...turns(out, n, "talk"));
  assert.ok(most("neck") > 4 && most("neck") < 12, `the head should nod clearly but not wildly (${most("neck")})`);
  assert.ok(most("shoulderL") > 1.5 && most("shoulderR") > 1.5, "both arms gesture");
  assert.ok(most("chest") > 0.2 && most("chest") < 1.5, "the chest leans a little");
  const m = moved(out, "talk");
  for (const leg of ["thighL", "kneeL", "footL", "thighR", "kneeR", "footR", "hips"]) assert.ok(!m.has(leg), `${leg} should not be in the talk clip`);
  // Rest at both ends, so it can be faded in over idle at any weight and loops without a jump.
  for (const n of m) { const t = turns(out, n, "talk"); assert.ok(t[0] < 0.01 && t[t.length - 1] < 0.01, `${n} does not start and end at rest`); }
  // The two arms do not move as one.
  const l = turns(out, "shoulderL", "talk"), r = turns(out, "shoulderR", "talk");
  assert.ok(l.some((x, i) => Math.abs(x - r[i]) > 0.5));
});

test("an animal talks with its head and tail, all four legs planted", async () => {
  const g = parseGlb(animalGlb());
  addSkeletalIdle(g);
  addSkeletalTalk(g);
  const out = writeGlb(g);
  await valid(out);
  assert.ok(Math.max(...turns(out, "neck", "talk")) > 4);
  assert.ok(Math.max(...turns(out, "tail1", "talk")) > 1.5);
  const m = moved(out, "talk");
  for (const leg of ["legFL", "footFL", "legFR", "legBL", "legBR"]) assert.ok(!m.has(leg), leg);
});

test("a thing with no skeleton talks too: a pulse about its idle's pivot, with no second pivot added", async () => {
  const g = parseGlb(boxGlb());
  addAmbientIdle(g, { clips: ["sway"], pivot: "top" });
  const nodes = g.json.nodes.length;
  const info = addAmbientTalk(g, "top");
  const out = writeGlb(g);
  const report = await valid(out);
  assert.equal(report.info.animationCount, 2);
  assert.deepEqual(animationsOf(out), ["idle", "talk"]);
  assert.equal(info.tier, "ambient");
  assert.equal(g.json.nodes.length, nodes, "talk must reuse the idle's pivot");
  const pivot = g.json.scenes[0].nodes[0];
  const sc = channel(out, pivot, "scale", "talk");
  assert.ok(Math.max(...sc.map((v) => v[1])) > 1.02 && Math.min(...sc.map((v) => v[1])) < 0.98);
  for (const v of [sc[0], sc[sc.length - 1]]) v.forEach((x) => assert.ok(Math.abs(x - 1) < 1e-5));
  // Baking again (a sample re-baked later) still leaves one of each.
  const again = parseGlb(out);
  addAmbientIdle(again, { clips: ["bob"], pivot: "top" });
  addAmbientTalk(again, "top");
  assert.deepEqual(animationsOf(writeGlb(again)), ["idle", "talk"]);
  assert.equal(again.json.nodes.length, nodes);
});

test("a broken rig is refused, and says why", () => {
  assert.match(rigLooksSane(parseGlb(boxGlb())).why ?? "", /no skeleton/);
  assert.match(rigLooksSane(parseGlb(animalGlb("one-bone"))).why ?? "", /only 1 bones move|one bone holds/);
  const few = parseGlb(animalGlb());
  few.json.skins[0].joints = few.json.skins[0].joints.slice(0, 3);
  assert.match(rigLooksSane(few).why ?? "", /only 3 bones/);
  const tiny = parseGlb(animalGlb());
  tiny.json.nodes.forEach((n: any, i: number) => { if (i > 0 && n.translation) n.translation = n.translation.map((v: number) => v * 0.05); });
  assert.match(rigLooksSane(tiny).why ?? "", /much smaller/);
  assert.throws(() => addSkeletalIdle(parseGlb(boxGlb())), /no skeleton/);
});

test("a node written as a matrix can still be animated", async () => {
  const g = parseGlb(boxGlb());
  g.json.nodes[0].matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1];
  addAmbientIdle(g, { clips: ["wobble"], pivot: "base" });
  await valid(writeGlb(g));
  assert.equal(g.json.nodes[g.json.scenes[0].nodes[0]].translation[0], 5);
});

test("the rules pick a fitting motion from the prompt's words", () => {
  const pick = (p: string) => { const m = planMotion(p); return `${m.rig ? "rig|" : ""}${m.ambient.clips.join("+")}@${m.ambient.pivot}`; };
  assert.equal(pick("a hanging iron lantern with warm glass"), "sway@top");
  assert.equal(pick("a floating blue crystal"), "bob+pulse@center");
  assert.equal(pick("an old wooden treasure chest"), "rattle@base");
  assert.equal(pick("a tall pine tree"), "sway@base");
  assert.equal(pick("a wall torch"), "flicker+sway@base");
  assert.equal(pick("a gold coin"), "bob+spin@center");
  assert.equal(pick("a green slime"), "wobble+pulse@base");
  assert.equal(pick("a red fox"), "rig|breathe@base");
  assert.equal(pick("a robed wizard with a staff"), "rig|breathe@base");
  assert.equal(pick("a stone statue of a fox"), "breathe@base"); // a statue is not a creature
  // Ordinary people: the first run on the box left a fisherman, a blacksmith and a boy without a skeleton.
  for (const who of ["an elderly fisherman in a yellow raincoat", "a middle-aged blacksmith in a leather apron", "a cheerful eight-year-old boy adventurer", "a villager", "two knights", "an old woman with a basket", "a mermaid"]) assert.equal(pick(who), "rig|breathe@base", who);
  assert.equal(pick("a page from an old book"), "breathe@base");
  assert.equal(pick("the wizard's lantern"), "sway@top"); // the thing, not its owner
  assert.equal(pick("a brick wall"), "breathe@base"); // nothing matched: it still moves
  assert.equal(planMotion("a red fox", "auto", "off").rig, false);
  assert.equal(planMotion("a brick wall", "auto", "on").rig, true);
  assert.deepEqual(planMotion("anything", "sway+flicker@top").ambient, { clips: ["sway", "flicker"], pivot: "top" });
  assert.throws(() => planMotion("x", "dance"), /motion must be/);
  assert.throws(() => planMotion("x", "sway@left"), /pivot/);
  assert.throws(() => planMotion("x", "auto", "maybe"), /rig must be/);
});

/**
 * The animation baker, with no GPU: every output is checked by Khronos's own
 * glTF validator (no errors, at least one animation, named "idle").
 */
import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error the validator ships no types
import validator from "gltf-validator";
import { addAmbientIdle, addSkeletalIdle, animationsOf, CLIPS, parseGlb, rigLooksSane, talkPlanOf, writeGlb } from "./animate.ts";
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
  for (const f of [boxGlb(), animalGlb()]) assert.equal((await validator.validateBytes(new Uint8Array(f))).issues.numErrors, 0);
});

test("every ambient clip bakes into a valid GLB with two animations, idle first and talk", async () => {
  for (const clip of CLIPS) {
    const g = parseGlb(boxGlb());
    const info = addAmbientIdle(g, { clips: [clip], pivot: "base" });
    const out = writeGlb(g);
    const report = await valid(out);
    assert.equal(report.info.animationCount, 2, clip);
    assert.deepEqual(animationsOf(out), ["idle", "talk"], clip);
    assert.equal(info.talk?.head, "whole model");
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
  assert.deepEqual(animationsOf(out), ["idle", "walk", "talk"]);
});

test("a rigged animal gets a skeletal idle: valid, legs still, tail and head moving, phase running down the tail", async () => {
  const g = parseGlb(animalGlb());
  assert.deepEqual(rigLooksSane(g), { ok: true, joints: 16, influencing: 16 });
  const info = addSkeletalIdle(g);
  const out = writeGlb(g);
  await valid(out);
  assert.deepEqual(animationsOf(out), ["idle", "talk"]);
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

// ---------- talking ----------

/** The largest turn from rest over a clip, in degrees. */
function turnOf(g: any, out: Buffer, name: string, clip: string): number {
  const node = g.json.nodes.findIndex((n: any) => n.name === name);
  const rest = g.json.nodes[node].rotation ?? [0, 0, 0, 1];
  return Math.max(...channel(out, node, "rotation", clip).map((q) => 2 * Math.acos(Math.min(1, Math.abs(q.reduce((s, x, i) => s + x * rest[i], 0)))) * 180 / Math.PI));
}
const names = (g: any, nodes: number[] | null): string[] => (nodes ?? []).map((i) => g.json.nodes[i].name);

test("the head is found on a skeleton with no names to go by: a person, arms down or held above the head", () => {
  for (const arms of ["down", "raised"] as const) {
    const g = parseGlb(personGlb(arms));
    g.json.nodes.forEach((n: any, i: number) => { n.was = n.name; n.name = `bone_${i}`; }); // as the rigger names them
    const plan = talkPlanOf(g)!;
    assert.deepEqual(plan.head.map((i) => g.json.nodes[i].was), ["neck", "head"], arms);
    assert.equal(plan.how, "chain");
    assert.deepEqual(plan.gestures.map((c) => g.json.nodes[c[0]].was).sort(), ["shoulderL", "shoulderR"], arms);
    assert.equal(plan.legs, 2);
    assert.equal(plan.tail, null);
    assert.equal(plan.fourLegged, false);
    assert.ok(plan.forward[2] > 0.99, "a person faces +Z");
  }
});

test("on four legs the head is the high end, the tail is the other, and forward points at the head", () => {
  const g = parseGlb(animalGlb());
  const plan = talkPlanOf(g)!;
  assert.deepEqual(names(g, plan.head), ["neck", "head"]);
  assert.deepEqual(names(g, plan.tail), ["tail1", "tail2", "tail3"]);
  assert.equal(plan.legs, 4);
  assert.equal(plan.fourLegged, true);
  assert.deepEqual(plan.gestures, []);
  assert.ok(plan.forward[2] > 0.99);
  // Turned to face the other way, forward follows the head.
  const back = parseGlb(animalGlb());
  back.json.nodes.forEach((n: any) => { if (n.translation) n.translation = [n.translation[0], n.translation[1], -n.translation[2]]; });
  assert.ok(talkPlanOf(back)!.forward[2] < -0.99);
});

test("with no head chain to find, the top of the spine nods instead", () => {
  const g = parseGlb(personGlb());
  const neck = g.json.nodes.find((n: any) => n.name === "chest");
  neck.children = neck.children.filter((c: number) => g.json.nodes[c].name !== "neck"); // a body that ends at the chest
  g.json.skins[0].joints = g.json.skins[0].joints.filter((j: number) => !["neck", "head"].includes(g.json.nodes[j].name));
  const plan = talkPlanOf(g)!;
  assert.equal(plan.how, "top of spine");
  assert.deepEqual(names(g, plan.head), ["chest"]);
  assert.equal(addSkeletalIdle(g).talk?.head, "top of spine");
});

test("a person's talk clip: the head nods, the arms gesture, the feet stay planted, and it loops in step with idle", async () => {
  const g = parseGlb(personGlb());
  const info = addSkeletalIdle(g);
  const out = writeGlb(g);
  await valid(out);
  assert.deepEqual(animationsOf(out), ["idle", "talk"]);
  assert.deepEqual(info.talk, { head: "chain", gestures: 2, tail: false, legs: 2 });
  const turn = (name: string, clip: string): number => turnOf(g, out, name, clip);
  assert.ok(turn("neck", "talk") > turn("neck", "idle") + 1.5 && turn("neck", "talk") < 8, `the head should nod: ${turn("neck", "talk")}`);
  assert.ok(turn("shoulderL", "talk") > turn("shoulderL", "idle") + 2 && turn("shoulderL", "talk") < 12, "the arms should gesture, lightly");
  assert.ok(turn("elbowR", "talk") > 4);
  for (const leg of ["thighL", "kneeL", "thighR", "kneeR"]) assert.ok(turn(leg, "talk") < 0.6, `${leg} should stay planted while talking`);
  // Both clips last the same and every bone the idle moves is in the talk clip, so the two can be cross-faded in step.
  const parsed = parseGlb(out);
  const [idle, talk] = parsed.json.animations;
  const last = (a: any): number => Math.max(...a.samplers.map((s: any) => parsed.json.accessors[s.input].max[0]));
  assert.equal(last(idle), last(talk));
  const targets = (a: any): string[] => a.channels.map((c: any) => `${c.target.node}/${c.target.path}`).sort();
  for (const t of targets(idle)) assert.ok(targets(talk).includes(t), `talk leaves out ${t}`);
  for (const c of talk.channels) {
    const v = channel(out, c.target.node, c.target.path, "talk");
    const dot = Math.abs(v[0].reduce((s, x, i) => s + x * v[v.length - 1][i], 0));
    if (c.target.path === "rotation") assert.ok(dot > 0.99999, "talk does not loop");
    else v[0].forEach((x, i) => assert.ok(Math.abs(x - v[v.length - 1][i]) < 1e-5, "talk does not loop"));
  }
});

test("an animal's talk clip: head and tail move more than in idle, legs stay planted", async () => {
  const g = parseGlb(animalGlb());
  const info = addSkeletalIdle(g);
  const out = writeGlb(g);
  await valid(out);
  assert.deepEqual(info.talk, { head: "chain", gestures: 0, tail: true, legs: 4 });
  assert.ok(turnOf(g, out, "neck", "talk") > turnOf(g, out, "neck", "idle") + 1);
  assert.ok(turnOf(g, out, "tail3", "talk") > turnOf(g, out, "tail3", "idle"));
  for (const leg of ["legFL", "legFR", "legBL", "legBR"]) assert.ok(turnOf(g, out, leg, "talk") < 0.6, `${leg} should stay planted`);
  assert.ok(Math.abs(turnOf(g, out, "spine", "talk") - turnOf(g, out, "spine", "idle")) < 0.01, "the trunk of a four-legged body does not rock");
});

test("a model with no skeleton talks too: it swells and nods about its pivot, and the clip loops", async () => {
  const g = parseGlb(boxGlb());
  addAmbientIdle(g, { clips: ["breathe"], pivot: "base" });
  const out = writeGlb(g);
  await valid(out);
  const pivot = parseGlb(out).json.scenes[0].nodes[0];
  const sc = channel(out, pivot, "scale", "talk"), idle = channel(out, pivot, "scale", "idle");
  const range = (v: number[][]): number => Math.max(...v.map((x) => x[1])) - Math.min(...v.map((x) => x[1]));
  assert.ok(range(sc) > range(idle) + 0.01 && range(sc) < 0.12, "a visible but gentle pulse");
  const rot = channel(out, pivot, "rotation", "talk");
  assert.ok(Math.max(...rot.map((q) => Math.abs(q[0]))) > 0.01, "it should nod");
  for (const v of [sc, rot]) v[0].forEach((x, i) => assert.ok(Math.abs(x - v[v.length - 1][i]) < 1e-5, "talk does not loop"));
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

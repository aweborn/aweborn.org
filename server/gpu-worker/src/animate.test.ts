/**
 * The animation baker, with no GPU: every output is checked by Khronos's own
 * glTF validator (no errors, at least one animation, named "idle").
 */
import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error the validator ships no types
import validator from "gltf-validator";
import { addAmbientIdle, addSkeletalIdle, animationsOf, CLIPS, parseGlb, rigLooksSane, writeGlb, type Glb } from "./animate.ts";
import { planMotion } from "./motion.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** A GLB built by hand: parts are appended to one byte chunk. */
function builder() {
  const json: any = { asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }] };
  let bin = Buffer.alloc(0);
  const view = (data: Buffer, target?: number): number => {
    const at = bin.length;
    bin = Buffer.concat([bin, data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
    json.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: data.length, ...(target ? { target } : {}) });
    return json.bufferViews.length - 1;
  };
  const floats = (v: number[]): Buffer => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeFloatLE(x, i * 4)); return b; };
  return {
    json,
    positions(p: number[][]): number {
      const min = [0, 1, 2].map((c) => Math.min(...p.map((v) => v[c]))), max = [0, 1, 2].map((c) => Math.max(...p.map((v) => v[c])));
      json.accessors.push({ bufferView: view(floats(p.flat()), 34962), componentType: 5126, count: p.length, type: "VEC3", min, max });
      return json.accessors.length - 1;
    },
    vec4(values: number[][], bytes: boolean): number {
      json.accessors.push({ bufferView: view(bytes ? Buffer.from(values.flat()) : floats(values.flat()), 34962), componentType: bytes ? 5121 : 5126, count: values.length, type: "VEC4" });
      return json.accessors.length - 1;
    },
    indices(ix: number[]): number {
      const b = Buffer.alloc(ix.length * 2); ix.forEach((x, i) => b.writeUInt16LE(x, i * 2));
      json.accessors.push({ bufferView: view(b, 34963), componentType: 5123, count: ix.length, type: "SCALAR" });
      return json.accessors.length - 1;
    },
    done: (): Buffer => writeGlb({ json, bin }),
  };
}

/** A box from (-1, 0, -1) to (1, 3, 1): three tall, standing on the ground. */
function boxGlb(): Buffer {
  const b = builder();
  const p = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => [c & 1 ? 1 : -1, c & 2 ? 3 : 0, c & 4 ? 1 : -1]);
  const POSITION = b.positions(p);
  const indices = b.indices([0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3]);
  b.json.meshes.push({ primitives: [{ attributes: { POSITION }, indices }] });
  b.json.nodes.push({ name: "box", mesh: 0 });
  b.json.scenes[0].nodes = [0];
  return b.done();
}

/**
 * A small four-legged animal: hips (root) → spine → chest → neck → head; a
 * three-bone tail off the hips; four legs of two bones each, down to the ground.
 * Each bone has a few vertices bound to it.
 */
function animalGlb(weights: "good" | "one-bone" = "good"): Buffer {
  const b = builder();
  //            name     parent  place in the world
  const bones: [string, number, number[]][] = [
    ["hips", -1, [0, 1, 0]], ["spine", 0, [0, 1.05, 0.5]], ["chest", 1, [0, 1.1, 1]], ["neck", 2, [0, 1.4, 1.3]], ["head", 3, [0, 1.6, 1.6]],
    ["tail1", 0, [0, 1.1, -0.4]], ["tail2", 5, [0, 1.2, -0.8]], ["tail3", 6, [0, 1.25, -1.2]],
    ["legFL", 2, [0.3, 0.6, 1]], ["footFL", 8, [0.3, 0, 1]], ["legFR", 2, [-0.3, 0.6, 1]], ["footFR", 10, [-0.3, 0, 1]],
    ["legBL", 0, [0.3, 0.6, 0]], ["footBL", 12, [0.3, 0, 0]], ["legBR", 0, [-0.3, 0.6, 0]], ["footBR", 14, [-0.3, 0, 0]],
  ];
  const first = 1; // node 0 is the mesh
  b.json.nodes.push({ name: "body", mesh: 0, skin: 0 });
  bones.forEach(([name, parent, at]) => {
    const from = parent < 0 ? [0, 0, 0] : bones[parent][2];
    b.json.nodes.push({ name, translation: at.map((v, i) => v - from[i]) });
  });
  bones.forEach(([, parent], i) => { if (parent >= 0) (b.json.nodes[first + parent].children ??= []).push(first + i); });
  const p: number[][] = [], joints: number[][] = [], w: number[][] = [], ix: number[] = [];
  bones.forEach(([, , at], i) => {
    const n = p.length;
    p.push([at[0] - 0.1, at[1], at[2]], [at[0] + 0.1, at[1], at[2]], [at[0], at[1] + 0.1, at[2] + 0.1]);
    for (let k = 0; k < 3; k++) { joints.push([weights === "good" ? i : 0, 0, 0, 0]); w.push([1, 0, 0, 0]); }
    ix.push(n, n + 1, n + 2);
  });
  b.json.meshes.push({ primitives: [{ attributes: { POSITION: b.positions(p), JOINTS_0: b.vec4(joints, true), WEIGHTS_0: b.vec4(w, false) }, indices: b.indices(ix) }] });
  // Bind matrices: each bone's place in the world, undone.
  const inverse = bones.flatMap(([, , at]) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -at[0], -at[1], -at[2], 1]);
  const data = Buffer.alloc(inverse.length * 4); inverse.forEach((x, i) => data.writeFloatLE(x, i * 4));
  const g: Glb = parseGlb(b.done());
  g.json.bufferViews.push({ buffer: 0, byteOffset: g.bin.length, byteLength: data.length });
  g.json.accessors.push({ bufferView: g.json.bufferViews.length - 1, componentType: 5126, count: bones.length, type: "MAT4" });
  g.bin = Buffer.concat([g.bin, data]);
  g.json.skins = [{ joints: bones.map((_, i) => first + i), skeleton: first, inverseBindMatrices: g.json.accessors.length - 1 }];
  g.json.scenes[0].nodes = [0, first];
  return writeGlb(g);
}

async function valid(buf: Buffer): Promise<any> {
  const report = await validator.validateBytes(new Uint8Array(buf));
  assert.equal(report.issues.numErrors, 0, JSON.stringify(report.issues.messages.filter((m: any) => m.severity === 0).slice(0, 5)));
  assert.ok(report.info.animationCount >= 1, "the file has no animation");
  return report;
}

/** An animation channel's values, read back from the file. */
function channel(buf: Buffer, node: number, path: string): number[][] {
  const g = parseGlb(buf);
  const a = g.json.animations[0];
  const ch = a.channels.find((c: any) => c.target.node === node && c.target.path === path);
  assert.ok(ch, `no ${path} channel on node ${node}`);
  const acc = g.json.accessors[a.samplers[ch.sampler].output], view = g.json.bufferViews[acc.bufferView];
  const n = acc.type === "VEC4" ? 4 : 3;
  return Array.from({ length: acc.count }, (_, i) => Array.from({ length: n }, (_, c) => g.bin.readFloatLE(view.byteOffset + (i * n + c) * 4)));
}

test("the fixtures themselves are valid glTF", async () => {
  for (const f of [boxGlb(), animalGlb()]) assert.equal((await validator.validateBytes(new Uint8Array(f))).issues.numErrors, 0);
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
  assert.equal(pick("the wizard's lantern"), "sway@top"); // the thing, not its owner
  assert.equal(pick("a brick wall"), "breathe@base"); // nothing matched: it still moves
  assert.equal(planMotion("a red fox", "auto", "off").rig, false);
  assert.equal(planMotion("a brick wall", "auto", "on").rig, true);
  assert.deepEqual(planMotion("anything", "sway+flicker@top").ambient, { clips: ["sway", "flicker"], pivot: "top" });
  assert.throws(() => planMotion("x", "dance"), /motion must be/);
  assert.throws(() => planMotion("x", "sway@left"), /pivot/);
  assert.throws(() => planMotion("x", "auto", "maybe"), /rig must be/);
});

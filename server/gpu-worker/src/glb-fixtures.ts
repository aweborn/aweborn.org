/**
 * Small GLB files built by hand, for tests: a box, and a four-legged animal
 * with a skeleton. Used by this package's tests and by anything that needs a
 * pretend 3D model.
 */
import { parseGlb, writeGlb, type Glb } from "./animate.ts";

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
export function boxGlb(): Buffer {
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
export function animalGlb(weights: "good" | "one-bone" = "good"): Buffer {
  //       name     parent  place in the world
  return skeletonGlb([
    ["hips", -1, [0, 1, 0]], ["spine", 0, [0, 1.05, 0.5]], ["chest", 1, [0, 1.1, 1]], ["neck", 2, [0, 1.4, 1.3]], ["head", 3, [0, 1.6, 1.6]],
    ["tail1", 0, [0, 1.1, -0.4]], ["tail2", 5, [0, 1.2, -0.8]], ["tail3", 6, [0, 1.25, -1.2]],
    ["legFL", 2, [0.3, 0.6, 1]], ["footFL", 8, [0.3, 0, 1]], ["legFR", 2, [-0.3, 0.6, 1]], ["footFR", 10, [-0.3, 0, 1]],
    ["legBL", 0, [0.3, 0.6, 0]], ["footBL", 12, [0.3, 0, 0]], ["legBR", 0, [-0.3, 0.6, 0]], ["footBR", 14, [-0.3, 0, 0]],
  ], weights);
}

/**
 * A person standing, facing +Z: a spine to a head, two arms, two legs. With "raised" the hands are
 * held above the head, where a careless reading would take an arm for the head.
 */
export function personGlb(arms: "down" | "raised" = "down"): Buffer {
  const hand = arms === "down" ? 0.9 : 2.1, elbow = arms === "down" ? 1.15 : 1.8;
  return skeletonGlb([
    ["hips", -1, [0, 1, 0]], ["spine", 0, [0, 1.2, 0]], ["chest", 1, [0, 1.4, 0]], ["neck", 2, [0, 1.55, 0]], ["head", 3, [0, 1.75, 0.02]],
    ["shoulderL", 2, [0.2, 1.45, 0]], ["elbowL", 5, [0.38, elbow, 0]], ["handL", 6, [0.45, hand, 0.05]],
    ["shoulderR", 2, [-0.2, 1.45, 0]], ["elbowR", 8, [-0.38, elbow, 0]], ["handR", 9, [-0.45, hand, 0.05]],
    ["thighL", 0, [0.12, 0.95, 0]], ["kneeL", 11, [0.13, 0.5, 0.02]], ["footL", 12, [0.13, 0, 0]],
    ["thighR", 0, [-0.12, 0.95, 0]], ["kneeR", 14, [-0.13, 0.5, 0.02]], ["footR", 15, [-0.13, 0, 0]],
  ]);
}

/** A skinned mesh on the bones given: [name, parent's place in the list or -1, place in the world]. */
export function skeletonGlb(bones: [string, number, number[]][], weights: "good" | "one-bone" = "good"): Buffer {
  const b = builder();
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

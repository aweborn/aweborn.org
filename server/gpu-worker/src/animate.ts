/**
 * Every 3D model the box makes leaves with a clip called "idle" (Alex, 2026-12-29:
 * "it's not fun to have the 3d model not come with animation. Even if it's
 * inanimate, there should be an animation to some effect").
 *
 * This file writes that clip into a GLB as ordinary glTF keyframes, so any
 * engine plays it. No GPU and no library: a GLB is a JSON chunk and a byte chunk.
 *
 *  - Ambient (addAmbientIdle): the whole model moves about a pivot. A small set
 *    of clips (bob, spin, sway, pulse, breathe, wobble, rattle, flicker) is mixed
 *    into one loop. The pivot matters: a tree sways from its base, a lantern
 *    from where it hangs.
 *  - Skeletal (addSkeletalIdle): for a model with a skeleton (the rigger's
 *    output). The trunk breathes, and every chain off it (head, tail, arms,
 *    ears) sways with the phase running down the chain; chains that reach the
 *    ground (legs) are left almost still so feet do not slide.
 *  - rigLooksSane: whether a rigger's output is worth animating at all. A rig
 *    that fails it gets the ambient clip instead.
 *
 * Models also carry a second clip, "talk" (Alex, 2026-12-31: "is there a way to
 * provide speaking animation by default for humanoid and mammal like creatures?",
 * then "we don't need lip sync for our needs"). It is body movement, not lip
 * sync: the head nods and the arms gesture (addSkeletalTalk), or the whole
 * thing pulses (addAmbientTalk). Its first and last frames are the rest pose
 * and every motion in it is a swing about rest, so an engine plays it ON TOP of
 * idle as an additive clip whose weight follows the voice's loudness: 0 in a
 * pause, 1 on a loud syllable.
 *
 * "flicker" is a quick irregular change of size, not of light: glTF's core
 * format cannot animate a material, and an extension would not play everywhere.
 */

// ---------- the container ----------

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Glb { json: any; bin: Buffer }

export class GlbError extends Error {}

const MAGIC = 0x46546c67, JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942;

export function parseGlb(buf: Buffer): Glb {
  if (buf.length < 20 || buf.readUInt32LE(0) !== MAGIC || buf.readUInt32LE(4) !== 2) throw new GlbError("not a GLB (glTF 2 binary) file");
  let at = 12, json: unknown, bin = Buffer.alloc(0);
  while (at + 8 <= buf.length) {
    const len = buf.readUInt32LE(at), type = buf.readUInt32LE(at + 4);
    const body = buf.subarray(at + 8, at + 8 + len);
    if (type === JSON_CHUNK) json = JSON.parse(body.toString("utf8"));
    else if (type === BIN_CHUNK) bin = Buffer.from(body);
    at += 8 + len;
  }
  if (!json || typeof json !== "object") throw new GlbError("the GLB has no JSON chunk");
  return { json, bin };
}

const pad4 = (n: number): number => (4 - (n % 4)) % 4;

export function writeGlb(g: Glb): Buffer {
  const bin = Buffer.concat([g.bin, Buffer.alloc(pad4(g.bin.length))]);
  if (bin.length) {
    g.json.buffers ??= [{ byteLength: 0 }];
    if (g.json.buffers[0].uri) throw new GlbError("the first buffer is an outside file, not the GLB's own bytes");
    g.json.buffers[0].byteLength = bin.length;
  }
  const text = Buffer.from(JSON.stringify(g.json), "utf8");
  const json = Buffer.concat([text, Buffer.alloc(pad4(text.length), 0x20)]);
  const head = Buffer.alloc(12);
  const chunk = (type: number, body: Buffer): Buffer => { const h = Buffer.alloc(8); h.writeUInt32LE(body.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, body]); };
  const parts = [head, chunk(JSON_CHUNK, json), ...(bin.length ? [chunk(BIN_CHUNK, bin)] : [])];
  head.writeUInt32LE(MAGIC, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(parts.reduce((n, p) => n + p.length, 0), 8);
  return Buffer.concat(parts);
}

/** Appends floats to the GLB's bytes and returns the new accessor's index. */
function addFloats(g: Glb, values: number[], type: "SCALAR" | "VEC3" | "VEC4", withRange = false): number {
  const comps = type === "SCALAR" ? 1 : type === "VEC3" ? 3 : 4;
  const start = g.bin.length + pad4(g.bin.length);
  const data = Buffer.alloc(values.length * 4);
  values.forEach((v, i) => data.writeFloatLE(v, i * 4));
  g.bin = Buffer.concat([g.bin, Buffer.alloc(start - g.bin.length), data]);
  g.json.buffers ??= [{ byteLength: 0 }];
  g.json.bufferViews ??= [];
  g.json.accessors ??= [];
  g.json.bufferViews.push({ buffer: 0, byteOffset: start, byteLength: data.length });
  const acc: any = { bufferView: g.json.bufferViews.length - 1, componentType: 5126, count: values.length / comps, type };
  if (withRange) { acc.min = [Math.min(...values)]; acc.max = [Math.max(...values)]; }
  g.json.accessors.push(acc);
  return g.json.accessors.length - 1;
}

const COMPS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const CT: Record<number, [number, (b: Buffer, o: number) => number, number]> = {
  5120: [1, (b, o) => b.readInt8(o), 127], 5121: [1, (b, o) => b.readUInt8(o), 255],
  5122: [2, (b, o) => b.readInt16LE(o), 32767], 5123: [2, (b, o) => b.readUInt16LE(o), 65535],
  5125: [4, (b, o) => b.readUInt32LE(o), 1], 5126: [4, (b, o) => b.readFloatLE(o), 1],
};

/** Reads an accessor's values. Null for what this file does not read (sparse, outside buffers). */
function reader(g: Glb, index: number | undefined): { count: number; comps: number; get(i: number, c: number): number } | null {
  const a = index === undefined ? undefined : g.json.accessors?.[index];
  const view = a && a.bufferView !== undefined ? g.json.bufferViews?.[a.bufferView] : undefined;
  const ct = a && CT[a.componentType];
  if (!a || !view || !ct || a.sparse || (view.buffer ?? 0) !== 0) return null;
  const comps = COMPS[a.type];
  const [size, read, norm] = ct;
  const stride = view.byteStride ?? size * comps;
  const base = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  if (base + stride * (a.count - 1) + size * comps > g.bin.length) return null;
  return { count: a.count, comps, get: (i, c) => { const v = read(g.bin, base + i * stride + c * size); return a.normalized ? v / norm : v; } };
}

// ---------- a little vector maths ----------

type V3 = [number, number, number];
type Q = [number, number, number, number]; // x y z w
type M4 = number[]; // column-major, as glTF writes it

const qmul = (a: Q, b: Q): Q => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qconj = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];
const qnorm = (q: Q): Q => { const l = Math.hypot(...q) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
const qaxis = (axis: V3, radians: number): Q => { const s = Math.sin(radians / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(radians / 2)]; };
const qrot = (q: Q, v: V3): V3 => { const r = qmul(qmul(q, [v[0], v[1], v[2], 0]), qconj(q)); return [r[0], r[1], r[2]]; };
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3, fallback: V3): V3 => { const l = len(a); return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : fallback; };
const DEG = Math.PI / 180, TAU = Math.PI * 2;

function trsMatrix(t: V3, q: Q, s: V3): M4 {
  const [x, y, z, w] = q;
  return [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}
function mmul(a: M4, b: M4): M4 {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
const mpoint = (m: M4, p: V3): V3 => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];

/** A node's own translation, rotation and scale. A node written as a matrix is rewritten as the three, since only those can be animated. */
function trs(node: any): { t: V3; q: Q; s: V3 } {
  if (Array.isArray(node.matrix)) {
    const m = node.matrix as M4;
    const s: V3 = [Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10])];
    const r = [m[0] / s[0], m[1] / s[0], m[2] / s[0], m[4] / s[1], m[5] / s[1], m[6] / s[1], m[8] / s[2], m[9] / s[2], m[10] / s[2]];
    const tr = r[0] + r[4] + r[8];
    let q: Q;
    if (tr > 0) { const k = Math.sqrt(tr + 1) * 2; q = [(r[5] - r[7]) / k, (r[6] - r[2]) / k, (r[1] - r[3]) / k, k / 4]; }
    else if (r[0] > r[4] && r[0] > r[8]) { const k = Math.sqrt(1 + r[0] - r[4] - r[8]) * 2; q = [k / 4, (r[1] + r[3]) / k, (r[6] + r[2]) / k, (r[5] - r[7]) / k]; }
    else if (r[4] > r[8]) { const k = Math.sqrt(1 + r[4] - r[0] - r[8]) * 2; q = [(r[1] + r[3]) / k, k / 4, (r[5] + r[7]) / k, (r[6] - r[2]) / k]; }
    else { const k = Math.sqrt(1 + r[8] - r[0] - r[4]) * 2; q = [(r[6] + r[2]) / k, (r[5] + r[7]) / k, k / 4, (r[1] - r[3]) / k]; }
    delete node.matrix;
    node.translation = [m[12], m[13], m[14]]; node.rotation = qnorm(q); node.scale = s;
  }
  return { t: (node.translation ?? [0, 0, 0]) as V3, q: (node.rotation ?? [0, 0, 0, 1]) as Q, s: (node.scale ?? [1, 1, 1]) as V3 };
}

interface World { matrix: M4[]; rotation: Q[]; parent: number[] }

/** Every node's place in the world at rest. */
function world(g: Glb): World {
  const nodes: any[] = g.json.nodes ?? [];
  const parent = new Array<number>(nodes.length).fill(-1);
  nodes.forEach((n, i) => (n.children ?? []).forEach((c: number) => { parent[c] = i; }));
  const matrix: M4[] = [], rotation: Q[] = [];
  const visit = (i: number, seen: Set<number>): void => {
    if (matrix[i] || seen.has(i)) return;
    seen.add(i);
    const { t, q, s } = trs(nodes[i]);
    const local = trsMatrix(t, q, s);
    if (parent[i] >= 0) { visit(parent[i], seen); matrix[i] = mmul(matrix[parent[i]], local); rotation[i] = qnorm(qmul(rotation[parent[i]], q)); }
    else { matrix[i] = local; rotation[i] = qnorm(q); }
  };
  nodes.forEach((_, i) => visit(i, new Set()));
  return { matrix, rotation, parent };
}

/** The box around everything drawn, in the world at rest. Null when nothing has a size. */
function bounds(g: Glb, w: World): { min: V3; max: V3 } | null {
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  (g.json.nodes ?? []).forEach((n: any, i: number) => {
    for (const p of g.json.meshes?.[n.mesh]?.primitives ?? []) {
      const a = g.json.accessors?.[p.attributes?.POSITION];
      if (!a?.min || !a?.max) continue;
      for (let c = 0; c < 8; c++) {
        const v = mpoint(w.matrix[i], [c & 1 ? a.max[0] : a.min[0], c & 2 ? a.max[1] : a.min[1], c & 4 ? a.max[2] : a.min[2]]);
        for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], v[k]); max[k] = Math.max(max[k], v[k]); }
      }
    }
  });
  return Number.isFinite(min[0]) && Number.isFinite(max[0]) ? { min, max } : null;
}

/** "idle" is always the first animation, so a viewer that plays the first one plays it; "talk" follows. */
function putClip(g: Glb, name: "idle" | "talk", channels: any[], samplers: any[]): void {
  const others = (g.json.animations ?? []).filter((a: any) => a?.name !== name);
  const clip = { name, channels, samplers };
  g.json.animations = name === "idle" ? [clip, ...others] : [...others.filter((a: any) => a?.name === "idle"), clip, ...others.filter((a: any) => a?.name !== "idle")];
}
const putIdle = (g: Glb, channels: any[], samplers: any[]): void => putClip(g, "idle", channels, samplers);

/** The node the ambient clips move: it sits on the pivot, above everything. Made once, found after that. */
function pivotNode(g: Glb, where: Pivot): { target: number; pivot: V3; height: number } {
  const scene = g.json.scenes?.[g.json.scene ?? 0];
  if (!scene?.nodes?.length) throw new GlbError("the GLB has no scene to animate");
  const nodes: any[] = g.json.nodes;
  const w = world(g);
  const box = bounds(g, w) ?? { min: [-0.5, -0.5, -0.5] as V3, max: [0.5, 0.5, 0.5] as V3 };
  const height = Math.max(1e-4, box.max[1] - box.min[1]);
  if (scene.nodes.length === 1 && nodes[scene.nodes[0]]?.name === "idle_pivot") return { target: scene.nodes[0], pivot: trs(nodes[scene.nodes[0]]).t, height };
  const pivot: V3 = [(box.min[0] + box.max[0]) / 2, where === "base" ? box.min[1] : where === "top" ? box.max[1] : (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2];
  // Two new nodes above everything: the outer one sits on the pivot and is the one that moves.
  nodes.push({ name: "idle_offset", translation: pivot.map((v) => -v), children: scene.nodes });
  nodes.push({ name: "idle_pivot", translation: pivot, children: [nodes.length - 1] });
  scene.nodes = [nodes.length - 1];
  return { target: nodes.length - 1, pivot, height };
}

// ---------- ambient: the whole model moves ----------

export const CLIPS = ["bob", "spin", "sway", "pulse", "breathe", "wobble", "rattle", "flicker"] as const;
export type Clip = (typeof CLIPS)[number];
export type Pivot = "base" | "top" | "center";

export interface AmbientPlan {
  /** One or two is the intent; more are mixed all the same. */
  clips: Clip[];
  /** What stays put: the foot of a tree, the hook of a lantern, the middle of a floating thing. */
  pivot: Pivot;
  /** 1 is the usual size of the motion; 0.25 to 3. */
  strength?: number;
}

export interface IdleInfo { tier: "ambient" | "rigged"; clips: string[]; seconds: number; keys: number; joints?: number }

export function addAmbientIdle(g: Glb, plan: AmbientPlan): IdleInfo {
  const clips = [...new Set(plan.clips)].filter((c) => (CLIPS as readonly string[]).includes(c));
  if (!clips.length) throw new GlbError("no clip to bake");
  const has = (c: Clip): boolean => clips.includes(c);
  const k = Math.min(3, Math.max(0.25, plan.strength ?? 1));
  const { target, pivot, height } = pivotNode(g, plan.pivot);

  const seconds = has("spin") ? 8 : 4; // every clip below repeats a whole number of times in this
  const fps = has("rattle") || has("flicker") ? 60 : 30;
  const keys = seconds * fps + 1;
  const times: number[] = [], tr: number[] = [], rot: number[] = [], sc: number[] = [];
  const hanging = plan.pivot === "top";
  for (let i = 0; i < keys; i++) {
    const t = i / fps;
    let y = 0, q: Q = [0, 0, 0, 1], sx = 1, sy = 1;
    if (has("bob")) y += height * 0.04 * k * Math.sin(TAU * t / 4);
    if (has("spin")) q = qmul(q, qaxis([0, 1, 0], TAU * t / seconds));
    if (has("sway")) {
      const a = (hanging ? 6 : 3.5) * k * DEG;
      q = qmul(q, qmul(qaxis([0, 0, 1], a * Math.sin(TAU * t / 4)), qaxis([1, 0, 0], a * 0.35 * Math.sin(TAU * t / 4 + Math.PI / 2))));
    }
    if (has("wobble")) q = qmul(q, qmul(qaxis([1, 0, 0], 3 * k * DEG * Math.sin(TAU * t / 2)), qaxis([0, 0, 1], 3 * k * DEG * Math.cos(TAU * t / 2))));
    if (has("rattle")) {
      // A short shake at the start of every four seconds, then rest.
      const u = t % 4, e = u < 0.7 ? Math.sin(Math.PI * u / 0.7) : 0;
      q = qmul(q, qmul(qaxis([0, 0, 1], 2.5 * k * DEG * e * Math.sin(TAU * 8 * u)), qaxis([1, 0, 0], 1.5 * k * DEG * e * Math.sin(TAU * 10 * u + 1))));
      y += height * 0.012 * k * e * Math.abs(Math.sin(TAU * 8 * u));
    }
    if (has("pulse")) { const p = 0.03 * k * Math.sin(TAU * t / 2); sx *= 1 + p; sy *= 1 + p; }
    if (has("breathe")) { const p = 0.02 * k * Math.sin(TAU * t / 4); sy *= 1 + p; sx *= 1 - p / 2; }
    if (has("flicker")) {
      const u = t / seconds;
      const p = 0.025 * k * (0.5 * Math.sin(TAU * 3 * u) + 0.3 * Math.sin(TAU * 7 * u + 1.3) + 0.2 * Math.sin(TAU * 13 * u + 2.1));
      sx *= 1 + p; sy *= 1 + p;
    }
    q = qnorm(q);
    times.push(t); tr.push(pivot[0], pivot[1] + y, pivot[2]); rot.push(...q); sc.push(sx, sy, sx);
  }
  const input = addFloats(g, times, "SCALAR", true);
  const channels: any[] = [], samplers: any[] = [];
  const add = (path: string, values: number[], type: "VEC3" | "VEC4"): void => {
    samplers.push({ input, output: addFloats(g, values, type), interpolation: "LINEAR" });
    channels.push({ sampler: samplers.length - 1, target: { node: target, path } });
  };
  if (has("bob") || has("rattle")) add("translation", tr, "VEC3");
  if (has("spin") || has("sway") || has("wobble") || has("rattle")) add("rotation", rot, "VEC4");
  if (has("pulse") || has("breathe") || has("flicker")) add("scale", sc, "VEC3");
  putIdle(g, channels, samplers);
  return { tier: "ambient", clips, seconds, keys };
}

// ---------- rigged: the skeleton moves ----------

interface Skeleton { joints: number[]; parent: Map<number, number>; children: Map<number, number[]>; roots: number[]; pos: Map<number, V3>; w: World }

function skeleton(g: Glb): Skeleton | null {
  const joints: number[] | undefined = g.json.skins?.[0]?.joints;
  if (!Array.isArray(joints) || !joints.length) return null;
  const w = world(g);
  const set = new Set(joints);
  const parent = new Map<number, number>(), children = new Map<number, number[]>(joints.map((j) => [j, []]));
  for (const j of joints) {
    let p = w.parent[j];
    while (p >= 0 && !set.has(p)) p = w.parent[p];
    if (p >= 0) { parent.set(j, p); children.get(p)!.push(j); }
  }
  const pos = new Map<number, V3>(joints.map((j) => [j, mpoint(w.matrix[j], [0, 0, 0])]));
  return { joints, parent, children, roots: joints.filter((j) => !parent.has(j)), pos, w };
}

export interface RigVerdict { ok: boolean; why?: string; joints: number; influencing: number }

/** Is this rig worth animating? A no sends the model to the ambient clip instead. */
export function rigLooksSane(g: Glb): RigVerdict {
  const bad = (why: string, joints = 0, influencing = 0): RigVerdict => ({ ok: false, why, joints, influencing });
  const sk = skeleton(g);
  if (!sk) return bad("no skeleton");
  const n = sk.joints.length;
  if (n < 4) return bad(`only ${n} bones`, n);
  if (n > 256) return bad(`${n} bones`, n);
  for (const p of sk.pos.values()) if (!p.every(Number.isFinite)) return bad("a bone has no finite position", n);

  let total = 0, skinned = 0, sumsOff = 0, sampled = 0;
  const dominant = new Array<number>(n).fill(0);
  for (const node of g.json.nodes ?? []) {
    for (const p of g.json.meshes?.[node.mesh]?.primitives ?? []) {
      const count: number = g.json.accessors?.[p.attributes?.POSITION]?.count ?? 0;
      total += count;
      if (node.skin === undefined || p.attributes?.JOINTS_0 === undefined || p.attributes?.WEIGHTS_0 === undefined) continue;
      const js = reader(g, p.attributes.JOINTS_0), ws = reader(g, p.attributes.WEIGHTS_0);
      if (!js || !ws || js.comps !== 4 || ws.comps !== 4) return bad("the skin weights cannot be read", n);
      skinned += count;
      const step = Math.max(1, Math.floor(js.count / 20000));
      for (let i = 0; i < js.count; i += step) {
        let sum = 0, best = -1, bestW = 0;
        for (let c = 0; c < 4; c++) {
          const wgt = ws.get(i, c), j = js.get(i, c);
          if (!Number.isFinite(wgt) || j < 0 || j >= n) return bad("a skin weight points nowhere", n);
          sum += wgt;
          if (wgt > bestW) { bestW = wgt; best = j; }
        }
        sampled++;
        if (Math.abs(sum - 1) > 0.05) sumsOff++;
        if (best >= 0) dominant[best]++;
      }
    }
  }
  const influencing = dominant.filter((d) => d > 0).length;
  if (!skinned || !sampled) return bad("no mesh is bound to the skeleton", n);
  if (skinned < total * 0.5) return bad("less than half of the mesh is bound to the skeleton", n, influencing);
  if (sumsOff > sampled * 0.02) return bad("skin weights do not add up to one", n, influencing);
  if (influencing < 3) return bad(`only ${influencing} bones move any of the mesh`, n, influencing);
  if (Math.max(...dominant) > sampled * 0.85) return bad("one bone holds almost the whole mesh", n, influencing);

  const box = bounds(g, sk.w);
  if (box) {
    const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
    for (const p of sk.pos.values()) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], p[c]); hi[c] = Math.max(hi[c], p[c]); }
    const ratio = len(sub(hi, lo)) / Math.max(1e-6, len(sub(box.max, box.min)));
    if (ratio < 0.3) return bad("the skeleton is much smaller than the mesh", n, influencing);
    if (ratio > 3) return bad("the skeleton is much larger than the mesh", n, influencing);
  }
  return { ok: true, joints: n, influencing };
}

/** What the idle and the talk clip both need to know about a skeleton whose bones have no names. */
interface Anatomy {
  sk: Skeleton; up: V3; floor: number; height: number;
  trunk: Set<number>;
  /** For a bone off the trunk: the bone where its chain leaves the trunk. */
  limbOf: Map<number, number>;
  /** Limbs that reach the ground and hold the body up. */
  legs: Set<number>;
  /** How many bones lie between this one and the trunk (or the root, for a trunk bone). */
  along(j: number): number;
  depth(j: number): number;
  direction(j: number): V3;
  reach(j: number): number;
}

function anatomy(g: Glb, sk: Skeleton): Anatomy {
  const { joints, parent, children, pos, w } = sk;
  const up: V3 = [0, 1, 0];
  const ys = [...pos.values()].map((p) => p[1]);
  const box = bounds(g, w);
  const floor = Math.min(...ys, box?.min[1] ?? Infinity);
  const height = Math.max(1e-4, Math.max(...ys, box?.max[1] ?? -Infinity) - floor);

  const size = new Map<number, number>();
  const count = (j: number): number => { const s = 1 + children.get(j)!.reduce((a, c) => a + count(c), 0); size.set(j, s); return s; };
  sk.roots.forEach(count);

  // The trunk: every bone that carries a large branching part of the body, and the bones above it.
  const trunk = new Set<number>(sk.roots);
  for (const j of joints) {
    if (children.get(j)!.length < 2 || size.get(j)! < joints.length * 0.25) continue;
    for (let p: number | undefined = j; p !== undefined; p = parent.get(p)) trunk.add(p);
  }
  const depthTo = (j: number, stop: (p: number) => boolean): number => { let d = 0; for (let p = parent.get(j); p !== undefined && !stop(p); p = parent.get(p)) d++; return d; };
  /** Which way a bone points: to its children, or onward from its parent at the end of a chain. */
  const direction = (j: number): V3 => {
    const cs = children.get(j)!;
    if (cs.length) { const m: V3 = [0, 0, 0]; cs.forEach((c) => pos.get(c)!.forEach((v, i) => { m[i] += v / cs.length; })); return unit(sub(m, pos.get(j)!), up); }
    const p = parent.get(j);
    return p === undefined ? up : unit(sub(pos.get(j)!, pos.get(p)!), up);
  };
  const reach = (j: number): number => { const p = parent.get(j); return p === undefined ? Infinity : len(sub(pos.get(j)!, pos.get(p)!)); };

  const limbOf = new Map<number, number>(), legs = new Set<number>();
  for (const j of joints) {
    if (trunk.has(j)) continue;
    let limb = j;
    for (let p = parent.get(limb); p !== undefined && !trunk.has(p); p = parent.get(p)) limb = p;
    limbOf.set(j, limb);
  }
  for (const limb of new Set(limbOf.values())) {
    let low = Infinity;
    const scan = (x: number): void => { low = Math.min(low, pos.get(x)![1]); children.get(x)!.forEach(scan); };
    scan(limb);
    if (low - floor < height * 0.12 && pos.get(limb)![1] - low > height * 0.15) legs.add(limb);
  }
  return { sk, up, floor, height, trunk, limbOf, legs, along: (j) => depthTo(j, (p) => trunk.has(p)), depth: (j) => depthTo(j, () => false), direction, reach };
}

/** Writes each moving bone's turn (given in the world, about rest) as that bone's own rotation keys. */
function bakeTurns(g: Glb, sk: Skeleton, moves: Map<number, (t: number) => Q>, times: number[], input: number, channels: any[], samplers: any[]): void {
  const nodes: any[] = g.json.nodes;
  for (const [j, move] of moves) {
    const rest = trs(nodes[j]).q, W = sk.w.rotation[j], Wi = qconj(W);
    const out: number[] = [];
    // In the world the bone turns by `move`; in its own frame that is rest · W⁻¹ · move · W.
    for (const t of times) out.push(...qnorm(qmul(rest, qmul(Wi, qmul(move(t), W)))));
    samplers.push({ input, output: addFloats(g, out, "VEC4"), interpolation: "LINEAR" });
    channels.push({ sampler: samplers.length - 1, target: { node: j, path: "rotation" } });
  }
}

/** A procedural idle on whatever skeleton the model has. Throws if there is none. */
export function addSkeletalIdle(g: Glb, strength = 1): IdleInfo {
  const sk = skeleton(g);
  if (!sk) throw new GlbError("the GLB has no skeleton");
  const k = Math.min(3, Math.max(0.25, strength));
  const { joints, parent, w } = sk;
  const nodes: any[] = g.json.nodes;
  const an = anatomy(g, sk);
  const { up, height, trunk } = an;

  // Each joint's sway, as angles about two world axes at time t.
  const moves = new Map<number, (t: number) => Q>();
  for (const j of joints) {
    if (parent.get(j) === undefined) continue; // a root only rises and falls (below)
    const side = unit(cross(an.direction(j), up), [1, 0, 0]);
    if (trunk.has(j)) {
      // Breathing: neighbours lean opposite ways, so the chest moves and the head stays where it was.
      const sign = an.depth(j) % 2 ? 1 : -1;
      moves.set(j, (t) => qaxis(side, sign * 1.2 * k * DEG * Math.sin(TAU * t / 4)));
      continue;
    }
    const limb = an.limbOf.get(j)!; // the bone where this chain leaves the trunk
    const along = an.along(j);
    if (along > 0 && an.reach(j) < height * 0.02) continue; // fingers and the like stay as they are
    const leg = an.legs.has(limb);
    const amp = (leg ? 0.25 : 2.2) * k * Math.min(1 + 0.4 * along, 2.2) * DEG;
    const order = joints.indexOf(limb);
    const phase = (order * 2.399) % TAU - 0.6 * along; // the golden angle spreads limbs apart; the lag runs down each chain
    const cycles = order % 2 ? 2 : 1;
    moves.set(j, (t) => qmul(qaxis(up, amp * Math.sin(TAU * cycles * t / 4 + phase)), qaxis(side, amp * 0.5 * Math.sin(TAU * cycles * t / 4 + phase + Math.PI / 2))));
  }

  const seconds = 4, fps = 30, keys = seconds * fps + 1;
  const times = Array.from({ length: keys }, (_, i) => i / fps);
  const input = addFloats(g, times, "SCALAR", true);
  const channels: any[] = [], samplers: any[] = [];
  bakeTurns(g, sk, moves, times, input, channels, samplers);
  for (const r of sk.roots) {
    // The whole body rises a little with the breath, straight up in the world.
    const rest = trs(nodes[r]).t;
    const p = w.parent[r];
    const lift = p >= 0 ? qrot(qconj(w.rotation[p]), up) : up;
    const out: number[] = [];
    for (const t of times) { const d = height * 0.003 * k * Math.sin(TAU * t / 4); out.push(rest[0] + lift[0] * d, rest[1] + lift[1] * d, rest[2] + lift[2] * d); }
    samplers.push({ input, output: addFloats(g, out, "VEC3"), interpolation: "LINEAR" });
    channels.push({ sampler: samplers.length - 1, target: { node: r, path: "translation" } });
  }
  putIdle(g, channels, samplers);
  return { tier: "rigged", clips: ["skeletal-idle"], seconds, keys, joints: joints.length };
}

// ---------- talk: the body speaks (no lip sync) ----------

export interface TalkInfo {
  tier: "ambient" | "rigged"; seconds: number; keys: number;
  /** Rigged only: the node taken for the head (or neck), and how it was found. */
  head?: number; headFrom?: "limb" | "trunk top";
  /** Rigged only: how many limbs gesture. */
  gesturing?: number;
}

const TALK_SECONDS = 3, TALK_FPS = 30;
/**
 * The rhythm of speech, roughly: two and three beats in the loop, so no two nods are alike.
 * Every term is a whole number of sine waves, so the clip starts and ends on the rest pose.
 */
const beat = (t: number, a = 2, b = 3): number => 0.62 * Math.sin(TAU * a * t / TALK_SECONDS) + 0.38 * Math.sin(TAU * b * t / TALK_SECONDS);

/**
 * Which bone is the head, on a skeleton with no names. Models leave the box facing +Z
 * (facing.py), so the head is the chain off the trunk that is not a leg and sits highest
 * and furthest forward: above the shoulders on a wizard, in front of the chest on a fox.
 * With no such chain, the highest bone of the trunk.
 */
export function findHead(g: Glb): { node: number; from: "limb" | "trunk top" } | null {
  const sk = skeleton(g);
  if (!sk) return null;
  const h = headOf(anatomy(g, sk));
  return h ? { node: h.node, from: h.from } : null;
}

function headOf(an: Anatomy): { node: number; from: "limb" | "trunk top" } | null {
  const { sk, floor, height } = an;
  const zs = [...sk.pos.values()].map((p) => p[2]);
  const midZ = (Math.min(...zs) + Math.max(...zs)) / 2, depthZ = Math.max(1e-4, Math.max(...zs) - Math.min(...zs), height * 0.25);
  let best: { node: number; score: number } | null = null;
  for (const limb of new Set(an.limbOf.values())) {
    if (an.legs.has(limb)) continue;
    const c: V3 = [0, 0, 0]; let n = 0;
    const scan = (x: number): void => { const p = sk.pos.get(x)!; c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; n++; sk.children.get(x)!.forEach(scan); };
    scan(limb);
    const score = (c[1] / n - floor) / height + 0.6 * (c[2] / n - midZ) / depthZ - 0.5 * Math.abs(c[0] / n - midX(sk)) / height; // arms sit off to the side; a head does not
    if (!best || score > best.score) best = { node: limb, score };
  }
  if (best) return { node: best.node, from: "limb" };
  let top = -1;
  for (const j of an.trunk) if (sk.parent.has(j) && (top < 0 || sk.pos.get(j)![1] > sk.pos.get(top)![1])) top = j;
  return top >= 0 ? { node: top, from: "trunk top" } : null;
}
const midX = (sk: Skeleton): number => { const xs = [...sk.pos.values()].map((p) => p[0]); return (Math.min(...xs) + Math.max(...xs)) / 2; };

/**
 * The speaking clip for a model with a skeleton: the head nods and tilts, the chest leans
 * with it, arms (or a tail) gesture a little, legs stay planted. Throws if there is no skeleton.
 */
export function addSkeletalTalk(g: Glb, strength = 1): TalkInfo {
  const sk = skeleton(g);
  if (!sk) throw new GlbError("the GLB has no skeleton");
  const k = Math.min(3, Math.max(0.25, strength));
  const an = anatomy(g, sk);
  const head = headOf(an);
  if (!head) throw new GlbError("the skeleton has nothing to nod");
  const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1]; // the model faces +Z: turning about +X tips the top forward

  const moves = new Map<number, (t: number) => Q>();
  // The head: a nod on the beat, a slower turn and tilt so it does not look like a metronome.
  moves.set(head.node, (t) => qmul(qaxis(Y, 3 * k * DEG * Math.sin(TAU * t / TALK_SECONDS)), qmul(qaxis(X, 7 * k * DEG * beat(t)), qaxis(Z, 1.8 * k * DEG * Math.sin(TAU * 2 * t / TALK_SECONDS)))));
  if (head.from === "limb") {
    // The next bone up the neck follows, a little late and a little less.
    for (const c of sk.children.get(head.node)!) if (an.reach(c) >= an.height * 0.02) moves.set(c, (t) => qaxis(X, 2.2 * k * DEG * beat(t, 3, 2)));
  }
  // The chest leans into the words.
  for (const j of an.trunk) if (sk.parent.has(j) && j !== head.node) moves.set(j, (t) => qaxis(X, 0.7 * k * DEG * beat(t)));
  // Arms, forelegs held off the ground, a tail: a small gesture each, out of step with one another.
  let gesturing = 0;
  for (const limb of new Set(an.limbOf.values())) {
    if (limb === head.node || an.legs.has(limb)) continue;
    gesturing++;
    const order = sk.joints.indexOf(limb), sign = order % 2 ? 1 : -1, a = 1 + (order % 2), b = 3 - (order % 2);
    moves.set(limb, (t) => qmul(qaxis(X, sign * 5 * k * DEG * beat(t, a, b)), qaxis(Z, sign * 1.5 * k * DEG * Math.sin(TAU * t / TALK_SECONDS))));
    for (const c of sk.children.get(limb)!) if (an.reach(c) >= an.height * 0.02) moves.set(c, (t) => qaxis(X, sign * 7 * k * DEG * beat(t, b, a)));
  }

  const keys = TALK_SECONDS * TALK_FPS + 1;
  const times = Array.from({ length: keys }, (_, i) => i / TALK_FPS);
  const input = addFloats(g, times, "SCALAR", true);
  const channels: any[] = [], samplers: any[] = [];
  bakeTurns(g, sk, moves, times, input, channels, samplers);
  putClip(g, "talk", channels, samplers);
  return { tier: "rigged", seconds: TALK_SECONDS, keys, head: head.node, headFrom: head.from, gesturing };
}

/**
 * The speaking clip for a model with no skeleton: it swells and tips a little on the beat,
 * about the same pivot its idle uses (a hanging thing from its hook, a standing one from its foot).
 */
export function addAmbientTalk(g: Glb, where: Pivot, strength = 1): TalkInfo {
  const k = Math.min(3, Math.max(0.25, strength));
  const { target } = pivotNode(g, where);
  const keys = TALK_SECONDS * TALK_FPS + 1;
  const times: number[] = [], rot: number[] = [], sc: number[] = [];
  for (let i = 0; i < keys; i++) {
    const t = i / TALK_FPS, b = beat(t);
    times.push(t);
    rot.push(...qnorm(qmul(qaxis([1, 0, 0], 2.5 * k * DEG * b), qaxis([0, 0, 1], 1.5 * k * DEG * Math.sin(TAU * t / TALK_SECONDS)))));
    const p = 0.035 * k * b;
    sc.push(1 + p * 0.6, 1 + p, 1 + p * 0.6);
  }
  const input = addFloats(g, times, "SCALAR", true);
  const samplers = [{ input, output: addFloats(g, rot, "VEC4"), interpolation: "LINEAR" }, { input, output: addFloats(g, sc, "VEC3"), interpolation: "LINEAR" }];
  const channels = [{ sampler: 0, target: { node: target, path: "rotation" } }, { sampler: 1, target: { node: target, path: "scale" } }];
  putClip(g, "talk", channels, samplers);
  return { tier: "ambient", seconds: TALK_SECONDS, keys };
}

/** How many animations a GLB carries, and their names. */
export function animationsOf(buf: Buffer): string[] {
  return (parseGlb(buf).json.animations ?? []).map((a: any) => String(a?.name ?? ""));
}

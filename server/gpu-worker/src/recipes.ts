/**
 * Recipes: one JSON file per thing the box can make (recipes/<name>.json).
 * A recipe is a ComfyUI graph in API form with {{placeholders}}, the inputs a
 * caller may set, the weight files it needs, and the node its result comes from.
 * Changing what a model does is a change to a file in this repository.
 */
import { randomInt } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export type InputSpec =
  | { type: "string"; max: number; default?: string }
  | { type: "int"; min: number; max: number; default?: number | "random" };

export interface Recipe {
  name: string;
  kind: string;
  models: string[];
  inputs: Record<string, InputSpec>;
  output: { node: string; contentType: string };
  workflow: Record<string, { class_type: string; inputs: Record<string, unknown> }>;
  /**
   * Only for kind "model3d" (model3d.ts), which has no graph of its own: the
   * picture recipe that draws its reference picture, and the words put around
   * the caller's prompt for it ({{prompt}}; `wrapRig` when the model is to be rigged, `wrapAdult` for an 18+ model).
   */
  picture?: { recipe: string; wrap: string; wrapRig?: string; wrapAdult?: string };
}

export class RecipeError extends Error {}

const NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function loadRecipes(dir: string): Map<string, Recipe> {
  const out = new Map<string, Recipe>();
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const r = JSON.parse(readFileSync(join(dir, f), "utf8")) as Recipe;
    if (r.inputs?.job) throw new RecipeError(`recipe ${f}: "job" is the worker's own placeholder, not an input`);
    if (!NAME_RE.test(r.name) || `${r.name}.json` !== f) throw new RecipeError(`recipe ${f}: its name must match its file name`);
    if (r.kind === "model3d") {
      for (const k of ["prompt", "seed", "motion", "rig"]) if (!r.inputs?.[k]) throw new RecipeError(`recipe ${f}: a model3d recipe takes prompt, seed, motion and rig`);
      for (const w of [r.picture?.wrap, r.picture?.wrapRig ?? "{{prompt}}", r.picture?.wrapAdult ?? "{{prompt}}"]) if (!w?.includes("{{prompt}}")) throw new RecipeError(`recipe ${f}: picture.wrap must hold {{prompt}}`);
      out.set(r.name, r);
      continue;
    }
    if (!r.workflow?.[r.output?.node]) throw new RecipeError(`recipe ${f}: output node ${r.output?.node} is not in the graph`);
    for (const used of placeholders(r.workflow)) {
      if (used === "job") continue; // the worker's own: the job's id (see fill)
      if (!r.inputs[used]) throw new RecipeError(`recipe ${f}: {{${used}}} is used but not listed under inputs`);
    }
    out.set(r.name, r);
  }
  for (const r of out.values()) {
    if (r.kind !== "model3d") continue;
    const p = out.get(r.picture!.recipe);
    if (p?.kind !== "image" || !p.inputs.prompt || !p.inputs.seed) throw new RecipeError(`recipe ${r.name}.json: its picture recipe "${r.picture!.recipe}" is not a picture recipe here`);
  }
  return out;
}

function placeholders(v: unknown, found = new Set<string>()): Set<string> {
  if (typeof v === "string") for (const m of v.matchAll(/\{\{(\w+)\}\}/g)) found.add(m[1]);
  else if (Array.isArray(v)) v.forEach((x) => placeholders(x, found));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => placeholders(x, found));
  return found;
}

/** Checks a caller's inputs against the recipe and fills in defaults. Unknown keys are refused. */
export function resolveInputs(recipe: Recipe, given: Record<string, unknown>): Record<string, string | number> {
  for (const k of Object.keys(given)) if (!recipe.inputs[k]) throw new RecipeError(`unknown input: ${k}`);
  const out: Record<string, string | number> = {};
  for (const [k, spec] of Object.entries(recipe.inputs)) {
    let v = given[k] ?? spec.default;
    if (spec.type === "string") {
      if (typeof v !== "string" || !v.trim()) throw new RecipeError(`${k} is required`);
      if (v.length > spec.max) throw new RecipeError(`${k} is longer than ${spec.max} characters`);
      out[k] = v;
    } else {
      if (v === "random") v = randomInt(spec.min, Math.min(spec.max, 2 ** 47));
      if (typeof v !== "number" || !Number.isInteger(v)) throw new RecipeError(`${k} must be a whole number`);
      if (v < spec.min || v > spec.max) throw new RecipeError(`${k} must be between ${spec.min} and ${spec.max}`);
      out[k] = v;
    }
  }
  return out;
}

/**
 * The graph with every placeholder filled. A value that is exactly "{{name}}"
 * takes the input's own type (so a seed stays a number); a placeholder inside
 * longer text is spliced in as text. {{job}} is the job's id: put it in the
 * save node's file name, so that node always runs. Without it ComfyUI answers
 * a repeat of the same inputs from its cache, pointing at a file the worker
 * has already deleted (found on the first box, 2026-12-28).
 */
export function fill(recipe: Recipe, given: Record<string, string | number>, job = "job"): Recipe["workflow"] {
  const inputs: Record<string, string | number> = { ...given, job };
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      const whole = /^\{\{(\w+)\}\}$/.exec(v);
      if (whole) return inputs[whole[1]];
      return v.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(inputs[k]));
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(recipe.workflow) as Recipe["workflow"];
}

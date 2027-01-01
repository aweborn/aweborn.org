/**
 * Bakes "idle" and "talk" into a GLB that is already on disk, with no GPU:
 *   npx tsx src/rebake.ts in.glb out.glb [base|top|center]
 * A model with a sane skeleton gets the skeletal clips; anything else the ambient
 * ones about the named pivot (base if not given). For re-baking samples made
 * before a clip existed, and for looking at a change to the baker.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { addAmbientIdle, addAmbientTalk, addSkeletalIdle, addSkeletalTalk, animationsOf, parseGlb, rigLooksSane, writeGlb, type Pivot } from "./animate.ts";

const [from, to, pivot = "base"] = process.argv.slice(2);
if (!from || !to || !["base", "top", "center"].includes(pivot)) { console.error("usage: tsx src/rebake.ts in.glb out.glb [base|top|center]"); process.exit(2); }
const g = parseGlb(readFileSync(from));
const rig = rigLooksSane(g);
let said: string;
if (rig.ok) {
  addSkeletalIdle(g);
  let talk;
  try { talk = addSkeletalTalk(g); } catch { talk = addAmbientTalk(g, "base"); }
  said = `rigged, ${rig.joints} bones; talk ${talk.tier}${talk.head !== undefined ? `, head is node ${talk.head} "${g.json.nodes[talk.head].name ?? ""}" (${talk.headFrom}), ${talk.gesturing} limbs gesture` : ""}`;
} else {
  // Keep the pivot an earlier bake chose, if there is one.
  const had = (g.json.animations ?? []).find((a: { name?: string }) => a.name === "idle");
  if (!had) addAmbientIdle(g, { clips: ["breathe"], pivot: pivot as Pivot });
  addAmbientTalk(g, pivot as Pivot);
  said = `no usable skeleton (${rig.why}); ambient`;
}
const out = writeGlb(g);
writeFileSync(to, out);
console.log(`${to}: ${said}; clips ${animationsOf(out).join(", ")}`);

/**
 * The `model3d` kind of recipe: a prompt in, an animated GLB out.
 *
 *   1. the prompt becomes a reference picture (the picture recipe, through ComfyUI)
 *   2. the picture becomes a textured mesh (TRELLIS, as its own process: model3d/shape.py)
 *   3. creatures and characters get a skeleton (SkinTokens, as its own process)
 *   4. every model gets a clip called "idle" (animate.ts): skeletal if the rig
 *      passed its check, ambient if there is no rig or it was refused
 *
 * The card is shared: ComfyUI lets go of its weights and the judge is stopped
 * for the length of steps 2 and 3, then started again. Nothing is kept: the
 * picture and the meshes live in a temporary folder that is removed when the
 * job ends, and no log line carries the prompt.
 *
 * Off unless the box was given MODEL3D_DIR (main.ts): without it the worker
 * refuses the recipe.
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addAmbientIdle, addSkeletalIdle, parseGlb, rigLooksSane, writeGlb, type IdleInfo } from "./animate.ts";
import type { MotionPlan } from "./motion.ts";

export interface ShapeResult { glb: Buffer; peakVramMb: number; faces?: number; vertices?: number; seconds?: Record<string, number> }
export interface RigResult { glb: Buffer; peakVramMb: number }

/** What the box can do for a 3D job. Tests hand in pretend ones. */
export interface Model3dTools {
  /** Clears the card of everything but ComfyUI (which the worker clears itself): stops the judge. */
  takeCard(): Promise<void>;
  /** Puts back what takeCard stopped. Always called, whatever happened in between. */
  releaseCard(): Promise<void>;
  shape(png: Buffer, seed: number): Promise<ShapeResult>;
  rig(glb: Buffer): Promise<RigResult>;
  /** Five pictures of a finished GLB (front, back, both three-quarters, and a closer one of the head and shoulders), for the 18+ check. Unset: 18+ models are refused. */
  views?(glb: Buffer): Promise<Buffer[]>;
}

export interface Model3dDetail {
  /** Seconds per stage. */
  stages: Record<string, number>;
  /** Most memory in use on the card during a stage, MB. */
  peakVramMb: Record<string, number>;
  idle: IdleInfo;
  /** Which rule picked the motion (motion.ts). */
  rule: string;
  /** "ok", "not tried", or why the rig was not used. */
  rig: string;
  faces?: number;
}

/** Steps 2 to 4. The caller has the picture and has already cleared ComfyUI's weights. */
export async function buildModel(tools: Model3dTools, png: Buffer, seed: number, plan: MotionPlan, now: () => number = Date.now): Promise<{ glb: Buffer; detail: Model3dDetail }> {
  const stages: Record<string, number> = {}, peakVramMb: Record<string, number> = {};
  const timed = async <T>(name: string, f: () => Promise<T>): Promise<T> => {
    const t = now();
    try { return await f(); } finally { stages[name] = Math.round((now() - t) / 100) / 10; }
  };
  let shaped: ShapeResult, rigged: Buffer | null = null, rig = "not tried";
  await tools.takeCard();
  try {
    shaped = await timed("shape", () => tools.shape(png, seed));
    peakVramMb.shape = shaped.peakVramMb;
    if (plan.rig) {
      try {
        const r = await timed("rig", () => tools.rig(shaped.glb));
        peakVramMb.rig = r.peakVramMb;
        const verdict = rigLooksSane(parseGlb(r.glb));
        if (verdict.ok) { rigged = r.glb; rig = "ok"; } else rig = `refused: ${verdict.why}`;
      } catch (err) {
        // The rigger's own words can name files but never the prompt, which it is not given.
        rig = `failed: ${(err instanceof Error ? err.message : "error").slice(0, 200)}`;
      }
    }
  } finally {
    await tools.releaseCard().catch(() => {});
  }
  const t = now();
  let idle: IdleInfo, out: Buffer;
  try {
    if (!rigged) throw new Error("no rig");
    const g = parseGlb(rigged);
    idle = addSkeletalIdle(g);
    out = writeGlb(g);
  } catch (err) {
    if (rigged) rig = `refused: ${err instanceof Error ? err.message : "the skeletal idle could not be baked"}`;
    const g = parseGlb(shaped.glb);
    idle = addAmbientIdle(g, plan.ambient);
    out = writeGlb(g);
  }
  stages.animate = Math.round((now() - t) / 100) / 10;
  return { glb: out, detail: { stages, peakVramMb, idle, rule: plan.why, rig, faces: shaped.faces } };
}

// ---------- the real box ----------

export interface BoxToolsOptions {
  /** Where box/setup-model3d.sh installed things (/opt/model3d). */
  dir: string;
  /** This repository's model3d folder (shape.py). */
  scripts: string;
  /** Whether a judge runs on this box and must make room. */
  judge: boolean;
  /** The judge's own address (JUDGE_URL). When set, giving the card back waits until the judge answers again. */
  judgeUrl?: string;
  timeoutMs?: number;
  log?: (line: string) => void;
}

/** Runs a command to its end. Rejects with the tail of what it wrote if it fails. Samples the card's memory once a second. */
function run(cmd: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv; timeoutMs: number }): Promise<{ peakVramMb: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: opts.cwd, env: opts.env ?? process.env, stdio: ["ignore", "pipe", "pipe"] });
    let tail = "", peak = 0;
    const keep = (d: Buffer): void => { tail = (tail + d.toString("utf8")).slice(-1500); };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const sample = setInterval(() => {
      const smi = spawn("nvidia-smi", ["--query-gpu=memory.used", "--format=csv,noheader,nounits"], { stdio: ["ignore", "pipe", "ignore"] });
      let s = "";
      smi.stdout.on("data", (d: Buffer) => { s += d.toString(); });
      smi.on("close", () => { const v = Number(s.trim().split("\n")[0]); if (v > peak) peak = v; });
      smi.on("error", () => {});
    }, 1000);
    const timer = setTimeout(() => child.kill("SIGKILL"), opts.timeoutMs);
    const end = (): void => { clearInterval(sample); clearTimeout(timer); };
    child.on("error", (err) => { end(); reject(err); });
    child.on("close", (code, signal) => {
      end();
      if (code === 0) resolve({ peakVramMb: peak });
      else reject(new Error(`${signal ? `stopped (${signal})` : `exit ${code}`}: ${tail.trim().split("\n").slice(-3).join(" | ")}`));
    });
  });
}

export function boxTools(o: BoxToolsOptions): Model3dTools {
  const timeoutMs = o.timeoutMs ?? 10 * 60_000;
  const log = o.log ?? ((l: string) => console.log(l));
  const inTemp = async <T>(f: (dir: string) => Promise<T>): Promise<T> => {
    const dir = await mkdtemp(join(tmpdir(), "aweborn-3d-"));
    try { return await f(dir); } finally { await rm(dir, { recursive: true, force: true }); }
  };
  // The two commands box/setup-model3d.sh lets the worker's user run as root.
  const judge = (verb: "stop" | "start"): Promise<void> =>
    !o.judge ? Promise.resolve() : run("sudo", ["-n", "/usr/bin/systemctl", verb, "aweborn-judge.service"], { timeoutMs: 60_000 }).then(
      () => undefined,
      (err) => log(`[model3d] could not ${verb} the judge: ${err instanceof Error ? err.message : "error"}`),
    );
  return {
    takeCard: () => judge("stop"),
    // An 18+ model is checked right after this, so the judge must be answering again, not merely started.
    releaseCard: async () => {
      await judge("start");
      if (!o.judge || !o.judgeUrl) return;
      const health = `${o.judgeUrl.replace(/\/$/, "")}/health`;
      for (let i = 0; i < 90; i++) {
        if (await fetch(health, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false)) return;
        await new Promise((r) => setTimeout(r, 1000));
      }
      log("[model3d] the judge did not answer within 90 s of being started");
    },

    // No card: model3d/views.py scatters points over the surface and draws them, lit like a statue in a studio (a few seconds on the box's processor).
    views: (glb) => inTemp(async (dir) => {
      await writeFile(join(dir, "in.glb"), glb);
      await run(join(o.dir, "trellis-venv/bin/python"), [join(o.scripts, "views.py"), "--glb", join(dir, "in.glb"), "--out", join(dir, "views")], { timeoutMs: 120_000 });
      return Promise.all([0, 1, 2, 3, 4].map((i) => readFile(join(dir, "views", `view${i}.png`))));
    }),

    shape: (png, seed) => inTemp(async (dir) => {
      await writeFile(join(dir, "in.png"), png);
      const { peakVramMb } = await run(join(o.dir, "trellis-venv/bin/python"), [join(o.scripts, "shape.py"), "--image", join(dir, "in.png"), "--out", join(dir, "out.glb"), "--seed", String(seed % 2 ** 31), "--stats", join(dir, "stats.json")], {
        env: { ...process.env, MODEL3D_DIR: o.dir }, timeoutMs,
      });
      const stats = JSON.parse(await readFile(join(dir, "stats.json"), "utf8")) as { faces?: number; vertices?: number; seconds?: Record<string, number>; peakVramMb?: number };
      // The once-a-second sample misses short peaks; the script's own count (what PyTorch held at most) does not.
      return { glb: await readFile(join(dir, "out.glb")), peakVramMb: Math.max(peakVramMb, stats.peakVramMb ?? 0), faces: stats.faces, vertices: stats.vertices, seconds: stats.seconds };
    }),

    rig: (glb) => inTemp(async (dir) => {
      await writeFile(join(dir, "in.glb"), glb);
      // --use_transfer: the weights go onto our own mesh, so its texture and shape are kept.
      const { peakVramMb } = await run(join(o.dir, "skintokens-venv/bin/python"), ["demo.py", "--input", join(dir, "in.glb"), "--output", join(dir, "out.glb"), "--use_transfer"], {
        cwd: join(o.dir, "SkinTokens"), env: { ...process.env, HF_HUB_OFFLINE: "1" }, timeoutMs,
      });
      // It prints an error and still exits 0 when its export fails, so the file is the proof.
      const out = await readFile(join(dir, "out.glb")).catch(() => { throw new Error("the rigger wrote no file"); });
      return { glb: out, peakVramMb };
    }),
  };
}

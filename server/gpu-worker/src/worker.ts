/**
 * The worker: takes jobs, runs them one at a time through ComfyUI, hands the
 * bytes back, and says when the box has been quiet long enough to sleep.
 *
 *  - One job at a time, one set of large weights on the card at a time. When
 *    the next job's recipe needs different weights, the card is cleared first.
 *  - Nothing is kept: a result lives in memory until it is collected (or for
 *    ten minutes), and its file and ComfyUI's record of the prompt are removed
 *    as soon as the bytes are read.
 *  - Nothing a player wrote is logged: log lines carry ids, recipe names,
 *    seconds and sizes.
 */
import type { Comfy, ComfyFile } from "./comfy.ts";
import type { Meter } from "./meter.ts";
import { frame, type Check } from "./adult.ts";
import { fill, resolveInputs, RecipeError, type Recipe } from "./recipes.ts";

export type JobStatus = "queued" | "running" | "done" | "failed";

export interface Job {
  id: string;
  recipe: string;
  status: JobStatus;
  error?: string;
  /** Seconds the card worked on it (what a draw is priced from). */
  seconds?: number;
  bytes?: number;
  contentType?: string;
  /** An 18+ picture: the box framed its prompt and checked the result (adult.ts). */
  adult?: boolean;
}

interface Held extends Job {
  inputs: Record<string, string | number>;
  result?: Buffer;
  doneAt?: number;
}

export interface WorkerOptions {
  comfy: Comfy;
  recipes: Map<string, Recipe>;
  /** Quiet time before onIdle is called. */
  idleMs: number;
  /** Called once when the box has had nothing to do for idleMs (main.ts shuts the machine down). */
  onIdle?: () => void;
  /** The month's awake time and its cap (meter.ts). Unset: no cap. */
  meter?: Meter;
  /** Called once when the month's awake hours are used up (main.ts marks the box and shuts it down). */
  onCapped?: () => void;
  /** How long a capped box stays up so a caller can hear why, before onCapped. */
  capLingerMs?: number;
  /** The judge every 18+ picture must pass before it is handed over (adult.ts). Unset: 18+ jobs are refused. */
  adultCheck?: Check;
  jobTimeoutMs?: number;
  resultTtlMs?: number;
  maxQueued?: number;
  log?: (line: string) => void;
  now?: () => number;
}

export class WorkerError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

export function createWorker(o: WorkerOptions) {
  const now = o.now ?? Date.now;
  const log = o.log ?? ((l: string) => console.log(l));
  const jobTimeoutMs = o.jobTimeoutMs ?? 10 * 60_000;
  const resultTtlMs = o.resultTtlMs ?? 10 * 60_000;
  const maxQueued = o.maxQueued ?? 50;

  const jobs = new Map<string, Held>();
  const queue: string[] = [];
  let running: string | null = null;
  let loaded: string | null = null; // the weights on the card, as a recipe's model list
  let lastActive = now();
  let idleFired = false;
  const capLingerMs = o.capLingerMs ?? 60_000;
  let cappedAt: number | null = null;
  let capFired = false;
  const CAPPED = "this month's GPU hours are used up";

  const view = (j: Held): Job => ({ id: j.id, recipe: j.recipe, status: j.status, error: j.error, seconds: j.seconds, bytes: j.bytes, contentType: j.contentType, adult: j.adult });

  function touch(): number {
    lastActive = now();
    idleFired = false;
    return o.idleMs;
  }

  function sweep(): void {
    for (const [id, j] of jobs) {
      if ((j.status === "done" || j.status === "failed") && j.doneAt !== undefined && now() - j.doneAt > resultTtlMs) jobs.delete(id);
    }
  }

  async function run(j: Held): Promise<void> {
    const recipe = o.recipes.get(j.recipe)!;
    const weights = recipe.models.join("|");
    if (loaded !== null && loaded !== weights) {
      log(`[worker] ${j.id}: clearing the card for ${recipe.name}`);
      await o.comfy.free();
    }
    loaded = weights;
    const started = now();
    let promptId: string | null = null;
    let files: ComfyFile[] = [];
    let error: string | undefined;
    try {
      promptId = await o.comfy.queue(fill(recipe, j.inputs, j.id));
      files = await o.comfy.wait(promptId, recipe.output.node, jobTimeoutMs);
      const made = await o.comfy.read(files[0]);
      if (j.adult) {
        // Fails closed: no judge, a judge that throws, or anything but a clear pass, and the picture is dropped here.
        const v = o.adultCheck ? await o.adultCheck(made).catch(() => ({ ok: false, why: "the check did not answer" })) : { ok: false, why: "no check is installed" };
        if (!v.ok) throw new Error(`refused by the output check: ${v.why ?? "refused"}`);
      }
      j.result = made;
      j.bytes = j.result.length;
      j.contentType = recipe.output.contentType;
    } catch (err) {
      error = err instanceof Error ? err.message : "failed";
    } finally {
      if (promptId) await o.comfy.forget(promptId, files);
    }
    j.seconds = Math.round((now() - started) / 100) / 10;
    j.doneAt = now();
    j.inputs = {}; // the prompt is not kept once the job is over
    j.error = error;
    j.status = error ? "failed" : "done"; // last: a caller who sees "done" sees everything else too
    log(`[worker] ${j.id}: ${j.status} recipe=${j.recipe} seconds=${j.seconds}${j.bytes ? ` bytes=${j.bytes}` : ""}${j.error ? ` error=${j.error}` : ""}`);
  }

  async function pump(): Promise<void> {
    if (running) return;
    const id = queue.shift();
    if (!id) return;
    const j = jobs.get(id);
    if (!j) return void pump();
    running = id;
    j.status = "running";
    touch();
    try { await run(j); } finally {
      running = null;
      touch();
      void pump();
    }
  }

  const timer = setInterval(() => {
    sweep();
    if (o.meter) {
      o.meter.tick();
      if (!o.meter.capped()) { cappedAt = null; capFired = false; }
      else {
        if (cappedAt === null) {
          cappedAt = now();
          const i = o.meter.info();
          log(`[worker] the cap is reached: ${i.awakeHours} of ${i.capHours} awake hours in ${i.month}. Refusing work.`);
        }
        // What is running finishes; what is waiting does not start.
        for (const id of queue.splice(0)) {
          const j = jobs.get(id);
          if (j) { j.status = "failed"; j.error = CAPPED; j.inputs = {}; j.doneAt = now(); }
        }
        if (!capFired && !running && now() - cappedAt >= capLingerMs) {
          capFired = true;
          o.onCapped?.();
        }
        return;
      }
    }
    if (!o.onIdle || idleFired || running || queue.length) return;
    if (now() - lastActive >= o.idleMs) {
      idleFired = true;
      log(`[worker] quiet for ${Math.round(o.idleMs / 60_000)} minutes: asking the box to sleep`);
      o.onIdle();
    }
  }, Math.min(15_000, Math.max(25, Math.floor(Math.min(o.idleMs, o.meter ? capLingerMs : o.idleMs) / 4))));
  timer.unref();

  return {
    touch,

    submit(body: { id?: unknown; recipe?: unknown; inputs?: unknown; adult?: unknown }): Job {
      const { id, recipe: name } = body;
      if (typeof id !== "string" || !ID_RE.test(id)) throw new WorkerError(400, "id must be 1 to 80 letters, digits, _ or -");
      const existing = jobs.get(id);
      if (existing) return view(existing); // asking twice is safe: the caller may have restarted
      const recipe = typeof name === "string" ? o.recipes.get(name) : undefined;
      if (!recipe) throw new WorkerError(404, "unknown recipe");
      if (o.meter?.capped()) throw new WorkerError(503, CAPPED);
      if (queue.length >= maxQueued) throw new WorkerError(503, "the queue is full");
      let inputs: Record<string, string | number>;
      try {
        inputs = resolveInputs(recipe, (body.inputs ?? {}) as Record<string, unknown>);
      } catch (err) {
        if (err instanceof RecipeError) throw new WorkerError(400, err.message);
        throw err;
      }
      const adult = body.adult === true;
      if (body.adult !== undefined && typeof body.adult !== "boolean") throw new WorkerError(400, "adult must be true or false");
      if (adult) {
        if (recipe.kind !== "image" || typeof inputs.prompt !== "string") throw new WorkerError(400, "18+ is for pictures made from a prompt");
        if (!o.adultCheck) throw new WorkerError(503, "18+ pictures are off on this box: no output check is installed");
        inputs.prompt = frame(inputs.prompt); // the box's own words around the caller's
      }
      const j: Held = { id, recipe: recipe.name, status: "queued", inputs, ...(adult ? { adult } : {}) };
      jobs.set(id, j);
      queue.push(id);
      touch();
      void pump();
      return view(j);
    },

    status(id: string): Job | null {
      const j = jobs.get(id);
      return j ? view(j) : null;
    },

    file(id: string): { bytes: Buffer; contentType: string } | null {
      const j = jobs.get(id);
      return j?.status === "done" && j.result ? { bytes: j.result, contentType: j.contentType ?? "application/octet-stream" } : null;
    },

    drop(id: string): boolean {
      const j = jobs.get(id);
      if (!j || j.status === "queued" || j.status === "running") return false;
      return jobs.delete(id);
    },

    async health() {
      const up = await o.comfy.up();
      return {
        ok: up,
        comfy: up,
        busy: running !== null,
        queued: queue.length,
        recipes: [...o.recipes.keys()],
        loaded: loaded !== null,
        idleForMs: now() - lastActive,
        sleepsInMs: o.onIdle ? Math.max(0, o.idleMs - (now() - lastActive)) : null,
        gpu: up ? await o.comfy.gpu() : null,
        adultCheck: o.adultCheck !== undefined,
        capped: o.meter?.capped() ?? false,
        month: o.meter?.info() ?? null,
      };
    },

    stop(): void { clearInterval(timer); },
  };
}

export type Worker = ReturnType<typeof createWorker>;

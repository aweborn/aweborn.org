/**
 * Starts the worker on the GPU box (systemd: aweborn-gpu-worker.service).
 *
 *   WORKER_TOKEN       shared with the genai service (required, 24+ characters)
 *   PORT / HOST        default 8190 on every interface; the firewall admits the Tailnet only
 *   COMFY_URL          default http://127.0.0.1:8188
 *   COMFY_OUTPUT_DIR   ComfyUI's output folder, so finished files can be deleted from disk
 *   IDLE_MINUTES       quiet time before the box sleeps (default 15)
 *   SLEEP_WHEN_IDLE    "1" to shut the machine down when idle. EC2 then stops it
 *                      (the stack sets shutdown behaviour to "stop"), and a stopped
 *                      box costs only its disk. Anything else: never sleeps.
 *   MONTHLY_AWAKE_HOURS  the month's cap on awake time. Default: ../limits.json (40).
 *   AWAKE_STATE_FILE     where the month's count is kept (default /var/lib/aweborn-gpu/awake.json)
 *   JUDGE_URL / JUDGE_MODEL  the vision model on this box that checks every 18+ picture
 *                      (adult.ts; 127.0.0.1 only). Unset: 18+ jobs are refused.
 *   MODEL3D_DIR        where box/setup-model3d.sh installed TRELLIS and SkinTokens
 *                      (/opt/model3d). Unset: the model3d recipe is refused.
 *
 * Past the cap the worker refuses work, marks the instance `aweborn:capped=yes`
 * (box/cap-tag.sh; the key that starts the box is refused while that tag is on)
 * and shuts the machine down. The stack clears the tag on the 1st of each month.
 */
import { spawn, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { uptime } from "node:os";
import { fileURLToPath } from "node:url";
import { judge } from "./adult.ts";
import { comfyClient } from "./comfy.ts";
import { createMeter } from "./meter.ts";
import { boxTools } from "./model3d.ts";
import { loadRecipes } from "./recipes.ts";
import { workerServer } from "./server.ts";
import { createWorker } from "./worker.ts";

const token = process.env.WORKER_TOKEN ?? "";
const port = Number(process.env.PORT ?? "8190");
const host = process.env.HOST ?? "0.0.0.0";
const idleMinutes = Number(process.env.IDLE_MINUTES ?? "15");
const sleeps = process.env.SLEEP_WHEN_IDLE === "1";

const recipes = loadRecipes(fileURLToPath(new URL("../recipes", import.meta.url)));
const comfy = comfyClient(process.env.COMFY_URL ?? "http://127.0.0.1:8188", { outputDir: process.env.COMFY_OUTPUT_DIR });

const read = (path: string): string => { try { return readFileSync(path, "utf8").trim(); } catch { return ""; } };
const fromFile = (() => { try { return Number((JSON.parse(read(fileURLToPath(new URL("../limits.json", import.meta.url)))) as { monthlyAwakeHours?: unknown }).monthlyAwakeHours); } catch { return NaN; } })();
const fromEnv = Number(process.env.MONTHLY_AWAKE_HOURS ?? "");
const capHours = fromEnv > 0 ? fromEnv : fromFile > 0 ? fromFile : 40;
const meter = createMeter({
  file: process.env.AWAKE_STATE_FILE ?? "/var/lib/aweborn-gpu/awake.json",
  capHours,
  bootId: read("/proc/sys/kernel/random/boot_id") || undefined,
  uptimeSeconds: uptime(),
});
const capTag = fileURLToPath(new URL("../box/cap-tag.sh", import.meta.url));
const shutdown = () => {
  // The one command the worker's user may run as root (box/setup.sh writes the sudoers line).
  spawn("sudo", ["-n", "/sbin/shutdown", "-h", "now"], { stdio: "ignore", detached: true }).unref();
};
// Under the cap (a new month, or the cap was raised): make sure the mark is off.
if (sleeps && !meter.capped()) spawn("bash", [capTag, "clear"], { stdio: "ignore", detached: true }).unref();

const worker = createWorker({
  comfy,
  recipes,
  idleMs: idleMinutes * 60_000,
  adultCheck: process.env.JUDGE_URL && process.env.JUDGE_MODEL ? judge(process.env.JUDGE_URL, process.env.JUDGE_MODEL) : undefined,
  model3d: process.env.MODEL3D_DIR
    ? boxTools({ dir: process.env.MODEL3D_DIR, scripts: fileURLToPath(new URL("../model3d", import.meta.url)), judge: Boolean(process.env.JUDGE_URL), judgeUrl: process.env.JUDGE_URL })
    : undefined,
  meter,
  onCapped: sleeps
    ? () => {
        const r = spawnSync("bash", [capTag, "set"], { stdio: "ignore", timeout: 30_000 });
        if (r.status !== 0) console.error("[worker] could not mark the instance as capped; shutting down anyway");
        shutdown();
      }
    : undefined,
  onIdle: sleeps
    ? shutdown : undefined,
});

workerServer(worker, token).listen(port, host, () => {
  console.log(`[worker] listening on ${host}:${port}; recipes: ${[...recipes.keys()].join(", ")}; ${sleeps ? `sleeps after ${idleMinutes} quiet minutes` : "never sleeps"}; ${meter.info().awakeHours} of ${capHours} awake hours used in ${meter.info().month}`);
});

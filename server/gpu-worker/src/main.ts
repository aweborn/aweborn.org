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
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { comfyClient } from "./comfy.ts";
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

const worker = createWorker({
  comfy,
  recipes,
  idleMs: idleMinutes * 60_000,
  onIdle: sleeps
    ? () => {
        // The one command the worker's user may run as root (box/setup.sh writes the sudoers line).
        spawn("sudo", ["-n", "/sbin/shutdown", "-h", "now"], { stdio: "ignore", detached: true }).unref();
      }
    : undefined,
});

workerServer(worker, token).listen(port, host, () => {
  console.log(`[worker] listening on ${host}:${port}; recipes: ${[...recipes.keys()].join(", ")}; ${sleeps ? `sleeps after ${idleMinutes} quiet minutes` : "never sleeps"}`);
});

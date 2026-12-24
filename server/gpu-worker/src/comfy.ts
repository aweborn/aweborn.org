/**
 * The small part of ComfyUI's HTTP API the worker uses. ComfyUI runs on the
 * same box, listening on 127.0.0.1 only, as its own process (it is GPL-3.0;
 * this worker talks to it over HTTP and links none of its code).
 */
import { unlink } from "node:fs/promises";
import { basename, join } from "node:path";

export interface ComfyFile { filename: string; subfolder: string; type: string }

export class ComfyError extends Error {}

export interface Comfy {
  up(): Promise<boolean>;
  /** Queues a graph; resolves with ComfyUI's id for it. */
  queue(workflow: unknown): Promise<string>;
  /** Waits for a queued graph and returns the files its output node wrote. */
  wait(promptId: string, node: string, timeoutMs: number): Promise<ComfyFile[]>;
  read(file: ComfyFile): Promise<Buffer>;
  /** Drops a finished graph from ComfyUI's history (which holds the prompt) and its file from disk. */
  forget(promptId: string, files: ComfyFile[]): Promise<void>;
  /** Unloads every model from the card. Called when the next job needs different weights. */
  free(): Promise<void>;
  gpu(): Promise<{ name: string; vramTotal: number; vramFree: number } | null>;
}

export function comfyClient(base: string, opts: { outputDir?: string; pollMs?: number } = {}): Comfy {
  const pollMs = opts.pollMs ?? 500;
  const json = async (path: string, init?: RequestInit) => {
    const res = await fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(30_000) });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { res, body };
  };
  const post = (path: string, data: unknown) =>
    json(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });

  return {
    async up() {
      try { return (await fetch(`${base}/system_stats`, { signal: AbortSignal.timeout(3000) })).ok; } catch { return false; }
    },

    async queue(workflow) {
      const { res, body } = await post("/prompt", { prompt: workflow, client_id: "aweborn-gpu-worker" });
      const id = body.prompt_id;
      if (!res.ok || typeof id !== "string") {
        // ComfyUI's error names nodes and input names, never the prompt text.
        const err = body.error as { type?: string; message?: string } | undefined;
        const nodes = Object.keys((body.node_errors as object | undefined) ?? {}).join(",");
        throw new ComfyError(`ComfyUI refused the graph: ${res.status} ${err?.type ?? ""} ${err?.message ?? ""}${nodes ? ` (nodes ${nodes})` : ""}`.trim());
      }
      return id;
    },

    async wait(promptId, node, timeoutMs) {
      const until = Date.now() + timeoutMs;
      for (;;) {
        const { body } = await json(`/history/${encodeURIComponent(promptId)}`);
        const entry = body[promptId] as
          | { outputs?: Record<string, { images?: ComfyFile[]; audio?: ComfyFile[]; gifs?: ComfyFile[] }>; status?: { status_str?: string; completed?: boolean } }
          | undefined;
        if (entry?.status?.status_str === "error") throw new ComfyError("ComfyUI reported an error while running the graph");
        if (entry?.status?.completed || entry?.outputs?.[node]) {
          const o = entry.outputs?.[node];
          const files = o?.images ?? o?.audio ?? o?.gifs ?? [];
          if (!files.length) throw new ComfyError(`the graph finished but node ${node} wrote no file`);
          return files;
        }
        if (Date.now() > until) throw new ComfyError(`no result after ${Math.round(timeoutMs / 1000)} seconds`);
        await new Promise((r) => setTimeout(r, pollMs));
      }
    },

    async read(file) {
      const q = new URLSearchParams({ filename: file.filename, subfolder: file.subfolder ?? "", type: file.type ?? "output" });
      const res = await fetch(`${base}/view?${q}`, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new ComfyError(`could not read the result: ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    },

    async forget(promptId, files) {
      await post("/history", { delete: [promptId] }).catch(() => {});
      if (!opts.outputDir) return;
      for (const f of files) {
        // basename(): a file name from ComfyUI is never trusted as a path
        if ((f.type ?? "output") !== "output") continue;
        const sub = (f.subfolder ?? "").split(/[\\/]/).filter((p) => p && p !== "." && p !== "..");
        await unlink(join(opts.outputDir, ...sub, basename(f.filename))).catch(() => {});
      }
    },

    async free() {
      await post("/free", { unload_models: true, free_memory: true }).catch(() => {});
    },

    async gpu() {
      try {
        const { body } = await json("/system_stats");
        const d = (body.devices as { name?: string; vram_total?: number; vram_free?: number }[] | undefined)?.[0];
        return d ? { name: d.name ?? "", vramTotal: d.vram_total ?? 0, vramFree: d.vram_free ?? 0 } : null;
      } catch { return null; }
    },
  };
}

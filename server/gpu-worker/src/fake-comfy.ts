// A pretend ComfyUI for tests: a small HTTP server that answers the calls the
// worker makes (queue a graph, its history, read a file, free the card, stats).
// It makes no picture. Used by this package's tests and by the genai service's.
import { createServer } from "node:http";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

/** A pretend ComfyUI. `outputDir` is where its "files" live, as on the real box. */
export function fakeComfy(outputDir: string, opts: { runMs?: number; fail?: boolean; png?: Buffer } = {}) {
  const calls: { path: string; body?: unknown }[] = [];
  const done = new Map<string, number>(); // prompt id → when it finishes
  let n = 0, concurrent = 0, maxConcurrent = 0;
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c)).on("end", () => {
      const path = req.url ?? "/";
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
      calls.push({ path, body });
      const json = (status: number, v: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(v)); };
      if (path === "/system_stats") return json(200, { devices: [{ name: "pretend L4", vram_total: 24e9, vram_free: 20e9 }] });
      if (path === "/prompt") {
        const text = JSON.stringify(body.prompt);
        if (text.includes("{{")) return json(400, { error: { type: "unfilled", message: "placeholder left in graph" }, node_errors: {} });
        const id = `p${++n}`;
        concurrent++; maxConcurrent = Math.max(maxConcurrent, concurrent);
        done.set(id, Date.now() + (opts.runMs ?? 30));
        setTimeout(() => { concurrent--; writeFileSync(join(outputDir, `aweborn_${id}.png`), `PNG for ${id}`); }, opts.runMs ?? 30);
        return json(200, { prompt_id: id });
      }
      if (path.startsWith("/history/")) {
        const id = path.slice("/history/".length);
        if (!done.has(id) || Date.now() < done.get(id)!) return json(200, {});
        if (opts.fail) return json(200, { [id]: { status: { status_str: "error", completed: false }, outputs: {} } });
        return json(200, { [id]: { status: { status_str: "success", completed: true }, outputs: { "9": { images: [{ filename: `aweborn_${id}.png`, subfolder: "", type: "output" }] } } } });
      }
      if (path === "/history") return json(200, {});
      if (path.startsWith("/view?")) { res.writeHead(200, { "Content-Type": "image/png" }); return res.end(opts.png ?? `PNG for ${new URL(path, "http://x").searchParams.get("filename")!.slice(8, -4)}`); }
      if (path === "/free") return json(200, {});
      json(404, {});
    });
  });
  return { server, calls, maxConcurrent: () => maxConcurrent };
}
